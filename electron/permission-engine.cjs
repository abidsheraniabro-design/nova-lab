const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const PERMISSION_MODES = Object.freeze(['ask', 'allow_all'])

function normalizeMode(value, fallback = 'ask') {
  return value === 'allow_all' || value === 'ask' ? value : fallback
}

function pathApi(platform) {
  return platform === 'win32' ? path.win32 : path.posix
}

function expandProtectedPath(entry, { env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  const p = pathApi(platform)
  let value = String(entry || '').trim()
  if (!value) return ''
  const homeDir = env.USERPROFILE || env.HOME || home || ''
  const replacements = [
    ['~', homeDir],
    ['$HOME', homeDir],
    ['%USERPROFILE%', homeDir],
    ['$APPDATA', env.APPDATA || p.join(homeDir, 'AppData', 'Roaming')],
    ['%APPDATA%', env.APPDATA || p.join(homeDir, 'AppData', 'Roaming')],
    ['$LOCALAPPDATA', env.LOCALAPPDATA || p.join(homeDir, 'AppData', 'Local')],
    ['%LOCALAPPDATA%', env.LOCALAPPDATA || p.join(homeDir, 'AppData', 'Local')],
    ['$WINDIR', env.WINDIR || env.SystemRoot || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['%WINDIR%', env.WINDIR || env.SystemRoot || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['$SystemRoot', env.SystemRoot || env.WINDIR || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['%SystemRoot%', env.SystemRoot || env.WINDIR || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
  ]
  for (const [token, replacement] of replacements) {
    if (value === token || value.startsWith(`${token}${p.sep}`) || value.startsWith(`${token}/`) || value.startsWith(`${token}\\`)) {
      value = replacement + value.slice(token.length)
      break
    }
  }
  if (!value) return ''
  return p.resolve(value)
}

function defaultProtectedPaths({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  const p = pathApi(platform)
  const homeDir = env.USERPROFILE || env.HOME || home
  const list = [
    p.join(homeDir, '.ssh'),
    p.join(homeDir, '.aws'),
    p.join(homeDir, '.gnupg'),
    p.join(homeDir, '.kube'),
    p.join(homeDir, '.docker'),
    p.join(homeDir, '.npmrc'),
    p.join(homeDir, '.git-credentials'),
  ]
  if (platform === 'win32') {
    const systemRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows'
    const appData = env.APPDATA || p.join(homeDir, 'AppData', 'Roaming')
    const localAppData = env.LOCALAPPDATA || p.join(homeDir, 'AppData', 'Local')
    list.push(
      systemRoot,
      env.ProgramFiles || 'C:\\Program Files',
      env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
      env.ProgramData || 'C:\\ProgramData',
      p.join(appData, 'Microsoft', 'Credentials'),
      p.join(appData, 'Microsoft', 'Crypto'),
      p.join(localAppData, 'Microsoft', 'Credentials'),
    )
  } else {
    list.push('/etc', '/usr', '/bin', '/sbin', '/System', '/Library')
  }
  return [...new Set(list.filter(Boolean).map(entry => p.resolve(entry)))]
}

function pathKey(value, platform) {
  const p = pathApi(platform)
  const resolved = p.resolve(value)
  return platform === 'win32' ? resolved.toLowerCase() : resolved
}

function isSameOrInside(parent, child, platform = process.platform) {
  const p = pathApi(platform)
  const parentKey = pathKey(parent, platform)
  const childKey = pathKey(child, platform)
  if (childKey === parentKey) return true
  const relative = p.relative(parentKey, childKey)
  return Boolean(relative) && !relative.startsWith('..') && !p.isAbsolute(relative)
}

function normalizeCommandForScan(command, { env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  let text = String(command || '')
  const homeDir = env.USERPROFILE || env.HOME || home || ''
  const replacements = [
    ['~', homeDir],
    ['$HOME', homeDir],
    ['${HOME}', homeDir],
    ['%USERPROFILE%', homeDir],
    ['$APPDATA', env.APPDATA || path.join(homeDir, 'AppData', 'Roaming')],
    ['%APPDATA%', env.APPDATA || path.join(homeDir, 'AppData', 'Roaming')],
    ['$LOCALAPPDATA', env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local')],
    ['%LOCALAPPDATA%', env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local')],
    ['$SystemRoot', env.SystemRoot || env.WINDIR || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['%SystemRoot%', env.SystemRoot || env.WINDIR || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['$WINDIR', env.WINDIR || env.SystemRoot || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
    ['%WINDIR%', env.WINDIR || env.SystemRoot || (platform === 'win32' ? 'C:\\Windows' : '/etc')],
  ]
  for (const [token, replacement] of replacements) text = text.split(token).join(replacement)
  return platform === 'win32' ? text.replaceAll('/', '\\').toLowerCase() : text
}

class PermissionEngine {
  constructor({
    env = process.env,
    platform = process.platform,
    home = os.homedir(),
    protectedPaths = [],
    extraProtectedPaths = [],
  } = {}) {
    this.env = env
    this.platform = platform
    this.home = home
    this.path = pathApi(platform)
    const defaults = protectedPaths.length ? protectedPaths : defaultProtectedPaths({ env, platform, home })
    this.defaultProtectedPaths = defaults.map(entry => this.path.resolve(entry))
    this.setCustomProtectedPaths(extraProtectedPaths)
  }

  setCustomProtectedPaths(paths = []) {
    const list = Array.isArray(paths) ? paths : []
    this.customProtectedPaths = [...new Set(list.map(entry => String(entry || '').trim()).filter(Boolean).map(entry => this.path.resolve(entry)))]
  }

  protectedPaths() {
    return [...new Set([...this.defaultProtectedPaths, ...this.customProtectedPaths])]
  }

  checkPath(target, { workspaceRoot = null } = {}) {
    if (typeof target !== 'string' || !target.trim() || target.includes('\0')) {
      return { allowed: false, reason: 'A valid path is required.' }
    }
    const resolved = this.path.resolve(target)
    for (const protectedPath of this.protectedPaths()) {
      // If a custom protected path is the workspace itself, do not block the
      // entire workspace; only block paths inside the protected directory would
      // make the workspace unusable, which is safer to refuse explicitly.
      if (isSameOrInside(protectedPath, resolved, this.platform)) {
        return { allowed: false, protectedPath, reason: `Path is inside protected location: ${protectedPath}` }
      }
    }
    if (workspaceRoot) {
      const root = this.path.resolve(workspaceRoot)
      if (!isSameOrInside(root, resolved, this.platform)) {
        return { allowed: false, reason: 'Path must stay inside the project workspace.' }
      }
    }
    return { allowed: true, resolved }
  }

  checkCommand(command) {
    const text = String(command || '').trim()
    if (!text) return { allowed: false, reason: 'A command is required.' }
    if (text.length > 5000) return { allowed: false, reason: 'Command is longer than 5,000 characters.' }
    const normalized = normalizeCommandForScan(text, { env: this.env, platform: this.platform, home: this.home })
    for (const protectedPath of this.protectedPaths()) {
      const candidate = this.platform === 'win32' ? this.path.resolve(protectedPath).toLowerCase() : this.path.resolve(protectedPath)
      if (candidate.length < 4) continue
      // Treat both separators identically and require a boundary so that
      // C:\Windows does not match unrelated names like C:\WindowsApps unless
      // they really are inside the protected directory.
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const pattern = this.platform === 'win32'
        ? new RegExp(`${escaped}(?=$|[\\\\\\s"'&|;,)])`, 'i')
        : new RegExp(`${escaped}(?=$|[\\/\\s"'&|;,)]|\\.\\.)`)
      if (pattern.test(normalized)) {
        return { allowed: false, protectedPath, reason: `Command references protected location: ${protectedPath}` }
      }
    }
    return { allowed: true }
  }

  checkAction({ kind, target, command, workspaceRoot = null }) {
    if (kind === 'run_command' || kind === 'command') return this.checkCommand(command ?? target)
    if (kind === 'screenshot') return { allowed: true }
    if (kind === 'git_snapshot' || kind === 'read_file' || kind === 'list_files') {
      if (target && workspaceRoot) return this.checkPath(this.path.resolve(workspaceRoot, target), { workspaceRoot })
      return { allowed: true }
    }
    if (kind === 'write_file' || kind === 'delete_path' || kind === 'make_directory') {
      if (!target) return { allowed: false, reason: 'A target path is required.' }
      const resolved = this.path.resolve(workspaceRoot || process.cwd(), target)
      return this.checkPath(resolved, { workspaceRoot })
    }
    return { allowed: true }
  }
}

class ApprovalManager {
  constructor({ onRequest = () => {}, onResolved = () => {}, defaultTimeoutMs = 10 * 60 * 1000 } = {}) {
    this.onRequest = onRequest
    this.onResolved = onResolved
    this.defaultTimeoutMs = defaultTimeoutMs
    this.pending = new Map()
  }

  request(info, { signal, timeoutMs = this.defaultTimeoutMs } = {}) {
    const id = info.id || crypto.randomUUID()
    if (this.pending.has(id)) throw new Error('An approval with this id is already pending.')
    const record = {
      id,
      projectId: info.projectId || null,
      conversationId: info.conversationId || null,
      taskId: info.taskId || null,
      kind: String(info.kind || 'action'),
      title: String(info.title || 'Allow this action?'),
      detail: String(info.detail || '').slice(0, 4000),
      target: String(info.target || '').slice(0, 2000),
      preview: String(info.preview || '').slice(0, 6000),
      createdAt: new Date().toISOString(),
    }
    return new Promise((resolve, reject) => {
      const settle = (fn, value) => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        clearTimeout(record.timer)
        if (record.abortListener) signal?.removeEventListener('abort', record.abortListener)
        fn(value)
      }
      record.resolve = decision => {
        const normalized = ['allow', 'deny', 'allow_all'].includes(decision) ? decision : 'deny'
        settle(resolve, normalized)
        try { this.onResolved({ ...record, decision: normalized, status: normalized === 'deny' ? 'denied' : 'approved' }) } catch { /* best effort */ }
      }
      record.cancel = reason => {
        const error = new Error(reason || 'Approval was cancelled.')
        error.code = 'APPROVAL_CANCELLED'
        settle(reject, error)
        try { this.onResolved({ ...record, decision: 'cancelled', status: 'cancelled' }) } catch { /* best effort */ }
      }
      record.timer = setTimeout(() => record.resolve('deny'), Math.max(1000, timeoutMs))
      record.timer.unref?.()
      if (signal) {
        record.abortListener = () => record.cancel('Task cancelled by user.')
        if (signal.aborted) record.cancel('Task cancelled by user.')
        else signal.addEventListener('abort', record.abortListener, { once: true })
      }
      this.pending.set(id, record)
      try { this.onRequest({ ...record, timer: undefined, resolve: undefined, cancel: undefined, abortListener: undefined }) } catch { /* best effort */ }
    })
  }

  resolve(id, decision) {
    const record = this.pending.get(String(id))
    if (!record) return false
    record.resolve(decision)
    return true
  }

  cancel(id, reason) {
    const record = this.pending.get(String(id))
    if (!record) return false
    record.cancel(reason)
    return true
  }

  cancelMatching(predicate, reason) {
    let count = 0
    for (const record of [...this.pending.values()]) {
      if (predicate(record)) {
        record.cancel(reason)
        count += 1
      }
    }
    return count
  }

  pendingFor(conversationId) {
    return [...this.pending.values()]
      .filter(record => !conversationId || record.conversationId === conversationId)
      .map(({ timer, resolve, cancel, abortListener, ...rest }) => rest)
  }

  dismissAll(reason = 'Task cancelled by user.') {
    let count = 0
    for (const record of [...this.pending.values()]) {
      record.cancel(reason)
      count += 1
    }
    return count
  }
}

module.exports = {
  ApprovalManager,
  PERMISSION_MODES,
  PermissionEngine,
  defaultProtectedPaths,
  expandProtectedPath,
  isSameOrInside,
  normalizeCommandForScan,
  normalizeMode,
}
