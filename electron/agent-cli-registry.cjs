const path = require('node:path')

const DEFAULT_AUTH_PATTERNS = Object.freeze({
  signedIn: /(logged in|signed in|authenticated|active account|credentials?\s+(?:stored|saved|found)|account:\s*\S+|^ok$)/i,
  signedOut: /(not logged in|not signed in|not authenticated|no credentials|signed out|logged out|no accounts?|0 accounts?|not connected)/i,
})

function platformKey(platform, arch) {
  const family = platform === 'win32' ? 'win32' : platform === 'darwin' ? 'darwin' : platform === 'linux' ? 'linux' : null
  if (!family) throw new Error(`Unsupported platform: ${platform}`)
  const normalizedArch = arch === 'arm64' || arch === 'aarch64' ? 'arm64' : 'x64'
  return `${family}-${normalizedArch}`
}

const CLI_RUNTIME = Object.freeze({
  claude: Object.freeze({
    id: 'claude',
    binary: 'claude',
    install: Object.freeze({
      // Official native installer resolves the latest version and then downloads
      // the per-platform binary below downloads.claude.ai.
      latestVersionUrl: 'https://downloads.claude.ai/claude-code-releases/latest',
      manifestUrl: 'https://downloads.claude.ai/claude-code-releases/{version}/manifest.json',
      platforms: Object.freeze({
        'win32-x64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/win32-x64/claude.exe', archive: 'binary', binaryName: 'claude.exe', manifestPlatform: 'win32-x64' }),
        'win32-arm64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/win32-arm64/claude.exe', archive: 'binary', binaryName: 'claude.exe', manifestPlatform: 'win32-arm64' }),
        'darwin-x64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/darwin-x64/claude', archive: 'binary', binaryName: 'claude', manifestPlatform: 'darwin-x64' }),
        'darwin-arm64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/darwin-arm64/claude', archive: 'binary', binaryName: 'claude', manifestPlatform: 'darwin-arm64' }),
        'linux-x64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/linux-x64/claude', archive: 'binary', binaryName: 'claude', manifestPlatform: 'linux-x64' }),
        'linux-arm64': Object.freeze({ url: 'https://downloads.claude.ai/claude-code-releases/{version}/linux-arm64/claude', archive: 'binary', binaryName: 'claude', manifestPlatform: 'linux-arm64' }),
      }),
    }),
    auth: Object.freeze({ mode: 'command', loginArgs: Object.freeze(['auth', 'login']), statusArgs: Object.freeze(['auth', 'status']) }),
    autoApproveArgs: Object.freeze(['--dangerously-skip-permissions']),
    oneShot: Object.freeze({ prefixArgs: Object.freeze(['-p']), suffixArgs: Object.freeze(['--output-format', 'text']), modelArgs: Object.freeze(['--model']) }),
  }),
  codex: Object.freeze({
    id: 'codex',
    binary: 'codex',
    install: Object.freeze({
      platforms: Object.freeze({
        'win32-x64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-x86_64-pc-windows-msvc.exe', archive: 'binary', binaryName: 'codex.exe' }),
        'win32-arm64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-aarch64-pc-windows-msvc.exe', archive: 'binary', binaryName: 'codex.exe' }),
        'darwin-x64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-x86_64-apple-darwin.tar.gz', archive: 'tar.gz', binaryName: 'codex' }),
        'darwin-arm64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-aarch64-apple-darwin.tar.gz', archive: 'tar.gz', binaryName: 'codex' }),
        'linux-x64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-x86_64-unknown-linux-musl.tar.gz', archive: 'tar.gz', binaryName: 'codex' }),
        'linux-arm64': Object.freeze({ url: 'https://github.com/openai/codex/releases/latest/download/codex-aarch64-unknown-linux-musl.tar.gz', archive: 'tar.gz', binaryName: 'codex' }),
      }),
    }),
    auth: Object.freeze({ mode: 'command', loginArgs: Object.freeze(['login']), statusArgs: Object.freeze(['login', 'status']) }),
    autoApproveArgs: Object.freeze(['--full-auto']),
    oneShot: Object.freeze({ prefixArgs: Object.freeze(['exec']), suffixArgs: Object.freeze([]), modelArgs: Object.freeze(['--model']) }),
  }),
  opencode: Object.freeze({
    id: 'opencode',
    binary: 'opencode',
    install: Object.freeze({
      platforms: Object.freeze({
        'win32-x64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-windows-x64.zip', archive: 'zip', binaryName: 'opencode.exe' }),
        'win32-arm64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-windows-arm64.zip', archive: 'zip', binaryName: 'opencode.exe' }),
        'darwin-x64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-darwin-x64.zip', archive: 'zip', binaryName: 'opencode' }),
        'darwin-arm64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-darwin-arm64.zip', archive: 'zip', binaryName: 'opencode' }),
        'linux-x64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-linux-x64.tar.gz', archive: 'tar.gz', binaryName: 'opencode' }),
        'linux-arm64': Object.freeze({ url: 'https://github.com/anomalyco/opencode/releases/latest/download/opencode-linux-arm64.tar.gz', archive: 'tar.gz', binaryName: 'opencode' }),
      }),
    }),
    auth: Object.freeze({ mode: 'command', loginArgs: Object.freeze(['auth', 'login']), statusArgs: Object.freeze(['auth', 'list']) }),
    autoApproveArgs: Object.freeze(['--dangerously-skip-permissions']),
    oneShot: Object.freeze({ prefixArgs: Object.freeze(['run']), suffixArgs: Object.freeze([]), modelArgs: Object.freeze(['--model']) }),
  }),
  agy: Object.freeze({
    id: 'agy',
    binary: 'agy',
    install: Object.freeze({ manualOnly: true, platforms: Object.freeze({}) }),
    auth: Object.freeze({ mode: 'command', loginArgs: Object.freeze(['auth', 'login']), statusArgs: Object.freeze(['auth', 'status']) }),
    autoApproveArgs: Object.freeze(['--dangerously-skip-permissions']),
    oneShot: Object.freeze({ prefixArgs: Object.freeze(['run']), suffixArgs: Object.freeze([]), modelArgs: Object.freeze(['--model']) }),
  }),
  dsh: Object.freeze({
    id: 'dsh',
    binary: 'dsh',
    install: Object.freeze({ manualOnly: true, platforms: Object.freeze({}) }),
    auth: Object.freeze({ mode: 'token', tokenConfigPath: path.join('.config', 'dsh', 'nova-lab-token.json') }),
    autoApproveArgs: Object.freeze(['--dangerously-skip-permissions']),
    oneShot: Object.freeze({ prefixArgs: Object.freeze(['run']), suffixArgs: Object.freeze([]), modelArgs: Object.freeze(['--model']) }),
  }),
})

