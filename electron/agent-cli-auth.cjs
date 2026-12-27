const fsp = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { spawn, execFile } = require('node:child_process')
const { authSpecFor, runtimeFor } = require('./agent-cli-registry.cjs')
const { cliLaunchSpec, sanitizeCliEnv } = require('./agent-cli-discovery.cjs')

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/i
const EMAIL_PATTERN = /[\w.+-]+@[\w.-]+(?:\.[A-Za-z]{2,})/
const ACCOUNT_LINE_PATTERN = /(?:account|email|user)\s*[:=]\s*([^\r\n]+)/i

function authError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function extractUrl(text) {
  const match = String(text || '').match(URL_PATTERN)
  if (!match) return null
  return match[0].replace(/[),.;]+$/, '')
}

function extractAccount(text) {
  const value = String(text || '')
  const email = value.match(EMAIL_PATTERN)
  if (email) return email[0].slice(0, 200)
  const account = value.match(ACCOUNT_LINE_PATTERN)
  if (account) return account[1].trim().slice(0, 200)
  return ''
}

function defaultRunCommand(command, args, { env, cwd, timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, {
      env,
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout = '', stderr = '') => {
      resolve({
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: error || null,
      })
    })
  })
}

class AgentCliAuthManager {
  constructor({
    resolveBinary,
    spawnImpl = spawn,
    runCommand = defaultRunCommand,
    execFileImpl = execFile,
    openExternal = async () => {},
    credentialStore,
    platform = process.platform,
    env = process.env,
    homeDir = env.USERPROFILE || env.HOME || os.homedir(),
    comSpec = env.ComSpec || 'cmd.exe',
    onEvent = () => {},
    pollIntervalMs = 1500,
    loginTimeoutMs = 10 * 60 * 1000,
    statusTimeoutMs = 20000,
    killGraceMs = 1200,
  } = {}) {
    if (typeof resolveBinary !== 'function') throw new Error('resolveBinary is required for CLI auth.')
    this.resolveBinary = resolveBinary
    this.spawnImpl = spawnImpl
    this.runCommand = runCommand
    this.execFileImpl = execFileImpl
    this.openExternal = openExternal
    this.credentialStore = credentialStore || null
    this.platform = platform
    this.env = env
    this.homeDir = homeDir
    this.comSpec = comSpec
    this.onEvent = onEvent
    this.pollIntervalMs = pollIntervalMs
    this.loginTimeoutMs = loginTimeoutMs
    this.statusTimeoutMs = statusTimeoutMs
    this.killGraceMs = killGraceMs
    this.active = new Map()
  }

  emit(event) {
    try { this.onEvent(event) } catch { /* best effort */ }
  }

  tokenConfigPath(cliId) {
    const runtime = runtimeFor(cliId)
    const spec = authSpecFor(cliId)
    if (spec.mode !== 'token') return null
    const relative = runtime.auth.tokenConfigPath
    if (!relative || typeof relative !== 'string') throw authError('AUTH_UNSUPPORTED', `${cliId} does not define a token config path.`)
    const resolved = path.resolve(this.homeDir, relative)
    const root = path.resolve(this.homeDir)
    const rel = path.relative(root, resolved)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw authError('AUTH_PATH_REJECTED', 'The CLI token config path is outside the home directory.')
    return resolved
  }

  async resolveLaunch(cliId, args) {
    const binary = await this.resolveBinary(cliId)
    const binaryPath = typeof binary === 'string' ? binary : binary?.binaryPath
    if (!binaryPath) throw authError('CLI_NOT_AVAILABLE', `${cliId} is not installed. Install it from Providers first.`)
    const launch = cliLaunchSpec(binaryPath, args, { platform: this.platform, comSpec: this.comSpec })
    return { ...launch, binaryPath }
  }

  async checkStatus(cliId) {
    const spec = authSpecFor(cliId)
    if (spec.mode === 'token') return this.tokenStatus(cliId)
    let launch
    try {
      launch = await this.resolveLaunch(cliId, spec.statusArgs)
    } catch (error) {
      return { cliId, signedIn: false, method: 'command', configured: false, message: String(error?.message || error), account: '' }
    }
    const result = await this.runCommand(launch.command, launch.args, {
      env: sanitizeCliEnv(this.env, { platform: this.platform }),
      cwd: this.homeDir,
      timeoutMs: this.statusTimeoutMs,
    })
    const output = `${result?.stdout || ''}\n${result?.stderr || ''}`.trim()
    const signedOut = spec.signedOutPattern.test(output)
    const signedInMatch = spec.signedInPattern.test(output)
    const exitCode = Number(result?.code ?? 1)
    const signedIn = !signedOut && (signedInMatch || (exitCode === 0 && output.length > 0) || (exitCode === 0 && !output.length && spec.mode === 'command'))
    return {
      cliId,
      signedIn,
      method: 'command',
      configured: true,
      account: signedIn ? extractAccount(output) : '',
      message: signedIn ? 'CLI reports a signed-in session.' : (output.split(/\r?\n/).map(line => line.trim()).filter(Boolean).find(line => !/^INFO:/i.test(line)) || 'Not signed in.').slice(0, 400),
      exitCode,
    }
  }

