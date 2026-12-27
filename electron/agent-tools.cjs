const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { takeScreenshot } = require('./screenshot-tool.cjs')

const MAX_OUTPUT_BYTES = 256 * 1024
const MAX_READ_BYTES = 2 * 1024 * 1024

function toolError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function insideRoot(root, target, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix
  const relative = p.relative(root, target)
  if (!relative) return true
  return !relative.startsWith('..') && !p.isAbsolute(relative)
}

async function resolveWorkspaceTarget(rootReal, relative, { allowRoot = false, platform = process.platform } = {}) {
  if (typeof relative !== 'string' || !relative.trim()) {
    if (allowRoot) return rootReal
    throw toolError('TOOL_INVALID_PATH', 'A relative workspace path is required.')
  }
  if (relative.includes('\0')) throw toolError('TOOL_INVALID_PATH', 'The path contains invalid characters.')
  const p = platform === 'win32' ? path.win32 : path.posix
  const resolved = path.resolve(rootReal, relative)
  if (!insideRoot(rootReal, resolved, platform)) throw toolError('TOOL_OUTSIDE_WORKSPACE', 'Path must stay inside the project workspace.')
  if (!allowRoot && resolved === rootReal) throw toolError('TOOL_INVALID_PATH', 'Refusing to operate on the workspace root itself.')
  // Reject symlink escapes by resolving the deepest existing ancestor.
  let existing = resolved
  while (!fs.existsSync(existing) && existing !== rootReal) existing = path.dirname(existing)
  let realExisting
  try {
    realExisting = await fsp.realpath(existing)
  } catch {
    throw toolError('TOOL_INVALID_PATH', 'The target path could not be resolved.')
  }
  if (!insideRoot(rootReal, realExisting, platform)) throw toolError('TOOL_SYMLINK_ESCAPE', 'Path resolves outside the project workspace through a symbolic link.')
  if (existing === resolved) {
    const realTarget = realExisting
    if (!insideRoot(rootReal, realTarget, platform)) throw toolError('TOOL_SYMLINK_ESCAPE', 'Path resolves outside the project workspace through a symbolic link.')
    return realTarget
  }
  const suffix = p.relative(existing, resolved)
  return path.resolve(realExisting, suffix)
}

function combinedOutput(stdout, stderr) {
  const text = [stdout, stderr].filter(Boolean).join(stderr && stdout ? '\n' : '')
  if (Buffer.byteLength(text, 'utf8') <= MAX_OUTPUT_BYTES) return { text, truncated: false }
  const buffer = Buffer.from(text, 'utf8').subarray(0, MAX_OUTPUT_BYTES)
  return { text: buffer.toString('utf8'), truncated: true }
}

class ToolExecutor {
  constructor({
    workspaceRoot,
    permissionEngine,
    approvalManager,
    onAudit = () => {},
    captureScreenshot = null,
    platform = process.platform,
    env = process.env,
    comSpec = env.ComSpec || 'cmd.exe',
    shell = platform === 'win32' ? null : '/bin/sh',
    spawnImpl = spawn,
    killGraceMs = 1200,
    commandTimeoutMs = 180000,
  } = {}) {
    this.workspaceRoot = workspaceRoot
    this.permissionEngine = permissionEngine
    this.approvalManager = approvalManager
    this.onAudit = onAudit
    this.captureScreenshot = captureScreenshot
    this.platform = platform
    this.env = env
    this.comSpec = comSpec
    this.shell = shell || env.ComSpec || 'cmd.exe'
    this.spawnImpl = spawnImpl
    this.killGraceMs = killGraceMs
    this.commandTimeoutMs = commandTimeoutMs
  }

  async audit(entry) {
    const record = {
      id: crypto.randomUUID(),
      projectId: entry.projectId || null,
      conversationId: entry.conversationId || null,
      taskId: entry.taskId || null,
      actionType: entry.actionType,
      target: String(entry.target || '').slice(0, 2000),
      detail: String(entry.detail || '').slice(0, 4000),
      decision: entry.decision || 'allowed',
      createdAt: new Date().toISOString(),
    }
    try { await this.onAudit(record) } catch { /* audit persistence failures should not crash the tool */ }
    return record
  }

  requiresApproval(toolName) {
    return ['run_command', 'write_file', 'delete_path', 'make_directory'].includes(toolName)
  }