function runtimeFor(cliId) {
  const runtime = CLI_RUNTIME[String(cliId || '')]
  if (!runtime) throw new Error('Unknown agent CLI.')
  return runtime
}

function authSpecFor(cliId) {
  const runtime = runtimeFor(cliId)
  return { ...runtime.auth, signedInPattern: runtime.auth.signedInPattern || DEFAULT_AUTH_PATTERNS.signedIn, signedOutPattern: runtime.auth.signedOutPattern || DEFAULT_AUTH_PATTERNS.signedOut }
}

function autoApproveArgsFor(cliId) {
  return [...(runtimeFor(cliId).autoApproveArgs || [])]
}

function oneShotArgsFor(cliId, prompt, { autoApprove = false, model = '' } = {}) {
  const runtime = runtimeFor(cliId)
  const oneShot = runtime.oneShot || { prefixArgs: ['run'], suffixArgs: [], modelArgs: ['--model'] }
  const modelArgs = model ? [...(oneShot.modelArgs || []), String(model)] : []
  return [
    ...(oneShot.prefixArgs || []),
    ...modelArgs,
    ...(autoApprove ? autoApproveArgsFor(cliId) : []),
    ...(oneShot.suffixArgs || []),
    String(prompt),
  ]
}

function isInstallSupported(cliId, platform = process.platform) {
  const runtime = runtimeFor(cliId)
  if (runtime.install.manualOnly) return false
  return Object.values(runtime.install.platforms).some(entry => Boolean(entry?.url))
}

