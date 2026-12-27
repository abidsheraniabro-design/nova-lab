const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { canonicalExecutable } = require('./path-safety.cjs')

const BRIDGE_PROTOCOL_VERSION = '1.0'
// Every catalog CLI is launched with this fixed argument. The bridge never
// accepts caller-supplied arguments for a detected binary.
const BRIDGE_FLAG = '--nova-lab-bridge'
const VERSION_ARGS = Object.freeze(['--version'])

const CLI_CATALOG = Object.freeze([
  Object.freeze({ id: 'claude', name: 'Claude Code', binary: 'claude', providerType: 'claude-cli', args: Object.freeze([BRIDGE_FLAG]) }),
  Object.freeze({ id: 'codex', name: 'OpenAI Codex CLI', binary: 'codex', providerType: 'codex-cli', args: Object.freeze([BRIDGE_FLAG]) }),
  Object.freeze({ id: 'opencode', name: 'OpenCode', binary: 'opencode', providerType: 'opencode-cli', args: Object.freeze([BRIDGE_FLAG]) }),
  Object.freeze({ id: 'agy', name: 'Antigravity CLI', binary: 'agy', providerType: 'agy-cli', args: Object.freeze([BRIDGE_FLAG]) }),
  Object.freeze({ id: 'dsh', name: 'DeepSeek Harness CLI', binary: 'dsh', providerType: 'dsh-cli', args: Object.freeze([BRIDGE_FLAG]) }),
])

const CLI_BY_ID = new Map(CLI_CATALOG.map(entry => [entry.id, entry]))
const CLI_BY_PROVIDER_TYPE = new Map(CLI_CATALOG.map(entry => [entry.providerType, entry]))

function cliById(id) {
  const entry = CLI_BY_ID.get(String(id || ''))
  if (!entry) throw new Error('Unknown agent CLI.')
  return entry
}

function providerTypeForCli(id) {
  return cliById(id).providerType
}

function cliForProviderType(providerType) {
  return CLI_BY_PROVIDER_TYPE.get(String(providerType || '')) || null
}

function isCliProviderType(providerType) {
  return CLI_BY_PROVIDER_TYPE.has(String(providerType || ''))
}

function cliIdForProviderType(providerType) {
  return cliForProviderType(providerType)?.id || null
}

function isWindows(platform) {
  return platform === 'win32'
}

function envPath(env, platform) {
  if (isWindows(platform)) {
    const key = Object.keys(env || {}).find(name => name.toLowerCase() === 'path')
    return key ? String(env[key] || '') : ''
  }
  return String(env?.PATH || env?.Path || '')
}

function pathEntries(env, platform) {
  return envPath(env, platform)
    .split(isWindows(platform) ? ';' : ':')
    .map(entry => entry.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
}

function findResolverPath(platform, hostEnv = process.env) {
  const resolver = isWindows(platform) ? 'where.exe' : 'which'
  const known = isWindows(platform)
    ? [
        path.join(hostEnv.SystemRoot || hostEnv.windir || 'C:\\Windows', 'System32', resolver),
        path.join(hostEnv.SystemRoot || hostEnv.windir || 'C:\\Windows', 'Sysnative', resolver),
      ]
    : ['/usr/bin/which', '/bin/which', '/system/bin/which', '/usr/local/bin/which']
  for (const candidate of known) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate
    } catch {
      // Try the next location.
    }
  }
  for (const directory of pathEntries(hostEnv, platform)) {
    const candidate = path.join(directory, resolver)
    try {
      if (fs.statSync(candidate).isFile()) return candidate
    } catch {
      // Try the next PATH entry.
    }
  }
  return resolver
}

function resolverEnv(env, platform) {
  const next = sanitizeCliEnv(env, { platform })
  delete next.NOVA_LAB_BRIDGE_MODE
  for (const key of Object.keys(next)) {
    if (key.toLowerCase() === 'path') delete next[key]
  }
  next[isWindows(platform) ? 'Path' : 'PATH'] = envPath(env, platform)
  return next
}

function normalizeExecResult(value) {
  if (Buffer.isBuffer(value)) return value.toString('utf8')
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    if (Buffer.isBuffer(value.stdout)) return value.stdout.toString('utf8')
    return String(value.stdout ?? '')
  }
  return String(value ?? '')
}

// Runs the fixed PATH lookup program (`where` on Windows, `which` on POSIX).
// It never executes a catalog CLI binary. A custom execFileImpl makes the
// lookup deterministic for tests and is injected by the caller, not renderer.
function runResolver(execFileImpl, resolver, binary, { env, platform, timeoutMs }) {
  const args = [binary]
  const options = {
    env: resolverEnv(env, platform),
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024,
    encoding: 'utf8',
    shell: false,
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (error, stdout = '', stderr = '') => {
      if (settled) return
      settled = true
      if (error) {
        reject(Object.assign(new Error('PATH lookup failed.'), { cause: error, stderr: String(stderr || '') }))
        return
      }
      resolve(String(stdout || ''))
    }
    try {
      const returned = execFileImpl(resolver, args, options, done)
      if (returned && typeof returned.then === 'function') {
        returned.then(value => {
          if (value && typeof value === 'object' && ('error' in value || 'stdout' in value)) {
            done(value.error || null, normalizeExecResult(value.stdout ?? value), value.stderr || '')
          } else {
            done(null, normalizeExecResult(value), '')
          }
        }, error => done(error || new Error('PATH lookup failed.')))
      }
    } catch (error) {
      done(error)
    }
  })
}