  async tokenStatus(cliId) {
    let configPath
    try {
      configPath = this.tokenConfigPath(cliId)
    } catch (error) {
      return { cliId, signedIn: false, method: 'token', configured: false, account: '', message: String(error?.message || error) }
    }
    try {
      const raw = await fsp.readFile(configPath, 'utf8')
      const parsed = JSON.parse(raw)
      const encrypted = parsed?.tokenEnc || parsed?.token_enc || parsed?.token
      if (!encrypted || typeof encrypted !== 'string') throw new Error('Token file does not contain an encrypted token.')
      if (this.credentialStore?.decrypt) {
        if (!parsed?.encrypted) throw new Error('Token file is not encrypted.')
        const token = await this.credentialStore.decrypt(encrypted)
        if (!token) throw new Error('Stored token is empty.')
      } else if (parsed?.encrypted) {
        throw new Error('Secure credential storage is unavailable.')
      }
      return { cliId, signedIn: true, method: 'token', configured: true, account: String(parsed?.account || '').slice(0, 200), message: 'NOVA LAB token saved securely for this CLI.' }
    } catch (error) {
      return { cliId, signedIn: false, method: 'token', configured: true, account: '', message: String(error?.message || error) === 'ENOENT' ? 'No Nova Lab token saved for this CLI.' : String(error?.message || error) }
    }
  }

  async saveToken(cliId, token, { account = '' } = {}) {
    const spec = authSpecFor(cliId)
    if (spec.mode !== 'token') throw authError('AUTH_UNSUPPORTED', `${cliId} signs in through its own CLI auth command, not a Nova Lab token.`)
    const value = String(token || '').trim()
    if (!value || value.length > 20000) throw authError('AUTH_TOKEN_INVALID', 'Enter a valid token.')
    if (!this.credentialStore || typeof this.credentialStore.encrypt !== 'function') {
      throw authError('AUTH_ENCRYPTION_UNAVAILABLE', 'Secure OS credential storage is unavailable, so the token was not saved.')
    }
    const configPath = this.tokenConfigPath(cliId)
    const encrypted = await this.credentialStore.encrypt(value)
    await fsp.mkdir(path.dirname(configPath), { recursive: true })
    const payload = JSON.stringify({ version: 1, cliId, encrypted: true, tokenEnc: encrypted, account: String(account || '').slice(0, 200), updatedAt: new Date().toISOString() }, null, 2)
    const temporary = `${configPath}.${process.pid}.${Date.now()}.tmp`
    await fsp.writeFile(temporary, payload, { encoding: 'utf8', mode: 0o600 })
    await fsp.rename(temporary, configPath)
    if (this.platform !== 'win32') await fsp.chmod(configPath, 0o600).catch(() => {})
    this.emit({ type: 'saved', cliId, signedIn: true })
    return this.tokenStatus(cliId)
  }

