import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  MAX_WRITE_CHARS,
  PERSISTED_OUTPUT_LIMIT,
  boundedPersistedOutput,
  clampInt,
  createTerminalPtyService,
  normalizeExit,
  resolvePtyCwd,
  shellSpec,
} from '../electron/terminal-pty.cjs'
import { redactTerminalLog } from '../electron/phase4-services.cjs'

const realpath = (target: string): string => (fs.realpathSync.native ? fs.realpathSync.native(target) : fs.realpathSync(target))
const tempDirs: string[] = []
function tempDir(prefix = 'nova-pty-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function waitForCondition(predicate: () => boolean, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      if (predicate()) {
        resolve()
        return
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('Timed out waiting for the PTY condition.'))
        return
      }
      setTimeout(tick, 25)
    }
    tick()
  })
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<Error> {
  let caught: unknown
  try {
    await promise
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(Error)
  expect((caught as { code?: string }).code).toBe(code)
  return caught as Error
}

describe('terminal shell specs', () => {
  it('builds fixed profile arguments for Windows, WSL, and POSIX shells', () => {
    expect(shellSpec('powershell', { platform: 'win32' })).toEqual({ executable: 'powershell.exe', args: ['-NoLogo', '-NoProfile'], display: 'powershell.exe -NoLogo -NoProfile' })
    expect(shellSpec('cmd', { platform: 'win32', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' } })).toEqual({ executable: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], display: 'C:\\Windows\\System32\\cmd.exe /d' })
    expect(shellSpec('wsl', { platform: 'win32', distro: 'Ubuntu-24.04' })).toEqual({ executable: 'wsl.exe', args: ['--distribution', 'Ubuntu-24.04'], display: 'wsl.exe --distribution Ubuntu-24.04' })
    expect(shellSpec('bash', { platform: 'linux', existsSync: () => true })).toMatchObject({ executable: '/bin/bash', args: ['--noprofile', '--norc', '-i'] })
    expect(shellSpec('bash', { platform: 'android', existsSync: () => false })).toMatchObject({ executable: '/bin/sh', args: ['-i'] })
  })

  it('rejects unsupported profiles, cross-platform mismatches, and unsafe WSL distribution names', () => {
    expect(() => shellSpec('fish', { platform: 'linux' })).toThrow(/supported terminal profile/i)
    expect(() => shellSpec('powershell', { platform: 'linux' })).toThrow(/require the Windows desktop runtime/i)
    expect(() => shellSpec('wsl', { platform: 'linux' })).toThrow(/require the Windows desktop runtime/i)
    expect(() => shellSpec('bash', { platform: 'win32' })).toThrow(/not available on Windows/i)
    for (const distro of ['', 'bad distro;rm', 'a'.repeat(81), 'x&calc']) {
      expect(() => shellSpec('wsl', { platform: 'win32', distro })).toThrow(/installed WSL distribution/i)
    }
  })
})

describe('PTY working directory resolution', () => {
  it('uses the canonical project root when no workspace is selected', async () => {
    const project = tempDir('nova-project-')
    const result = await resolvePtyCwd({ projectRoot: project })
    expect(result).toEqual({ cwd: realpath(project), projectRoot: realpath(project), workspace: false, outsideProjectRoot: false })
  })

  it('accepts project-contained agent workspaces without an outside warning', async () => {
    const project = tempDir('nova-project-')
    const worktree = path.join(project, 'worktrees', 'run-1')
    fs.mkdirSync(worktree, { recursive: true })
    const result = await resolvePtyCwd({ projectRoot: project, workspaceRoot: worktree })
    expect(result).toMatchObject({ cwd: realpath(worktree), workspace: true, outsideProjectRoot: false })
  })

  it('allows registered active agent workspaces outside the project and flags them for explicit approval', async () => {
    const project = tempDir('nova-project-')
    const outside = tempDir('nova-agent-workspace-')
    await expect(resolvePtyCwd({ projectRoot: project, workspaceRoot: outside })).rejects.toMatchObject({ code: 'WORKSPACE_NOT_ACTIVE' })
    const result = await resolvePtyCwd({ projectRoot: project, workspaceRoot: outside, activeWorkspaceRoots: [outside] })
    expect(result).toEqual({ cwd: realpath(outside), projectRoot: realpath(project), workspace: true, outsideProjectRoot: true })
  })

  it.skipIf(process.platform === 'win32')('rejects a symlink inside the project that resolves outside, even to an active workspace', async () => {
    const project = tempDir('nova-project-')
    const outside = tempDir('nova-agent-workspace-')
    const link = path.join(project, 'escape')
    fs.symlinkSync(outside, link)
    const error = await expectCode(resolvePtyCwd({ projectRoot: project, workspaceRoot: link, activeWorkspaceRoots: [outside] }), 'WORKSPACE_SYMLINK_ESCAPE')
    expect(error.message).toMatch(/symbolic link/i)
  })

  it('rejects relative, missing, non-directory, and missing-project paths', async () => {
    const project = tempDir('nova-project-')
    const file = path.join(project, 'file.txt')
    fs.writeFileSync(file, 'x')
    await expect(resolvePtyCwd({ projectRoot: project, workspaceRoot: 'relative/path' })).rejects.toMatchObject({ code: 'WORKSPACE_INVALID' })
    await expect(resolvePtyCwd({ projectRoot: '', workspaceRoot: '' })).rejects.toMatchObject({ code: 'WORKSPACE_NOT_FOUND' })
    await expect(resolvePtyCwd({ projectRoot: path.join(project, 'missing') })).rejects.toMatchObject({ code: 'WORKSPACE_NOT_FOUND' })
    await expect(resolvePtyCwd({ projectRoot: project, workspaceRoot: path.join(project, 'missing') })).rejects.toMatchObject({ code: 'WORKSPACE_NOT_FOUND' })
    await expect(resolvePtyCwd({ projectRoot: project, workspaceRoot: file })).rejects.toMatchObject({ code: 'WORKSPACE_NOT_DIRECTORY' })
  })
})

describe('PTY output persistence helpers', () => {
  it('bounds and redacts persisted output snapshots', () => {
    const snapshot = boundedPersistedOutput(`API_KEY=super-secret\nAuthorization: Bearer token-value\n${'x'.repeat(PERSISTED_OUTPUT_LIMIT + 500)}`, { redact: redactTerminalLog })
    expect(snapshot.length).toBe(PERSISTED_OUTPUT_LIMIT)
    const small = boundedPersistedOutput('API_KEY=super-secret\npassword: "hello world"\nReady', { redact: redactTerminalLog })
    expect(small).not.toContain('super-secret')
    expect(small).not.toContain('hello world')
    expect(small).toContain('API_KEY=[REDACTED]')
    expect(small).toContain('Ready')
    expect(clampInt(999, 20, 500, 100)).toBe(500)
    expect(clampInt(Number.NaN, 20, 500, 100)).toBe(100)
    expect(normalizeExit({ exitCode: 3, signal: null })).toEqual({ exitCode: 3, signal: null, error: '' })
    expect(normalizeExit({ error: new Error('spawn failed') })).toMatchObject({ exitCode: null, error: 'spawn failed' })
  })
})

describe.skipIf(process.platform === 'win32')('real PTY sessions through node-pty', () => {
  it('spawns a shell, captures live output, resizes, and reports the exit status', async () => {
    const dir = tempDir()
    const exits: Record<string, { exitCode: number | null; status: string; output: string }> = {}
    const service = createTerminalPtyService({
      platform: 'linux',
      env: process.env,
      onOutput: () => {},
      onExit: (event: { id: string; exitCode: number | null; status: string; output: string }) => {
        exits[event.id] = event
      },
      maxSessions: 2,
    })
    try {
      const opened = service.open({ id: 'live', projectId: 'proj', cwd: dir, profile: 'bash', cols: 80, rows: 24 })
      expect(opened).toMatchObject({ id: 'live', projectId: 'proj', profile: 'bash', cwd: realpath(dir), status: 'running', cols: 80, rows: 24 })
      expect(opened.pid).toBeGreaterThan(0)
      expect(service.size).toBe(1)
      expect(service.list()).toHaveLength(1)

      service.write('live', "printf 'NOVA_PTY_%s\\n' READY\n")
      await waitForCondition(() => /NOVA_PTY_READY/.test(service.outputFor('live')))
      expect(service.outputFor('live')).toContain('NOVA_PTY_READY')

      expect(service.resize('live', 40, 12)).toEqual({ cols: 40, rows: 12 })
      expect(service.resize('live', 1, 1)).toEqual({ cols: 20, rows: 5 })
      expect(service.get('live')).toMatchObject({ cols: 20, rows: 5 })

      service.write('live', "printf 'NOVA_SECOND_%s\\n' OK\n")
      await waitForCondition(() => /NOVA_SECOND_OK/.test(service.outputFor('live')))

      service.write('live', "printf 'API_KEY=%s\\n' supersecretvalue\nexit 7\n")
      await waitForCondition(() => Boolean(exits.live), 10000)
      expect(exits.live.exitCode).toBe(7)
      expect(exits.live.status).toBe('failed')
      expect(exits.live.output).toContain('NOVA_PTY_READY')
      expect(exits.live.output).toContain('NOVA_SECOND_OK')
      expect(exits.live.output).toContain('API_KEY=supersecretvalue')
      expect(boundedPersistedOutput(exits.live.output, { redact: redactTerminalLog })).not.toContain('supersecretvalue')
      expect(service.size).toBe(0)
      expect(() => service.write('live', 'x')).toThrow(/no longer running/i)
    } finally {
      service.disposeAll({ status: 'stopped' })
    }
  }, 20000)

  it('enforces session limits, validates input, and stops a running PTY cleanly', async () => {
    const dir = tempDir()
    const exits: { id: string; status: string }[] = []
    const service = createTerminalPtyService({
      platform: 'linux',
      env: process.env,
      maxSessions: 1,
      onOutput: () => {},
      onExit: (event: { id: string; status: string }) => exits.push(event),
    })
    try {
      expect(() => service.open({ id: 'bad', cwd: path.join(dir, 'missing'), profile: 'bash' })).toThrow(/does not exist or cannot be resolved/i)
      const opened = service.open({ id: 'one', cwd: dir, profile: 'bash' })
      expect(opened).toMatchObject({ cols: 100, rows: 30 })
      expect(() => service.open({ id: 'one', cwd: dir, profile: 'bash' })).toThrow(/already exists/i)
      expect(() => service.open({ id: 'two', cwd: dir, profile: 'bash' })).toThrow(/Up to 1 terminal sessions/i)
      expect(() => service.write('one', '')).toThrow(/non-empty/i)
      expect(() => service.write('one', 'x'.repeat(MAX_WRITE_CHARS + 1))).toThrow(/too large/i)
      expect(() => service.resize('missing', 80, 24)).toThrow(/no longer running/i)

      expect(service.close('one', { status: 'stopped' })).toBe(true)
      await waitForCondition(() => exits.some(entry => entry.id === 'one'))
      expect(service.close('one')).toBe(false)
      expect(exits[0].status).toBe('stopped')
      expect(service.size).toBe(0)
    } finally {
      service.disposeAll({ status: 'stopped' })
    }
  }, 20000)

  it('disposes every live PTY with an interrupted status on shutdown', async () => {
    const dir = tempDir()
    const exits: { id: string; status: string }[] = []
    const service = createTerminalPtyService({
      platform: 'linux',
      env: process.env,
      onOutput: () => {},
      onExit: (event: { id: string; status: string }) => exits.push(event),
    })
    try {
      service.open({ id: 'shutdown-check', cwd: dir, profile: 'bash' })
      service.disposeAll({ status: 'interrupted' })
      await waitForCondition(() => exits.some(entry => entry.id === 'shutdown-check'))
      expect(exits.find(entry => entry.id === 'shutdown-check')?.status).toBe('interrupted')
    } finally {
      service.disposeAll({ status: 'stopped' })
    }
  }, 20000)
})
