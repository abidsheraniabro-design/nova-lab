const fs = require('node:fs')
const path = require('node:path')
const { isInside } = require('./path-safety.cjs')

const MAX_SESSIONS = 4
const OUTPUT_LIMIT = 512 * 1024
const MIN_COLS = 20
const MAX_COLS = 500
const MIN_ROWS = 5
const MAX_ROWS = 200
const MAX_WRITE_CHARS = 64 * 1024
const PERSISTED_OUTPUT_LIMIT = 256 * 1024

function ptyError(code, message) {
  return Object.assign(new Error(message), { code })
}

function loadNodePty() {
  // Loaded lazily so a native module problem reports in the Terminal panel
  // instead of preventing the rest of NOVA LAB from starting.
  return require('node-pty')
}

function boundedPersistedOutput(output, { redact = value => value, limit = PERSISTED_OUTPUT_LIMIT } = {}) {
  return String(redact(String(output || ''))).slice(-Math.max(1, limit))
}

function clampInt(value, min, max, fallback) {
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

function requireProfile(profile, platform) {
  if (!['powershell', 'cmd', 'wsl', 'bash'].includes(profile)) throw ptyError('PTY_PROFILE_UNSUPPORTED', 'Choose a supported terminal profile.')
  if ((profile === 'powershell' || profile === 'cmd' || profile === 'wsl') && platform !== 'win32') {
    throw ptyError('PTY_PROFILE_UNSUPPORTED', 'PowerShell, Command Prompt, and WSL sessions require the Windows desktop runtime.')
  }
  if (profile === 'bash' && platform === 'win32') {
    throw ptyError('PTY_PROFILE_UNSUPPORTED', 'Native Bash sessions are not available on Windows; use WSL or PowerShell.')
  }
}

function shellSpec(profile, {
  platform = process.platform,
  distro = '',
  env = process.env,
  existsSync = fs.existsSync,
} = {}) {
  requireProfile(profile, platform)
  if (platform === 'win32') {
    if (profile === 'powershell') return { executable: 'powershell.exe', args: ['-NoLogo', '-NoProfile'], display: 'powershell.exe -NoLogo -NoProfile' }
    if (profile === 'cmd') {
      const executable = env.ComSpec || env.COMSPEC || 'cmd.exe'
      return { executable, args: ['/d'], display: `${executable} /d` }
    }
    if (!/^[\w.-]{1,80}$/.test(String(distro || ''))) throw ptyError('PTY_DISTRO_INVALID', 'Choose an installed WSL distribution.')
    return { executable: 'wsl.exe', args: ['--distribution', distro], display: `wsl.exe --distribution ${distro}` }
  }
  const bash = existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh'
  return bash === '/bin/bash'
    ? { executable: '/bin/bash', args: ['--noprofile', '--norc', '-i'], display: '/bin/bash --noprofile --norc -i' }
    : { executable: '/bin/sh', args: ['-i'], display: '/bin/sh -i' }
}

async function realDirectory(target, label) {
  let resolved
  try {
    resolved = await fs.promises.realpath(target)
  } catch {
    throw ptyError('WORKSPACE_NOT_FOUND', `${label} does not exist or cannot be resolved.`)
  }
  let stat
  try {
    stat = await fs.promises.stat(resolved)
  } catch {
    throw ptyError('WORKSPACE_NOT_FOUND', `${label} does not exist or cannot be resolved.`)
  }
  if (!stat.isDirectory()) throw ptyError('WORKSPACE_NOT_DIRECTORY', `${label} is not a directory.`)
  return resolved
}

/**
 * Decide the canonical PTY working directory.
 *
 * - No workspace selected: the project root.
 * - Workspace selected: an active agent workspace registered for the project.
 *   Active workspaces may live outside the project (for example in userData),
 *   so an outside-project result is returned with `outsideProjectRoot: true`
 *   and the caller must gate it with a native approval dialog.
 * - A symlink that sits lexically inside the project but resolves outside is
 *   always rejected, even when its target happens to be an active workspace.
 */
async function resolvePtyCwd({
  projectRoot,
  workspaceRoot,
  activeWorkspaceRoots = [],
  label = 'Working directory',
} = {}) {
  if (typeof projectRoot !== 'string' || !projectRoot.trim()) throw ptyError('WORKSPACE_NOT_FOUND', 'A project root is required.')
  const realProject = await realDirectory(projectRoot, 'Project root')
  if (workspaceRoot === undefined || workspaceRoot === null || String(workspaceRoot).trim() === '') {
    return { cwd: realProject, projectRoot: realProject, workspace: false, outsideProjectRoot: false }
  }
  const raw = String(workspaceRoot).trim()
  if (raw.includes('\0') || raw.length > 4096 || !path.isAbsolute(raw)) {
    throw ptyError('WORKSPACE_INVALID', 'The workspace path must be an absolute path.')
  }
  const lexical = path.resolve(raw)
  const lexicalProject = path.resolve(projectRoot)
  const lexicallyInsideProject = isInside(lexicalProject, lexical) || isInside(realProject, lexical)
  if (lexicallyInsideProject) {
    const resolved = await realDirectory(raw, label)
    if (!isInside(realProject, resolved)) {
      throw ptyError('WORKSPACE_SYMLINK_ESCAPE', 'The workspace path is a symbolic link that resolves outside the project root.')
    }
    const workspace = resolved !== realProject
    return { cwd: resolved, projectRoot: realProject, workspace, outsideProjectRoot: false }
  }

  const resolved = await realDirectory(raw, label)
  const allowed = []
  for (const root of Array.isArray(activeWorkspaceRoots) ? activeWorkspaceRoots.slice(0, 100) : []) {
    if (typeof root !== 'string' || !root.trim()) continue
    try {
      const canonical = await fs.promises.realpath(root)
      if ((await fs.promises.stat(canonical)).isDirectory()) allowed.push(canonical)
    } catch {
      // A cleaned-up workspace is no longer active.
    }
  }
  if (!allowed.includes(resolved)) {
    throw ptyError('WORKSPACE_NOT_ACTIVE', 'The selected agent workspace is no longer active for this project.')
  }
  return {
    cwd: resolved,
    projectRoot: realProject,
    workspace: resolved !== realProject,
    outsideProjectRoot: !isInside(realProject, resolved),
  }
}

function normalizeExit(event = {}) {
  return {
    exitCode: Number.isInteger(event.exitCode) ? event.exitCode : null,
    signal: event.signal ?? null,
    error: event.error ? String(event.error?.message || event.error) : '',
  }
}

/**
 * Owns live node-pty processes. Database persistence and IPC delivery live in
 * the Electron main process, which consumes onOutput/onExit callbacks.
 */
class TerminalPtyService {
  constructor({
    pty = loadNodePty(),
    platform = process.platform,
    env = process.env,
    onOutput = () => {},
    onExit = () => {},
    maxSessions = MAX_SESSIONS,
    outputLimit = OUTPUT_LIMIT,
    existsSync = fs.existsSync,
  } = {}) {
    if (!pty || typeof pty.spawn !== 'function') throw new Error('node-pty is unavailable.')
    this.pty = pty
    this.platform = platform
    this.env = env
    this.onOutput = onOutput
    this.onExit = onExit
    this.maxSessions = maxSessions
    this.outputLimit = outputLimit
    this.existsSync = existsSync
    this.sessions = new Map()
  }

  get size() {
    return this.sessions.size
  }

  snapshot(session) {
    return {
      id: session.id,
      projectId: session.projectId,
      profile: session.profile,
      distro: session.distro,
      cwd: session.cwd,
      status: session.status,
      pid: session.pid,
      cols: session.cols,
      rows: session.rows,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
      exitCode: session.exitCode,
      signal: session.signal,
      error: session.error,
      output: session.output,
    }
  }

  open({ id, projectId = '', cwd, profile, distro = '', cols = 100, rows = 30 }) {
    if (typeof id !== 'string' || !id.trim()) throw ptyError('PTY_INVALID_SESSION', 'A terminal session id is required.')
    if (this.sessions.has(id)) throw ptyError('PTY_DUPLICATE_SESSION', 'A terminal session with this id already exists.')
    if (this.sessions.size >= this.maxSessions) throw ptyError('PTY_LIMIT', `Up to ${this.maxSessions} terminal sessions can be active at once. Stop one before opening another.`)
    let resolvedCwd
    try {
      resolvedCwd = fs.realpathSync.native ? fs.realpathSync.native(cwd) : fs.realpathSync(cwd)
    } catch {
      throw ptyError('PTY_CWD_NOT_FOUND', 'The terminal working directory does not exist or cannot be resolved.')
    }
    if (!fs.statSync(resolvedCwd).isDirectory()) throw ptyError('PTY_CWD_NOT_DIRECTORY', 'The terminal working directory is not a directory.')
    const spec = shellSpec(profile, { platform: this.platform, distro, env: this.env, existsSync: this.existsSync })
    const size = {
      cols: clampInt(cols, MIN_COLS, MAX_COLS, 100),
      rows: clampInt(rows, MIN_ROWS, MAX_ROWS, 30),
    }
    const term = this.pty.spawn(spec.executable, spec.args, {
      name: 'xterm-256color',
      cols: size.cols,
      rows: size.rows,
      cwd: resolvedCwd,
      env: { ...this.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    })
    const now = new Date().toISOString()
    const session = {
      id,
      projectId,
      profile,
      distro: String(distro || ''),
      cwd: resolvedCwd,
      status: 'running',
      pid: term.pid,
      cols: size.cols,
      rows: size.rows,
      createdAt: now,
      lastUsedAt: now,
      exitCode: null,
      signal: null,
      error: '',
      output: '',
      term,
      forcedStatus: null,
      finalized: false,
    }
    this.sessions.set(id, session)

    term.onData(data => {
      if (session.finalized) return
      const chunk = String(data ?? '')
      if (!chunk) return
      session.output = (session.output + chunk).slice(-this.outputLimit)
      session.lastUsedAt = new Date().toISOString()
      try { this.onOutput({ id: session.id, chunk }) } catch { /* listener errors must not stop PTY draining */ }
    })
    term.onExit(event => {
      if (session.finalized) return
      session.finalized = true
      const exit = normalizeExit(event)
      session.exitCode = exit.exitCode
      session.signal = exit.signal
      session.error = exit.error
      session.status = session.forcedStatus || (exit.error || (exit.exitCode !== null && exit.exitCode !== 0) ? 'failed' : 'exited')
      session.lastUsedAt = new Date().toISOString()
      this.sessions.delete(session.id)
      try {
        this.onExit({
          id: session.id,
          projectId: session.projectId,
          profile: session.profile,
          distro: session.distro,
          cwd: session.cwd,
          status: session.status,
          exitCode: session.exitCode,
          signal: session.signal,
          error: session.error,
          output: session.output,
          lastUsedAt: session.lastUsedAt,
        })
      } catch { /* the main process records its own persistence errors */ }
    })
    return this.snapshot(session)
  }

  get(id) {
    return this.sessions.get(String(id || '')) || null
  }

  list() {
    return [...this.sessions.values()].map(session => this.snapshot(session))
  }

  outputFor(id) {
    const session = this.sessions.get(String(id || ''))
    return session ? session.output : ''
  }

  write(id, data) {
    const session = this.sessions.get(String(id || ''))
    if (!session || session.status !== 'running') throw ptyError('PTY_NOT_RUNNING', 'This terminal session is no longer running.')
    if (typeof data !== 'string' || data.length === 0) throw ptyError('PTY_INVALID_INPUT', 'Terminal input must be a non-empty string.')
    if (data.length > MAX_WRITE_CHARS) throw ptyError('PTY_INPUT_TOO_LARGE', 'Terminal input chunk is too large.')
    session.term.write(data)
    session.lastUsedAt = new Date().toISOString()
    return true
  }

  resize(id, cols, rows) {
    const session = this.sessions.get(String(id || ''))
    if (!session || session.status !== 'running') throw ptyError('PTY_NOT_RUNNING', 'This terminal session is no longer running.')
    const next = {
      cols: clampInt(cols, MIN_COLS, MAX_COLS, session.cols),
      rows: clampInt(rows, MIN_ROWS, MAX_ROWS, session.rows),
    }
    session.term.resize(next.cols, next.rows)
    session.cols = next.cols
    session.rows = next.rows
    return { cols: next.cols, rows: next.rows }
  }

  close(id, { status = 'stopped' } = {}) {
    const session = this.sessions.get(String(id || ''))
    if (!session) return false
    session.forcedStatus = status
    try { session.term.kill() } catch { /* process may already be gone */ }
    return true
  }

  disposeAll({ status = 'interrupted' } = {}) {
    for (const session of this.sessions.values()) {
      session.forcedStatus = status
      try { session.term.kill() } catch { /* best effort during shutdown */ }
    }
  }
}

function createTerminalPtyService(options = {}) {
  return new TerminalPtyService(options)
}

module.exports = {
  MAX_SESSIONS,
  OUTPUT_LIMIT,
  MAX_WRITE_CHARS,
  PERSISTED_OUTPUT_LIMIT,
  TerminalPtyService,
  boundedPersistedOutput,
  clampInt,
  createTerminalPtyService,
  loadNodePty,
  normalizeExit,
  resolvePtyCwd,
  shellSpec,
}
