const { spawn } = require('node:child_process')
const {
  BRIDGE_PROTOCOL_VERSION,
  cliById,
  cliLaunchSpec,
  discoverAgentClis,
  sanitizeCliEnv,
} = require('./agent-cli-discovery.cjs')
const { canonicalDirectory, canonicalExecutable } = require('./path-safety.cjs')

const MAX_FRAME_BYTES = 4 * 1024 * 1024
const MAX_STDERR_CHARS = 16 * 1024
const MAX_PENDING_REQUESTS = 32

function cliError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function abortReason(reason, fallbackCode, fallbackMessage) {
  if (reason instanceof Error) {
    if (!reason.code) reason.code = fallbackCode
    return reason
  }
  return cliError(fallbackCode, typeof reason === 'string' && reason ? reason : fallbackMessage)
}

function delay(ms) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

function defaultResolveCli(cliId, { platform, env, execFileImpl } = {}) {
  return discoverAgentClis({ platform, env, ids: [cliId], execFileImpl }).then(([entry]) => {
    if (!entry?.available) throw cliError('CLI_NOT_AVAILABLE', entry?.error || 'Agent CLI is not available.')
    return {
      id: entry.id,
      name: entry.name,
      binaryPath: entry.binaryPath,
      version: entry.version,
      args: [...cliById(entry.id).args],
    }
  })
}

class AgentCliBridge {
  constructor(manager, meta) {
    this.manager = manager
    this.id = meta.id
    this.name = meta.name
    this.binaryPath = meta.binaryPath
    this.version = meta.version || null
    this.args = meta.args
    this.protocolVersion = BRIDGE_PROTOCOL_VERSION
    this.platform = meta.platform
    this.child = null
    this.closed = false
    this.stdoutBuffer = ''
    this.stderrTail = ''
    this.nextId = 1
    this.pending = new Map()
    this.exitPromise = null
    this._resolveExit = null
    this._closing = null
    this._spawnSpec = meta.spawnSpec
    this._spawnOptions = meta.spawnOptions
    this._spawnImpl = meta.spawnImpl
    this._killGraceMs = meta.killGraceMs
  }