  async startLogin(cliId, { signal } = {}) {
    const spec = authSpecFor(cliId)
    if (spec.mode === 'token') throw authError('AUTH_TOKEN_REQUIRED', `${cliId} requires a Nova Lab token. Use Save token instead of browser sign-in.`)
    if (this.active.has(cliId)) throw authError('AUTH_IN_PROGRESS', `A sign-in for ${cliId} is already running.`)
    const launch = await this.resolveLaunch(cliId, spec.loginArgs)
    this.emit({ type: 'starting', cliId, message: 'Starting the CLI sign-in command…' })
    const env = sanitizeCliEnv(this.env, { platform: this.platform })
    delete env.NOVA_LAB_BRIDGE_MODE
    let child
    try {
      child = this.spawnImpl(launch.command, launch.args, {
        cwd: this.homeDir,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      throw authError('AUTH_START_FAILED', `Could not start CLI sign-in: ${String(error?.message || error).slice(0, 300)}`)
    }
    const state = { cliId, child, finished: false, cancelled: false }
    this.active.set(cliId, state)

    let output = ''
    let openedUrl = ''
    let pollTimer = null
    let timeoutTimer = null
    let killTimer = null
    let settleResolve
    let settleReject
    const promise = new Promise((resolve, reject) => { settleResolve = resolve; settleReject = reject })

    const cleanup = () => {
      if (pollTimer) clearInterval(pollTimer)
      if (timeoutTimer) clearTimeout(timeoutTimer)
      if (killTimer) clearTimeout(killTimer)
      if (signal && abortListener) signal.removeEventListener('abort', abortListener)
      this.active.delete(cliId)
    }
    const finish = (error, value) => {
      if (state.finished) return
      state.finished = true
      cleanup()
      if (error) settleReject(error)
      else settleResolve(value)
    }
    const terminate = () => {
      if (!child || state.finished) return
      if (this.platform === 'win32' && child.pid) {
        try {
          const killer = this.spawnImpl('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false })
          killer?.on?.('error', () => { try { child.kill() } catch { /* ignore */ } })
        } catch {
          try { child.kill() } catch { /* ignore */ }
        }
      } else {
        try { child.kill('SIGTERM') } catch { /* ignore */ }
        killTimer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* ignore */ } }, this.killGraceMs)
        killTimer.unref?.()
      }
    }
    const cancel = reason => {
      if (state.finished) return
      state.cancelled = true
      terminate()
      finish(authError('AUTH_CANCELLED', reason || 'Sign-in was cancelled.'))
    }
    state.cancel = cancel
    const abortListener = () => cancel('Task cancelled by user.')
    if (signal) {
      if (signal.aborted) abortListener()
      else signal.addEventListener('abort', abortListener, { once: true })
    }

    const handleChunk = chunk => {
      const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '')
      output = (output + text).slice(-16000)
      if (text) this.emit({ type: 'output', cliId, chunk: text.slice(-4000) })
      const url = extractUrl(output)
      if (url && url !== openedUrl) {
        openedUrl = url
        this.emit({ type: 'browser', cliId, url })
        Promise.resolve(this.openExternal(url)).catch(() => {})
      }
    }
    child.stdout?.on('data', handleChunk)
    child.stderr?.on('data', handleChunk)
    child.stdin?.on('error', () => {})
    child.once('error', error => finish(authError('AUTH_START_FAILED', `CLI sign-in failed to start: ${String(error?.message || error).slice(0, 300)}`)))
    child.once('close', code => {
      if (state.finished) return
      const tail = output.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(0, 500)
      if (code !== 0 && code !== null) {
        finish(authError('AUTH_LOGIN_FAILED', `CLI sign-in exited with code ${code}.${tail ? ` ${tail}` : ''}`))
      } else {
        // The CLI may exit immediately after handing off to the browser; the
        // status probe below confirms when credentials are actually present.
        this.emit({ type: 'checking', cliId, message: 'Checking CLI sign-in status…' })
      }
    })

    const poll = async () => {
      if (state.finished) return
      try {
        const status = await this.checkStatus(cliId)
        if (status.signedIn) {
          this.emit({ type: 'signed-in', cliId, account: status.account, message: status.message })
          finish(null, { ...status, cliId, signedIn: true, method: 'command' })
        }
      } catch {
        // Keep polling; the CLI may still be completing sign-in.
      }
    }
    pollTimer = setInterval(() => { void poll() }, Math.max(250, this.pollIntervalMs))
    timeoutTimer = setTimeout(() => cancel('CLI sign-in timed out.'), Math.max(1000, this.loginTimeoutMs))
    timeoutTimer.unref?.()
    void poll()
    return promise
  }

  cancelLogin(cliId) {
    const state = this.active.get(String(cliId))
    if (!state) return false
    if (typeof state.cancel === 'function') state.cancel('Sign-in was cancelled.')
    else {
      state.cancelled = true
      try { state.child?.kill?.('SIGTERM') } catch { /* ignore */ }
    }
    return true
  }

  cancelAll() {
    for (const state of [...this.active.values()]) {
      if (typeof state.cancel === 'function') state.cancel('Sign-in was cancelled.')
      else {
        state.cancelled = true
        try { state.child?.kill?.('SIGTERM') } catch { /* ignore */ }
      }
    }
    this.active.clear()
  }

  async signOut(cliId) {
    const spec = authSpecFor(cliId)
    if (spec.mode === 'token') {
      const configPath = this.tokenConfigPath(cliId)
      await fsp.rm(configPath, { force: true }).catch(() => {})
      this.emit({ type: 'signed-out', cliId })
      return { cliId, signedIn: false, method: 'token', configured: true, message: 'Saved Nova Lab token removed.', account: '' }
    }
    this.emit({ type: 'signed-out', cliId, message: 'The CLI owns its credentials. Sign out with its own CLI command.' })
    return { cliId, signedIn: false, method: 'command', configured: true, message: 'The CLI owns its credentials. Use the CLI to sign out.', account: '' }
  }
}

module.exports = { AgentCliAuthManager, extractAccount, extractUrl }
