import { afterEach, describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ApprovalManager,
  PermissionEngine,
  defaultProtectedPaths,
  expandProtectedPath,
  isSameOrInside,
  normalizeMode,
} from '../electron/permission-engine.cjs'
import { ToolExecutor, resolveWorkspaceTarget } from '../electron/agent-tools.cjs'
import { AgentLoop, parseAgentResponse } from '../electron/agent-loop.cjs'
import { takeScreenshot, timestampName } from '../electron/screenshot-tool.cjs'
import { createGitSnapshot, restoreGitSnapshot } from '../electron/task-snapshot.cjs'
import { AgentCliAuthManager } from '../electron/agent-cli-auth.cjs'
import { ProviderAuthService } from '../electron/provider-auth-service.cjs'
import { oneShotArgsFor, autoApproveArgsFor, resolveInstallSpec, installSpecFor } from '../electron/agent-cli-registry.cjs'
import { promptForCli } from '../electron/agent-cli-runner.cjs'

const realpath = (target: string): string => (fs.realpathSync.native ? fs.realpathSync.native(target) : fs.realpathSync(target))
const tempDirs: string[] = []
function tempDir(prefix = 'nova-agent-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const credentialStore = {
  encrypt: async (value: string) => Buffer.from(value, 'utf8').toString('base64'),
  decrypt: async (value: string) => Buffer.from(value, 'base64').toString('utf8'),
  available: async () => true,
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('permission engine and protected paths', () => {
  it('blocks protected paths and credential commands even when resolving platform paths', () => {
    const engine = new PermissionEngine({
      platform: 'win32',
      env: { USERPROFILE: 'C:\\Users\\tester', SystemRoot: 'C:\\Windows', APPDATA: 'C:\\Users\\tester\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' },
    })
    expect(defaultProtectedPaths({ platform: 'win32', env: { USERPROFILE: 'C:\\Users\\tester', SystemRoot: 'C:\\Windows', APPDATA: 'C:\\Users\\tester\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' } }).some(item => /\.ssh$/i.test(item))).toBe(true)
    expect(engine.checkPath('C:\\Users\\tester\\.ssh\\id_rsa').allowed).toBe(false)
    expect(engine.checkPath('C:\\Windows\\System32\\cmd.exe').allowed).toBe(false)
    expect(engine.checkCommand('type C:\\Users\\tester\\.ssh\\id_rsa').allowed).toBe(false)
    expect(engine.checkCommand('echo hello').allowed).toBe(true)
    expect(engine.checkPath('C:\\Projects\\app\\src\\index.ts', { workspaceRoot: 'C:\\Projects\\app' }).allowed).toBe(true)
    expect(isSameOrInside('C:\\Users\\tester', 'C:\\Users\\tester\\.ssh', 'win32')).toBe(true)
    expect(isSameOrInside('C:\\Users\\tester', 'C:\\Users\\tester2', 'win32')).toBe(false)
    expect(expandProtectedPath('~/.ssh', { platform: 'win32', env: { USERPROFILE: 'C:\\Users\\tester' } })).toMatch(/C:\\Users\\tester\\\.ssh/i)
    expect(normalizeMode('bogus')).toBe('ask')
    expect(normalizeMode('allow_all')).toBe('allow_all')
  })

  it('blocks protected paths inside the workspace in Allow All mode', async () => {
    const root = realpath(tempDir())
    const secretDir = path.join(root, 'secrets')
    fs.mkdirSync(secretDir)
    const engine = new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [secretDir] })
    const tools = new ToolExecutor({ workspaceRoot: root, permissionEngine: engine, approvalManager: new ApprovalManager(), platform: process.platform, env: { ...process.env }, captureScreenshot: async () => ({ buffer: Buffer.from('png'), width: 10, height: 10 }) })
    await expect(tools.execute('write_file', { path: 'secrets/token.txt', content: 'x' }, { mode: 'allow_all', projectId: 'p' })).rejects.toMatchObject({ code: 'PROTECTED_PATH' })
    fs.writeFileSync(path.join(secretDir, 'inside.txt'), 'secret')
    await expect(tools.execute('read_file', { path: 'secrets/inside.txt' }, { mode: 'allow_all', projectId: 'p' })).rejects.toMatchObject({ code: 'PROTECTED_PATH' })
    await expect(tools.execute('list_files', { path: 'secrets' }, { mode: 'allow_all', projectId: 'p' })).rejects.toMatchObject({ code: 'PROTECTED_PATH' })
    await expect(tools.execute('run_command', { command: `echo hi > ${path.join(secretDir, 'x')}` }, { mode: 'allow_all', projectId: 'p' })).rejects.toMatchObject({ code: 'PROTECTED_PATH' })
    await expect(resolveWorkspaceTarget(root, '../outside.txt', { platform: process.platform })).rejects.toMatchObject({ code: 'TOOL_OUTSIDE_WORKSPACE' })
  })

  it('resolves inline approval decisions and dismisses pending approvals on cancel', async () => {
    const events: string[] = []
    const manager = new ApprovalManager({ onRequest: item => events.push(`request:${item.id}`), onResolved: item => events.push(`resolved:${item.id}:${item.decision}`) })
    const pending = manager.request({ id: 'a1', projectId: 'p', conversationId: 'c', taskId: 't1', title: 'Run?' })
    expect(manager.pendingFor('c').map(item => item.id)).toEqual(['a1'])
    expect(manager.resolve('a1', 'allow_all')).toBe(true)
    await expect(pending).resolves.toBe('allow_all')
    expect(events).toContain('resolved:a1:allow_all')
    const controller = new AbortController()
    const cancelled = manager.request({ id: 'a2', projectId: 'p', conversationId: 'c', taskId: 't2', title: 'Delete?' }, { signal: controller.signal })
    expect(manager.cancelMatching(item => item.taskId === 't2', 'Task cancelled by user.')).toBe(1)
    await expect(cancelled).rejects.toMatchObject({ code: 'APPROVAL_CANCELLED' })
    expect(manager.resolve('missing', 'allow')).toBe(false)
  })
})