  start() {
    let child
    try {
      child = this._spawnImpl(this._spawnSpec.command, this._spawnSpec.args, this._spawnOptions)
    } catch (error) {
      throw cliError('CLI_START_FAILED', `The CLI process could not start: ${String(error?.message || error)}`)
    }
    this.child = child
    child.stdout?.setEncoding?.('utf8')
    child.stderr?.setEncoding?.('utf8')
    this.exitPromise = new Promise(resolve => { this._resolveExit = resolve })

    child.once('error', error => {
      this._fail(cliError('CLI_START_FAILED', `The CLI process failed: ${String(error?.message || error)}`), { kill: false })
    })
    child.once('close', (code, signal) => {
      this._resolveExit?.({ code, signal })
      if (this.closed) return
      const suffix = this.stderrTail ? ` Last stderr: ${this.stderrTail.slice(-1000)}` : ''
      const detail = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`
      this._fail(cliError('CLI_EXITED', `The CLI process exited with ${detail}.${suffix}`), { kill: false })
    })
    child.stdin?.on('error', error => {
      if (!this.closed) this._fail(cliError('CLI_STDIN_ERROR', `The CLI input pipe failed: ${String(error?.message || error)}`), { kill: true })
    })
    child.stdout?.on('data', chunk => this._onStdout(chunk))
    child.stderr?.on('data', chunk => this._onStderr(chunk))
    return this
  }

  async initialize() {
    const result = await this._sendRequest('initialize', {
      protocolVersion: this.protocolVersion,
      client: { name: 'nova-lab', version: this.manager.clientVersion },
      cli: { id: this.id },
    }, { timeoutMs: this.manager.initializeTimeoutMs, disposeOnTimeout: true })
    if (result && typeof result === 'object' && !Array.isArray(result)) this.serverInfo = result
    return this
  }

  request(method, params = {}, options = {}) {
    return this._sendRequest(method, params, options)
  }

  _sendRequest(method, params, {
    timeoutMs = this.manager.defaultTimeoutMs,
    signal,
    onNotification,
    disposeOnTimeout = true,
  } = {}) {
    if (this.closed) return Promise.reject(cliError('CLI_CLOSED', 'The CLI bridge is closed.'))
    if (this.pending.size >= MAX_PENDING_REQUESTS) {
      return Promise.reject(cliError('CLI_BUSY', 'Too many pending requests for this CLI bridge.'))
    }
    const id = this.nextId++
    const controller = new AbortController()
    const boundedTimeout = Math.max(1, Math.min(Number(timeoutMs) || this.manager.defaultTimeoutMs, 30 * 60 * 1000))
    const entry = { id, method, controller, onNotification, disposeOnTimeout, settled: false }
    const promise = new Promise((resolve, reject) => {
      entry.resolve = resolve
      entry.reject = reject
    })
    this.pending.set(String(id), entry)
    entry.timer = setTimeout(() => {
      controller.abort(cliError('CLI_TIMEOUT', `${method} timed out after ${boundedTimeout} ms.`))
    }, boundedTimeout)
    entry.onAbort = () => {
      const reason = abortReason(controller.signal.reason, 'CLI_ABORTED', `${method} was cancelled.`)
      this._abortEntry(entry, reason)
    }
    controller.signal.addEventListener('abort', entry.onAbort, { once: true })

    if (signal) {
      if (signal.aborted) {
        controller.abort(cliError('CLI_ABORTED', `${method} was cancelled.`))
        return promise
      }
      entry.externalSignal = signal
      entry.externalAbort = () => controller.abort(cliError('CLI_ABORTED', `${method} was cancelled.`))
      signal.addEventListener('abort', entry.externalAbort, { once: true })
    }

    const frame = JSON.stringify({ jsonrpc: '2.0', id, method, params: params ?? {} })
    if (Buffer.byteLength(frame, 'utf8') > MAX_FRAME_BYTES) {
      this._abortEntry(entry, cliError('CLI_FRAME_TOO_LARGE', 'The CLI request exceeds the 4 MB JSON-RPC frame limit.'), { dispose: false })
      return promise
    }
    try {
      this._writeFrame(`${frame}\n`)
    } catch (error) {
      this._abortEntry(entry, cliError('CLI_STDIN_ERROR', `The CLI request could not be written: ${String(error?.message || error)}`), { dispose: true })
    }
    return promise
  }

  _cleanupEntry(entry) {
    entry.settled = true
    clearTimeout(entry.timer)
    if (entry.externalSignal && entry.externalAbort) entry.externalSignal.removeEventListener('abort', entry.externalAbort)
    entry.controller.signal.removeEventListener('abort', entry.onAbort)
    this.pending.delete(String(entry.id))
  }

  _abortEntry(entry, error, { dispose = entry.disposeOnTimeout } = {}) {
    if (entry.settled) return
    this._cleanupEntry(entry)
    entry.reject(error)
    if (dispose && !this.closed) this._fail(error, { kill: true })
  }

  _writeFrame(frame) {
    if (this.closed || !this.child?.stdin || this.child.stdin.destroyed) throw new Error('CLI input pipe is closed.')
    this.child.stdin.write(frame)
  }

  _onStdout(chunk) {
    if (this.closed) return
    this.stdoutBuffer += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk ?? '')
    if (Buffer.byteLength(this.stdoutBuffer, 'utf8') > MAX_FRAME_BYTES) {
      this._fail(cliError('CLI_PROTOCOL_ERROR', 'The CLI wrote a JSON-RPC frame larger than 4 MB.'), { kill: true })
      return
    }
    let newline
    while (!this.closed && (newline = this.stdoutBuffer.indexOf('\n')) >= 0) {
      const line = this.stdoutBuffer.slice(0, newline).replace(/\r$/, '')
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1)
      if (line.trim()) this._handleLine(line)
    }
  }

  _onStderr(chunk) {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk ?? '')
    this.stderrTail = (this.stderrTail + text).slice(-MAX_STDERR_CHARS)
    if (!this.closed) this.manager._emitEvent({ type: 'stderr', cliId: this.id, chunk: text.slice(-4000) })
  }

  _handleLine(line) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      // Non-JSON stdout is kept as diagnostics, never interpreted as protocol.
      this.stderrTail = (this.stderrTail + `\n[stdout] ${line}`).slice(-MAX_STDERR_CHARS)
      return
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return

    const hasId = message.id !== undefined && message.id !== null
    const isResponse = hasId && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))
    if (isResponse) {
      const entry = this.pending.get(String(message.id))
      if (!entry) return
      this._cleanupEntry(entry)
      if (message.error) {
        const detail = message.error && typeof message.error === 'object' ? message.error : {}
        entry.reject(cliError('CLI_RPC_ERROR', String(detail.message || 'The CLI returned a JSON-RPC error.'), {
          rpcCode: detail.code,
          rpcData: detail.data,
        }))
        return
      }
      entry.resolve(message.result)
      return
    }

    if (hasId && typeof message.method === 'string') {
      // The documented protocol is client-request/server-response with server
      // notifications only. Server-initiated requests are refused explicitly.
      try {
        this._writeFrame(`${JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32601, message: 'NOVA LAB bridge clients do not implement server-initiated requests.' },
        })}\n`)
      } catch {
        // Pipe failures are handled by the stdin error listener.
      }
      return
    }

    if (typeof message.method === 'string') {
      const requestId = message.params?.requestId
      const target = requestId !== undefined && requestId !== null ? this.pending.get(String(requestId)) : null
      if (target?.onNotification) {
        try {
          target.onNotification(message.method, message.params || {})
        } catch {
          // Listener failures must not corrupt protocol framing.
        }
        return
      }
      this.manager._emitEvent({ type: 'notification', cliId: this.id, method: message.method, params: message.params || {} })
    }
  }

  _fail(error, { kill }) {
    if (this.closed) return
    this.closed = true
    const pending = [...this.pending.values()]
    this.pending.clear()
    for (const entry of pending) {
      if (entry.settled) continue
      this._cleanupEntry(entry)
      const wrapped = error.code === 'CLI_CLOSED' ? error : cliError(error.code || 'CLI_CLOSED', error.message, { cause: error })
      entry.reject(wrapped)
    }
    this.manager._bridgeClosed(this)
    if (kill) this.manager._terminateChild(this.child)
    else if (this.child && !this.child.killed && this.child.exitCode == null && this.platform !== 'win32') {
      // A broken pipe can leave a process alive after a spawn error; make a
      // best-effort synchronous cleanup without waiting for close.
      try { this.child.kill() } catch { /* ignore */ }
    }
  }

  dispose(reason = cliError('CLI_DISPOSED', 'The CLI bridge was stopped.')) {
    this._fail(reason, { kill: true })
  }

  close({ graceMs = this.manager.shutdownTimeoutMs } = {}) {
    if (this.closed) return Promise.resolve()
    if (this._closing) return this._closing
    this._closing = (async () => {
      try {
        await this._sendRequest('shutdown', {}, {
          timeoutMs: graceMs,
          disposeOnTimeout: false,
        })
      } catch {
        // Fall through to terminate the process.
      }
      this.dispose(cliError('CLI_CLOSED', 'The CLI bridge was shut down.'))
      await Promise.race([this.exitPromise || Promise.resolve(), delay(Math.max(250, graceMs + this._killGraceMs))])
    })()
    return this._closing
  }
}

class AgentCliBridgeManager {
  constructor({
    resolveCli = defaultResolveCli,
    authorize = async () => true,
    spawnImpl = spawn,
    platform = process.platform,
    env = process.env,
    execFileImpl,
    clientVersion = '0.0.0',
    defaultTimeoutMs = 120000,
    initializeTimeoutMs = 10000,
    shutdownTimeoutMs = 1500,
    killGraceMs = 1000,
    comSpec = process.env.ComSpec || 'cmd.exe',
    onEvent = () => {},
  } = {}) {
    if (typeof resolveCli !== 'function') throw new Error('resolveCli must be a function.')
    if (typeof authorize !== 'function') throw new Error('authorize must be a function.')
    if (typeof spawnImpl !== 'function') throw new Error('spawnImpl must be a function.')
    this.resolveCli = resolveCli
    this.authorize = authorize
    this.spawnImpl = spawnImpl
    this.platform = platform
    this.env = env
    this.execFileImpl = execFileImpl
    this.clientVersion = String(clientVersion)
    this.defaultTimeoutMs = defaultTimeoutMs
    this.initializeTimeoutMs = initializeTimeoutMs
    this.shutdownTimeoutMs = shutdownTimeoutMs
    this.killGraceMs = killGraceMs
    this.comSpec = comSpec
    this.onEvent = onEvent
    this.bridges = new Map()
    this.creating = new Map()
    this.approved = new Set()
    this.disposed = false
  }

  _emitEvent(event) {
    try { this.onEvent(event) } catch { /* listeners are best-effort */ }
  }

  _bridgeClosed(bridge) {
    if (this.bridges.get(bridge.id) === bridge) this.bridges.delete(bridge.id)
  }

  _terminateChild(child) {
    if (!child || !child.pid) return
    if (this.platform === 'win32') {
      try {
        const killer = this.spawnImpl('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
          shell: false,
        })
        killer?.once?.('error', () => { try { child.kill() } catch { /* ignore */ } })
      } catch {
        try { child.kill() } catch { /* ignore */ }
      }
      return
    }
    try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* ignore */ } }
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* ignore */ } }
    }, this.killGraceMs)
    timer.unref?.()
  }

  _approvalKey(meta) {
    return `${meta.id}\u0000${meta.binaryPath}\u0000${meta.version || ''}`
  }

  async _createBridge(cliId, { cwd } = {}) {
    if (this.disposed) throw cliError('CLI_DISPOSED', 'Agent CLI bridges are shutting down.')
    let resolved
    try {
      resolved = await this.resolveCli(cliId, { platform: this.platform, env: this.env, execFileImpl: this.execFileImpl })
    } catch (error) {
      if (error?.code) throw error
      throw cliError('CLI_NOT_AVAILABLE', String(error?.message || error).slice(0, 1000))
    }
    if (!resolved || typeof resolved !== 'object' || typeof resolved.binaryPath !== 'string' || !resolved.binaryPath) {
      throw cliError('CLI_NOT_AVAILABLE', 'No CLI binary path was resolved.')
    }

    let binaryPath
    try {
      binaryPath = canonicalExecutable(resolved.binaryPath, {
        platform: this.platform,
        allowedRoots: Array.isArray(resolved.allowedRoots) ? resolved.allowedRoots : [],
      })
    } catch (error) {
      throw cliError('CLI_PATH_REJECTED', `The CLI path was rejected: ${String(error?.message || error)}`)
    }
    const args = Array.isArray(resolved.args) ? resolved.args.map(String) : []
    if (args.length > 32 || args.some(arg => arg.length > 4096)) throw cliError('CLI_ARGS_REJECTED', 'The CLI has too many fixed arguments.')

    let workingDirectory
    try {
      workingDirectory = canonicalDirectory(resolved.cwd || cwd || process.cwd(), 'CLI working directory')
    } catch (error) {
      throw cliError('CLI_CWD_REJECTED', `The CLI working directory was rejected: ${String(error?.message || error)}`)
    }

    const meta = {
      id: cliId,
      name: String(resolved.name || cliId),
      providerType: resolved.providerType || null,
      binaryPath,
      version: resolved.version ? String(resolved.version).slice(0, 160) : null,
      args,
    }
    const approvalKey = this._approvalKey(meta)
    if (!this.approved.has(approvalKey)) {
      let allowed
      try {
        allowed = await this.authorize({ ...meta, protocolVersion: BRIDGE_PROTOCOL_VERSION })
      } catch (error) {
        throw cliError('CLI_APPROVAL_DENIED', `CLI approval failed: ${String(error?.message || error)}`)
      }
      if (allowed !== true) throw cliError('CLI_APPROVAL_DENIED', 'CLI launch was not approved.')
      this.approved.add(approvalKey)
    }

    if (this.disposed) throw cliError('CLI_DISPOSED', 'Agent CLI bridges are shutting down.')
    const spawnSpec = cliLaunchSpec(binaryPath, args, { platform: this.platform, comSpec: this.comSpec })
    const spawnOptions = {
      cwd: workingDirectory,
      shell: false,
      windowsHide: true,
      detached: this.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: sanitizeCliEnv(this.env, { platform: this.platform }),
    }
    const bridge = new AgentCliBridge(this, {
      ...meta,
      platform: this.platform,
      spawnSpec,
      spawnOptions,
      spawnImpl: this.spawnImpl,
      killGraceMs: this.killGraceMs,
    })
    this.bridges.set(cliId, bridge)
    try {
      bridge.start()
      await bridge.initialize()
      return bridge
    } catch (error) {
      if (this.bridges.get(cliId) === bridge) this.bridges.delete(cliId)
      bridge.dispose(cliError(error.code || 'CLI_START_FAILED', error.message || 'The CLI bridge could not start.', { cause: error }))
      throw error
    }
  }

  async _bridgeFor(cliId, options = {}) {
    if (this.disposed) throw cliError('CLI_DISPOSED', 'Agent CLI bridges are shutting down.')
    const existing = this.bridges.get(cliId)
    if (existing && !existing.closed) return existing
    const inFlight = this.creating.get(cliId)
    if (inFlight) return inFlight
    const creation = this._createBridge(cliId, options)
    this.creating.set(cliId, creation)
    try {
      return await creation
    } finally {
      if (this.creating.get(cliId) === creation) this.creating.delete(cliId)
    }
  }

  async request(cliId, method, params = {}, {
    signal,
    timeoutMs = this.defaultTimeoutMs,
    cwd,
    onNotification,
    disposeOnTimeout = true,
  } = {}) {
    if (typeof cliId !== 'string' || !cliId) throw cliError('CLI_INVALID_REQUEST', 'A CLI id is required.')
    if (typeof method !== 'string' || !/^[A-Za-z][A-Za-z0-9._/-]{0,79}$/.test(method)) {
      throw cliError('CLI_INVALID_REQUEST', 'A valid JSON-RPC method is required.')
    }
    const bridge = await this._bridgeFor(cliId, { cwd })
    return bridge.request(method, params, { signal, timeoutMs, onNotification, disposeOnTimeout })
  }

  async chat(cliId, { messages, cwd, model = '', timeoutMs = this.defaultTimeoutMs, signal, onDelta } = {}) {
    const cleanMessages = (Array.isArray(messages) ? messages : [])
      .slice(0, 200)
      .map(message => ({ role: String(message?.role || 'user'), content: String(message?.content ?? '') }))
      .filter(message => message.content.length > 0)
    if (!cleanMessages.length) throw cliError('CLI_INVALID_REQUEST', 'At least one chat message is required.')
    if (cleanMessages.some(message => message.content.length > 1024 * 1024)) {
      throw cliError('CLI_INVALID_REQUEST', 'A chat message exceeds the 1 MB bridge limit.')
    }
    const directory = canonicalDirectory(cwd || process.cwd(), 'chat working directory')
    const result = await this.request(cliId, 'chat', {
      messages: cleanMessages,
      cwd: directory,
      model: String(model || ''),
    }, {
      signal,
      timeoutMs,
      cwd: directory,
      onNotification: (method, params) => {
        if (method !== 'chat.delta' || typeof onDelta !== 'function') return
        const chunk = params?.text ?? params?.delta
        if (typeof chunk === 'string' && chunk) onDelta(chunk)
      },
    })
    if (typeof result === 'string') return { text: result }
    if (result && typeof result === 'object' && typeof result.text === 'string') return { text: result.text }
    throw cliError('CLI_PROTOCOL_ERROR', 'The CLI bridge returned an invalid chat response.')
  }

  ping(cliId, options = {}) {
    return this.request(cliId, 'ping', {}, options)
  }

  async close(cliId, options = {}) {
    const creating = this.creating.get(cliId)
    if (creating) await creating.catch(() => undefined)
    const bridge = this.bridges.get(cliId)
    if (!bridge) return false
    await bridge.close(options)
    return true
  }

  async shutdown() {
    const bridges = [...this.bridges.values()]
    await Promise.allSettled(bridges.map(bridge => bridge.close()))
  }

  dispose(cliId) {
    const bridge = this.bridges.get(cliId)
    if (!bridge) return false
    bridge.dispose(cliError('CLI_DISPOSED', 'The CLI bridge was stopped.'))
    return true
  }

  disposeAll() {
    this.disposed = true
    for (const bridge of [...this.bridges.values()]) {
      bridge.dispose(cliError('CLI_DISPOSED', 'Agent CLI bridges are shutting down.'))
    }
    this.bridges.clear()
  }
}

function createAgentCliBridgeManager(options = {}) {
  return new AgentCliBridgeManager(options)
}

module.exports = {
  AgentCliBridge,
  AgentCliBridgeManager,
  MAX_FRAME_BYTES,
  MAX_PENDING_REQUESTS,
  cliError,
  createAgentCliBridgeManager,
  defaultResolveCli,
}
