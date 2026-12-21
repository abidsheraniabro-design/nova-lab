import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  applyChanges,
  captureChanges,
  cleanupWorkspaces,
  createWorkspace,
  diffSnapshots,
  isGitWorkTree,
  lineDiff,
  normalizeRelativePath,
  removeWorkspace,
  snapshotDirectory,
  validateChanges,
} from '../electron/agent-workspaces.cjs'

const tempDirs: string[] = []

async function tempDir(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function makeProject(files: Record<string, string>) {
  const root = await tempDir('nova-ws-project-')
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, ...relative.split('/'))
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content)
  }
  return root
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString()
}

async function makeGitProject(files: Record<string, string>) {
  const root = await makeProject(files)
  git(root, 'init', '-q')
  git(root, 'config', 'user.email', 'test@example.com')
  git(root, 'config', 'user.name', 'NOVA Test')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'baseline')
  return root
}

async function read(root: string, relative: string) {
  return (await fs.readFile(path.join(root, ...relative.split('/')), 'utf8')).replaceAll('\r\n', '\n')
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop() as string
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('isolated agent workspaces', () => {
  it('copies a non-git project while skipping dependencies and internal folders', async () => {
    const project = await makeProject({
      'src/app.js': 'console.log("hello")\n',
      'node_modules/pkg/index.js': 'module.exports = 1\n',
      '.nova/cache.txt': 'internal\n',
    })
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-copy-1' })

    expect(workspace.mode).toBe('copy')
    expect(existsSync(path.join(workspace.dir, 'src', 'app.js'))).toBe(true)
    expect(existsSync(path.join(workspace.dir, 'node_modules'))).toBe(false)
    expect(existsSync(path.join(workspace.dir, '.nova'))).toBe(false)

    const removed = await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
    expect(removed).toBe(true)
    expect(existsSync(workspace.dir)).toBe(false)
  })

  it('captures per-item changes and applies them only when asked, with backups', async () => {
    const project = await makeProject({ 'src/app.js': 'console.log("hello")\n' })
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-copy-2' })
    const original = workspace.snapshot

    await fs.writeFile(path.join(workspace.dir, 'src', 'app.js'), 'console.log("hello team")\nconsole.log("isolated")\n')
    await fs.writeFile(path.join(workspace.dir, 'src', 'new-file.js'), 'export const added = true\n')

    const first = await captureChanges({ workspaceDir: workspace.dir, projectRoot: project, previous: workspace.snapshot, baseline: workspace.baseline })
    expect(first.files.map((file: { path: string }) => file.path)).toEqual(['src/app.js', 'src/new-file.js'])
    expect(first.files.map((file: { status: string }) => file.status)).toEqual(['modified', 'added'])
    expect(first.files[0].diffText).toContain('-console.log("hello")')
    expect(first.files[0].diffText).toContain('+console.log("hello team")')
    expect(first.files[1].diffText).toContain('+export const added = true')
    // The project itself is untouched while work runs in the workspace.
    expect(await read(project, 'src/app.js')).toBe('console.log("hello")\n')

    const realProject = await fs.realpath(project)
    const backups: string[] = []
    const result = await applyChanges({
      projectRoot: project,
      files: first.files,
      backup: async (target: string) => { backups.push(path.relative(realProject, target).replaceAll(path.sep, '/')) },
    })
    expect(result.applied).toEqual(['src/app.js', 'src/new-file.js'])
    expect(await read(project, 'src/app.js')).toBe('console.log("hello team")\nconsole.log("isolated")\n')
    expect(await read(project, 'src/new-file.js')).toBe('export const added = true\n')
    expect(backups).toEqual(['src/app.js'])

    // A second item starts from the first item's snapshot, not from its own baseline.
    const second = await captureChanges({ workspaceDir: workspace.dir, projectRoot: project, previous: first.snapshot, baseline: workspace.baseline })
    expect(second.files).toEqual([])
    expect(original.size).toBeGreaterThan(0)
    await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
  })

  it('captures deletions and never applies them without approval-driven apply', async () => {
    const project = await makeProject({ 'a.txt': 'one\n', 'b.txt': 'two\n' })
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-copy-3' })
    await fs.rm(path.join(workspace.dir, 'a.txt'))

    const captured = await captureChanges({ workspaceDir: workspace.dir, projectRoot: project, previous: workspace.snapshot, baseline: workspace.baseline })
    expect(captured.files).toHaveLength(1)
    expect(captured.files[0]).toMatchObject({ path: 'a.txt', status: 'deleted' })
    expect(captured.files[0].diffText).toContain('-one')
    expect(existsSync(path.join(project, 'a.txt'))).toBe(true)

    const backups: string[] = []
    await applyChanges({ projectRoot: project, files: captured.files, backup: async (target: string) => { backups.push(path.basename(target)) } })
    expect(existsSync(path.join(project, 'a.txt'))).toBe(false)
    expect(backups).toEqual(['a.txt'])
    await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
  })

  it('uses a detached Git worktree for a git project and cleans it up', async () => {
    const project = await makeGitProject({ 'index.js': 'export const version = 1\n' })
    expect(await isGitWorkTree(project)).toBe(true)
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-git-1' })
    expect(workspace.mode).toBe('worktree')
    expect(await read(workspace.dir, 'index.js')).toBe('export const version = 1\n')

    await fs.writeFile(path.join(workspace.dir, 'index.js'), 'export const version = 2\n')
    const captured = await captureChanges({ workspaceDir: workspace.dir, projectRoot: project, previous: workspace.snapshot, baseline: workspace.baseline })
    expect(captured.files).toHaveLength(1)
    expect(captured.files[0].diffText).toContain('-export const version = 1')
    expect(captured.files[0].diffText).toContain('+export const version = 2')
    // The working tree of the real project is unchanged.
    expect(await read(project, 'index.js')).toBe('export const version = 1\n')

    await applyChanges({ projectRoot: project, files: captured.files, backup: async () => {} })
    expect(await read(project, 'index.js')).toBe('export const version = 2\n')

    const removed = await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
    expect(removed).toBe(true)
    expect(existsSync(workspace.dir)).toBe(false)
    expect(git(project, 'worktree', 'list')).not.toContain('run-git-1')
  })

  it('falls back to a copy workspace when a project is a subdirectory of a git repository', async () => {
    const repo = await makeGitProject({ 'root.txt': 'root\n' })
    const nested = path.join(repo, 'apps', 'web')
    await fs.mkdir(nested, { recursive: true })
    await fs.writeFile(path.join(nested, 'page.tsx'), 'export default function Page() { return null }\n')
    expect(await isGitWorkTree(nested)).toBe(false)
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: nested, baseDir, runId: 'run-nested-1' })
    expect(workspace.mode).toBe('copy')
    expect(existsSync(path.join(workspace.dir, 'page.tsx'))).toBe(true)
    expect(existsSync(path.join(workspace.dir, 'root.txt'))).toBe(false)
    await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
  })

  it('cleans up leftover workspaces during startup recovery', async () => {
    const project = await makeGitProject({ 'index.js': 'x\n' })
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-leftover-1' })
    const removed = await cleanupWorkspaces({ baseDir, entries: [{ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode }] })
    expect(removed).toEqual([workspace.dir])
    expect(existsSync(workspace.dir)).toBe(false)
    expect(existsSync(baseDir)).toBe(false)
  })
})

