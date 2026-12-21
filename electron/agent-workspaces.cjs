const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { isInside } = require('./path-safety.cjs')

// Directories that are never copied into a workspace and never diffed.
// They are build output, dependency caches, or VCS metadata.
const SKIP_DIRECTORIES = new Set([
  '.git', '.nova', '.hg', '.svn',
  'node_modules', 'bower_components',
  'dist', 'build', 'out', 'release', 'coverage',
  '.next', '.nuxt', '.svelte-kit', '.expo', '.gradle', '.turbo', '.parcel-cache',
  'target', 'bin', 'obj',
  '__pycache__', '.venv', 'venv', '.cache', '.pytest_cache',
])

const LIMITS = Object.freeze({
  maxFiles: 4000,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
  maxItemFiles: 40,
  maxItemFileBytes: 512 * 1024,
  maxItemTotalBytes: 4 * 1024 * 1024,
  maxDiffBytes: 60000,
  maxDiffLines: 800,
})

function workspaceBaseDir(userDataDir) {
  return path.join(userDataDir, 'team-workspaces')
}

function runGit(args, { cwd, timeoutMs = 120000 } = {}) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error?.message || error) })
      return
    }
    let stdout = '', stderr = '', settled = false
    const finish = result => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ code: -2, stdout, stderr: 'git command timed out.' })
    }, timeoutMs)
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => finish({ code: -1, stdout, stderr: String(error?.message || error) }))
    child.on('close', code => finish({ code: code ?? -1, stdout, stderr }))
  })
}

async function realpathOrNull(target) {
  try {
    return await fs.realpath(target)
  } catch {
    return null
  }
}

function samePath(a, b) {
  if (!a || !b) return false
  const left = path.resolve(a), right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

// The project root must be the repository top level. A worktree of a parent
// repository would check out unrelated directories, so subdirectories fall back
// to a copy workspace.
async function isGitWorkTree(projectRoot) {
  const root = await realpathOrNull(projectRoot)
  if (!root) return false
  const inside = await runGit(['-C', root, 'rev-parse', '--is-inside-work-tree'])
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return false
  const top = await runGit(['-C', root, 'rev-parse', '--show-toplevel'])
  if (top.code !== 0) return false
  return samePath(top.stdout.trim(), root)
}

function normalizeRelativePath(value) {
  const raw = String(value ?? '').replaceAll('\\', '/').trim()
  if (!raw) throw new Error('A workspace change path is required.')
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) throw new Error('Workspace change paths must be relative to the project.')
  if (raw.includes('\0')) throw new Error('Workspace change paths cannot contain null bytes.')
  const parts = raw.split('/').filter(part => part !== '' && part !== '.')
  if (!parts.length) throw new Error('A workspace change path is required.')
  if (parts.some(part => part === '..')) throw new Error('Workspace change paths cannot leave the project directory.')
  if (parts.some(part => part.toLowerCase() === '.git')) throw new Error('Workspace changes cannot touch Git metadata.')
  return parts.join('/')
}

function toAbsolute(root, relative) {
  return path.join(root, ...normalizeRelativePath(relative).split('/'))
}

async function walk(root, relative, state, visit) {
  const base = relative ? path.join(root, ...relative.split('/')) : root
  let entries
  try {
    entries = await fs.readdir(base, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) {
      state.warnings?.push(`Skipped symbolic link: ${rel}`)
      continue
    }
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue
      await walk(root, rel, state, visit)
      continue
    }
    if (!entry.isFile()) continue
    await visit(rel, path.join(base, entry.name), state)
  }
}

async function snapshotDirectory(root, limits = LIMITS) {
  const snapshot = new Map()
  const state = { files: 0, bytes: 0, warnings: [] }
  await walk(root, '', state, async (rel, absolute, stats) => {
    if (++stats.files > limits.maxFiles) {
      throw new Error(`The project has more than ${limits.maxFiles} files and cannot be snapshotted for an isolated workspace.`)
    }
    let stat
    try {
      stat = await fs.stat(absolute)
    } catch {
      return
    }
    if (stat.size > limits.maxFileBytes) {
      stats.warnings.push(`Skipped large file: ${rel}`)
      return
    }
    stats.bytes += stat.size
    if (stats.bytes > limits.maxTotalBytes) {
      throw new Error('The project is too large to snapshot for an isolated workspace.')
    }
    snapshot.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs })
  })
  return snapshot
}