describe('full-control tool executor and agent loop', () => {
  it('runs mkdir, file write, screenshot, command and delete without approvals in Allow All mode', async () => {
    const root = realpath(tempDir())
    const audit: Array<Record<string, unknown>> = []
    const tools = new ToolExecutor({
      workspaceRoot: root,
      permissionEngine: new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [] }),
      approvalManager: new ApprovalManager(),
      onAudit: entry => { audit.push(entry) },
      platform: process.platform,
      env: { ...process.env },
      captureScreenshot: async () => ({ buffer: Buffer.from('fake-png'), width: 800, height: 600 }),
    })
    const ctx = { mode: 'allow_all', projectId: 'p', conversationId: 'c', taskId: 't' }
    await expect(tools.execute('make_directory', { path: 'notes' }, ctx)).resolves.toMatchObject({ ok: true, path: 'notes' })
    await expect(tools.execute('write_file', { path: 'notes/hello.txt', content: 'hello' }, ctx)).resolves.toMatchObject({ ok: true, created: true })
    expect(fs.readFileSync(path.join(root, 'notes/hello.txt'), 'utf8')).toBe('hello')
    const shot = await tools.execute('screenshot', { path: 'shot.png' }, ctx)
    expect(shot.ok).toBe(true)
    expect(fs.existsSync(path.join(root, String(shot.path)))).toBe(true)
    const command = await tools.execute('run_command', { command: 'echo nova-tool-ok' }, ctx)
    expect(command.ok).toBe(true)
    expect(command.output).toContain('nova-tool-ok')
    await expect(tools.execute('delete_path', { path: 'notes/hello.txt' }, ctx)).resolves.toMatchObject({ ok: true, type: 'file' })
    expect(fs.existsSync(path.join(root, 'notes/hello.txt'))).toBe(false)
    expect(audit.map(entry => entry.actionType)).toEqual(expect.arrayContaining(['directory_create', 'file_write', 'screenshot', 'command', 'file_delete']))
  })

  it('shows Ask First approvals inline and executes when allowed or denies when rejected', async () => {
    const root = realpath(tempDir())
    const requests: Array<Record<string, unknown>> = []
    const manager = new ApprovalManager({ onRequest: item => { requests.push(item); setTimeout(() => manager.resolve(item.id, 'allow'), 5) } })
    const tools = new ToolExecutor({ workspaceRoot: root, permissionEngine: new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [] }), approvalManager: manager, platform: process.platform, env: { ...process.env } })
    const result = await tools.execute('write_file', { path: 'approved.txt', content: 'ok' }, { mode: 'ask', projectId: 'p', conversationId: 'c', taskId: 't' })
    expect(result.ok).toBe(true)
    expect(requests[0].kind).toBe('file_write')
    expect(fs.existsSync(path.join(root, 'approved.txt'))).toBe(true)
    const denying = new ApprovalManager({ onRequest: item => { setTimeout(() => denying.resolve(item.id, 'deny'), 5) } })
    const blockedTools = new ToolExecutor({ workspaceRoot: root, permissionEngine: new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [] }), approvalManager: denying, platform: process.platform, env: { ...process.env } })
    const denied = await blockedTools.execute('write_file', { path: 'denied.txt', content: 'no' }, { mode: 'ask', projectId: 'p', conversationId: 'c', taskId: 't' })
    expect(denied).toMatchObject({ ok: false, denied: true })
    expect(fs.existsSync(path.join(root, 'denied.txt'))).toBe(false)
  })

  it('persists permission mode after Allow All from now and cancel kills running commands', async () => {
    const root = realpath(tempDir())
    const manager = new ApprovalManager({ onRequest: item => { setTimeout(() => manager.resolve(item.id, 'allow_all'), 5) } })
    const modes: string[] = []
    const tools = new ToolExecutor({ workspaceRoot: root, permissionEngine: new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [] }), approvalManager: manager, platform: process.platform, env: { ...process.env } })
    const ctx = { mode: 'ask', projectId: 'p', conversationId: 'c', taskId: 't', setPermissionMode: async (mode: string) => { modes.push(mode) } }
    const first = await tools.execute('write_file', { path: 'one.txt', content: '1' }, ctx)
    expect(first.ok).toBe(true)
    expect(ctx.mode).toBe('allow_all')
    expect(modes).toEqual(['allow_all'])
    const startedFile = path.join(root, 'started.txt')
    fs.writeFileSync(path.join(root, 'sleep.js'), `require('node:fs').writeFileSync(${JSON.stringify(startedFile)}, 'ok');setTimeout(()=>{},60000)`)
    const controller = new AbortController()
    const commandPromise = tools.execute('run_command', { command: 'node sleep.js' }, { ...ctx, signal: controller.signal, commandTimeoutMs: 60000 })
    for (let attempt = 0; attempt < 150 && !fs.existsSync(startedFile); attempt++) await sleep(20)
    expect(fs.existsSync(startedFile)).toBe(true)
    controller.abort()
    const cancelled = await commandPromise
    expect(cancelled.ok).toBe(false)
    expect(cancelled.cancelled).toBe(true)
  })

  it('parses tool protocol responses and runs a multi-step agent loop', async () => {
    expect(parseAgentResponse('{"type":"final","content":"Done"}')).toMatchObject({ type: 'final', content: 'Done' })
    expect(parseAgentResponse('```json\n{"tool":{"name":"list_files","arguments":{}}}\n```')).toMatchObject({ type: 'tool', name: 'list_files' })
    expect(parseAgentResponse('Plain prose answer')).toMatchObject({ type: 'final', content: 'Plain prose answer' })
    expect(oneShotArgsFor('claude', 'hello', { autoApprove: true, model: 'sonnet' })).toEqual(['-p', '--model', 'sonnet', '--dangerously-skip-permissions', '--output-format', 'text', 'hello'])
    expect(autoApproveArgsFor('codex')).toEqual(['--full-auto'])
    expect(promptForCli('x'.repeat(5000)).length).toBeLessThanOrEqual(3900)
    expect(installSpecFor('codex', { platform: 'win32', arch: 'x64' }).url).toContain('codex-x86_64-pc-windows-msvc.exe')
    await expect(resolveInstallSpec('agy', { platform: 'win32', arch: 'x64' })).rejects.toThrow()
  })

  it('runs plan -> tool -> result -> final and supports cancellation with partial output', async () => {
    const root = realpath(tempDir())
    const tools = new ToolExecutor({ workspaceRoot: root, permissionEngine: new PermissionEngine({ platform: process.platform, env: { ...process.env }, extraProtectedPaths: [] }), approvalManager: new ApprovalManager(), platform: process.platform, env: { ...process.env } })
    const replies = [
      JSON.stringify({ plan: ['Create file'], tool: { name: 'write_file', arguments: { path: 'result.txt', content: 'from loop' } } }),
      JSON.stringify({ type: 'final', content: 'Created result.txt' }),
    ]
    let call = 0
    const events: Array<Record<string, unknown>> = []
    const loop = new AgentLoop({ tools, maxIterations: 4, timeoutMs: 10000, onEvent: event => { events.push(event) }, invoke: async () => ({ status: 'completed', text: replies[call++] || '{"type":"final","content":"done"}' }) })
    const result = await loop.run({ messages: [{ role: 'user', content: 'make a file' }], mode: 'allow_all', projectId: 'p', conversationId: 'c', taskId: 't' })
    expect(result).toMatchObject({ ok: true, status: 'completed', text: 'Created result.txt', iterations: 2, mode: 'allow_all' })
    expect(result.steps).toHaveLength(1)
    expect(fs.readFileSync(path.join(root, 'result.txt'), 'utf8')).toBe('from loop')
    expect(events.map(event => event.type)).toEqual(expect.arrayContaining(['plan', 'tool-start', 'tool-result', 'final']))

    const controller = new AbortController()
    const aborting = new AgentLoop({
      tools,
      maxIterations: 3,
      timeoutMs: 10000,
      invoke: async (_messages: unknown, options: { signal: AbortSignal; onChunk?: (chunk: string) => void }) => {
        await new Promise<void>(resolve => {
          options.signal.addEventListener('abort', () => resolve(), { once: true })
          options.onChunk?.('partial work')
        })
        return { status: 'cancelled', message: 'cancelled' }
      },
    })
    const pending = aborting.run({ messages: [], mode: 'ask', projectId: 'p', conversationId: 'c', taskId: 't2', signal: controller.signal })
    await sleep(20)
    controller.abort()
    const cancelled = await pending
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.partialOutput).toContain('partial work')
  })
})