function cleanLookupOutput(raw) {
  return String(raw || '')
    .replaceAll('\0', '')
    .split(/\r?\n/)
    .map(line => line.trim().replace(/^"|"$/g, ''))
    .filter(line => line && !/^INFO:/i.test(line))
}

function chooseBinaryCandidate(candidates, platform) {
  if (!candidates.length) return null
  if (!isWindows(platform)) return candidates[0]
  const rank = extension => {
    switch (extension.toLowerCase()) {
      case '.exe': return 0
      case '.cmd': return 1
      case '.bat': return 2
      case '.com': return 3
      default: return 9
    }
  }
  return [...candidates].sort((left, right) => rank(path.extname(left)) - rank(path.extname(right)))[0]
}

function cachedVersion(versions, entry) {
  const stored = versions?.[entry.id]
  const candidate = typeof stored === 'string' ? stored : stored?.version
  const pathMatches = typeof stored !== 'object' || !stored?.binaryPath || stored.binaryPath === entry.binaryPath
  return candidate && pathMatches ? String(candidate) : null
}

function failedEntry(entry, base, source, error) {
  return { ...base, providerType: entry.providerType, source, available: false, error: String(error?.message || error) }
}

async function discoverOne(entry, {
  platform,
  env,
  execFileImpl,
  resolver,
  timeoutMs,
  overrides,
  versions,
  allowedOverrideRoots,
  installed,
}) {
  const base = { id: entry.id, name: entry.name, binaryPath: null, version: null }
  const override = typeof overrides?.[entry.id] === 'string' ? overrides[entry.id].trim() : ''

  if (override) {
    try {
      if (!path.isAbsolute(override)) throw new Error('CLI override must be an absolute path.')
      const binaryPath = canonicalExecutable(override, { platform, allowedRoots: allowedOverrideRoots || [] })
      const resolvedBase = { ...base, binaryPath }
      return {
        ...resolvedBase,
        providerType: entry.providerType,
        source: 'override',
        available: true,
        version: cachedVersion(versions, { id: entry.id, binaryPath }),
      }
    } catch (error) {
      return failedEntry(entry, base, 'override', `Override rejected: ${String(error?.message || error)}`)
    }
  }

  const managed = installed && typeof installed === 'object' ? installed[entry.id] : null
  if (managed && typeof managed === 'object' && typeof managed.binaryPath === 'string' && managed.binaryPath) {
    try {
      const binaryPath = canonicalExecutable(managed.binaryPath, {
        platform,
        allowedRoots: [path.dirname(managed.binaryPath), ...(allowedOverrideRoots || [])],
      })
      return {
        ...base,
        binaryPath,
        providerType: entry.providerType,
        source: 'installed',
        available: true,
        version: managed.version ? String(managed.version).slice(0, 160) : cachedVersion(versions, { id: entry.id, binaryPath }),
      }
    } catch (error) {
      // A stale install metadata row should not prevent PATH discovery.
      void error
    }
  }

  let lookup
  try {
    const raw = await runResolver(execFileImpl, resolver, entry.binary, { env, platform, timeoutMs })
    lookup = cleanLookupOutput(raw)
  } catch (error) {
    const detail = String(error?.stderr || '').trim().split(/\r?\n/).filter(Boolean).pop()
    const message = detail && !/^INFO:/i.test(detail) ? detail : 'Not found on PATH.'
    return failedEntry(entry, base, 'path', message)
  }

  const candidate = chooseBinaryCandidate(lookup, platform)
  if (!candidate) return failedEntry(entry, base, 'path', 'Not found on PATH.')
  try {
    const binaryPath = canonicalExecutable(candidate, {
      platform,
      allowedRoots: [path.dirname(candidate), ...pathEntries(env, platform)],
    })
    return {
      ...base,
      binaryPath,
      providerType: entry.providerType,
      source: 'path',
      available: true,
      version: cachedVersion(versions, { id: entry.id, binaryPath }),
    }
  } catch (error) {
    return failedEntry(entry, base, 'path', `Detected path rejected: ${String(error?.message || error)}`)
  }
}

/**
 * Detect supported agent CLIs without launching them.
 *
 * Discovery only runs the platform PATH resolver (`where` or `which`) with a
 * fixed argument. It never probes `--version` and never starts an agent CLI.
 * Version metadata is read only from a caller-supplied cache keyed by the
 * canonical binary path.
 */