async function copyProject(source, target, limits = LIMITS) {
  const state = { files: 0, bytes: 0, warnings: [] }
  await fs.mkdir(target, { recursive: true })
  await walk(source, '', state, async (rel, absolute, stats) => {
    if (++stats.files > limits.maxFiles) {
      throw new Error(`This project has more than ${limits.maxFiles} files. Initialize a Git repository in the project to use worktree isolation instead of copying.`)
    }
    const stat = await fs.stat(absolute)
    if (stat.size > limits.maxFileBytes) {
      stats.warnings.push(`Skipped large file: ${rel}`)
      return
    }
    stats.bytes += stat.size
    if (stats.bytes > limits.maxTotalBytes) {
      throw new Error('This project is too large to copy into an isolated workspace. Initialize a Git repository in the project to use worktree isolation.')
    }
    const destination = path.join(target, ...rel.split('/'))
    await fs.mkdir(path.dirname(destination), { recursive: true })
    await fs.copyFile(absolute, destination)
  })
  return state
}

async function createWorkspace({ projectRoot, baseDir, runId }) {
  const root = await realpathOrNull(projectRoot)
  if (!root) throw new Error('The project folder is not available for an isolated workspace.')
  const id = String(runId ?? '').replace(/[^a-zA-Z0-9-]/g, '')
  if (!id) throw new Error('A run id is required to create an isolated workspace.')
  const dir = path.join(baseDir, id)
  await fs.mkdir(baseDir, { recursive: true })
  await fs.rm(dir, { recursive: true, force: true })

  if (await isGitWorkTree(root)) {
    const result = await runGit(['-C', root, 'worktree', 'add', '--detach', dir, 'HEAD'])
    if (result.code === 0) {
      return { dir, mode: 'worktree', projectRoot: root, snapshot: await snapshotDirectory(dir), baseline: new Map(), warnings: [] }
    }
    await fs.rm(dir, { recursive: true, force: true })
  }

  const copied = await copyProject(root, dir)
  return { dir, mode: 'copy', projectRoot: root, snapshot: await snapshotDirectory(dir), baseline: new Map(), warnings: copied.warnings }
}

function diffSnapshots(before, after) {
  const changes = []
  for (const [rel, current] of after) {
    const previous = before.get(rel)
    if (!previous) changes.push({ path: rel, status: 'added' })
    else if (previous.size !== current.size || previous.mtimeMs !== current.mtimeMs) changes.push({ path: rel, status: 'modified' })
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) changes.push({ path: rel, status: 'deleted' })
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path))
}

function splitLines(text) {
  return String(text ?? '').replaceAll('\r\n', '\n').split('\n')
}

// Compact line diff: common prefix and suffix are trimmed, the changed middle
// is rendered with full context lines so a reviewer can read it directly.
function lineDiff(before, after, maxLines = LIMITS.maxDiffLines) {
  const left = splitLines(before), right = splitLines(after)
  let start = 0
  while (start < left.length && start < right.length && left[start] === right[start]) start++
  let endLeft = left.length, endRight = right.length
  while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) {
    endLeft--
    endRight--
  }
  const context = 2
  const from = Math.max(0, start - context)
  const toLeft = Math.min(left.length, endLeft + context)
  const lines = []
  for (let index = from; index < start; index++) lines.push(` ${left[index]}`)
  for (let index = start; index < endLeft; index++) lines.push(`-${left[index]}`)
  for (let index = start; index < endRight; index++) lines.push(`+${right[index]}`)
  for (let index = endLeft; index < toLeft && index < left.length; index++) lines.push(` ${left[index]}`)
  if (lines.length > maxLines) return { text: `${lines.slice(0, maxLines).join('\n')}\n… diff truncated …`, truncated: true }
  return { text: lines.join('\n'), truncated: false }
}

async function readProjectFile(projectRoot, relative) {
  try {
    const target = toAbsolute(projectRoot, relative)
    const stat = await fs.stat(target)
    if (!stat.isFile() || stat.size > LIMITS.maxFileBytes) return ''
    return await fs.readFile(target, 'utf8')
  } catch {
    return ''
  }
}

// Line-ending-only differences (for example CRLF from a Windows Git checkout)
// are not real file edits.
function sameText(left, right) {
  return String(left ?? '').replaceAll('\r\n', '\n') === String(right ?? '').replaceAll('\r\n', '\n')
}

