import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAgentCliBridgeManager } from '../electron/agent-cli-bridge.cjs'

const realpath = (target: string): string => (fs.realpathSync.native ? fs.realpathSync.native(target) : fs.realpathSync(target))
const tempDirs: string[] = []
function tempDir(prefix = 'nova-bridge-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const NODE_BIN = realpath(process.execPath)

// Tiny JSON-RPC 2.0 line-delimited echo server used as a fake agent CLI.
const SERVER_SCRIPT = `
const readline=require('node:readline'),fs=require('node:fs');
const marker=process.argv[1];
const send=value=>process.stdout.write(JSON.stringify(value)+'\\n');
const rl=readline.createInterface({input:process.stdin});
rl.on('close',()=>process.exit(0));
rl.on('line',line=>{
 if(!line.trim())return;
 const msg=JSON.parse(line);
 const reply=result=>send({jsonrpc:'2.0',id:msg.id,result});
 if(msg.method==='initialize')return reply({protocolVersion:'1.0',cli:msg.params&&msg.params.cli});
 if(msg.method==='ping')return reply({pong:true,env:{openai:process.env.OPENAI_API_KEY||null,github:process.env.GITHUB_TOKEN||null,bridge:process.env.NOVA_LAB_BRIDGE_MODE||null},argv:process.argv.slice(1),pid:process.pid});
 if(msg.method==='shutdown'){fs.writeFileSync(marker,'shutdown');reply({ok:true});return setTimeout(()=>process.exit(0),30)}
 if(msg.method==='fail')return send({jsonrpc:'2.0',id:msg.id,error:{code:-32000,message:'boom'}});
 if(msg.method==='chat'){
  const text=msg.params.messages[0].content;
  if(text==='timeout'||text==='abort')return;
  if(text==='noisy'){process.stdout.write('not-json diagnostic\\n');return reply({text:'recovered'})}
  send({jsonrpc:'2.0',method:'chat.delta',params:{requestId:msg.id,text:'Hello '}});
  return setTimeout(()=>{send({jsonrpc:'2.0',method:'chat.delta',params:{requestId:msg.id,text:'world'}});reply({text:'Hello world'})},15);
 }
 if(msg.method==='hang')return;
 send({jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'unknown method'}});
});
`

type FakeCli = { id: string; name: string; providerType: string; binaryPath: string; version: string; args: string[]; allowedRoots: string[] }

function fakeCli(marker: string, overrides: Partial<FakeCli> = {}): FakeCli {
  return {
    id: 'echo',
    name: 'Echo CLI',
    providerType: 'codex-cli',
    binaryPath: NODE_BIN,
    version: '1.0.0',
    args: ['-e', SERVER_SCRIPT, marker, '--nova-lab-bridge'],
    allowedRoots: [path.dirname(NODE_BIN)],
    ...overrides,
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition.')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

function spawnRecorder() {
  const children: ChildProcess[] = []
  const calls: { command: string; args: string[]; options: Record<string, unknown> }[] = []
  const spawnImpl = (command: string, args: string[], options: Record<string, unknown>) => {
    calls.push({ command, args, options })
    const child = spawn(command, args, options as never)
    // Only bridge processes belong in `children`; Windows taskkill helpers are
    // recorded in `calls` but must not skew process-count assertions.
    if (command !== 'taskkill.exe') children.push(child)
    return child
  }
  return { calls, children, spawnImpl }
}

describe('Agent CLI bridge manager (fake JSON-RPC server)', () => {
  it('round-trips chat with notifications, reuses one long-lived process, strips credentials, and shuts down cleanly', async () => {
    const marker = path.join(tempDir(), 'shutdown.marker')
    const { calls, children, spawnImpl } = spawnRecorder()
    const env = { ...process.env, OPENAI_API_KEY: 'sk-secret', GITHUB_TOKEN: 'ghp_secret', ANTHROPIC_API_KEY: 'ak-secret' }
    const authorize = vi.fn(async (_meta: Record<string, unknown>) => true)
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker),
      authorize,
      spawnImpl,
      platform: process.platform,
      env,
      clientVersion: '0.6.0',
      shutdownTimeoutMs: 800,
      killGraceMs: 200,
    })
    try {
      const deltas: string[] = []
      const first = await manager.chat('echo', {
        messages: [{ role: 'user', content: 'hi' }],
        cwd: process.cwd(),
        onDelta: chunk => deltas.push(chunk),
      })
      expect(first).toEqual({ text: 'Hello world' })
      expect(deltas.join('')).toBe('Hello world')
      expect(children).toHaveLength(1)
      expect(manager.bridges.size).toBe(1)
      expect(authorize).toHaveBeenCalledTimes(1)
      expect(authorize.mock.calls[0][0]).toMatchObject({
        id: 'echo',
        name: 'Echo CLI',
        binaryPath: NODE_BIN,
        version: '1.0.0',
        args: expect.arrayContaining(['--nova-lab-bridge']),
        protocolVersion: '1.0',
      })
      expect(calls[0].options).toMatchObject({ shell: false, windowsHide: true, detached: process.platform !== 'win32' })
      const spawnedEnv = calls[0].options.env as Record<string, string>
      expect(spawnedEnv.NOVA_LAB_BRIDGE_MODE).toBe('1')
      expect(spawnedEnv.OPENAI_API_KEY).toBeUndefined()
      expect(spawnedEnv.GITHUB_TOKEN).toBeUndefined()
      expect(spawnedEnv.ANTHROPIC_API_KEY).toBeUndefined()
      expect(calls[0].args.slice(-2)).toEqual([marker, '--nova-lab-bridge'])

      const recalled = await manager.chat('echo', { messages: [{ role: 'user', content: 'again' }], cwd: process.cwd() })
      expect(recalled.text).toBe('Hello world')
      expect(children).toHaveLength(1)
      expect(authorize).toHaveBeenCalledTimes(1)

      const ping = await manager.ping('echo')
      expect(ping).toMatchObject({ pong: true, env: { openai: null, github: null, bridge: '1' } })
      expect(ping.argv).toContain(marker)
      expect(ping.argv).toContain('--nova-lab-bridge')
      expect(ping.pid).toBeGreaterThan(0)

      const noisy = await manager.chat('echo', { messages: [{ role: 'user', content: 'noisy' }], cwd: process.cwd() })
      expect(noisy.text).toBe('recovered')

      await manager.shutdown()
      expect(manager.bridges.size).toBe(0)
      expect(fs.readFileSync(marker, 'utf8')).toBe('shutdown')
      await waitFor(() => children[0].exitCode !== null || children[0].signalCode !== null)
    } finally {
      manager.disposeAll()
    }
  }, 15000)

  it('requires approval before the first spawn and caches it per CLI path and version for the app session', async () => {
    const marker = path.join(tempDir(), 'approval.marker')
    let version = '1.0.0'
    const { calls, spawnImpl } = spawnRecorder()
    const denied = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker, { version }),
      authorize: async () => false,
      spawnImpl,
      platform: process.platform,
    })
    await expect(denied.chat('echo', { messages: [{ role: 'user', content: 'hi' }], cwd: process.cwd() })).rejects.toMatchObject({ code: 'CLI_APPROVAL_DENIED' })
    expect(calls).toHaveLength(0)
    expect(denied.bridges.size).toBe(0)

    const authorize = vi.fn(async (_meta: Record<string, unknown>) => true)
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker, { version }),
      authorize,
      spawnImpl,
      platform: process.platform,
      shutdownTimeoutMs: 500,
      killGraceMs: 100,
    })
    try {
      await manager.chat('echo', { messages: [{ role: 'user', content: 'one' }], cwd: process.cwd() })
      expect(authorize).toHaveBeenCalledTimes(1)
      await manager.shutdown()
      await manager.chat('echo', { messages: [{ role: 'user', content: 'two' }], cwd: process.cwd() })
      expect(authorize).toHaveBeenCalledTimes(1)
      await manager.shutdown()
      version = '2.0.0'
      await manager.chat('echo', { messages: [{ role: 'user', content: 'three' }], cwd: process.cwd() })
      expect(authorize).toHaveBeenCalledTimes(2)
      expect(authorize.mock.calls[1][0]).toMatchObject({ version: '2.0.0', binaryPath: NODE_BIN })
      await manager.shutdown()
    } finally {
      manager.disposeAll()
    }
  }, 15000)

  it('disposes a timed-out request, reports CLI_TIMEOUT, and allows a fresh bridge afterwards', async () => {
    const marker = path.join(tempDir(), 'timeout.marker')
    const { children, spawnImpl } = spawnRecorder()
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker),
      authorize: async () => true,
      spawnImpl,
      platform: process.platform,
      shutdownTimeoutMs: 500,
      killGraceMs: 100,
    })
    try {
      await expect(manager.chat('echo', { messages: [{ role: 'user', content: 'timeout' }], cwd: process.cwd(), timeoutMs: 120 })).rejects.toMatchObject({ code: 'CLI_TIMEOUT' })
      expect(manager.bridges.size).toBe(0)
      await waitFor(() => children[0].exitCode !== null || children[0].signalCode !== null)
      const ping = await manager.ping('echo', { timeoutMs: 4000 })
      expect(ping.pong).toBe(true)
      expect(children).toHaveLength(2)
      await manager.shutdown()
    } finally {
      manager.disposeAll()
    }
  }, 15000)

  it('aborts in-flight requests through the external signal and disposes the bridge', async () => {
    const marker = path.join(tempDir(), 'abort.marker')
    const { children, spawnImpl } = spawnRecorder()
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker),
      authorize: async () => true,
      spawnImpl,
      platform: process.platform,
      shutdownTimeoutMs: 500,
      killGraceMs: 100,
    })
    try {
      const controller = new AbortController()
      const pending = manager.chat('echo', { messages: [{ role: 'user', content: 'abort' }], cwd: process.cwd(), signal: controller.signal, timeoutMs: 5000 })
      setTimeout(() => controller.abort(), 60)
      await expect(pending).rejects.toMatchObject({ code: 'CLI_ABORTED' })
      expect(manager.bridges.size).toBe(0)
      await waitFor(() => children[0].exitCode !== null || children[0].signalCode !== null)
      const ping = await manager.ping('echo', { timeoutMs: 4000 })
      expect(ping.pong).toBe(true)
      expect(children).toHaveLength(2)
      await manager.shutdown()
    } finally {
      manager.disposeAll()
    }
  }, 15000)

  it('surfaces JSON-RPC errors without killing the bridge and reports unavailable CLIs', async () => {
    const marker = path.join(tempDir(), 'errors.marker')
    const { children, spawnImpl } = spawnRecorder()
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => fakeCli(marker),
      authorize: async () => true,
      spawnImpl,
      platform: process.platform,
      shutdownTimeoutMs: 500,
      killGraceMs: 100,
    })
    try {
      await expect(manager.request('echo', 'fail')).rejects.toMatchObject({ code: 'CLI_RPC_ERROR', rpcCode: -32000 })
      const ping = await manager.ping('echo')
      expect(ping.pong).toBe(true)
      expect(children).toHaveLength(1)
      await expect(manager.request('echo', 'not-a-valid-method name')).rejects.toMatchObject({ code: 'CLI_INVALID_REQUEST' })
      await manager.shutdown()
    } finally {
      manager.disposeAll()
    }

    const unavailableSpawn = vi.fn()
    const unavailableAuthorize = vi.fn(async () => true)
    const unavailable = createAgentCliBridgeManager({
      resolveCli: async () => { throw new Error('Not found on PATH.') },
      authorize: unavailableAuthorize,
      spawnImpl: unavailableSpawn,
      platform: process.platform,
    })
    await expect(unavailable.chat('echo', { messages: [{ role: 'user', content: 'hi' }], cwd: process.cwd() })).rejects.toMatchObject({ code: 'CLI_NOT_AVAILABLE' })
    expect(unavailableSpawn).not.toHaveBeenCalled()
    expect(unavailableAuthorize).not.toHaveBeenCalled()
  }, 15000)

  it('wraps Windows .cmd shims through cmd.exe call with shell false and sanitized environment', async () => {
    const dir = tempDir()
    const shim = path.join(dir, 'claude shim.cmd')
    fs.writeFileSync(shim, '@echo off\r\n')
    const realShim = realpath(shim)
    const spawnCalls: { command: string; args: string[]; options: Record<string, unknown> }[] = []
    let currentChild: ReturnType<typeof createFakeChild> | null = null

    type RequestHandler = (message: { id: number; method: string }, reply: (payload: Record<string, unknown>) => void) => void
    function createFakeChild(onRequest: RequestHandler) {
      const child = new EventEmitter() as EventEmitter & {
        stdout: PassThrough
        stderr: PassThrough
        stdin: { destroyed: boolean; write: (frame: string) => void; on: () => void }
        pid: number
        killed: boolean
        exitCode: number | null
        kill: () => void
      }
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      child.pid = 4242
      child.killed = false
      child.exitCode = null
      child.stdin = {
        destroyed: false,
        write(frame: string) {
          const message = JSON.parse(frame)
          onRequest(message, payload => {
            process.nextTick(() => {
              if (child.stdin.destroyed) return
              child.stdout.write(`${JSON.stringify(payload)}\n`)
            })
          })
        },
        on() {},
      }
      child.kill = () => {
        if (child.killed) return
        child.killed = true
        child.exitCode = 0
        child.emit('close', 0, null)
      }
      return child
    }

    const spawnImpl = (command: string, args: string[], options: Record<string, unknown>) => {
      spawnCalls.push({ command, args, options })
      if (command === 'taskkill.exe') {
        process.nextTick(() => currentChild?.kill())
        return Object.assign(new EventEmitter(), { pid: 9999 })
      }
      currentChild = createFakeChild((message, reply) => {
        if (message.method === 'initialize') {
          reply({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '1.0' } })
          return
        }
        if (message.method === 'ping') {
          reply({ jsonrpc: '2.0', id: message.id, result: { pong: true } })
          return
        }
        if (message.method === 'shutdown') {
          reply({ jsonrpc: '2.0', id: message.id, result: { ok: true } })
          return
        }
        // "hang" intentionally never replies.
      })
      return currentChild
    }

    const authorize = vi.fn(async (_meta: Record<string, unknown>) => true)
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => ({
        id: 'claude',
        name: 'Claude Code',
        providerType: 'claude-cli',
        binaryPath: shim,
        version: '2.0.0',
        args: ['--nova-lab-bridge'],
        allowedRoots: [dir],
      }),
      authorize,
      spawnImpl,
      platform: 'win32',
      comSpec: 'C:\\Windows\\System32\\cmd.exe',
      env: { Path: dir, SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\System32\\cmd.exe', OPENAI_API_KEY: 'sk-secret' },
      shutdownTimeoutMs: 300,
      killGraceMs: 50,
    })
    try {
      await manager.ping('claude')
      expect(authorize).toHaveBeenCalledTimes(1)
      const launch = spawnCalls[0]
      expect(launch.command).toBe('C:\\Windows\\System32\\cmd.exe')
      expect(launch.args.slice(0, 4)).toEqual(['/d', '/s', '/v:off', '/c'])
      expect(launch.args[4]).toBe(`call "${realShim}" --nova-lab-bridge`)
      expect(launch.options).toMatchObject({ shell: false, windowsHide: true, detached: false, cwd: realpath(process.cwd()) })
      const env = launch.options.env as Record<string, string>
      expect(env).toMatchObject({ Path: dir, SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\System32\\cmd.exe', NOVA_LAB_BRIDGE_MODE: '1' })
      expect(env.OPENAI_API_KEY).toBeUndefined()

      await expect(manager.request('claude', 'hang', {}, { timeoutMs: 40 })).rejects.toMatchObject({ code: 'CLI_TIMEOUT' })
      expect(manager.bridges.size).toBe(0)
      await waitFor(() => spawnCalls.some(call => call.command === 'taskkill.exe'))
      const taskkill = spawnCalls.find(call => call.command === 'taskkill.exe')
      expect(taskkill?.args).toEqual(['/PID', '4242', '/T', '/F'])
      expect(taskkill?.options).toMatchObject({ shell: false, windowsHide: true })
    } finally {
      manager.disposeAll()
    }
  }, 15000)

  it('deduplicates concurrent bridge creation requests', async () => {
    const marker = path.join(tempDir(), 'concurrent.marker')
    const { children, spawnImpl } = spawnRecorder()
    let resolveCount = 0
    const manager = createAgentCliBridgeManager({
      resolveCli: async () => {
        resolveCount += 1
        await new Promise(resolve => setTimeout(resolve, 20))
        return fakeCli(marker)
      },
      authorize: async () => true,
      spawnImpl,
      platform: process.platform,
      shutdownTimeoutMs: 500,
      killGraceMs: 100,
    })
    try {
      const [a, b] = await Promise.all([manager.ping('echo'), manager.ping('echo')])
      expect(a.pong).toBe(true)
      expect(b.pong).toBe(true)
      expect(children).toHaveLength(1)
      expect(resolveCount).toBeGreaterThanOrEqual(1)
      await manager.shutdown()
    } finally {
      manager.disposeAll()
    }
  }, 15000)
})
