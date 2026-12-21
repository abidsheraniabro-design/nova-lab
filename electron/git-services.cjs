const { spawn } = require('node:child_process')

const LIMITS = Object.freeze({
  maxOutputBytes: 512 * 1024,
  maxDiffBytes: 256 * 1024,
  maxFiles: 1000,
  maxLogEntries: 50,
  maxPathLength: 1000,
  maxBranchLength: 200,
  maxCommitMessage: 5000,
  maxPullBody: 20000,
})

function cleanOutput(value) {
  return String(value ?? '').replaceAll('\0', '').replace(/\r/g, '').trim()
}

function runProcess(command, args, { cwd, timeoutMs = 30000, env = process.env, maxOutputBytes = LIMITS.maxOutputBytes } = {}) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn(command, args, { cwd, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], env })
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error?.message || error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = result => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ code: -2, stdout, stderr: 'Command timed out.' })
    }, Math.max(1000, Number(timeoutMs) || 30000))
    child.stdout.on('data', chunk => { stdout = (stdout + chunk.toString()).slice(-maxOutputBytes) })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-maxOutputBytes) })
    child.on('error', error => finish({ code: -1, stdout, stderr: String(error?.message || error) }))
    child.on('close', code => finish({ code: code ?? -1, stdout, stderr }))
  })
}

function gitEnv(env = process.env) {
  return { ...env, GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
}

function ghEnv(env = process.env) {
  return { ...env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0' }
}

function normalizeRelativePath(value) {
  const raw = String(value ?? '').replaceAll('\\', '/').trim()
  if (!raw) throw new Error('A project-relative path is required.')
  if (raw.length > LIMITS.maxPathLength) throw new Error('The path is too long.')
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) throw new Error('Paths must be relative to the project.')
  if (raw.includes('\0')) throw new Error('Paths cannot contain null bytes.')
  const parts = raw.split('/').filter(part => part !== '' && part !== '.')
  if (!parts.length) throw new Error('A project-relative path is required.')
  if (parts.some(part => part === '..')) throw new Error('Paths cannot leave the project directory.')
  if (parts.some(part => part.toLowerCase() === '.git')) throw new Error('Git metadata paths are not exposed here.')
  return parts.join('/')
}

function normalizePathList(value) {
  if (!Array.isArray(value) || !value.length) throw new Error('Choose at least one changed file.')
  if (value.length > 200) throw new Error('Choose at most 200 files at once.')
  const paths = []
  const seen = new Set()
  for (const item of value) {
    const relative = normalizeRelativePath(item)
    if (seen.has(relative)) continue
    seen.add(relative)
    paths.push(relative)
  }
  return paths
}

function validateBranchName(value) {
  const raw = String(value ?? '').trim()
  if (!raw) throw new Error('Enter a branch name.')
  if (raw.length > LIMITS.maxBranchLength) throw new Error('The branch name is too long.')
  if (raw.startsWith('-') || raw.includes('..') || raw.includes('//') || raw.includes('@{') || raw.includes('\0')) throw new Error('The branch name contains invalid characters.')
  if (raw.endsWith('/') || raw.endsWith('.') || raw.endsWith('.lock')) throw new Error('The branch name has an invalid suffix.')
  if (/[~^:?*[\\\s]/.test(raw)) throw new Error('The branch name contains invalid characters.')
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(raw)) throw new Error('Use letters, numbers, dots, dashes, underscores, or slashes for the branch name.')
  return raw
}

function validateCommitMessage(value) {
  const raw = String(value ?? '').replaceAll('\0', '').trim()
  if (!raw) throw new Error('Enter a commit message.')
  if (raw.length > LIMITS.maxCommitMessage) throw new Error('The commit message is too long.')
  return raw
}

function statusLabel(code) {
  switch (code) {
    case 'M': return 'modified'
    case 'A': return 'added'
    case 'D': return 'deleted'
    case 'R': return 'renamed'
    case 'C': return 'copied'
    case 'T': return 'type changed'
    case 'U': return 'conflicted'
    case '?': return 'untracked'
    case '!': return 'ignored'
    default: return code ? `changed (${code})` : 'changed'
  }
}

function parseStatus(raw) {
  const text = String(raw ?? '')
  const parts = text.split('\0')
  let branch = null
  let upstream = null
  let ahead = 0
  let behind = 0
  let detached = false
  let unborn = false
  let gone = false
  const files = []
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index]
    if (!entry) continue
    if (entry.startsWith('## ')) {
      const header = entry.slice(3)
      if (header === 'HEAD (no branch)') {
        detached = true
        continue
      }
      const initial = header.match(/^No commits yet on (.+)$/)
      if (initial) {
        unborn = true
        branch = initial[1]
        continue
      }
      const match = header.match(/^(.+?)(?:\.\.\.(.+?))?(?:\s+\[(.+)\])?$/)
      if (!match) continue
      branch = match[1]
      upstream = match[2] || null
      const flags = match[3] || ''
      ahead = Number(flags.match(/ahead (\d+)/)?.[1] || 0)
      behind = Number(flags.match(/behind (\d+)/)?.[1] || 0)
      gone = /(?:^|,\s*)gone(?:,|$)/.test(flags)
      continue
    }
    if (files.length >= LIMITS.maxFiles) break
    const match = entry.match(/^(..) (.*)$/s)
    if (!match) continue
    const indexStatus = match[1][0]
    const worktreeStatus = match[1][1]
    const path = match[2]
    let originalPath = null
    if (indexStatus === 'R' || indexStatus === 'C' || worktreeStatus === 'R' || worktreeStatus === 'C') {
      originalPath = parts[index + 1] ?? null
      if (originalPath !== null) index++
    }
    const conflicted = indexStatus === 'U' || worktreeStatus === 'U' || (indexStatus === 'A' && worktreeStatus === 'A') || (indexStatus === 'D' && worktreeStatus === 'D')
    const staged = !conflicted && indexStatus !== ' ' && indexStatus !== '?' && indexStatus !== '!'
    const unstaged = !conflicted && worktreeStatus !== ' ' && worktreeStatus !== '?' && worktreeStatus !== '!'
    const untracked = indexStatus === '?' && worktreeStatus === '?'
    const code = conflicted ? 'U' : (staged ? indexStatus : worktreeStatus)
    files.push({ path, originalPath, indexStatus, worktreeStatus, staged, unstaged, untracked, conflicted, label: statusLabel(code) })
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return {
    branch,
    upstream,
    ahead,
    behind,
    detached,
    unborn,
    gone,
    clean: files.length === 0,
    changedCount: files.length,
    files,
    staged: files.filter(file => file.staged),
    unstaged: files.filter(file => file.unstaged && !file.conflicted),
    untracked: files.filter(file => file.untracked),
    conflicted: files.filter(file => file.conflicted),
  }
}