async function captureChanges({ workspaceDir, projectRoot, previous, baseline, limits = LIMITS }) {
  const snapshot = await snapshotDirectory(workspaceDir, limits)
  const changes = diffSnapshots(previous, snapshot)
  const files = []
  const warnings = []
  let totalBytes = 0
  let dropped = 0

  for (const change of changes) {
    let content = ''
    let truncated = false
    let size = 0
    if (change.status !== 'deleted') {
      try {
        const target = toAbsolute(workspaceDir, change.path)
        const stat = await fs.stat(target)
        size = stat.size
        if (size > limits.maxItemFileBytes) truncated = true
        else {
          const buffer = await fs.readFile(target)
          if (buffer.includes(0)) truncated = true
          else content = buffer.toString('utf8')
        }
      } catch {
        continue
      }
    }
    const before = baseline.has(change.path) ? baseline.get(change.path) : await readProjectFile(projectRoot, change.path)
    if (!truncated && change.status === 'modified' && sameText(before, content)) {
      // Timestamp-only or line-ending-only change: keep the baseline current but do not report it.
      baseline.set(change.path, content)
      continue
    }
    if (change.status === 'deleted') baseline.delete(change.path)
    else baseline.set(change.path, content)

    if (truncated || files.length >= limits.maxItemFiles || totalBytes + Buffer.byteLength(content) > limits.maxItemTotalBytes) {
      dropped++
      continue
    }
    totalBytes += Buffer.byteLength(content)
    let diffText = ''
    if (!truncated) {
      const diff = lineDiff(before, content)
      diffText = diff.text.length > limits.maxDiffBytes ? `${diff.text.slice(0, limits.maxDiffBytes)}\n… diff truncated …` : diff.text
    }
    files.push({ path: change.path, status: change.status, size, content, diffText, truncated })
  }

  if (dropped) warnings.push(`${dropped} changed file(s) were not captured because the item change limit was reached.`)
  if (files.length && !files.some(file => file.diffText)) warnings.push('File contents were too large to preview. Only file names are available.')
  return { snapshot, files, warnings }
}

async function validateChanges({ projectRoot, files }) {
  const root = await realpathOrNull(projectRoot)
  if (!root) throw new Error('The project folder is not available.')
  const validated = []
  for (const file of Array.isArray(files) ? files : []) {
    const relative = normalizeRelativePath(file.path)
    const target = path.resolve(root, ...relative.split('/'))
    if (!isInside(root, target)) throw new Error(`Workspace change path is outside the project: ${relative}`)
    let existing = target
    while (!existsSync(existing) && existing !== root) existing = path.dirname(existing)
    const resolvedParent = await realpathOrNull(existing)
    if (!resolvedParent || !isInside(root, resolvedParent)) throw new Error(`Workspace change path resolves outside the project: ${relative}`)
    validated.push({ ...file, path: relative, target })
  }
  return validated
}

async function applyChanges({ projectRoot, files, backup }) {
  const validated = await validateChanges({ projectRoot, files })
  const applied = []
  for (const file of validated) {
    if (file.status === 'deleted') {
      if (existsSync(file.target)) {
        if (backup) await backup(file.target)
        await fs.rm(file.target, { force: true })
      }
      applied.push(file.path)
      continue
    }
    await fs.mkdir(path.dirname(file.target), { recursive: true })
    if (existsSync(file.target)) {
      if (backup) await backup(file.target)
    }
    const temporary = `${file.target}.nova-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`
    await fs.writeFile(temporary, String(file.content ?? ''), { encoding: 'utf8', flag: 'wx' })
    await fs.rename(temporary, file.target)
    applied.push(file.path)
  }
  return { applied }
}

async function removeWorkspace({ projectRoot, dir, mode }) {
  if (!dir) return false
  if (mode === 'worktree' && projectRoot) {
    const removed = await runGit(['-C', projectRoot, 'worktree', 'remove', '--force', dir])
    if (removed.code === 0) return true
  }
  try {
    await fs.rm(dir, { recursive: true, force: true })
    if (mode === 'worktree' && projectRoot) await runGit(['-C', projectRoot, 'worktree', 'prune'])
    return true
  } catch {
    return false
  }
}

// Startup cleanup: remove workspaces left behind by a crash or a closed app.
async function cleanupWorkspaces({ baseDir, entries = [] }) {
  const removed = []
  for (const entry of entries) {
    if (!entry?.dir) continue
    const ok = await removeWorkspace({ projectRoot: entry.projectRoot, dir: entry.dir, mode: entry.mode })
    if (ok) removed.push(entry.dir)
  }
  try {
    await fs.rm(baseDir, { recursive: true, force: true })
  } catch {}
  return removed
}

module.exports = {
  LIMITS,
  SKIP_DIRECTORIES,
  workspaceBaseDir,
  isGitWorkTree,
  normalizeRelativePath,
  snapshotDirectory,
  diffSnapshots,
  lineDiff,
  createWorkspace,
  captureChanges,
  validateChanges,
  applyChanges,
  removeWorkspace,
  cleanupWorkspaces,
}