  approvalSummary(toolName, args) {
    if (toolName === 'run_command') {
      return { kind: 'command', title: 'Run terminal command?', target: String(args.command || ''), detail: `Working directory: ${this.workspaceRoot}`, preview: String(args.command || '').slice(0, 4000) }
    }
    if (toolName === 'write_file') {
      const content = String(args.content || '')
      return { kind: 'file_write', title: `Write file ${args.path}?`, target: String(args.path || ''), detail: `${Buffer.byteLength(content, 'utf8')} bytes will be written.`, preview: content.slice(0, 4000) }
    }
    if (toolName === 'delete_path') {
      return { kind: 'file_delete', title: `Delete ${args.path}?`, target: String(args.path || ''), detail: 'This removes the file or directory from the project workspace.', preview: String(args.path || '') }
    }
    if (toolName === 'make_directory') {
      return { kind: 'directory_create', title: `Create directory ${args.path}?`, target: String(args.path || ''), detail: 'Creates a directory inside the project workspace.', preview: String(args.path || '') }
    }
    return { kind: toolName, title: `Allow ${toolName}?`, target: String(args.path || args.command || ''), detail: '', preview: '' }
  }

  async authorize(toolName, args, ctx) {
    const target = toolName === 'run_command' ? String(args.command || '') : String(args.path || '')
    const permission = this.permissionEngine.checkAction({
      kind: toolName,
      target,
      command: args.command,
      workspaceRoot: this.workspaceRoot,
    })
    if (!permission.allowed) {
      await this.audit({ ...ctx, actionType: toolName, target, detail: permission.reason, decision: 'blocked' })
      throw toolError('PROTECTED_PATH', permission.reason || 'This action is blocked by protected paths.')
    }
    if (ctx.mode === 'allow_all' || !this.requiresApproval(toolName)) return { approved: true, mode: ctx.mode || 'ask' }
    const summary = this.approvalSummary(toolName, args)
    const decision = await this.approvalManager.request({
      projectId: ctx.projectId,
      conversationId: ctx.conversationId,
      taskId: ctx.taskId,
      ...summary,
    }, { signal: ctx.signal })
    if (decision === 'deny') {
      await this.audit({ ...ctx, actionType: toolName, target, detail: 'Denied by user.', decision: 'denied' })
      return { approved: false, mode: ctx.mode || 'ask' }
    }
    if (decision === 'allow_all') {
      ctx.mode = 'allow_all'
      try { await ctx.setPermissionMode?.('allow_all') } catch { /* best effort */ }
    }
    return { approved: true, mode: decision === 'allow_all' ? 'allow_all' : (ctx.mode || 'ask') }
  }