function parseLog(raw) {
  const records = String(raw ?? '').split('\x1e')
  const commits = []
  for (const record of records) {
    const value = record.replace(/^\s+|\s+$/g, '')
    if (!value) continue
    const [hash, shortHash, author, date, subject] = value.split('\x1f')
    if (!hash) continue
    commits.push({ hash, shortHash: shortHash || hash.slice(0, 7), author: author || '', date: date || '', subject: subject || '' })
    if (commits.length >= LIMITS.maxLogEntries) break
  }
  return commits
}

function parseBranches(raw) {
  const branches = []
  for (const line of String(raw ?? '').replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue
    const [name, hash, upstream, head, date] = line.split('\t')
    if (!name) continue
    branches.push({ name, hash: hash || '', upstream: upstream || null, current: head === '*', date: date || null })
  }
  return branches.sort((left, right) => Number(right.current) - Number(left.current) || left.name.localeCompare(right.name))
}

function parseRemotes(raw) {
  const remotes = []
  const seen = new Set()
  for (const line of String(raw ?? '').replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue
    const [name, rest] = line.split('\t')
    if (!name || !rest) continue
    if (seen.has(name)) continue
    const url = rest.replace(/\s+\((?:fetch|push)\)\s*$/, '').trim()
    if (!url) continue
    seen.add(name)
    remotes.push({ name, url })
  }
  return remotes
}

