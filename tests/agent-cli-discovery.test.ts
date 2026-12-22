import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CLI_CATALOG,
  batchArgument,
  chooseBinaryCandidate,
  cliLaunchSpec,
  discoverAgentClis,
  isCliProviderType,
  probeCliVersion,
  sanitizeCliEnv,
} from '../electron/agent-cli-discovery.cjs'

const realpath = (target: string): string => (fs.realpathSync.native ? fs.realpathSync.native(target) : fs.realpathSync(target))
const tempDirs: string[] = []
function tempDir(prefix = 'nova-cli-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
function executable(dir: string, name: string): string {
  const target = path.join(dir, name)
  fs.writeFileSync(target, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  fs.chmodSync(target, 0o755)
  return target
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

type ExecCall = { file: string; args: string[]; options: Record<string, unknown> }
function resolverMock(results: Record<string, string | { error: Error; stderr?: string }>) {
  const calls: ExecCall[] = []
  const execFileImpl = (file: string, args: string[], options: Record<string, unknown>, done: (error: Error | null, stdout?: string, stderr?: string) => void) => {
    calls.push({ file, args, options })
    const result = results[args[0]]
    if (!result) {
      done(Object.assign(new Error('exit 1'), { stderr: '' }))
      return
    }
    if (typeof result === 'string') done(null, result, '')
    else done(result.error, '', result.stderr || '')
  }
  return { calls, execFileImpl }
}

describe('agent CLI catalog and provider mapping', () => {
  it('maps every supported CLI to a distinct CLI provider type without legacy collisions', () => {
    expect(CLI_CATALOG.map((entry: { id: string }) => entry.id)).toEqual(['claude', 'codex', 'opencode', 'agy', 'dsh'])
    const providerTypes = CLI_CATALOG.map((entry: { providerType: string }) => entry.providerType)
    expect(providerTypes).toEqual(['claude-cli', 'codex-cli', 'opencode-cli', 'agy-cli', 'dsh-cli'])
    expect(new Set(providerTypes).size).toBe(providerTypes.length)
    for (const legacy of ['antigravity', 'opencode', 'openai', 'anthropic']) expect(isCliProviderType(legacy)).toBe(false)
    for (const type of providerTypes) expect(isCliProviderType(type)).toBe(true)
  })

  it('runs only the fixed bridge flag for every catalog entry', () => {
    for (const entry of CLI_CATALOG) expect(entry.args).toEqual(['--nova-lab-bridge'])
  })
})

describe('agent CLI discovery', () => {
  it('resolves PATH entries via the resolver without spawning a CLI', async () => {
    const binA = tempDir()
    const binB = tempDir()
    const claude = executable(binA, 'claude')
    const codex = executable(binB, 'codex')
    const opencode = executable(binA, 'opencode')
    const agy = executable(binB, 'agy')
    const dsh = executable(binA, 'dsh')
    const env = {
      PATH: [binA, binB].join(path.delimiter),
      HOME: '/home/tester',
      OPENAI_API_KEY: 'sk-must-not-leak',
      GITHUB_TOKEN: 'ghp-must-not-leak',
    }
    const { calls, execFileImpl } = resolverMock({
      claude: `${claude}\n`,
      codex: `${codex}\n`,
      opencode: `${opencode}\n`,
      agy: `${agy}\n`,
      dsh: `${dsh}\n`,
    })
    const results = await discoverAgentClis({
      platform: 'linux',
      env,
      resolver: '/usr/bin/which',
      execFileImpl,
      versions: { claude: { binaryPath: realpath(claude), version: '1.2.3' }, codex: { binaryPath: '/somewhere/else/codex', version: '9.9.9' } },
    })
    expect(results.map((entry: { id: string }) => entry.id)).toEqual(['claude', 'codex', 'opencode', 'agy', 'dsh'])
    for (const entry of results) {
      expect(entry.available).toBe(true)
      expect(entry.source).toBe('path')
      expect(entry.error).toBeUndefined()
      expect(entry.binaryPath).toBe(realpath(entry.binaryPath))
    }
    expect(results[0].providerType).toBe('claude-cli')
    expect(results[2].providerType).toBe('opencode-cli')
    expect(results[0].version).toBe('1.2.3')
    expect(results[1].version).toBeNull()
    expect(calls).toHaveLength(CLI_CATALOG.length)
    for (const call of calls) {
      expect(call.file).toBe('/usr/bin/which')
      expect(call.args).toEqual([expect.any(String)])
      expect(CLI_CATALOG.map((entry: { binary: string }) => entry.binary)).toContain(call.args[0])
      expect(call.options.shell).toBe(false)
    }
    const resolvedPaths = results.map((entry: { binaryPath: string }) => entry.binaryPath)
    expect(calls.some(call => resolvedPaths.includes(call.file))).toBe(false)
  })

  it('reports missing CLIs and resolver failures without making them available', async () => {
    const { execFileImpl } = resolverMock({
      claude: { error: new Error('exit 1'), stderr: '/usr/bin/which: no claude in PATH\n' },
    })
    const results = await discoverAgentClis({
      platform: 'linux',
      env: { PATH: '/nonexistent' },
      resolver: '/usr/bin/which',
      execFileImpl,
      ids: ['claude', 'codex'],
    })
    expect(results).toHaveLength(2)
    expect(results[0].available).toBe(false)
    expect(results[0].binaryPath).toBeNull()
    expect(results[0].error).toContain('no claude in PATH')
    expect(results[1].available).toBe(false)
    expect(results[1].error).toBe('Not found on PATH.')
  })

  it('prefers .exe over .cmd/.bat shims on Windows and sanitizes the PATH lookup environment', async () => {
    const dir = tempDir()
    const exe = path.join(dir, 'claude.exe')
    const cmd = path.join(dir, 'claude.cmd')
    const codexBat = path.join(dir, 'codex.BAT')
    for (const file of [exe, cmd, codexBat]) fs.writeFileSync(file, 'stub')
    const env = { Path: dir, ComSpec: 'C:\\Windows\\System32\\cmd.exe', OPENAI_API_KEY: 'secret' }
    const { calls, execFileImpl } = resolverMock({
      claude: `${cmd}\r\n${exe}\r\n`,
      codex: `${codexBat}\r\n`,
    })
    const results = await discoverAgentClis({
      platform: 'win32',
      env,
      resolver: 'C:\\Windows\\System32\\where.exe',
      execFileImpl,
      ids: ['claude', 'codex'],
    })
    expect(results[0].available).toBe(true)
    expect(results[0].binaryPath.toLowerCase().endsWith('claude.exe')).toBe(true)
    expect(results[1].available).toBe(true)
    expect(results[1].binaryPath.toLowerCase().endsWith('codex.bat')).toBe(true)
    for (const call of calls) {
      expect(call.file).toBe('C:\\Windows\\System32\\where.exe')
      expect(call.options.shell).toBe(false)
      expect(call.options.env).toEqual({ Path: dir, ComSpec: 'C:\\Windows\\System32\\cmd.exe' })
    }
  })

  it('uses an override path without PATH lookup and keys cached versions to that path', async () => {
    const dir = tempDir()
    const binary = executable(dir, 'claude')
    const real = realpath(binary)
    const { calls, execFileImpl } = resolverMock({})
    const matched = await discoverAgentClis({
      platform: 'linux',
      env: { PATH: '' },
      resolver: '/usr/bin/which',
      execFileImpl,
      ids: ['claude'],
      overrides: { claude: binary },
      versions: { claude: { binaryPath: real, version: '7.7.7' } },
    })
    expect(matched[0]).toMatchObject({ id: 'claude', source: 'override', available: true, binaryPath: real, version: '7.7.7', providerType: 'claude-cli' })
    expect(calls).toHaveLength(0)

    const mismatched = await discoverAgentClis({
      platform: 'linux',
      env: { PATH: '' },
      resolver: '/usr/bin/which',
      execFileImpl,
      ids: ['claude'],
      overrides: { claude: binary },
      versions: { claude: { binaryPath: path.join(dir, 'other-claude'), version: '7.7.7' } },
    })
    expect(mismatched[0].available).toBe(true)
    expect(mismatched[0].version).toBeNull()
  })

  it('rejects relative and missing overrides', async () => {
    const { execFileImpl } = resolverMock({})
    const relative = await discoverAgentClis({ platform: 'linux', env: { PATH: '' }, execFileImpl, ids: ['claude'], overrides: { claude: 'bin/claude' } })
    expect(relative[0].available).toBe(false)
    expect(relative[0].source).toBe('override')
    expect(relative[0].error).toMatch(/absolute path/i)

    const missing = await discoverAgentClis({ platform: 'linux', env: { PATH: '' }, execFileImpl, ids: ['claude'], overrides: { claude: '/definitely/not/here/claude' } })
    expect(missing[0].available).toBe(false)
    expect(missing[0].source).toBe('override')
  })

  it.skipIf(process.platform === 'win32')('rejects override symlinks that resolve outside the override folder', async () => {
    const allowed = tempDir()
    const outside = tempDir()
    const target = executable(outside, 'claude-real')
    const link = path.join(allowed, 'claude')
    fs.symlinkSync(target, link)
    const { execFileImpl } = resolverMock({})
    const results = await discoverAgentClis({
      platform: 'linux',
      env: { PATH: '' },
      resolver: '/usr/bin/which',
      execFileImpl,
      ids: ['claude'],
      overrides: { claude: link },
    })
    expect(results[0].available).toBe(false)
    expect(results[0].source).toBe('override')
    expect(results[0].error).toMatch(/symbolic link/i)
  })

  it.skipIf(process.platform === 'win32')('rejects PATH symlinks that resolve outside every PATH folder', async () => {
    const pathDir = tempDir()
    const outside = tempDir()
    const target = executable(outside, 'claude-real')
    const link = path.join(pathDir, 'claude')
    fs.symlinkSync(target, link)
    const { execFileImpl } = resolverMock({ claude: `${link}\n` })
    const results = await discoverAgentClis({
      platform: 'linux',
      env: { PATH: pathDir },
      resolver: '/usr/bin/which',
      execFileImpl,
      ids: ['claude'],
    })
    expect(results[0].available).toBe(false)
    expect(results[0].error).toMatch(/symbolic link/i)
  })

  it('accepts absolute version output only from the fixed --version probe', async () => {
    const dir = tempDir()
    const binary = executable(dir, 'claude')
    const calls: ExecCall[] = []
    const execFileImpl = (file: string, args: string[], options: Record<string, unknown>, done: (error: Error | null, stdout?: string, stderr?: string) => void) => {
      calls.push({ file, args, options })
      done(null, '2.1.0 (Claude Code)\nextra line\n', '')
    }
    const version = await probeCliVersion({ binaryPath: binary }, {
      platform: 'linux',
      env: { PATH: dir, HOME: '/home/tester', OPENAI_API_KEY: 'secret', GITHUB_TOKEN: 'secret' },
      execFileImpl,
      timeoutMs: 1234,
    })
    expect(version).toBe('2.1.0 (Claude Code)')
    expect(calls).toHaveLength(1)
    expect(calls[0].file).toBe(realpath(binary))
    expect(calls[0].args).toEqual(['--version'])
    expect(calls[0].options).toMatchObject({ shell: false, windowsHide: true, timeout: 1234 })
    const env = calls[0].options.env as Record<string, string>
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.GITHUB_TOKEN).toBeUndefined()
    expect(env.NOVA_LAB_BRIDGE_MODE).toBe('1')
    expect(env.HOME).toBe('/home/tester')

    const empty = await probeCliVersion(binary, { platform: 'linux', env: {}, execFileImpl: (_f: string, _a: string[], _o: Record<string, unknown>, done: (error: Error | null, stdout?: string, stderr?: string) => void) => done(null, '  \n', '') }).catch((error: unknown) => error)
    expect(empty).toBeInstanceOf(Error)
    expect(String((empty as Error).message)).toMatch(/did not report a version/i)
  })

  it('wraps Windows .cmd/.bat shims safely and rejects batch metacharacters', () => {
    expect(chooseBinaryCandidate(['C:\\a\\claude.cmd', 'C:\\a\\claude.exe', 'C:\\a\\claude.bat'], 'win32')).toBe('C:\\a\\claude.exe')
    const spec = cliLaunchSpec('C:\\Program Files\\Agent^Tools\\claude.cmd', ['--nova-lab-bridge'], { platform: 'win32', comSpec: 'C:\\Windows\\System32\\cmd.exe' })
    expect(spec).toEqual({
      command: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/v:off', '/c', 'call "C:\\Program Files\\Agent^Tools\\claude.cmd" --nova-lab-bridge'],
    })
    expect(cliLaunchSpec('C:\\Tools\\claude.exe', ['--nova-lab-bridge'], { platform: 'win32' })).toEqual({ command: 'C:\\Tools\\claude.exe', args: ['--nova-lab-bridge'] })
    expect(cliLaunchSpec('/usr/local/bin/claude', ['--nova-lab-bridge'], { platform: 'linux' })).toEqual({ command: '/usr/local/bin/claude', args: ['--nova-lab-bridge'] })
    for (const unsafe of ['C:\\Tools\\100%claude.cmd', 'C:\\Tools\\cla"ude.cmd', 'C:\\Tools\\claude\n.cmd', 'C:\\Tools\\claude\r.cmd']) {
      expect(() => cliLaunchSpec(unsafe, ['--nova-lab-bridge'], { platform: 'win32' })).toThrow()
    }
    expect(batchArgument('a&b')).toBe('"a&b"')
    expect(batchArgument('a^b')).toBe('"a^b"')
    expect(() => cliLaunchSpec('C:\\Tools\\claude.cmd', Array.from({ length: 33 }, () => '--x'), { platform: 'win32' })).toThrow()
  })

  it('sanitizes CLI environments on POSIX and Windows', () => {
    const posix = sanitizeCliEnv({
      PATH: '/usr/bin',
      HOME: '/home/tester',
      LANG: 'en_US.UTF-8',
      TERM: 'xterm-256color',
      OPENAI_API_KEY: 'sk-x',
      ANTHROPIC_API_KEY: 'sk-y',
      GITHUB_TOKEN: 'ghp-z',
      NOVA_LAB_SECRET: 'hidden',
      RANDOM_UNLISTED: 'value',
    }, { platform: 'linux' })
    expect(posix).toMatchObject({ PATH: '/usr/bin', HOME: '/home/tester', LANG: 'en_US.UTF-8', TERM: 'xterm-256color', NOVA_LAB_BRIDGE_MODE: '1' })
    expect(posix.OPENAI_API_KEY).toBeUndefined()
    expect(posix.ANTHROPIC_API_KEY).toBeUndefined()
    expect(posix.GITHUB_TOKEN).toBeUndefined()
    expect(posix.NOVA_LAB_SECRET).toBeUndefined()
    expect(posix.RANDOM_UNLISTED).toBeUndefined()

    const windows = sanitizeCliEnv({
      Path: 'C:\\Windows\\System32',
      SystemRoot: 'C:\\Windows',
      'ProgramFiles': 'C:\\Program Files',
      ComSpec: 'C:\\Windows\\System32\\cmd.exe',
      OPENAI_API_KEY: 'sk-x',
      Pathy: 'C:\\Not-Path',
    }, { platform: 'win32' })
    expect(windows).toMatchObject({ Path: 'C:\\Windows\\System32', SystemRoot: 'C:\\Windows', 'ProgramFiles': 'C:\\Program Files', ComSpec: 'C:\\Windows\\System32\\cmd.exe', NOVA_LAB_BRIDGE_MODE: '1' })
    expect(windows.OPENAI_API_KEY).toBeUndefined()
    expect(windows.Pathy).toBeUndefined()
  })
})