async function discoverAgentClis({
  platform = process.platform,
  env = process.env,
  overrides = {},
  versions = {},
  installed = {},
  ids = CLI_CATALOG.map(entry => entry.id),
  execFileImpl = execFile,
  resolver,
  timeoutMs = 5000,
  allowedOverrideRoots = [],
} = {}) {
  const lookup = resolver || findResolverPath(platform, process.env)
  const selected = (Array.isArray(ids) ? ids : [ids]).map(cliById)
  const results = []
  for (const entry of selected) {
    results.push(await discoverOne(entry, {
      platform,
      env,
      execFileImpl,
      resolver: lookup,
      timeoutMs,
      overrides,
      versions,
      installed,
      allowedOverrideRoots,
    }))
  }
  return results
}

function batchArgument(value) {
  const text = String(value)
  if (/[\0\r\n"]/.test(text)) throw new Error('The path or argument cannot be passed to a Windows command shim.')
  if (text.includes('%')) throw new Error('Windows command shim paths cannot contain "%".')
  return /[\s&|<>^()!,;=]/.test(text) ? `"${text}"` : text
}

/**
 * Build the exact spawn/execFile command and args. For .cmd/.bat shims on
 * Windows this wraps the fixed invocation in cmd.exe without enabling a shell
 * for ordinary executables or for any CLI argument. All values are fixed by
 * the catalog or by the user's canonicalized binary override.
 */
function cliLaunchSpec(binaryPath, args = [], {
  platform = process.platform,
  comSpec = process.env.ComSpec || 'cmd.exe',
} = {}) {
  if (typeof binaryPath !== 'string' || !binaryPath || binaryPath.includes('\0')) throw new Error('A valid CLI path is required.')
  const fixedArgs = Array.isArray(args) ? args.map(String) : []
  if (fixedArgs.length > 32 || fixedArgs.some(arg => arg.length > 4096)) throw new Error('Too many CLI arguments.')
  if (isWindows(platform) && /\.(?:bat|cmd)$/i.test(binaryPath)) {
    const invocation = [batchArgument(binaryPath), ...fixedArgs.map(batchArgument)].join(' ')
    return { command: comSpec, args: ['/d', '/s', '/v:off', '/c', `call ${invocation}`] }
  }
  return { command: binaryPath, args: fixedArgs }
}

// Only non-secret process plumbing is inherited. Provider API keys, tokens,
// passwords, and NOVA LAB credential variables are deliberately excluded;
// CLIs use their own saved sign-in state under the user's home directory.
const ENV_ALLOWLIST = Object.freeze([
  'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'WINDIR', 'ComSpec', 'COMSPEC',
  'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'OS', 'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'COLORTERM', 'NO_COLOR',
  'FORCE_COLOR', 'SHELL', 'USER', 'LOGNAME', 'PWD', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
  'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR', 'NOVA_LAB_BRIDGE_MODE',
])

function sanitizeCliEnv(env = process.env, { platform = process.platform } = {}) {
  const result = {}
  const wanted = new Set(ENV_ALLOWLIST.map(key => (isWindows(platform) ? key.toLowerCase() : key)))
  for (const [key, value] of Object.entries(env || {})) {
    if (value === undefined) continue
    const normalized = isWindows(platform) ? key.toLowerCase() : key
    if (wanted.has(normalized)) result[key] = String(value)
  }
  result.NOVA_LAB_BRIDGE_MODE = '1'
  return result
}

/**
 * Explicit, approval-gated version probe. This is the only function in the
 * discovery module that starts a catalog CLI, and it runs only `--version`.
 */
async function probeCliVersion(binaryPathOrEntry, {
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
  timeoutMs = 5000,
  allowedRoots = [],
  comSpec = process.env.ComSpec || 'cmd.exe',
} = {}) {
  const raw = typeof binaryPathOrEntry === 'string' ? binaryPathOrEntry : binaryPathOrEntry?.binaryPath
  const binaryPath = canonicalExecutable(raw, { platform, allowedRoots })
  const spec = cliLaunchSpec(binaryPath, VERSION_ARGS, { platform, comSpec })
  const output = await new Promise((resolve, reject) => {
    execFileImpl(spec.command, spec.args, {
      env: sanitizeCliEnv(env, { platform }),
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 32 * 1024,
      encoding: 'utf8',
      shell: false,
    }, (error, stdout = '', stderr = '') => {
      if (error) {
        const detail = String(stderr || stdout || '').trim().split(/\r?\n/).filter(Boolean).pop()
        reject(Object.assign(new Error(detail || `Version check failed: ${error.message}`), { cause: error }))
        return
      }
      resolve(String(stdout || '').trim() || String(stderr || '').trim())
    })
  })
  const version = output.split(/\r?\n/).map(line => line.trim()).find(Boolean)
  if (!version) throw new Error('The CLI did not report a version.')
  return version.slice(0, 160)
}

module.exports = {
  BRIDGE_FLAG,
  BRIDGE_PROTOCOL_VERSION,
  CLI_CATALOG,
  VERSION_ARGS,
  batchArgument,
  chooseBinaryCandidate,
  cliById,
  cliForProviderType,
  cliIdForProviderType,
  cliLaunchSpec,
  discoverAgentClis,
  findResolverPath,
  isCliProviderType,
  pathEntries,
  probeCliVersion,
  providerTypeForCli,
  sanitizeCliEnv,
}
