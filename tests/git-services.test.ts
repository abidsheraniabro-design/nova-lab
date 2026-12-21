import { describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  ghEnv,
  gitEnv,
  normalizePathList,
  normalizeRelativePath,
  parseBranches,
  parseGitHubAuth,
  parseGitHubIssues,
  parseGitHubPulls,
  parseGitHubReleases,
  parseGitHubRepo,
  parseLog,
  runProcess,
  parseRemotes,
  parseStatus,
  statusLabel,
  validateBranchName,
  validateCommitMessage,
} from '../electron/git-services.cjs'

describe('Git source-control parsing', () => {
  it('parses staged, unstaged, untracked, and rename records from porcelain -z output', () => {
    const status = parseStatus('## main...origin/main [ahead 1, behind 2]\0RM c.txt\0a.txt\0 M b.txt\0?? new.txt\0D  gone.txt\0')
    expect(status).toMatchObject({
      branch: 'main',
      upstream: 'origin/main',
      ahead: 1,
      behind: 2,
      detached: false,
      unborn: false,
      gone: false,
      clean: false,
      changedCount: 4,
    })
    const renamed = status.files.find((file: { path: string }) => file.path === 'c.txt')
    expect(renamed).toMatchObject({ originalPath: 'a.txt', indexStatus: 'R', worktreeStatus: 'M', staged: true, unstaged: true, label: 'renamed' })
    expect(status.staged.map((file: { path: string }) => file.path)).toEqual(['c.txt', 'gone.txt'])
    expect(status.unstaged.map((file: { path: string }) => file.path)).toEqual(['b.txt', 'c.txt'])
    expect(status.untracked.map((file: { path: string }) => file.path)).toEqual(['new.txt'])
  })

  it('parses unborn, detached, gone-upstream, and clean headers', () => {
    expect(parseStatus('## No commits yet on main\0A  first.txt\0')).toMatchObject({ branch: 'main', unborn: true, detached: false, ahead: 0, behind: 0 })
    expect(parseStatus('## HEAD (no branch)\0')).toMatchObject({ branch: null, detached: true, clean: true })
    expect(parseStatus('## feature/x...origin/feature/x [gone]\0')).toMatchObject({ branch: 'feature/x', upstream: 'origin/feature/x', gone: true })
    expect(parseStatus('## main\0')).toMatchObject({ branch: 'main', upstream: null, clean: true })
  })

  it('separates conflicted paths from staged and unstaged groups', () => {
    const status = parseStatus('## main\0UU both.txt\0AA added.txt\0DD deleted.txt\0MM still.txt\0')
    expect(status.conflicted.map((file: { path: string }) => file.path)).toEqual(['added.txt', 'both.txt', 'deleted.txt'])
    expect(status.staged.map((file: { path: string }) => file.path)).toEqual(['still.txt'])
    expect(status.unstaged.map((file: { path: string }) => file.path)).toEqual(['still.txt'])
    expect(status.conflicted[0]).toMatchObject({ conflicted: true, staged: false, unstaged: false, label: 'conflicted' })
  })

  it('parses bounded commit logs, branches, and remotes', () => {
    const raw = 'abc123\x1fabc\x1fAda\x1f2026-01-02T03:04:05+00:00\x1fInitial work\x1edef456\x1fdef\x1fLin\x1f2026-01-03T03:04:05+00:00\x1fAdd feature\x1e'
    expect(parseLog(raw)).toEqual([
      { hash: 'abc123', shortHash: 'abc', author: 'Ada', date: '2026-01-02T03:04:05+00:00', subject: 'Initial work' },
      { hash: 'def456', shortHash: 'def', author: 'Lin', date: '2026-01-03T03:04:05+00:00', subject: 'Add feature' },
    ])
    const branches = parseBranches('feature/x\tabc123\torigin/feature/x\t*\t2026-01-02T00:00:00Z\nmain\tdef456\t\t \t2026-01-01T00:00:00Z\n')
    expect(branches[0]).toMatchObject({ name: 'feature/x', upstream: 'origin/feature/x', current: true })
    expect(branches[1]).toMatchObject({ name: 'main', upstream: null, current: false })
    expect(parseRemotes('origin\thttps://example.com/repo.git (fetch)\norigin\thttps://example.com/repo.git (push)\nupstream\tgit@example.com:org/repo.git (fetch)\n')).toEqual([
      { name: 'origin', url: 'https://example.com/repo.git' },
      { name: 'upstream', url: 'git@example.com:org/repo.git' },
    ])
  })

  it('validates relative paths, path lists, branch names, and commit messages', () => {
    expect(normalizeRelativePath('src\\app.tsx')).toBe('src/app.tsx')
    expect(normalizePathList(['a.txt', 'a.txt', 'dir/b.txt'])).toEqual(['a.txt', 'dir/b.txt'])
    expect(() => normalizeRelativePath('/etc/passwd')).toThrow(/relative/)
    expect(() => normalizeRelativePath('C:\\secret.txt')).toThrow(/relative/)
    expect(() => normalizeRelativePath('../outside')).toThrow(/leave/)
    expect(() => normalizeRelativePath('.git/config')).toThrow(/metadata/)
    expect(() => normalizeRelativePath('')).toThrow(/required/)
    expect(() => normalizePathList([])).toThrow(/at least one/)
    expect(validateBranchName('feature/git-hub_2.0')).toBe('feature/git-hub_2.0')
    expect(() => validateBranchName('-danger')).toThrow(/invalid/)
    expect(() => validateBranchName('bad name')).toThrow(/invalid/)
    expect(() => validateBranchName('feature..x')).toThrow(/invalid/)
    expect(() => validateBranchName('branch.lock')).toThrow(/invalid suffix/)
    expect(validateCommitMessage('  fix: handle empty status\n')).toBe('fix: handle empty status')
    expect(() => validateCommitMessage('   ')).toThrow(/commit message/)
    expect(statusLabel('R')).toBe('renamed')
    expect(statusLabel('U')).toBe('conflicted')
  })

  it('builds security-oriented Git and GitHub CLI environments', () => {
    expect(gitEnv({ PATH: 'x', GIT_TERMINAL_PROMPT: '1' })).toMatchObject({ PATH: 'x', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' })
    expect(ghEnv({ PATH: 'x' })).toMatchObject({ PATH: 'x', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GIT_TERMINAL_PROMPT: '0' })
  })
})

describe('GitHub CLI parsing', () => {
  it('reads authenticated account and scopes without exposing token material', () => {
    const status = parseGitHubAuth('github.com\n  ✓ Logged in to github.com account octo-user (/home/u/.config/gh/hosts.yml)\n  - Active account: true\n  - Token: gho_************************************\n  - Token scopes: \'gist\', \'read:org\', \'repo\'\n')
    expect(status).toEqual({ authenticated: true, host: 'github.com', account: 'octo-user', scopes: ['gist', 'read:org', 'repo'], message: 'Authenticated with github.com as octo-user.' })
    expect(parseGitHubAuth('You are not logged into any GitHub hosts. To log in, run: gh auth login')).toMatchObject({ authenticated: false, account: null })
  })

  it('normalizes repository, pull request, issue, and release JSON', () => {
    expect(parseGitHubRepo('{"nameWithOwner":"owner/repo","description":"Demo","url":"https://github.com/owner/repo","isPrivate":true,"stargazerCount":4,"viewerPermission":"WRITE","defaultBranchRef":{"name":"main"}}')).toEqual({
      nameWithOwner: 'owner/repo', description: 'Demo', url: 'https://github.com/owner/repo', defaultBranch: 'main', isPrivate: true, stars: 4, viewerPermission: 'WRITE',
    })
    expect(parseGitHubRepo('not json')).toBeNull()
    expect(parseGitHubPulls('[{"number":7,"title":"Fix","state":"OPEN","isDraft":false,"url":"https://github.com/o/r/pull/7","headRefName":"fix","baseRefName":"main","author":{"login":"ada"},"updatedAt":"2026-01-01T00:00:00Z"}]')).toEqual([
      { number: 7, title: 'Fix', state: 'open', isDraft: false, url: 'https://github.com/o/r/pull/7', headRefName: 'fix', baseRefName: 'main', author: 'ada', updatedAt: '2026-01-01T00:00:00Z', reviewDecision: null },
    ])
    expect(parseGitHubIssues('[{"number":3,"title":"Bug","state":"OPEN","url":"https://github.com/o/r/issues/3","author":{"login":"lin"},"updatedAt":"2026-01-02T00:00:00Z","labels":[{"name":"bug"}]}]')).toEqual([
      { number: 3, title: 'Bug', state: 'open', url: 'https://github.com/o/r/issues/3', author: 'lin', updatedAt: '2026-01-02T00:00:00Z', labels: ['bug'] },
    ])
    expect(parseGitHubReleases('[{"tagName":"v1.2.0","name":"Release 1.2","isDraft":false,"isPrerelease":false,"isLatest":true,"publishedAt":"2026-01-03T00:00:00Z"}]', 'https://github.com/o/r/')).toEqual([
      { tagName: 'v1.2.0', name: 'Release 1.2', isDraft: false, isPrerelease: false, isLatest: true, publishedAt: '2026-01-03T00:00:00Z', url: 'https://github.com/o/r/releases/tag/v1.2.0' },
    ])
    expect(parseGitHubPulls('{}')).toEqual([])
    expect(parseGitHubIssues('null')).toEqual([])
    expect(parseGitHubReleases('[]')).toEqual([])
  })
})

describe('Git source-control integration with the local git CLI', () => {
  it('parses real status, log, branch, remote, and diff output from a temporary repository', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nova-git-services-'))
    const env = gitEnv({ ...process.env })
    const git = async (...args: string[]) => {
      const result = await runProcess('git', args, { cwd: root, env })
      expect(result.code, `${args.join(' ')}: ${result.stderr}`).toBe(0)
      return result.stdout
    }
    try {
      await git('init', '-q', '-b', 'main')
      await git('config', 'user.email', 'test@example.com')
      await git('config', 'user.name', 'NOVA Test')
      await fs.writeFile(path.join(root, 'note.txt'), 'hello\n')
      const unborn = parseStatus(await git('status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all'))
      expect(unborn).toMatchObject({ branch: 'main', unborn: true, clean: false })
      expect(unborn.untracked.map((file: { path: string }) => file.path)).toEqual(['note.txt'])

      await git('add', '--', 'note.txt')
      await git('commit', '-q', '-m', 'Initial note')
      await fs.rename(path.join(root, 'note.txt'), path.join(root, 'renamed.txt'))
      await git('add', '-A')
      await fs.writeFile(path.join(root, 'renamed.txt'), 'hello again\n')
      await fs.writeFile(path.join(root, 'new.txt'), 'new\n')

      const status = parseStatus(await git('status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all'))
      expect(status).toMatchObject({ branch: 'main', unborn: false, clean: false })
      expect(status.staged[0]).toMatchObject({ path: 'renamed.txt', originalPath: 'note.txt', staged: true, unstaged: true, label: 'renamed' })
      expect(status.unstaged.map((file: { path: string }) => file.path)).toEqual(['renamed.txt'])
      expect(status.untracked.map((file: { path: string }) => file.path)).toEqual(['new.txt'])

      const commits = parseLog(await git('log', '-n', '5', '--date=iso-strict', '--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e'))
      expect(commits).toHaveLength(1)
      expect(commits[0]).toMatchObject({ author: 'NOVA Test', subject: 'Initial note' })
      expect(commits[0].hash).toMatch(/^[0-9a-f]{40}$/)

      const diff = await runProcess('git', ['diff', '--no-color', '--no-ext-diff', '--unified=3', '--', 'renamed.txt'], { cwd: root, env })
      expect(diff.code).toBe(0)
      expect(diff.stdout).toContain('+hello again')

      await git('remote', 'add', 'origin', 'https://example.com/org/repo.git')
      expect(parseRemotes(await git('remote', '-v'))).toEqual([{ name: 'origin', url: 'https://example.com/org/repo.git' }])

      await git('checkout', '-q', '-b', 'feature/demo')
      const branches = parseBranches(await git('for-each-ref', '--format=%(refname:short)%09%(objectname:short)%09%(upstream:short)%09%(HEAD)%09%(committerdate:iso-strict)', 'refs/heads'))
      expect(branches[0]).toMatchObject({ name: 'feature/demo', current: true, upstream: null })
      expect(branches[1]).toMatchObject({ name: 'main', current: false })
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})

describe('Process runner safety limits', () => {
  it('caps captured output and enforces timeouts without a shell', async () => {
    const noisy = await runProcess(process.execPath, ['-e', 'process.stdout.write("x".repeat(4000))'], { timeoutMs: 5000, maxOutputBytes: 128 })
    expect(noisy.code).toBe(0)
    expect(noisy.stdout.length).toBe(128)

    const started = Date.now()
    const slow = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { timeoutMs: 1000 })
    expect(slow.code).toBe(-2)
    expect(slow.stderr).toContain('timed out')
    expect(Date.now() - started).toBeLessThan(4000)

    const missing = await runProcess('nova-lab-tool-that-does-not-exist-7f3c', [], { timeoutMs: 5000 })
    expect(missing.code).toBe(-1)
    expect(missing.stderr.length).toBeGreaterThan(0)
  }, 10000)
})