  async runCommand(args, ctx, decisionMeta) {
    const command = String(args.command || '').trim()
    if (!command) throw toolError('TOOL_INVALID_ARGS', 'A command is required.')
    if (command.length > 5000) throw toolError('TOOL_INVALID_ARGS', 'Command is longer than 5,000 characters.')
    const platform = this.platform
    const useShell = this.shell
    const spawnArgs = platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command]
    const spawnCommand = platform === 'win32' ? (this.comSpec || 'cmd.exe') : useShell
    const child = this.spawnImpl(spawnCommand, spawnArgs, {
      cwd: this.workspaceRoot,
      env: { ...this.env, FORCE_COLOR: '0' },
      windowsHide: true,
      shell: false,
      detached: platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let cancelled = false
    let killTimer = null
    const append = (current, chunk) => (current + chunk).slice(-MAX_OUTPUT_BYTES * 2)
    const kill = () => {
      if (!child?.pid) return
      if (platform === 'win32') {
        try {
          const killer = this.spawnImpl('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false })
          killer?.on?.('error', () => { try { child.kill() } catch { /* ignore */ } })
        } catch {
          try { child.kill() } catch { /* ignore */ }
        }
      } else {
        try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* ignore */ } }
        killTimer = setTimeout(() => {
          try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* ignore */ } }
        }, this.killGraceMs)
        killTimer.unref?.()
      }
    }
    const abort = () => {
      cancelled = true
      kill()
    }
    if (ctx.signal) {
      if (ctx.signal.aborted) abort()
      else ctx.signal.addEventListener('abort', abort, { once: true })
    }
    const timeout = setTimeout(() => { timedOut = true; kill() }, Math.max(1000, Number(ctx.commandTimeoutMs) || this.commandTimeoutMs))
    timeout.unref?.()
    const exitCode = await new Promise(resolve => {
      child.once('error', error => {
        stderr = append(stderr, String(error?.message || error))
        resolve(-1)
      })
      child.stdout?.on('data', chunk => { const text = chunk.toString(); stdout = append(stdout, text); ctx.onOutput?.(text, 'stdout') })
      child.stderr?.on('data', chunk => { const text = chunk.toString(); stderr = append(stderr, text); ctx.onOutput?.(text, 'stderr') })
      child.once('close', code => resolve(code ?? (cancelled ? 130 : 1)))
    })
    clearTimeout(timeout)
    if (killTimer) clearTimeout(killTimer)
    if (ctx.signal) ctx.signal.removeEventListener('abort', abort)
    const output = combinedOutput(stdout, stderr)
    const result = {
      ok: exitCode === 0 && !cancelled && !timedOut,
      exitCode,
      cancelled,
      timedOut,
      output: output.text,
      truncated: output.truncated,
      command,
    }
    await this.audit({
      ...ctx,
      actionType: 'command',
      target: command,
      detail: `exit=${exitCode}${timedOut ? ' timedOut' : ''}${output.text ? `\n${output.text.slice(0, 1500)}` : ''}`,
      decision: decisionMeta.decision,
    })
    if (cancelled) return { ...result, ok: false, error: 'Command cancelled.' }
    return result
  }

  async writeFile(args, ctx, decisionMeta) {
    const content = String(args.content ?? '')
    if (Buffer.byteLength(content, 'utf8') > MAX_READ_BYTES) throw toolError('TOOL_INVALID_ARGS', 'File content exceeds the 2 MB limit.')
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const target = await resolveWorkspaceTarget(rootReal, String(args.path || ''), { platform: this.platform })
    const existed = fs.existsSync(target)
    if (existed) {
      const stat = await fsp.stat(target)
      if (!stat.isFile()) throw toolError('TOOL_INVALID_PATH', 'Target exists and is not a regular file.')
    }
    await fsp.mkdir(path.dirname(target), { recursive: true })
    let backupPath = null
    if (existed) {
      try {
        if (typeof ctx.createBackup === 'function') {
          const backup = await ctx.createBackup(target)
          backupPath = backup ? backup.absolutePath || backup.id || null : null
        } else {
          const backupDir = path.join(rootReal, '.nova', 'backups', new Date().toISOString().replace(/[:.]/g, '-'))
          await fsp.mkdir(backupDir, { recursive: true })
          const relative = path.relative(rootReal, target)
          backupPath = path.join(backupDir, relative)
          await fsp.mkdir(path.dirname(backupPath), { recursive: true })
          await fsp.copyFile(target, backupPath)
        }
      } catch {
        backupPath = null
      }
    }
    const temporary = `${target}.nova-${crypto.randomUUID()}.tmp`
    await fsp.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' })
    await fsp.rename(temporary, target)
    const result = {
      ok: true,
      path: path.relative(rootReal, target).replaceAll(path.sep, '/'),
      bytes: Buffer.byteLength(content, 'utf8'),
      created: !existed,
      overwritten: existed,
      backup: backupPath,
    }
    await this.audit({ ...ctx, actionType: 'file_write', target: result.path, detail: `${existed ? 'Overwrote' : 'Created'} ${result.bytes} bytes.`, decision: decisionMeta.decision })
    return result
  }

  async deletePath(args, ctx, decisionMeta) {
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const target = await resolveWorkspaceTarget(rootReal, String(args.path || ''), { platform: this.platform })
    const relative = path.relative(rootReal, target).replaceAll(path.sep, '/')
    if (!relative || relative === '.') throw toolError('TOOL_INVALID_PATH', 'Refusing to delete the workspace root.')
    const stat = await fsp.lstat(target).catch(() => null)
    if (!stat) throw toolError('TOOL_NOT_FOUND', `${relative} does not exist.`)
    let backup = null
    if (stat.isFile() && typeof ctx.createBackup === 'function') {
      try { backup = await ctx.createBackup(target) } catch { backup = null }
    }
    await fsp.rm(target, { recursive: true, force: true })
    const result = { ok: true, path: relative, type: stat.isDirectory() ? 'directory' : 'file', backup: backup ? backup.id || backup.absolutePath || true : null }
    await this.audit({ ...ctx, actionType: 'file_delete', target: relative, detail: `Deleted ${result.type}.`, decision: decisionMeta.decision })
    return result
  }

  async makeDirectory(args, ctx, decisionMeta) {
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const target = await resolveWorkspaceTarget(rootReal, String(args.path || ''), { platform: this.platform })
    await fsp.mkdir(target, { recursive: true })
    const relative = path.relative(rootReal, target).replaceAll(path.sep, '/')
    await this.audit({ ...ctx, actionType: 'directory_create', target: relative, detail: 'Created directory.', decision: decisionMeta.decision })
    return { ok: true, path: relative, created: true }
  }

  async readFile(args, _ctx) {
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const target = await resolveWorkspaceTarget(rootReal, String(args.path || ''), { platform: this.platform })
    const stat = await fsp.stat(target)
    if (!stat.isFile()) throw toolError('TOOL_INVALID_PATH', 'Path is not a file.')
    if (stat.size > MAX_READ_BYTES) throw toolError('TOOL_TOO_LARGE', 'File exceeds the 2 MB read limit.')
    const content = await fsp.readFile(target, 'utf8')
    return { ok: true, path: path.relative(rootReal, target).replaceAll(path.sep, '/'), content, bytes: Buffer.byteLength(content, 'utf8') }
  }

  async listFiles(args, _ctx) {
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const target = args.path ? await resolveWorkspaceTarget(rootReal, String(args.path), { allowRoot: true, platform: this.platform }) : rootReal
    const stat = await fsp.stat(target)
    if (!stat.isDirectory()) throw toolError('TOOL_INVALID_PATH', 'Path is not a directory.')
    const entries = []
    const walk = async (current, depth) => {
      if (depth > 6 || entries.length >= 400) return
      for (const entry of (await fsp.readdir(current, { withFileTypes: true })).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))) {
        if (entries.length >= 400) break
        if (['node_modules', '.git', 'dist', 'build'].includes(entry.name)) continue
        const full = path.join(current, entry.name)
        entries.push({ path: path.relative(rootReal, full).replaceAll(path.sep, '/'), type: entry.isDirectory() ? 'directory' : 'file' })
        if (entry.isDirectory()) await walk(full, depth + 1)
      }
    }
    await walk(target, 0)
    return { ok: true, path: path.relative(rootReal, target).replaceAll(path.sep, '/') || '.', entries }
  }

  async screenshot(args, ctx) {
    if (!this.captureScreenshot) throw toolError('SCREENSHOT_UNAVAILABLE', 'Screen capture is unavailable in this environment.')
    const rootReal = await fsp.realpath(this.workspaceRoot)
    const outputDir = args.outputDir ? String(args.outputDir) : '.nova/screenshots'
    const result = await takeScreenshot({ projectRoot: rootReal, capture: this.captureScreenshot, outputDir, fileName: args.fileName })
    await this.audit({ ...ctx, actionType: 'screenshot', target: result.path, detail: `Captured ${result.width || '?'}x${result.height || '?'} screenshot (${result.bytes} bytes).`, decision: ctx.mode === 'allow_all' ? 'allowed_all' : 'allowed' })
    return { ok: true, ...result }
  }

  async execute(toolName, args = {}, ctx = {}) {
    const name = String(toolName || '')
    const input = args && typeof args === 'object' ? args : {}
    const scoped = { ...ctx, workspaceRoot: this.workspaceRoot }
    if (name === 'run_command' || name === 'write_file' || name === 'delete_path' || name === 'make_directory') {
      const approved = await this.authorize(name, input, scoped)
      if (scoped.mode !== ctx.mode) ctx.mode = scoped.mode
      const decisionMeta = { decision: ctx.mode === 'allow_all' ? 'allowed_all' : approved.mode === 'allow_all' ? 'allowed_all' : 'allowed' }
      if (!approved.approved) return { ok: false, denied: true, error: 'The user denied this action.' }
      if (name === 'run_command') return this.runCommand(input, scoped, decisionMeta)
      if (name === 'write_file') return this.writeFile(input, scoped, decisionMeta)
      if (name === 'delete_path') return this.deletePath(input, scoped, decisionMeta)
      return this.makeDirectory(input, scoped, decisionMeta)
    }
    if (name === 'read_file' || name === 'list_files' || name === 'screenshot') {
      const target = name === 'screenshot'
        ? path.resolve(this.workspaceRoot, String(input.outputDir || '.nova/screenshots'))
        : path.resolve(this.workspaceRoot, String(input.path || ''))
      const permission = this.permissionEngine.checkPath(target, { workspaceRoot: this.workspaceRoot })
      if (!permission.allowed) {
        await this.audit({ ...scoped, actionType: name, target: String(input.path || input.outputDir || ''), detail: permission.reason, decision: 'blocked' })
        throw toolError('PROTECTED_PATH', permission.reason || 'This path is blocked by protected paths.')
      }
      if (name === 'read_file') return this.readFile(input, scoped)
      if (name === 'list_files') return this.listFiles(input, scoped)
      return this.screenshot(input, scoped)
    }
    if (name === 'git_snapshot') {
      if (typeof ctx.createSnapshot !== 'function') throw toolError('SNAPSHOT_UNAVAILABLE', 'Git snapshots are not available.')
      const snapshot = await ctx.createSnapshot()
      await this.audit({ ...scoped, actionType: 'git_snapshot', target: snapshot.ref || snapshot.commitSha || '', detail: snapshot.available ? `Snapshot created (${snapshot.method}).` : (snapshot.reason || 'Snapshot unavailable'), decision: 'allowed' })
      return { ok: Boolean(snapshot.available), ...snapshot }
    }
    throw toolError('TOOL_UNKNOWN', `Unknown tool: ${name || '(empty)'}`)
  }
}

function createToolExecutor(options) {
  return new ToolExecutor(options)
}

module.exports = { MAX_OUTPUT_BYTES, MAX_READ_BYTES, ToolExecutor, createToolExecutor, resolveWorkspaceTarget, toolError }
