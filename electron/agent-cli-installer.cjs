const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { randomUUID } = require('node:crypto')
const { resolveInstallSpec, runtimeFor } = require('./agent-cli-registry.cjs')
const { cliLaunchSpec } = require('./agent-cli-discovery.cjs')

const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024
const METADATA_FILE = 'install.json'

function installerError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function defaultRunCommand(command, args, { cwd, timeoutMs = 120000, env } = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, {
      cwd,
      env: env || process.env,
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
      shell: false,
    }, (error, stdout = '', stderr = '') => {
      if (error) {
        reject(Object.assign(new Error(String(stderr || stdout || error.message || 'Command failed.').trim().slice(0, 1000)), { code: error.code, cause: error, stdout, stderr }))
        return
      }
      resolve({ code: 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    fs.createReadStream(file)
      .on('data', chunk => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

async function findBinary(directory, binaryName, depth = 0) {
  if (depth > 6) return null
  const wanted = binaryName.toLowerCase()
  let entries
  try {
    entries = await fsp.readdir(directory, { withFileTypes: true })
  } catch {
    return null
  }
  entries.sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()) || left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = path.join(directory, entry.name)
    if (entry.isFile() && entry.name.toLowerCase() === wanted) return full
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue
    const found = await findBinary(path.join(directory, entry.name), binaryName, depth + 1)
    if (found) return found
  }
  return null
}

class CliInstaller {
  constructor({
    userData,
    platform = process.platform,
    arch = process.arch,
    fetchImpl = fetch,
    runCommand = defaultRunCommand,
    onProgress = () => {},
    env = process.env,
    comSpec = process.env.ComSpec || 'cmd.exe',
  } = {}) {
    if (!userData) throw new Error('A userData directory is required to install CLIs.')
    this.userData = userData
    this.platform = platform
    this.arch = arch
    this.fetchImpl = fetchImpl
    this.runCommand = runCommand
    this.onProgress = onProgress
    this.env = env
    this.comSpec = comSpec
    this.cliRoot = path.join(userData, 'cli')
  }

  installDir(cliId) {
    runtimeFor(cliId)
    return path.join(this.cliRoot, cliId)
  }

  async readInstalled(cliId) {
    try {
      const raw = await fsp.readFile(path.join(this.installDir(cliId), METADATA_FILE), 'utf8')
      const meta = JSON.parse(raw)
      if (!meta || meta.cliId !== cliId || typeof meta.binaryPath !== 'string') return null
      await fsp.access(meta.binaryPath, fs.constants.F_OK)
      return meta
    } catch {
      return null
    }
  }

  emit(cliId, phase, extra = {}) {
    try {
      this.onProgress({ cliId, phase, ...extra })
    } catch {
      // Progress reporting is best-effort.
    }
  }

  async download(url, destination, { signal, cliId, totalHint = null } = {}) {
    const response = await this.fetchImpl(url, { signal, redirect: 'follow', headers: { 'user-agent': 'NOVA-LAB-CLI-Installer' } })
    if (!response.ok) throw installerError('CLI_DOWNLOAD_FAILED', `CLI download returned HTTP ${response.status}.`)
    if (!response.body) throw installerError('CLI_DOWNLOAD_FAILED', 'CLI download returned an empty response body.')
    const total = Number(response.headers?.get?.('content-length') || totalHint || 0) || 0
    let received = 0
    let lastEmit = 0
    const installer = this
    const counter = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length
        if (received > MAX_DOWNLOAD_BYTES) {
          callback(installerError('CLI_DOWNLOAD_TOO_LARGE', 'The CLI download exceeded the 512 MB safety limit.'))
          return
        }
        const now = Date.now()
        if (now - lastEmit > 150 || (total && received === total)) {
          lastEmit = now
          installer.emit(cliId, 'downloading', {
            receivedBytes: received,
            totalBytes: total || null,
            percent: total ? Math.min(100, Math.round(received / total * 100)) : null,
            message: total ? `Downloading ${runtimeFor(cliId).binary}… ${Math.min(100, Math.round(received / total * 100))}%` : `Downloading ${runtimeFor(cliId).binary}…`,
          })
        }
        callback(null, chunk)
      },
    })
    const stream = response.body.getReader ? Readable.fromWeb(response.body) : response.body
    await pipeline(stream, counter, fs.createWriteStream(destination))
    return { bytes: received, totalBytes: total || null }
  }

  async verifyBinary(binaryPath, spec, { signal } = {}) {
    const launch = cliLaunchSpec(binaryPath, spec.verifyArgs || ['--version'], { platform: this.platform, comSpec: this.comSpec })
    const result = await this.runCommand(launch.command, launch.args, { cwd: path.dirname(binaryPath), timeoutMs: 15000, env: this.env, signal })
    const output = `${result?.stdout || ''}\n${result?.stderr || ''}`.trim()
    const version = output.split(/\r?\n/).map(line => line.trim()).find(Boolean)
    if (!version) throw installerError('CLI_VERIFY_FAILED', 'The installed CLI did not report a version.')
    return version.slice(0, 160)
  }

  async install(cliId, { version = '', signal } = {}) {
    runtimeFor(cliId)
    this.currentCliId = cliId
    this.emit(cliId, 'resolving', { message: 'Resolving the latest official download…' })
    let spec
    try {
      spec = await resolveInstallSpec(cliId, { platform: this.platform, arch: this.arch, version, fetchImpl: this.fetchImpl, signal })
    } catch (error) {
      this.emit(cliId, 'error', { message: String(error?.message || error) })
      throw error
    }
    await fsp.mkdir(this.cliRoot, { recursive: true })
    const staging = path.join(this.cliRoot, `.staging-${cliId}-${randomUUID()}`)
    const archive = path.join(this.cliRoot, `.download-${cliId}-${randomUUID()}`)
    let renamedOld = null
    try {
      this.emit(cliId, 'downloading', { message: `Downloading ${runtimeFor(cliId).binary}…`, percent: 0 })
      const download = await this.download(spec.url, archive, { signal, cliId })
      if (spec.checksum) {
        const digest = await sha256File(archive)
        if (digest.toLowerCase() !== spec.checksum.toLowerCase()) throw installerError('CLI_CHECKSUM_MISMATCH', 'The downloaded CLI failed checksum verification.')
      }
      this.emit(cliId, 'extracting', { message: 'Extracting into the per-user CLI folder…' })
      await fsp.mkdir(staging, { recursive: true })
      if (spec.archive === 'binary') {
        const target = path.join(staging, spec.binaryName)
        await fsp.copyFile(archive, target)
        if (this.platform !== 'win32') await fsp.chmod(target, 0o755)
      } else {
        const tar = process.platform === 'win32' ? 'tar.exe' : 'tar'
        try {
          await this.runCommand(tar, ['-xf', archive, '-C', staging], { cwd: staging, timeoutMs: 180000, env: this.env, signal })
        } catch (error) {
          if (this.platform === 'win32' && spec.archive === 'zip') {
            await this.runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${archive.replaceAll("'", "''")}' -DestinationPath '${staging.replaceAll("'", "''")}' -Force`], { cwd: staging, timeoutMs: 180000, env: this.env, signal })
          } else {
            throw error
          }
        }
      }
      const binary = await findBinary(staging, spec.binaryName)
      if (!binary) throw installerError('CLI_BINARY_MISSING', `The downloaded archive did not contain ${spec.binaryName}.`)
      if (this.platform !== 'win32') await fsp.chmod(binary, 0o755)
      this.emit(cliId, 'verifying', { message: 'Running the installed CLI with --version…' })
      const reportedVersion = await this.verifyBinary(binary, spec, { signal })
      const finalDir = this.installDir(cliId)
      if (fs.existsSync(finalDir)) {
        renamedOld = path.join(this.cliRoot, `.old-${cliId}-${randomUUID()}`)
        await fsp.rename(finalDir, renamedOld)
      }
      try {
        await fsp.rename(staging, finalDir)
      } catch (error) {
        if (renamedOld) {
          try { await fsp.rename(renamedOld, finalDir) } catch { /* best-effort restore */ }
          renamedOld = null
        }
        throw error
      }
      if (renamedOld) await fsp.rm(renamedOld, { recursive: true, force: true }).catch(() => {})
      renamedOld = null
      const relativeBinary = path.relative(staging, binary).replaceAll(path.sep, '/')
      const finalBinary = path.join(finalDir, ...relativeBinary.split('/'))
      const installedAt = new Date().toISOString()
      const metadata = {
        cliId,
        binaryPath: finalBinary,
        version: reportedVersion,
        downloadVersion: spec.version,
        url: spec.url,
        archive: spec.archive,
        installedAt,
      }
      await fsp.writeFile(path.join(finalDir, METADATA_FILE), JSON.stringify(metadata, null, 2), 'utf8')
      this.emit(cliId, 'ready', { message: `${runtimeFor(cliId).binary} ${reportedVersion} installed.`, percent: 100, version: reportedVersion, bytes: download.bytes })
      return { ...metadata, installDir: finalDir }
    } catch (error) {
      this.emit(cliId, 'error', { message: String(error?.message || error) })
      throw error
    } finally {
      await fsp.rm(archive, { force: true }).catch(() => {})
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  async uninstall(cliId) {
    runtimeFor(cliId)
    const dir = this.installDir(cliId)
    await fsp.rm(dir, { recursive: true, force: true })
    this.emit(cliId, 'uninstalled', { message: 'CLI removed from the NOVA LAB per-user folder.' })
    return { cliId, uninstalled: true }
  }
}

module.exports = { CliInstaller, MAX_DOWNLOAD_BYTES, defaultRunCommand, findBinary, sha256File }
