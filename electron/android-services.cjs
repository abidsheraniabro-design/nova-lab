const path = require('node:path')
const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')

const LIMITS = Object.freeze({
  maxKeystoreBytes: 5 * 1024 * 1024,
  maxVerifyOutputBytes: 64 * 1024,
  maxSigningOutputBytes: 200 * 1024,
  maxDirectoryEntries: 200,
  maxAliasLength: 120,
  maxPasswordLength: 512,
  maxPathLength: 1024,
})

const KEYSTORE_EXTENSIONS = Object.freeze(['.jks', '.keystore', '.p12', '.pfx', '.bks'])
const ALIAS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/
const PASSWORD_ENV = Object.freeze({ store: 'NOVA_LAB_KS_PASS', key: 'NOVA_LAB_KEY_PASS' })

function naturalCompare(left, right) {
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
}

function sortVersionsDesc(values) {
  return [...new Set(values)].sort((left, right) => naturalCompare(right, left))
}

function toolFileNames(base, platform) {
  return platform === 'win32'
    ? [`${base}.bat`, `${base}.cmd`, `${base}.exe`, base]
    : [base]
}

function findOnPath(names, { env = process.env } = {}) {
  const entries = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  for (const entry of entries) {
    for (const name of names) {
      const candidate = path.join(entry, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

function findInSdkBin(sdkRoot, relativeDir, base, platform) {
  const directory = path.join(sdkRoot, relativeDir)
  for (const name of toolFileNames(base, platform)) {
    const candidate = path.join(directory, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

async function listSubdirectory(root, relativeDir, filter) {
  try {
    const entries = await fs.readdir(path.join(root, relativeDir), { withFileTypes: true })
    return entries
      .filter(entry => entry.isDirectory() && filter(entry.name))
      .map(entry => entry.name)
      .slice(0, LIMITS.maxDirectoryEntries)
  } catch {
    return []
  }
}

async function inferSdkRootFromPath(env, platform) {
  const entries = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  const adbNames = platform === 'win32' ? ['adb.exe'] : ['adb']
  for (const entry of entries) {
    if (path.basename(entry).toLowerCase() !== 'platform-tools') continue
    if (!adbNames.some(name => existsSync(path.join(entry, name)))) continue
    const parent = path.dirname(entry)
    if (existsSync(path.join(parent, 'platforms')) || existsSync(path.join(parent, 'build-tools'))) return parent
  }
  return null
}

async function inspectAndroidSdk({ env = process.env, platform = process.platform } = {}) {
  let sdkRoot = null
  let sdkSource = null
  const envRoot = String(env.ANDROID_SDK_ROOT || env.ANDROID_HOME || '').trim()
  if (envRoot) {
    sdkRoot = path.resolve(envRoot)
    sdkSource = env.ANDROID_SDK_ROOT ? 'ANDROID_SDK_ROOT' : 'ANDROID_HOME'
  } else {
    sdkRoot = await inferSdkRootFromPath(env, platform)
    if (sdkRoot) sdkSource = 'adb-path'
  }

  const platformDirNames = sdkRoot ? await listSubdirectory(sdkRoot, 'platforms', name => /^android-[A-Za-z0-9._-]+$/.test(name)) : []
  const buildToolNames = sdkRoot ? await listSubdirectory(sdkRoot, 'build-tools', name => /^\d+(?:\.\d+)+[A-Za-z0-9.-]*$/.test(name)) : []
  const platforms = sortVersionsDesc(platformDirNames)
  const buildTools = sortVersionsDesc(buildToolNames)

  const adbInSdk = sdkRoot && sdkSource !== 'adb-path'
    ? findInSdkBin(sdkRoot, 'platform-tools', 'adb', platform)
    : sdkSource === 'adb-path' && sdkRoot
      ? findInSdkBin(sdkRoot, 'platform-tools', 'adb', platform)
      : null
  const adbPath = adbInSdk || findOnPath(platform === 'win32' ? ['adb.exe'] : ['adb'], { env, platform })

  let apksigner = { path: null, source: null, buildToolsVersion: null }
  if (sdkRoot) {
    const apksignerNames = platform === 'win32' ? ['apksigner.bat'] : ['apksigner']
    for (const version of buildTools) {
      const candidate = apksignerNames.map(name => path.join(sdkRoot, 'build-tools', version, name)).find(item => existsSync(item))
      if (candidate) {
        apksigner = { path: candidate, source: 'sdk', buildToolsVersion: version }
        break
      }
    }
  }
  if (!apksigner.path) {
    const fromPath = findOnPath(platform === 'win32' ? ['apksigner.bat', 'apksigner.cmd'] : ['apksigner'], { env, platform })
    if (fromPath) apksigner = { path: fromPath, source: 'path', buildToolsVersion: null }
  }

  const javaHome = String(env.JAVA_HOME || '').trim() || null
  let keytoolPath = null
  let keytoolSource = null
  if (javaHome) {
    const fromJavaHome = platform === 'win32'
      ? [path.join(javaHome, 'bin', 'keytool.exe'), path.join(javaHome, 'bin', 'keytool')].find(item => existsSync(item))
      : path.join(javaHome, 'bin', 'keytool')
    if (fromJavaHome && existsSync(fromJavaHome)) {
      keytoolPath = fromJavaHome
      keytoolSource = 'JAVA_HOME'
    }
  }
  if (!keytoolPath) {
    const fromPath = findOnPath(platform === 'win32' ? ['keytool.exe'] : ['keytool'], { env, platform })
    if (fromPath) {
      keytoolPath = fromPath
      keytoolSource = 'path'
    }
  }

  let sdkmanager = { path: null, source: null }
  if (sdkRoot) {
    const sdkmanagerNames = platform === 'win32' ? ['sdkmanager.bat'] : ['sdkmanager']
    const latest = sdkmanagerNames.map(name => path.join(sdkRoot, 'cmdline-tools', 'latest', 'bin', name)).find(item => existsSync(item))
    if (latest) sdkmanager = { path: latest, source: 'sdk' }
    else {
      try {
        const toolDirs = (await fs.readdir(path.join(sdkRoot, 'cmdline-tools'), { withFileTypes: true }))
          .filter(entry => entry.isDirectory())
          .map(entry => entry.name)
          .sort((left, right) => naturalCompare(right, left))
          .slice(0, 20)
        for (const version of toolDirs) {
          const candidate = sdkmanagerNames.map(name => path.join(sdkRoot, 'cmdline-tools', version, 'bin', name)).find(item => existsSync(item))
          if (candidate) {
            sdkmanager = { path: candidate, source: 'sdk' }
            break
          }
        }
      } catch {}
    }
  }
  if (!sdkmanager.path) {
    const fromPath = findOnPath(platform === 'win32' ? ['sdkmanager.bat'] : ['sdkmanager'], { env, platform })
    if (fromPath) sdkmanager = { path: fromPath, source: 'path' }
  }

  const platformTools = Boolean(adbInSdk || (sdkRoot && findInSdkBin(sdkRoot, 'platform-tools', 'adb', platform)))
  const cmdlineTools = sdkmanager.source === 'sdk'
  const sdkExists = Boolean(sdkRoot && existsSync(sdkRoot))
  const available = sdkExists && (platforms.length > 0 || buildTools.length > 0 || platformTools || cmdlineTools)
  let message
  if (!sdkRoot) message = 'No Android SDK was found. Set ANDROID_SDK_ROOT or ANDROID_HOME to your Android SDK folder.'
  else if (!sdkExists) message = `The Android SDK folder does not exist: ${sdkRoot}`
  else if (!available) message = `The Android SDK folder at ${sdkRoot} does not contain installed platforms, build-tools, platform-tools, or cmdline-tools.`
  else message = `Android SDK found at ${sdkRoot} with ${platforms.length} platform(s), ${buildTools.length} build-tools package(s)${apksigner.path ? ', and apksigner.' : '; apksigner is not installed.'}`

  return {
    sdkRoot,
    sdkSource,
    available,
    platforms,
    buildTools,
    platformTools,
    cmdlineTools,
    adb: { path: adbPath, found: Boolean(adbPath) },
    apksigner: { ...apksigner, found: Boolean(apksigner.path) },
    keytool: { path: keytoolPath, source: keytoolSource, found: Boolean(keytoolPath) },
    sdkmanager: { ...sdkmanager, found: Boolean(sdkmanager.path) },
    javaHome,
    message,
  }
}

function validateSigningInput(input) {
  if (!input || typeof input !== 'object') throw new Error('Invalid Android signing request.')
  const apkPath = String(input.apkPath ?? '').trim()
  if (!apkPath || apkPath.length > LIMITS.maxPathLength || /[\0\r\n]/.test(apkPath)) throw new Error('Choose an APK file inside the project to sign.')
  const keystorePath = String(input.keystorePath ?? '').trim()
  if (!keystorePath || keystorePath.length > LIMITS.maxPathLength || /[\0\r\n]/.test(keystorePath)) throw new Error('Choose an Android keystore file.')
  if (!KEYSTORE_EXTENSIONS.includes(path.extname(keystorePath).toLowerCase())) throw new Error('Keystore must be a .jks, .keystore, .p12, .pfx, or .bks file.')
  const alias = String(input.alias ?? '').trim()
  if (!ALIAS_PATTERN.test(alias)) throw new Error(`Enter a keystore alias using letters, digits, dots, underscores, or hyphens (up to ${LIMITS.maxAliasLength} characters).`)
  const storePassword = input.storePassword
  if (typeof storePassword !== 'string' || storePassword.length < 1 || storePassword.length > LIMITS.maxPasswordLength || storePassword.includes('\0')) throw new Error(`Enter the keystore password (1 to ${LIMITS.maxPasswordLength} characters).`)
  const keyPassword = input.keyPassword === undefined || input.keyPassword === null || input.keyPassword === ''
    ? storePassword
    : input.keyPassword
  if (typeof keyPassword !== 'string' || keyPassword.length < 1 || keyPassword.length > LIMITS.maxPasswordLength || keyPassword.includes('\0')) throw new Error(`Enter the key password (1 to ${LIMITS.maxPasswordLength} characters) or leave it blank to reuse the keystore password.`)
  return { apkPath, keystorePath, alias, storePassword, keyPassword }
}

function signingEnvironment({ storePassword, keyPassword }) {
  return { [PASSWORD_ENV.store]: storePassword, [PASSWORD_ENV.key]: keyPassword }
}

function scrubSecrets(text, secrets = []) {
  let value = String(text ?? '')
  const unique = [...new Set(secrets.filter(secret => typeof secret === 'string' && secret.length > 0))]
    .sort((left, right) => right.length - left.length)
  for (const secret of unique) value = value.split(secret).join('[REDACTED]')
  return value
}

function apksignerSignArgs({ keystorePath, alias, outputPath, inputPath, storeEnv = PASSWORD_ENV.store, keyEnv = PASSWORD_ENV.key }) {
  return [
    'sign',
    '--ks', keystorePath,
    '--ks-key-alias', alias,
    '--ks-pass', `env:${storeEnv}`,
    '--key-pass', `env:${keyEnv}`,
    '--out', outputPath,
    inputPath,
  ]
}

function apksignerVerifyArgs(apkPath) {
  return ['verify', '--verbose', '--print-certs', apkPath]
}

function formatCommand(args) {
  return args.map(value => /[\s"'\\]/.test(String(value)) ? JSON.stringify(String(value)) : String(value)).join(' ')
}

function batchArgument(value) {
  const text = String(value)
  if (/[\0\r\n"]/.test(text)) throw new Error('The selected path cannot be passed to the Windows batch tool.')
  if (text.includes('%')) throw new Error('Windows batch tool paths cannot contain "%". Rename or move the file to a path without "%".')
  return /[\s&|<>^()!,;=]/.test(text) ? `"${text}"` : text
}

function commandSpec(executable, args, platform = process.platform, comSpec = process.env.ComSpec || 'cmd.exe') {
  if (platform === 'win32' && /\.(?:bat|cmd)$/i.test(executable)) {
    const invocation = [batchArgument(executable), ...args.map(batchArgument)].join(' ')
    return { command: comSpec, args: ['/d', '/s', '/v:off', '/c', `call ${invocation}`] }
  }
  return { command: executable, args: [...args] }
}

function signedApkPath(apkPath) {
  const directory = path.dirname(apkPath)
  const extension = path.extname(apkPath) || '.apk'
  const stem = path.basename(apkPath, path.extname(apkPath))
  return path.join(directory, `${stem.endsWith('-signed') ? `${stem}-2` : `${stem}-signed`}${extension}`)
}

function parseApksignerVerify(raw) {
  const text = String(raw ?? '').replaceAll('\0', '').replace(/\r/g, '')
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  const firstLine = lines[0] || ''
  const verified = /^Verifies$/i.test(firstLine) ? true : /^DOES NOT VERIFY/i.test(firstLine) ? false : null
  const schemes = { v1: null, v2: null, v3: null, v4: null }
  const schemePatterns = {
    v1: /^Verified using v1 scheme[^:]*:\s*(true|false)/i,
    v2: /^Verified using v2 scheme[^:]*:\s*(true|false)/i,
    v3: /^Verified using v3 scheme[^:]*:\s*(true|false)/i,
    v4: /^Verified using v4 scheme[^:]*:\s*(true|false)/i,
  }
  const signers = new Map()
  for (const line of lines) {
    for (const [key, pattern] of Object.entries(schemePatterns)) {
      const match = line.match(pattern)
      if (match) schemes[key] = /^true$/i.test(match[1])
    }
    const dn = line.match(/^Signer #(\d+) certificate DN:\s*(.*)$/i)
    if (dn) {
      signers.set(dn[1], { dn: dn[2].trim(), sha256: null, keyAlgorithm: null, keySize: null })
      continue
    }
    const sha = line.match(/^Signer #(\d+) certificate SHA-256 digest:\s*([0-9a-f]{64})$/i)
    if (sha && signers.has(sha[1])) {
      signers.get(sha[1]).sha256 = sha[2].toLowerCase()
      continue
    }
    const algorithm = line.match(/^Signer #(\d+) key algorithm:\s*(.+)$/i)
    if (algorithm && signers.has(algorithm[1])) {
      signers.get(algorithm[1]).keyAlgorithm = algorithm[2].trim()
      continue
    }
    const size = line.match(/^Signer #(\d+) key size \(bits\):\s*(\d+)$/i)
    if (size && signers.has(size[1])) signers.get(size[1]).keySize = Number(size[2])
  }
  return {
    verified,
    schemes,
    signers: [...signers.entries()].sort((left, right) => Number(left[0]) - Number(right[0])).map(entry => entry[1]),
  }
}

module.exports = {
  LIMITS,
  KEYSTORE_EXTENSIONS,
  ALIAS_PATTERN,
  PASSWORD_ENV,
  sortVersionsDesc,
  inspectAndroidSdk,
  validateSigningInput,
  signingEnvironment,
  scrubSecrets,
  apksignerSignArgs,
  apksignerVerifyArgs,
  formatCommand,
  commandSpec,
  signedApkPath,
  parseApksignerVerify,
}