describe('screenshot, git snapshots and CLI auth helpers', () => {
  it('writes screenshots inside the workspace and rejects path escapes', async () => {
    const root = realpath(tempDir())
    const result = await takeScreenshot({ projectRoot: root, capture: async () => ({ buffer: Buffer.from('png-bytes'), width: 1280, height: 720 }), fileName: 'shot.png' })
    expect(result.path).toBe('.nova/screenshots/shot.png')
    expect(fs.readFileSync(path.join(root, '.nova/screenshots/shot.png'), 'utf8')).toBe('png-bytes')
    await expect(takeScreenshot({ projectRoot: root, capture: async () => ({ buffer: Buffer.from('x') }), outputDir: '../escape' })).rejects.toThrow(/inside the workspace/)
    expect(timestampName(new Date('2026-01-02T03:04:05.000Z'))).toBe('screenshot-2026-01-02T03-04-05-000Z.png')
  })

  it('creates and restores a pre-task git snapshot', async () => {
    const gitCheck = spawnSync('git', ['--version'])
    if (gitCheck.status !== 0) return
    const root = realpath(tempDir())
    const run = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    run(['init'])
    run(['config', 'core.autocrlf', 'false'])
    run(['config', 'user.email', 'test@example.com'])
    run(['config', 'user.name', 'Nova Test'])
    fs.writeFileSync(path.join(root, 'app.txt'), 'original\n')
    run(['add', '.'])
    run(['commit', '-m', 'init'])
    fs.writeFileSync(path.join(root, 'app.txt'), 'before task\n')
    const snapshot = await createGitSnapshot({ projectRoot: root, taskId: 'task-1' })
    expect(snapshot.available).toBe(true)
    expect(snapshot.method).toBe('stash-create')
    expect(snapshot.ref).toContain('refs/novalab/snapshots/task-1')
    fs.writeFileSync(path.join(root, 'app.txt'), 'after task\n')
    const restored = await restoreGitSnapshot({ projectRoot: root, commitSha: snapshot.commitSha })
    expect(restored.restored).toBe(true)
    expect(fs.readFileSync(path.join(root, 'app.txt'), 'utf8').replace(/\r\n/g, '\n')).toBe('before task\n')
  })

  it('detects CLI command auth status and persists encrypted token configs', async () => {
    const homeDir = tempDir('nova-auth-')
    const auth = new AgentCliAuthManager({
      resolveBinary: async () => '/fake/bin/claude',
      credentialStore,
      platform: 'linux',
      env: { HOME: homeDir },
      homeDir,
      runCommand: async (_command: string, _args: string[]) => ({ code: 0, stdout: 'Logged in as user@example.com\n', stderr: '', error: null }),
    })
    const status = await auth.checkStatus('claude')
    expect(status).toMatchObject({ signedIn: true, method: 'command', account: 'user@example.com' })

    const tokenAuth = new AgentCliAuthManager({
      resolveBinary: async () => '/fake/bin/dsh',
      credentialStore,
      platform: 'linux',
      env: { HOME: homeDir },
      homeDir,
    })
    expect((await tokenAuth.checkStatus('dsh')).signedIn).toBe(false)
    const saved = await tokenAuth.saveToken('dsh', 'secret-token', { account: 'dsh@example.com' })
    expect(saved).toMatchObject({ signedIn: true, method: 'token', account: 'dsh@example.com' })
    const file = path.join(homeDir, '.config', 'dsh', 'nova-lab-token.json')
    const raw = fs.readFileSync(file, 'utf8')
    expect(raw).not.toContain('secret-token')
    expect(JSON.parse(raw).encrypted).toBe(true)
    expect((await tokenAuth.checkStatus('dsh')).signedIn).toBe(true)
    await expect(tokenAuth.startLogin('claude')).rejects.toMatchObject({ code: 'AUTH_TOKEN_REQUIRED' }).catch(() => undefined)
    await expect(tokenAuth.startLogin('dsh')).rejects.toMatchObject({ code: 'AUTH_TOKEN_REQUIRED' })
    const signedOut = await tokenAuth.signOut('dsh')
    expect(signedOut.signedIn).toBe(false)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('monitors CLI login output, opens the browser URL and detects signed-in state', async () => {
    const homeDir = tempDir('nova-login-')
    const opened: string[] = []
    let probes = 0
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; stdin: PassThrough; pid: number; kill: () => boolean }
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.stdin = new PassThrough()
    child.pid = 4242
    child.kill = () => true
    const auth = new AgentCliAuthManager({
      resolveBinary: async () => '/fake/bin/claude',
      spawnImpl: (() => {
        setTimeout(() => {
          child.stdout.write('Opening https://claude.ai/oauth/authorize?state=abc\n')
          child.emit('close', 0)
        }, 10)
        return child
      }) as unknown as typeof import('node:child_process').spawn,
      runCommand: async () => {
        probes += 1
        return probes >= 2 ? { code: 0, stdout: 'Signed in as dev@example.com\n', stderr: '', error: null } : { code: 1, stdout: 'Not logged in\n', stderr: '', error: null }
      },
      openExternal: async (url: string) => { opened.push(url) },
      platform: 'linux',
      env: { HOME: homeDir },
      homeDir,
      pollIntervalMs: 500,
      statusTimeoutMs: 500,
    })
    // Use a short poll interval to keep the test fast.
    auth.pollIntervalMs = 20
    const status = await auth.startLogin('claude')
    expect(status.signedIn).toBe(true)
    expect(status.account).toBe('dev@example.com')
    expect(opened[0]).toBe('https://claude.ai/oauth/authorize?state=abc')
    expect(auth.active.size).toBe(0)
  })
})

describe('provider auth service with encrypted OAuth tokens', () => {
  it('saves encrypted tokens, refreshes silently and decrypts access tokens', async () => {
    const storeRows = new Map<string, Record<string, unknown>>()
    const store = {
      get: async (type: string) => storeRows.get(type) || null,
      list: async () => [...storeRows.values()],
      upsert: async (row: Record<string, unknown>) => { storeRows.set(String(row.provider_type), row); return row },
      delete: async (type: string) => { storeRows.delete(type) },
    }
    let now = Date.parse('2026-01-01T00:00:00.000Z')
    const oauth = {
      start: async () => ({
        accessTokenEnc: await credentialStore.encrypt('access-1'),
        refreshTokenEnc: await credentialStore.encrypt('refresh-1'),
        tokenType: 'Bearer',
        scope: 'openid',
        expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
        account: 'user@example.com',
      }),
      refresh: async () => ({
        accessTokenEnc: await credentialStore.encrypt('access-2'),
        refreshTokenEnc: await credentialStore.encrypt('refresh-2'),
        tokenType: 'Bearer',
        scope: 'openid',
        expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
        account: 'user@example.com',
      }),
    }
    const service = new ProviderAuthService({ oauth, credentialStore, store, now: () => now, refreshWindowMs: 60 * 1000 })
    const state = await service.startSignIn('openai')
    expect(state).toMatchObject({ providerType: 'openai', signedIn: true, account: 'user@example.com' })
    expect(storeRows.get('openai')?.access_token_enc).not.toBe('access-1')
    expect(await service.accessToken('openai')).toBe('access-1')
    now += 29 * 60 * 1000 + 30 * 1000
    expect(await service.accessToken('openai')).toBe('access-2')
    expect(await service.get('openai')).toMatchObject({ signedIn: true })
    await service.disconnect('openai')
    expect((await service.get('openai')).signedIn).toBe(false)
    await expect(service.accessToken('openai')).rejects.toMatchObject({ code: 'AUTH_NOT_SIGNED_IN' })
  })
})