function installSpecFor(cliId, { platform = process.platform, arch = process.arch, version = '', checksum = null } = {}) {
  const runtime = runtimeFor(cliId)
  if (runtime.install.manualOnly) throw new Error(`${cliId} has no verified direct download in NOVA LAB. Install it manually or set a custom path override.`)
  const key = platformKey(platform, arch)
  const entry = runtime.install.platforms[key]
  if (!entry) throw new Error(`No download is registered for ${cliId} on ${platform}/${arch}.`)
  const needsVersion = entry.url.includes('{version}')
  if (needsVersion && !version) throw new Error(`A release version is required to download ${cliId}.`)
  const url = entry.url.replaceAll('{version}', encodeURIComponent(version))
  const binaryName = entry.binaryName || (platform === 'win32' ? `${runtime.binary}.exe` : runtime.binary)
  return {
    cliId,
    platform,
    arch,
    version: version || null,
    url,
    archive: entry.archive,
    binaryName,
    checksum: checksum || null,
    manifestPlatform: entry.manifestPlatform || null,
    verifyArgs: ['--version'],
  }
}

async function resolveInstallSpec(cliId, { platform = process.platform, arch = process.arch, version = '', fetchImpl = fetch, signal } = {}) {
  const runtime = runtimeFor(cliId)
  if (runtime.install.manualOnly) throw new Error(`${cliId} has no verified direct download in NOVA LAB. Install it manually or set a custom path override.`)
  const key = platformKey(platform, arch)
  const entry = runtime.install.platforms[key]
  if (!entry) throw new Error(`No download is registered for ${cliId} on ${platform}/${arch}.`)
  let resolvedVersion = String(version || '').trim()
  if (!resolvedVersion && runtime.install.latestVersionUrl) {
    const response = await fetchImpl(runtime.install.latestVersionUrl, { signal, redirect: 'follow' })
    if (!response.ok) throw new Error(`Could not resolve the latest ${cliId} version (HTTP ${response.status}).`)
    resolvedVersion = String(await response.text()).trim().split(/\s+/)[0] || ''
    if (!/^\d+\.\d+\.\d+/.test(resolvedVersion)) throw new Error(`The ${cliId} download service returned an unexpected version.`)
  }
  let checksum = null
  if (runtime.install.manifestUrl && resolvedVersion) {
    try {
      const manifestResponse = await fetchImpl(runtime.install.manifestUrl.replaceAll('{version}', encodeURIComponent(resolvedVersion)), { signal, redirect: 'follow' })
      if (manifestResponse.ok) {
        const manifest = await manifestResponse.json()
        const platformValue = manifest?.platforms?.[entry.manifestPlatform || key]
        const candidate = typeof platformValue === 'string' ? platformValue : platformValue?.checksum
        if (typeof candidate === 'string' && /^[a-f0-9]{64}$/i.test(candidate)) checksum = candidate.toLowerCase()
      }
    } catch {
      // Checksum metadata is optional; the binary is still verified by --version.
    }
  }
  return installSpecFor(cliId, { platform, arch, version: resolvedVersion, checksum })
}

module.exports = {
  CLI_RUNTIME,
  DEFAULT_AUTH_PATTERNS,
  authSpecFor,
  autoApproveArgsFor,
  installSpecFor,
  isInstallSupported,
  oneShotArgsFor,
  platformKey,
  resolveInstallSpec,
  runtimeFor,
}