function parseJson(raw) {
  try {
    return JSON.parse(String(raw ?? '').trim())
  } catch {
    return null
  }
}

function parseGitHubAuth(raw) {
  const text = String(raw ?? '')
  const match = text.match(/Logged in to (\S+) account (\S+)/i)
  if (!match) {
    return {
      authenticated: false,
      host: null,
      account: null,
      scopes: [],
      message: /not logged into any GitHub hosts/i.test(text)
        ? 'The GitHub CLI is installed but not authenticated.'
        : /failed to log in/i.test(text)
          ? 'GitHub CLI authentication failed. Run gh auth login to refresh the session.'
          : 'GitHub CLI authentication status is unavailable.',
    }
  }
  const scopeMatch = text.match(/Token scopes:\s*(.+)/i)
  const scopes = scopeMatch ? [...scopeMatch[1].matchAll(/'([^']+)'/g)].map(item => item[1]) : []
  return {
    authenticated: true,
    host: match[1],
    account: match[2],
    scopes,
    message: `Authenticated with ${match[1]} as ${match[2]}.`,
  }
}

function parseGitHubRepo(raw) {
  const data = parseJson(raw)
  if (!data || !data.nameWithOwner) return null
  return {
    nameWithOwner: String(data.nameWithOwner),
    description: String(data.description || ''),
    url: String(data.url || ''),
    defaultBranch: data.defaultBranchRef?.name ? String(data.defaultBranchRef.name) : null,
    isPrivate: Boolean(data.isPrivate),
    stars: Number(data.stargazerCount) || 0,
    viewerPermission: data.viewerPermission ? String(data.viewerPermission) : null,
  }
}

function parseGitHubPulls(raw) {
  const data = parseJson(raw)
  if (!Array.isArray(data)) return []
  return data.map(item => ({
    number: Number(item.number) || 0,
    title: String(item.title || ''),
    state: String(item.state || '').toLowerCase(),
    isDraft: Boolean(item.isDraft),
    url: String(item.url || ''),
    headRefName: String(item.headRefName || ''),
    baseRefName: String(item.baseRefName || ''),
    author: String(item.author?.login || ''),
    updatedAt: item.updatedAt ? String(item.updatedAt) : null,
    reviewDecision: item.reviewDecision ? String(item.reviewDecision) : null,
  })).filter(item => item.number > 0)
}

function parseGitHubIssues(raw) {
  const data = parseJson(raw)
  if (!Array.isArray(data)) return []
  return data.map(item => ({
    number: Number(item.number) || 0,
    title: String(item.title || ''),
    state: String(item.state || '').toLowerCase(),
    url: String(item.url || ''),
    author: String(item.author?.login || ''),
    updatedAt: item.updatedAt ? String(item.updatedAt) : null,
    labels: Array.isArray(item.labels) ? item.labels.map(label => String(label?.name || label)).filter(Boolean) : [],
  })).filter(item => item.number > 0)
}

function parseGitHubReleases(raw, repoUrl = '') {
  const data = parseJson(raw)
  if (!Array.isArray(data)) return []
  return data.map(item => ({
    tagName: String(item.tagName || ''),
    name: String(item.name || item.tagName || ''),
    isDraft: Boolean(item.isDraft),
    isPrerelease: Boolean(item.isPrerelease),
    isLatest: Boolean(item.isLatest),
    publishedAt: item.publishedAt ? String(item.publishedAt) : null,
    url: item.tagName && repoUrl ? `${String(repoUrl).replace(/\/+$/, '')}/releases/tag/${encodeURIComponent(String(item.tagName))}` : null,
  })).filter(item => item.tagName)
}

module.exports = {
  LIMITS,
  cleanOutput,
  runProcess,
  gitEnv,
  ghEnv,
  normalizeRelativePath,
  normalizePathList,
  validateBranchName,
  validateCommitMessage,
  statusLabel,
  parseStatus,
  parseLog,
  parseBranches,
  parseRemotes,
  parseJson,
  parseGitHubAuth,
  parseGitHubRepo,
  parseGitHubPulls,
  parseGitHubIssues,
  parseGitHubReleases,
}
