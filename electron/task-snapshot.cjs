const { execFile } = require('node:child_process')

function git(args, { cwd, timeoutMs = 30000 } = {}) {
  return new Promise(resolve => {
    execFile('git', args, {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    }, (error, stdout = '', stderr = '') => {
      resolve({
        ok: !error,
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      })
    })
  })
}

function safeRefPart(value) {
  return String(value || 'snapshot').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 100) || 'snapshot'
}

async function createGitSnapshot({ projectRoot, taskId = '', execFileImpl = git } = {}) {
  if (!projectRoot) throw new Error('A project root is required for a git snapshot.')
  const inside = await execFileImpl(['rev-parse', '--is-inside-work-tree'], { cwd: projectRoot })
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    return { available: false, method: 'none', reason: 'not-a-git-repository', commitSha: null, ref: null, dirty: false }
  }
  const status = await execFileImpl(['status', '--porcelain'], { cwd: projectRoot })
  const dirty = status.ok && Boolean(status.stdout.trim())
  const head = await execFileImpl(['rev-parse', 'HEAD'], { cwd: projectRoot })
  const headSha = head.ok ? head.stdout.trim().split(/\s+/)[0] : null
  if (!dirty && headSha) {
    return { available: true, method: 'head', commitSha: headSha, ref: null, dirty: false, untracked: 0 }
  }
  if (dirty) {
    const stash = await execFileImpl(['stash', 'create', 'NOVA LAB pre-task snapshot'], { cwd: projectRoot })
    const sha = stash.ok ? stash.stdout.trim().split(/\s+/)[0] : ''
    if (sha) {
      const ref = `refs/novalab/snapshots/${safeRefPart(taskId || Date.now())}`
      const update = await execFileImpl(['update-ref', ref, sha], { cwd: projectRoot })
      const untracked = status.stdout.split(/\r?\n/).filter(line => line.startsWith('??')).length
      return {
        available: true,
        method: 'stash-create',
        commitSha: sha,
        ref: update.ok ? ref : null,
        dirty: true,
        untracked,
        warning: untracked ? `${untracked} untracked file(s) were not included in the snapshot.` : '',
      }
    }
  }
  return {
    available: false,
    method: 'none',
    reason: headSha ? 'snapshot-failed' : 'no-commits',
    commitSha: headSha,
    ref: null,
    dirty,
    warning: headSha ? 'A pre-task snapshot could not be created.' : 'The repository has no commits yet; commit once before using git snapshots.',
  }
}

async function restoreGitSnapshot({ projectRoot, commitSha, execFileImpl = git } = {}) {
  if (!projectRoot || !commitSha) throw new Error('A project root and snapshot commit are required.')
  if (!/^[a-f0-9]{7,64}$/i.test(String(commitSha))) throw new Error('The snapshot commit id is invalid.')
  const exists = await execFileImpl(['cat-file', '-e', `${commitSha}^{tree}`], { cwd: projectRoot })
  if (!exists.ok) throw new Error('The snapshot commit no longer exists in this repository.')
  const reset = await execFileImpl(['read-tree', '--reset', '-u', String(commitSha)], { cwd: projectRoot })
  if (!reset.ok) throw new Error(`Git snapshot restore failed: ${(reset.stderr || reset.stdout || 'unknown error').trim().slice(0, 400)}`)
  return { restored: true, commitSha: String(commitSha) }
}

module.exports = { createGitSnapshot, restoreGitSnapshot, safeRefPart }
