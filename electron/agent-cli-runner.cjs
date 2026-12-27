const { spawn } = require('node:child_process')
const { oneShotArgsFor } = require('./agent-cli-registry.cjs')
const { cliLaunchSpec, sanitizeCliEnv } = require('./agent-cli-discovery.cjs')

const MAX_PROMPT_CHARS = 3900

function runnerError(code, message) {
  return Object.assign(new Error(message), { code })
}

function promptForCli(prompt, { maxChars = MAX_PROMPT_CHARS } = {}) {
  const text = String(prompt ?? '')
  if (text.length <= maxChars) return text
  const head = text.slice(0, Math.max(0, maxChars - 180))
  return `${head}\n\n[Earlier conversation truncated to fit the command-line argument length limit.]`
}

function runCliAgentTurn({
  cliId,
  binaryPath,
  prompt,
  mode = 'ask',
  model = '',
  cwd,
  platform = process.platform,
  env = process.env,
  comSpec = env.ComSpec || 'cmd.exe',
  spawnImpl = spawn,
  signal,
  timeoutMs = 180000,
  killGraceMs = 1200,
  onChunk,
} = {}) {
  return new Promise(resolve => {
    let launch
    try {
      const args = oneShotArgsFor(cliId, promptForCli(prompt), { autoApprove: mode === 'allow_all', model })
      launch = cliLaunchSpec(binaryPath, args, { platform, comSpec })
    } catch (error) {
      resolve({ status: 'error', message: String(error?.message || error).slice(0, 600) })
      return
    }
    const childEnv = sanitizeCliEnv(env, { platform })
    delete childEnv.NOVA_LAB_BRIDGE_MODE
    let child
    try {
      child = spawnImpl(launch.command, launch.args, {
        cwd,
        env: childEnv,
        shell: false,
        windowsHide: true,
        detached: platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolve({ status: 'error', message: `Could not start CLI: ${String(error?.message || error).slice(0, 400)}` })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    let cancelled = false
    let timedOut = false
    let killTimer = null
    const cap = 512 * 1024
    const append = (current, chunk) => (current + chunk).slice(-cap)

    const removeAbort = () => { if (signal && abortListener) signal.removeEventListener('abort', abortListener) }
    const kill = () => {
      if (!child?.pid) return
      if (platform === 'win32') {
        try {
          const killer = spawnImpl('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false })
          killer?.on?.('error', () => { try { child.kill() } catch { /* ignore */ } })
        } catch {
          try { child.kill() } catch { /* ignore */ }
        }
      } else {
        try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* ignore */ } }
        killTimer = setTimeout(() => {
          try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* ignore */ } }
        }, killGraceMs)
        killTimer.unref?.()
      }
    }
    const finish = result => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      removeAbort()
      resolve(result)
    }
    const abortListener = () => {
      cancelled = true
      kill()
    }
    if (signal) {
      if (signal.aborted) abortListener()
      else signal.addEventListener('abort', abortListener, { once: true })
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, Math.max(1000, Number(timeoutMs) || 180000))
    timer.unref?.()

    child.stdout?.on('data', chunk => {
      const text = chunk.toString()
      stdout = append(stdout, text)
      if (!cancelled && !timedOut) {
        try { onChunk?.(text) } catch { /* best effort */ }
      }
    })
    child.stderr?.on('data', chunk => {
      const text = chunk.toString()
      stderr = append(stderr, text)
    })
    child.once('error', error => {
      finish({ status: 'error', message: `CLI failed to start: ${String(error?.message || error).slice(0, 400)}` })
    })
    child.once('close', code => {
      if (cancelled || signal?.aborted) {
        finish({ status: 'cancelled', message: 'Task cancelled by user.', output: stdout.trim() })
        return
      }
      if (timedOut) {
        finish({ status: 'timeout', message: 'CLI request timed out.', output: stdout.trim() })
        return
      }
      const output = stdout.trim()
      if (code === 0) {
        const text = output || stderr.trim()
        if (!text) finish({ status: 'error', message: 'The CLI returned no output.' })
        else finish({ status: 'completed', text, streamed: true, autoApprove: mode === 'allow_all' })
        return
      }
      const detail = (stderr.trim() || output).split(/\r?\n/).filter(Boolean).slice(-4).join(' ').slice(0, 700)
      finish({ status: 'error', message: `CLI exited with code ${code ?? 'unknown'}.${detail ? ` ${detail}` : ''}`, output })
    })
  })
}

module.exports = { MAX_PROMPT_CHARS, promptForCli, runCliAgentTurn, runnerError }