describe('workspace change safety and diffing', () => {
  it('rejects absolute paths, traversal, and Git metadata paths', () => {
    expect(normalizeRelativePath('src\\app.js')).toBe('src/app.js')
    expect(normalizeRelativePath('./src/./app.js')).toBe('src/app.js')
    for (const bad of ['', '/etc/passwd', 'C:\\Windows\\system.ini', 'C:relative-drive.txt', '../outside.txt', 'src/../../outside.txt', '.git/config', 'sub/.GIT/HEAD']) {
      expect(() => normalizeRelativePath(bad)).toThrow()
    }
  })

  it('refuses to apply a change that leaves the project directory', async () => {
    const project = await makeProject({ 'a.txt': 'a\n' })
    const outside = path.join(await tempDir('nova-ws-outside-'), 'outside.txt')
    await expect(applyChanges({
      projectRoot: project,
      files: [{ path: '../outside.txt', status: 'modified', content: 'hacked' }],
      backup: async () => {},
    })).rejects.toThrow()
    expect(existsSync(outside)).toBe(false)

    await expect(validateChanges({
      projectRoot: project,
      files: [{ path: 'ok.txt', status: 'added', content: 'ok' }, { path: '.git/hooks/pre-commit', status: 'added', content: 'bad' }],
    })).rejects.toThrow(/Git metadata/)
    expect(existsSync(path.join(project, 'ok.txt'))).toBe(false)
  })

  it('reports only real changes and ignores untouched files', async () => {
    const project = await makeProject({ 'keep.txt': 'same\n', 'edit.txt': 'before\n' })
    const baseDir = await tempDir('nova-ws-base-')
    const workspace = await createWorkspace({ projectRoot: project, baseDir, runId: 'run-snap-1' })
    const first = await snapshotDirectory(workspace.dir)
    await fs.writeFile(path.join(workspace.dir, 'edit.txt'), 'after, longer content\n')
    const second = await snapshotDirectory(workspace.dir)
    expect(diffSnapshots(first, second)).toEqual([{ path: 'edit.txt', status: 'modified' }])

    // A timestamp-only change is seen by the snapshot but dropped by capture
    // because the bytes are identical to the captured baseline.
    await fs.utimes(path.join(workspace.dir, 'keep.txt'), new Date(), new Date())
    const third = await snapshotDirectory(workspace.dir)
    expect(diffSnapshots(second, third)).toEqual([{ path: 'keep.txt', status: 'modified' }])
    const touched = await captureChanges({
      workspaceDir: workspace.dir,
      projectRoot: project,
      previous: second,
      baseline: new Map([['keep.txt', 'same\n'], ['edit.txt', 'after, longer content\n']]),
    })
    expect(touched.files).toEqual([])

    // Line-ending-only differences (CRLF vs LF) are not real edits either.
    await fs.writeFile(path.join(workspace.dir, 'keep.txt'), 'same\r\n')
    const crlf = await captureChanges({
      workspaceDir: workspace.dir,
      projectRoot: project,
      previous: third,
      baseline: new Map([['keep.txt', 'same\n']]),
    })
    expect(crlf.files).toEqual([])
    await removeWorkspace({ projectRoot: workspace.projectRoot, dir: workspace.dir, mode: workspace.mode })
  })

  it('renders a readable line diff with trimmed context', () => {
    const diff = lineDiff('a\nb\nc\nd\ne\n', 'a\nb\nC\nd\ne\n')
    expect(diff.text).toContain('-c')
    expect(diff.text).toContain('+C')
    expect(diff.text).not.toContain('-a')
    expect(diff.text).not.toContain('+e')
    expect(lineDiff('a\nb\n', 'a\nb\n').text).not.toContain('+')
  })
})
