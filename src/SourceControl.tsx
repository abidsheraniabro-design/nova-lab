import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Clock3, Download, GitBranch, LoaderCircle, Plus, RefreshCw, Save, ShieldCheck, Undo2, Upload, X } from 'lucide-react'
import './SourceControl.css'

type GitTab = 'changes' | 'history' | 'branches' | 'github'
type FileGroupKey = 'conflicted' | 'staged' | 'changes' | 'untracked'
type FileSelection = { path: string; staged: boolean; group: FileGroupKey }
type MutationResult = NovaGitMutation | NovaGitHubPullResult | void

const TABS: { id: GitTab; label: string }[] = [
  { id: 'changes', label: 'Changes' },
  { id: 'history', label: 'History' },
  { id: 'branches', label: 'Branches' },
  { id: 'github', label: 'GitHub' },
]

function describeError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  return raw.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '').trim() || 'The operation could not be completed.'
}

function formatWhen(value: string | null | undefined) {
  if (!value) return 'Unknown date'
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return value
  return new Date(time).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function toneForLabel(label: string) {
  if (label === 'added' || label === 'untracked' || label === 'new') return 'added'
  if (label === 'deleted') return 'deleted'
  if (label === 'renamed' || label === 'copied') return 'renamed'
  if (label === 'conflicted' || label === 'conflict') return 'conflicted'
  return 'modified'
}

function diffLineClass(line: string) {
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('index ')) return 'diff-meta'
  if (line.startsWith('@@')) return 'diff-hunk'
  if (line.startsWith('+')) return 'diff-add'
  if (line.startsWith('-')) return 'diff-del'
  return ''
}

export function SourceControl({ initialProject, onNavigate }: { initialProject: NovaProject | null; onNavigate?: (view: string) => void }) {
  const [projects, setProjects] = useState<NovaProject[]>([])
  const [projectId, setProjectId] = useState(initialProject?.id || '')
  const [status, setStatus] = useState<NovaGitStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const [tab, setTab] = useState<GitTab>('changes')
  const [selection, setSelection] = useState<FileSelection | null>(null)
  const [diff, setDiff] = useState<NovaGitDiff | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [branches, setBranches] = useState<NovaGitBranch[]>([])
  const [branchesMessage, setBranchesMessage] = useState('')
  const [newBranch, setNewBranch] = useState('')
  const [log, setLog] = useState<NovaGitCommit[]>([])
  const [logMessage, setLogMessage] = useState('')
  const [remotes, setRemotes] = useState<NovaGitRemote[]>([])
  const [remote, setRemote] = useState('')
  const [github, setGithub] = useState<NovaGitHubStatus | null>(null)
  const [pulls, setPulls] = useState<NovaGitHubPull[]>([])
  const [issues, setIssues] = useState<NovaGitHubIssue[]>([])
  const [releases, setReleases] = useState<NovaGitHubRelease[]>([])
  const [githubMessage, setGithubMessage] = useState('')
  const [githubLoading, setGithubLoading] = useState(false)
  const [prTitle, setPrTitle] = useState('')
  const [prBase, setPrBase] = useState('')
  const [prHead, setPrHead] = useState('')
  const [prBody, setPrBody] = useState('')
  const [prDraft, setPrDraft] = useState(false)
  const projectRef = useRef(projectId)
  const lockRef = useRef(false)
  const diffRef = useRef(0)
  useEffect(() => { projectRef.current = projectId }, [projectId])

  useEffect(() => {
    let mounted = true
    void window.nova.projects.list().then(list => {
      if (!mounted) return
      const available = list.filter(item => !item.archived)
      setProjects(available)
      if (!available.length) { setProjectId(''); setLoading(false); return }
      setProjectId(current => {
        if (current && available.some(item => item.id === current)) return current
        if (initialProject && available.some(item => item.id === initialProject.id)) return initialProject.id
        return available[0].id
      })
    }).catch(loadError => { if (mounted) { setError(describeError(loadError)); setLoading(false) } })
    return () => { mounted = false }
  }, [initialProject])

  const loadStatus = useCallback(async (id: string, silent = false) => {
    if (!id) { setStatus(null); setLoading(false); return }
    if (!silent) setLoading(true)
    try {
      const next = await window.nova.git.status(id)
      if (projectRef.current !== id) return
      setStatus(next)
      if (next.message && next.available && !next.isRepo) setError('')
    } catch (loadError) {
      if (projectRef.current !== id) return
      setStatus(null)
      setError(describeError(loadError))
    } finally {
      if (projectRef.current === id) setLoading(false)
    }
  }, [])

  const loadRemotes = useCallback(async (id: string) => {
    try {
      const next = await window.nova.git.remotes(id)
      if (projectRef.current !== id) return
      setRemotes(next.remotes)
      setRemote(current => next.remotes.some(item => item.name === current) ? current : (next.remotes.some(item => item.name === 'origin') ? 'origin' : next.remotes[0]?.name || ''))
    } catch {
      if (projectRef.current === id) { setRemotes([]); setRemote('') }
    }
  }, [])

  const loadBranches = useCallback(async (id: string) => {
    try {
      const next = await window.nova.git.branches(id)
      if (projectRef.current !== id) return
      setBranches(next.branches)
      setBranchesMessage(next.message)
    } catch (loadError) {
      if (projectRef.current === id) { setBranches([]); setBranchesMessage(describeError(loadError)) }
    }
  }, [])

  const loadLog = useCallback(async (id: string) => {
    try {
      const next = await window.nova.git.log(id, 30)
      if (projectRef.current !== id) return
      setLog(next.commits)
      setLogMessage(next.message)
    } catch (loadError) {
      if (projectRef.current === id) { setLog([]); setLogMessage(describeError(loadError)) }
    }
  }, [])

  const loadGithub = useCallback(async (id: string, silent = false) => {
    if (!silent) setGithubLoading(true)
    setGithubMessage('')
    try {
      const next = await window.nova.github.status(id)
      if (projectRef.current !== id) return
      setGithub(next)
      if (next.repo?.defaultBranch) setPrBase(current => current || next.repo?.defaultBranch || '')
      if (!next.authenticated) { setPulls([]); setIssues([]); setReleases([]); return }
      const [pullResult, issueResult, releaseResult] = await Promise.all([window.nova.github.pulls(id), window.nova.github.issues(id), window.nova.github.releases(id)])
      if (projectRef.current !== id) return
      setPulls(pullResult.items)
      setIssues(issueResult.items)
      setReleases(releaseResult.items)
      const problems = [pullResult.message, issueResult.message, releaseResult.message].filter(message => message && !message.startsWith('Read ') && !/^No (?:open )?(?:pull requests|issues|releases)/i.test(message))
      setGithubMessage(problems[0] || '')
    } catch (loadError) {
      if (projectRef.current === id) setGithubMessage(describeError(loadError))
    } finally {
      if (projectRef.current === id) setGithubLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!projectId) return
    const id = projectId
    void Promise.resolve().then(() => {
      if (projectRef.current !== id) return
      void loadStatus(id)
      void loadRemotes(id)
    })
  }, [projectId, loadStatus, loadRemotes])

  const selectProject = (id: string) => {
    if (id === projectId) return
    diffRef.current++
    setStatus(null)
    setError('')
    setResult('')
    setSelection(null)
    setDiff(null)
    setDiffLoading(false)
    setCommitMessage('')
    setBranches([])
    setBranchesMessage('')
    setNewBranch('')
    setLog([])
    setLogMessage('')
    setRemotes([])
    setRemote('')
    setGithub(null)
    setGithubLoading(false)
    setPulls([])
    setIssues([])
    setReleases([])
    setGithubMessage('')
    setPrTitle('')
    setPrBase('')
    setPrHead('')
    setPrBody('')
    setPrDraft(false)
    setTab('changes')
    setLoading(Boolean(id))
    setProjectId(id)
  }

  const isRepo = Boolean(status?.isRepo)

  useEffect(() => {
    if (!projectId || !isRepo) return
    const id = projectId
    void Promise.resolve().then(() => {
      if (projectRef.current !== id) return
      if (tab === 'history') return loadLog(id)
      if (tab === 'branches') { void loadBranches(id); return loadRemotes(id) }
      if (tab === 'github') return loadGithub(id)
    })
  }, [tab, projectId, isRepo, loadLog, loadBranches, loadRemotes, loadGithub])

  const run = useCallback(async (key: string, action: () => Promise<MutationResult>, successMessage?: string): Promise<boolean> => {
    if (lockRef.current) return false
    lockRef.current = true
    setBusy(key)
    setError('')
    setResult('')
    try {
      const outcome = await action()
      if (outcome && outcome.cancelled) {
        setResult('Cancelled — no changes were made.')
        return false
      }
      if (outcome && 'status' in outcome && outcome.status) setStatus(outcome.status)
      const output = outcome && outcome.output ? outcome.output.trim() : ''
      if (successMessage) setResult((output ? `${successMessage}\n${output}` : successMessage).slice(0, 4000))
      else if (output) setResult(output.slice(0, 4000))
      return true
    } catch (actionError) {
      setError(describeError(actionError))
      return false
    } finally {
      lockRef.current = false
      setBusy('')
    }
  }, [])

  const refreshAll = async () => {
    if (!projectId || lockRef.current) return
    setError('')
    await loadStatus(projectId)
    void loadRemotes(projectId)
    if (tab === 'history') void loadLog(projectId)
    else if (tab === 'branches') void loadBranches(projectId)
    else if (tab === 'github') void loadGithub(projectId)
  }

  const openDiff = async (file: NovaGitFile, group: FileGroupKey) => {
    if (!projectId) return
    const staged = group === 'staged'
    const token = ++diffRef.current
    setSelection({ path: file.path, staged, group })
    setDiff(null)
    setDiffLoading(true)
    try {
      const next = await window.nova.git.diff({ projectId, path: file.path, staged })
      if (projectRef.current !== projectId || token !== diffRef.current) return
      setDiff(next)
    } catch (diffError) {
      if (projectRef.current !== projectId || token !== diffRef.current) return
      setDiff({ path: file.path, staged, diff: '', truncated: false, message: describeError(diffError) })
    } finally {
      if (projectRef.current === projectId && token === diffRef.current) setDiffLoading(false)
    }
  }

  const applyIndex = async (key: string, paths: string[], stage: boolean, successMessage: string) => {
    if (!projectId || !paths.length || lockRef.current) return
    const ok = await run(key, () => stage ? window.nova.git.stage({ projectId, paths }) : window.nova.git.unstage({ projectId, paths }), successMessage)
    if (!ok) return
    diffRef.current++
    setSelection(null)
    setDiff(null)
    setDiffLoading(false)
  }

  const initRepository = async () => {
    if (!projectId || lockRef.current) return
    const ok = await run('init', () => window.nova.git.init(projectId), 'Git repository initialized.')
    if (ok) void loadRemotes(projectId)
  }

  const submitCommit = async () => {
    if (!projectId || !status?.staged.length || !commitMessage.trim() || lockRef.current) return
    const stagedTotal = status.staged.length
    const branchLabel = status.branch || 'HEAD'
    const message = commitMessage
    const ok = await run('commit', () => window.nova.git.commit({ projectId, message }), `Committed ${stagedTotal} staged ${stagedTotal === 1 ? 'file' : 'files'} on ${branchLabel}.`)
    if (!ok) return
    setCommitMessage('')
    diffRef.current++
    setSelection(null)
    setDiff(null)
    void loadLog(projectId)
  }

  const createBranch = async () => {
    if (!projectId || !newBranch.trim() || lockRef.current) return
    const name = newBranch.trim()
    const ok = await run('branch-create', () => window.nova.git.branchCreate({ projectId, name }), `Created and switched to ${name}.`)
    if (!ok) return
    setNewBranch('')
    void loadBranches(projectId)
  }

  const switchBranch = async (name: string) => {
    if (!projectId || lockRef.current) return
    const ok = await run(`branch-switch:${name}`, () => window.nova.git.branchSwitch({ projectId, name }), `Switched to ${name}.`)
    if (!ok) return
    diffRef.current++
    setSelection(null)
    setDiff(null)
    void loadBranches(projectId)
  }

  const syncRepository = async (kind: 'pull' | 'push') => {
    if (!projectId || lockRef.current) return
    const chosen = remote || undefined
    const ok = await run(kind, () => kind === 'pull' ? window.nova.git.pull({ projectId, remote: chosen }) : window.nova.git.push({ projectId, remote: chosen }), kind === 'pull' ? 'Fast-forward pull completed.' : 'Commits pushed and upstream set.')
    if (ok) {
      void loadLog(projectId)
      if (tab === 'branches') void loadBranches(projectId)
    }
  }

  const submitPullRequest = async () => {
    if (!projectId || !prTitle.trim() || lockRef.current) return
    const ok = await run('create-pr', () => window.nova.github.createPull({ projectId, title: prTitle.trim(), body: prBody, base: prBase.trim() || undefined, head: prHead.trim() || undefined, draft: prDraft }), 'Pull request created.')
    if (!ok) return
    setPrTitle('')
    setPrBody('')
    setPrHead('')
    setPrDraft(false)
    void loadGithub(projectId, true)
  }

  const groupDefs: { key: FileGroupKey; title: string; hint: string; files: NovaGitFile[]; actionLabel: string }[] = status ? [
    { key: 'conflicted', title: 'Conflicts', hint: 'Resolve the conflict in your editor, then mark the file resolved to stage it.', files: status.conflicted, actionLabel: 'Mark all resolved' },
    { key: 'staged', title: 'Staged changes', hint: 'These files are included in your next commit.', files: status.staged, actionLabel: 'Unstage all' },
    { key: 'changes', title: 'Changes', hint: 'Tracked files with unstaged modifications.', files: status.unstaged, actionLabel: 'Stage all' },
    { key: 'untracked', title: 'Untracked files', hint: 'New files that Git is not tracking yet.', files: status.untracked, actionLabel: 'Stage all' },
  ] : []
  const groups = groupDefs.filter(group => group.files.length > 0)

  const stagedCount = status?.staged.length || 0
  const canPull = isRepo && !busy && !status?.detached && Boolean(status?.branch) && (remotes.length > 0 || Boolean(status?.upstream))
  const canPush = isRepo && !busy && !status?.detached && Boolean(status?.branch) && remotes.length > 0
  const selectedProject = projects.find(item => item.id === projectId) || null

  return <div className="source-control">
    <header className="sc-header">
      <div className="sc-heading">
        <div className="eyebrow"><span className="eyebrow-line" /> SOURCE CONTROL</div>
        <h1>Git &amp; GitHub hub</h1>
        <p>Review local changes, commit deliberately, and sync with GitHub through your installed Git and GitHub CLI tools.</p>
      </div>
      <div className="sc-header-actions">
        <label className="sc-project-select">
          <span>Project</span>
          <select value={projectId} onChange={event => selectProject(event.target.value)} disabled={!projects.length} aria-label="Source control project">
            {projects.length ? projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>) : <option value="">No active projects</option>}
          </select>
        </label>
        <button className="sc-btn" onClick={() => void refreshAll()} disabled={!projectId || loading || Boolean(busy)}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>
    </header>

    <div className="sc-safety"><ShieldCheck size={15} /><span>Read-only status checks run automatically. Every Git or GitHub change opens a native approval dialog before anything runs.</span></div>

    {error && <div className="sc-banner error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
    {result && <div className="sc-banner ok" role="status"><Check size={15} /><pre>{result}</pre><button onClick={() => setResult('')} aria-label="Dismiss message"><X size={14} /></button></div>}

    {!projectId && !loading ? <section className="sc-panel sc-empty">
      <div className="sc-empty-mark"><GitBranch size={22} /></div>
      <b>No active project selected</b>
      <p>Create or open a project folder to review its Git status and connect GitHub.</p>
      <button className="sc-btn primary" onClick={() => onNavigate?.('Projects')}>Go to Projects</button>
    </section> : loading && !status ? <div className="sc-loading"><LoaderCircle size={19} className="spin" /> Reading repository status…</div> : status && !status.isRepo ? <section className="sc-panel sc-empty">
      <div className="sc-empty-mark"><GitBranch size={22} /></div>
      <b>{status.available ? 'This project is not a Git repository yet' : 'Git was not found on this device'}</b>
      <p>{status.message || (status.available ? 'Initialize Git in this project folder to start tracking changes.' : 'Install Git or add it to PATH, then refresh.')}</p>
      {status.root && <code className="sc-path">{status.root}</code>}
      {status.available && <button className="sc-btn primary" onClick={() => void initRepository()} disabled={Boolean(busy)}>{busy === 'init' ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} Initialize repository</button>}
    </section> : status && isRepo ? <>
      <section className="sc-repo-bar" aria-label="Repository summary">
        <div className="sc-repo-id">
          <span className="sc-repo-mark"><GitBranch size={16} /></span>
          <div>
            <b>{status.branch || (status.detached ? 'Detached HEAD' : 'Unborn branch')}</b>
            <small>{status.detached ? 'No branch is checked out' : status.unborn ? 'No commits yet' : status.upstream ? `Tracking ${status.upstream}` : 'No upstream branch configured'}</small>
          </div>
          <div className="sc-pills">
            {status.detached && <span className="sc-pill warn">detached</span>}
            {status.unborn && <span className="sc-pill muted">unborn</span>}
            {status.ahead > 0 && <span className="sc-pill violet">ahead {status.ahead}</span>}
            {status.behind > 0 && <span className="sc-pill blue">behind {status.behind}</span>}
            {status.gone && <span className="sc-pill warn">upstream gone</span>}
            <span className={`sc-pill ${status.clean ? 'green' : 'orange'}`}>{status.clean ? 'clean' : `${status.changedCount} changed`}</span>
          </div>
        </div>
        <div className="sc-sync">
          {remotes.length > 0 ? <label className="sc-remote-pick"><span>Remote</span><select value={remote} onChange={event => setRemote(event.target.value)} disabled={Boolean(busy)} aria-label="Git remote">{remotes.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label> : <small className="sc-muted">No Git remote configured yet — add one with git remote add origin &lt;url&gt; in Terminal.</small>}
          <button className="sc-btn" onClick={() => void syncRepository('pull')} disabled={!canPull} title={remotes.length ? 'Fast-forward pull' : 'Add a remote or upstream branch first'}>{busy === 'pull' ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />} Pull</button>
          <button className="sc-btn" onClick={() => void syncRepository('push')} disabled={!canPush} title={remotes.length ? 'Push current branch' : 'Add a Git remote first'}>{busy === 'push' ? <LoaderCircle size={14} className="spin" /> : <Upload size={14} />} Push</button>
        </div>
      </section>
      <div className="sc-repo-meta"><span>Repository</span><code className="sc-path">{status.root || selectedProject?.root}</code></div>

      <nav className="sc-tabs" role="tablist" aria-label="Source control sections">
        {TABS.map(item => <button key={item.id} role="tab" aria-selected={tab === item.id} className={`sc-tab ${tab === item.id ? 'active' : ''}`} onClick={() => setTab(item.id)}>
          {item.label}
          {item.id === 'changes' && status.changedCount > 0 && <span className="sc-tab-count">{status.changedCount}</span>}
        </button>)}
      </nav>

      {tab === 'changes' && <div className="sc-changes">
        <div className="sc-files-pane">
          {status.clean ? <section className="sc-panel sc-empty compact">
            <div className="sc-empty-mark clean"><Check size={20} /></div>
            <b>Working tree is clean</b>
            <p>No staged, unstaged, untracked, or conflicted files on {status.branch || 'HEAD'}. Make an edit in Code Studio and refresh to see changes here.</p>
          </section> : groups.map(group => {
            const stagedView = group.key === 'staged'
            return <section className="sc-panel sc-group" key={group.key}>
              <div className="sc-group-head">
                <div><h3>{group.title}<span className={`sc-count ${group.key}`}>{group.files.length}</span></h3><p>{group.hint}</p></div>
                <button className="sc-btn small" onClick={() => void applyIndex(`${group.key}-all`, group.files.map(file => file.path), !stagedView, stagedView ? `Unstaged ${group.files.length} ${group.files.length === 1 ? 'file' : 'files'}.` : `${group.key === 'conflicted' ? 'Marked resolved' : 'Staged'} ${group.files.length} ${group.files.length === 1 ? 'file' : 'files'}.`)} disabled={Boolean(busy)}>
                  {busy === `${group.key}-all` ? <LoaderCircle size={13} className="spin" /> : stagedView ? <Undo2 size={13} /> : <Plus size={13} />} {group.actionLabel}
                </button>
              </div>
              <div className="sc-file-list">
                {group.files.map(file => {
                  const selected = selection?.path === file.path && selection.group === group.key
                  return <div className={`sc-file ${selected ? 'selected' : ''}`} key={`${group.key}:${file.path}`}>
                    <button className="sc-file-main" onClick={() => void openDiff(file, group.key)} aria-pressed={selected}>
                      <span className={`sc-file-badge ${group.key === 'conflicted' ? 'conflicted' : group.key === 'untracked' ? 'added' : toneForLabel(file.label)}`}>{group.key === 'conflicted' ? 'conflict' : group.key === 'untracked' ? 'new' : file.label}</span>
                      <span className="sc-file-path" title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}>{file.originalPath ? <><s>{file.originalPath}</s> → {file.path}</> : file.path}</span>
                    </button>
                    <button className="sc-file-action" onClick={() => void applyIndex(`${group.key}:${file.path}`, [file.path], !stagedView, stagedView ? `Unstaged ${file.path}.` : `${group.key === 'conflicted' ? 'Marked resolved' : 'Staged'} ${file.path}.`)} disabled={Boolean(busy)} title={stagedView ? `Unstage ${file.path}` : group.key === 'conflicted' ? `Mark ${file.path} resolved (stage it)` : `Stage ${file.path}`}>
                      {stagedView ? <Undo2 size={13} /> : <Plus size={13} />}<span>{stagedView ? 'Unstage' : group.key === 'conflicted' ? 'Resolve' : 'Stage'}</span>
                    </button>
                  </div>
                })}
              </div>
            </section>
          })}

          <section className="sc-panel sc-commit">
            <div className="sc-group-head"><div><h3>Commit staged changes</h3><p>Only staged files are committed. Git hooks may run during commit.</p></div></div>
            <label className="sc-field" htmlFor="sc-commit-message"><span>Commit message</span>
              <textarea id="sc-commit-message" rows={3} maxLength={5000} placeholder="Describe what changed and why…" value={commitMessage} onChange={event => setCommitMessage(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submitCommit() } }} disabled={Boolean(busy)} />
            </label>
            <div className="sc-commit-foot">
              <small>{stagedCount ? `${stagedCount} staged ${stagedCount === 1 ? 'file' : 'files'} ready · Ctrl/⌘ + Enter to commit` : 'Stage at least one file to enable committing'}</small>
              <button className="sc-btn primary" onClick={() => void submitCommit()} disabled={!stagedCount || !commitMessage.trim() || Boolean(busy)}>{busy === 'commit' ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />} Commit {stagedCount ? `${stagedCount} ${stagedCount === 1 ? 'file' : 'files'}` : ''}</button>
            </div>
          </section>
        </div>

        <section className="sc-panel sc-diff-pane" aria-label="Diff viewer">
          <div className="sc-diff-head">
            <div>
              <b>{selection ? selection.path : 'Diff viewer'}</b>
              <small>{selection ? (selection.staged ? 'Staged changes · index vs HEAD' : selection.group === 'conflicted' ? 'Conflicted working tree file' : selection.group === 'untracked' ? 'Untracked file' : 'Working tree changes · not staged') : 'Select a changed file to review its patch'}</small>
            </div>
            {selection && <button className="sc-btn small" onClick={() => void applyIndex('diff-index', [selection.path], selection.group !== 'staged', selection.group === 'staged' ? `Unstaged ${selection.path}.` : `${selection.group === 'conflicted' ? 'Marked resolved' : 'Staged'} ${selection.path}.`)} disabled={Boolean(busy)}>
              {busy === 'diff-index' ? <LoaderCircle size={13} className="spin" /> : selection.group === 'staged' ? <Undo2 size={13} /> : <Plus size={13} />}
              {selection.group === 'staged' ? 'Unstage' : selection.group === 'conflicted' ? 'Mark resolved' : 'Stage file'}
            </button>}
          </div>
          <div className="sc-diff-body">
            {!selection ? <div className="sc-diff-placeholder"><Clock3 size={22} /><p>Pick a file from the change groups to inspect its diff before staging or committing.</p></div> : diffLoading ? <div className="sc-loading"><LoaderCircle size={18} className="spin" /> Loading diff…</div> : <>
              {selection.group === 'untracked' && (!diff?.diff) && <p className="sc-diff-note">Untracked files have no Git diff until they are staged. Stage this file, then open it under Staged changes to review the patch.</p>}
              {diff?.diff ? <pre className="sc-diff-view"><code>{diff.diff.split('\n').map((line, index) => <span key={index} className={diffLineClass(line)}>{line}{'\n'}</span>)}</code></pre> : <div className="sc-diff-placeholder"><p>{diff?.message || 'No diff to display.'}</p></div>}
              {diff?.truncated && <p className="sc-diff-note">This diff was truncated to keep the viewer responsive.</p>}
            </>}
          </div>
        </section>
      </div>}

      {tab === 'history' && <section className="sc-panel sc-tab-panel">
        <div className="sc-panel-head"><div><h3>Recent commits</h3><p>Latest {Math.min(30, 50)} commits reachable from the checked-out branch.</p></div><button className="sc-btn small" onClick={() => void loadLog(projectId)}><RefreshCw size={13} /> Reload</button></div>
        {log.length ? <div className="sc-history-list">{log.map(commit => <article className="sc-commit-row" key={commit.hash}>
          <code className="sc-commit-hash">{commit.shortHash}</code>
          <div className="sc-commit-body"><b>{commit.subject || '(no subject)'}</b><small>{commit.author || 'Unknown author'} · {formatWhen(commit.date)}</small></div>
          <span className="sc-commit-full" title={commit.hash}>{commit.hash.slice(0, 12)}</span>
        </article>)}</div> : <div className="sc-empty-line">{logMessage || 'No commits to read yet.'}</div>}
      </section>}

      {tab === 'branches' && <div className="sc-two-col">
        <div className="sc-stack">
          <section className="sc-panel sc-panel-pad">
            <div className="sc-panel-head"><div><h3>Create a branch</h3><p>Creates a local branch from the current HEAD and switches to it.</p></div></div>
            <div className="sc-inline-form">
              <input value={newBranch} onChange={event => setNewBranch(event.target.value)} placeholder="feature/source-control" maxLength={200} aria-label="New branch name" disabled={Boolean(busy)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void createBranch() } }} />
              <button className="sc-btn primary" onClick={() => void createBranch()} disabled={!newBranch.trim() || Boolean(busy)}>{busy === 'branch-create' ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} Create &amp; switch</button>
            </div>
            <p className="sc-note">Uncommitted changes carry over to the new branch when Git allows it.</p>
          </section>
          <section className="sc-panel sc-panel-pad">
            <div className="sc-panel-head"><div><h3>Remotes</h3><p>Remote repositories configured for this project.</p></div></div>
            {remotes.length ? <div className="sc-list">{remotes.map(item => <div className="sc-remote-row" key={item.name}><span className="sc-pill violet">{item.name}</span><code>{item.url}</code></div>)}</div> : <p className="sc-empty-line">No Git remotes configured. Add one in Terminal with <code>git remote add origin &lt;url&gt;</code>, then refresh.</p>}
          </section>
        </div>
        <section className="sc-panel">
          <div className="sc-panel-head"><div><h3>Local branches</h3><p>Switch branches locally. Switching may be blocked by uncommitted changes.</p></div><button className="sc-btn small" onClick={() => void loadBranches(projectId)}><RefreshCw size={13} /> Reload</button></div>
          {branches.length ? <div className="sc-list">{branches.map(branch => <div className="sc-branch-row" key={branch.name}>
            <span className="sc-branch-icon"><GitBranch size={14} /></span>
            <div className="sc-branch-info"><b>{branch.name}{branch.current && <span className="sc-pill violet current">current</span>}</b><small>{branch.upstream ? `Tracks ${branch.upstream}` : 'Local only'} · {branch.hash}{branch.date ? ` · ${formatWhen(branch.date)}` : ''}</small></div>
            {!branch.current && <button className="sc-btn small" onClick={() => void switchBranch(branch.name)} disabled={Boolean(busy)}>{busy === `branch-switch:${branch.name}` ? <LoaderCircle size={13} className="spin" /> : <GitBranch size={13} />} Switch</button>}
          </div>)}</div> : <div className="sc-empty-line">{branchesMessage || 'No local branches to show yet.'}</div>}
        </section>
      </div>}

      {tab === 'github' && <div className="sc-stack">
        {githubLoading && !github ? <div className="sc-loading"><LoaderCircle size={19} className="spin" /> Checking the GitHub CLI and linked repository…</div> : <>
          <section className="sc-panel sc-panel-pad">
            <div className="sc-panel-head"><div><h3>GitHub CLI status</h3><p>Read from the installed gh CLI. Tokens are never stored or shown here.</p></div><button className="sc-btn small" onClick={() => void loadGithub(projectId)} disabled={githubLoading}><RefreshCw size={13} className={githubLoading ? 'spin' : ''} /> Refresh GitHub</button></div>
            {github ? <div className="sc-gh-status">
              <div className="sc-gh-row"><span>CLI</span><b className={github.available ? 'ok' : 'bad'}>{github.available ? 'gh is available' : 'gh is not installed'}</b></div>
              <div className="sc-gh-row"><span>Session</span><b className={github.authenticated ? 'ok' : 'bad'}>{github.authenticated ? `Signed in as ${github.account}` : 'Not authenticated'}</b></div>
              {github.authenticated && <div className="sc-gh-row"><span>Host</span><b>{github.host}</b></div>}
              {github.authenticated && <div className="sc-gh-row"><span>Token scopes</span><b>{github.scopes.length ? github.scopes.join(', ') : 'Not reported'}</b></div>}
              <p className="sc-note">{github.message}</p>
              {github.available && !github.authenticated && <p className="sc-note warn-text">Run <code>gh auth login</code> in Terminal on this device, then choose Refresh GitHub. NOVA LAB never asks for or stores a GitHub token.</p>}
            </div> : <p className="sc-empty-line">{githubMessage || 'GitHub CLI status is unavailable.'}</p>}
          </section>

          {github?.authenticated && <>
            <section className="sc-panel sc-panel-pad">
              <div className="sc-panel-head"><div><h3>Linked repository</h3><p>Resolved by the GitHub CLI from this project’s Git remotes.</p></div></div>
              {github.repo ? <div className="sc-repo-card">
                <div className="sc-repo-card-head"><b>{github.repo.nameWithOwner}</b><span className={`sc-pill ${github.repo.isPrivate ? 'warn' : 'green'}`}>{github.repo.isPrivate ? 'private' : 'public'}</span>{github.repo.viewerPermission && <span className="sc-pill muted">{github.repo.viewerPermission.toLowerCase()}</span>}</div>
                {github.repo.description && <p>{github.repo.description}</p>}
                <div className="sc-repo-facts"><span>Default branch <b>{github.repo.defaultBranch || 'unknown'}</b></span><span>Stars <b>{github.repo.stars}</b></span>{github.repo.url && <a className="sc-link" href={github.repo.url} target="_blank" rel="noreferrer">Open on GitHub</a>}</div>
              </div> : <p className="sc-empty-line">{github.repoMessage || 'No GitHub repository could be resolved from this project’s remotes. Add a GitHub remote and refresh.'}</p>}
            </section>

            <div className="sc-two-col">
              <section className="sc-panel">
                <div className="sc-panel-head"><div><h3>Open pull requests</h3><p>Up to 20 open pull requests from the linked repository.</p></div><span className="sc-pill muted">{pulls.length}</span></div>
                {pulls.length ? <div className="sc-list">{pulls.map(pull => <div className="sc-list-row" key={pull.number}>
                  <span className="sc-list-num">#{pull.number}</span>
                  <div className="sc-list-main"><b>{pull.title}</b><small>{pull.author || 'unknown'} · {pull.headRefName || '?'} → {pull.baseRefName || '?'}{pull.updatedAt ? ` · ${formatWhen(pull.updatedAt)}` : ''}</small></div>
                  <span className={`sc-pill ${pull.isDraft ? 'muted' : pull.state === 'open' ? 'green' : 'muted'}`}>{pull.isDraft ? 'draft' : pull.state}</span>
                  {pull.url && <a className="sc-link" href={pull.url} target="_blank" rel="noreferrer">Open</a>}
                </div>)}</div> : <p className="sc-empty-line">{githubMessage || 'No open pull requests returned for this repository.'}</p>}
              </section>

              <section className="sc-panel">
                <div className="sc-panel-head"><div><h3>Open issues</h3><p>Up to 20 open issues from the linked repository.</p></div><span className="sc-pill muted">{issues.length}</span></div>
                {issues.length ? <div className="sc-list">{issues.map(issue => <div className="sc-list-row" key={issue.number}>
                  <span className="sc-list-num">#{issue.number}</span>
                  <div className="sc-list-main"><b>{issue.title}</b><small>{issue.author || 'unknown'}{issue.updatedAt ? ` · ${formatWhen(issue.updatedAt)}` : ''}{issue.labels.length ? ` · ${issue.labels.slice(0, 3).join(', ')}` : ''}</small></div>
                  <span className={`sc-pill ${issue.state === 'open' ? 'green' : 'muted'}`}>{issue.state}</span>
                  {issue.url && <a className="sc-link" href={issue.url} target="_blank" rel="noreferrer">Open</a>}
                </div>)}</div> : <p className="sc-empty-line">{githubMessage || 'No open issues returned for this repository.'}</p>}
              </section>
            </div>

            <section className="sc-panel">
              <div className="sc-panel-head"><div><h3>Releases</h3><p>Latest releases published on the linked repository.</p></div><span className="sc-pill muted">{releases.length}</span></div>
              {releases.length ? <div className="sc-list">{releases.map(release => <div className="sc-list-row" key={release.tagName}>
                <span className="sc-list-num tag">{release.tagName}</span>
                <div className="sc-list-main"><b>{release.name || release.tagName}</b><small>{release.publishedAt ? `Published ${formatWhen(release.publishedAt)}` : release.isDraft ? 'Draft release' : 'Publish date not reported'}</small></div>
                {release.isLatest && <span className="sc-pill violet">latest</span>}
                {release.isPrerelease && <span className="sc-pill blue">pre-release</span>}
                {release.isDraft && <span className="sc-pill muted">draft</span>}
                {release.url && <a className="sc-link" href={release.url} target="_blank" rel="noreferrer">Open</a>}
              </div>)}</div> : <p className="sc-empty-line">{githubMessage || 'No releases returned for this repository.'}</p>}
            </section>

            <section className="sc-panel sc-panel-pad">
              <div className="sc-panel-head"><div><h3>Create pull request</h3><p>Opens a GitHub pull request with the GitHub CLI. You will approve the exact command and title first.</p></div></div>
              {github.repo ? <div className="sc-form">
                <label className="sc-field" htmlFor="sc-pr-title"><span>Title</span><input id="sc-pr-title" value={prTitle} onChange={event => setPrTitle(event.target.value)} maxLength={256} placeholder="Summarize the change" disabled={Boolean(busy)} /></label>
                <div className="sc-form-row">
                  <label className="sc-field" htmlFor="sc-pr-base"><span>Base branch</span><input id="sc-pr-base" value={prBase} onChange={event => setPrBase(event.target.value)} maxLength={200} placeholder={github.repo.defaultBranch || 'main'} disabled={Boolean(busy)} /></label>
                  <label className="sc-field" htmlFor="sc-pr-head"><span>Head branch (optional)</span><input id="sc-pr-head" value={prHead} onChange={event => setPrHead(event.target.value)} maxLength={200} placeholder={status.branch || 'current branch'} disabled={Boolean(busy)} /></label>
                </div>
                <label className="sc-field" htmlFor="sc-pr-body"><span>Description</span><textarea id="sc-pr-body" rows={3} value={prBody} onChange={event => setPrBody(event.target.value)} maxLength={20000} placeholder="What changed, how it was tested, and anything reviewers should know…" disabled={Boolean(busy)} /></label>
                <div className="sc-form-foot">
                  <label className="sc-check"><input type="checkbox" checked={prDraft} onChange={event => setPrDraft(event.target.checked)} disabled={Boolean(busy)} /><span>Create as draft</span></label>
                  <button className="sc-btn primary" onClick={() => void submitPullRequest()} disabled={!prTitle.trim() || Boolean(busy)}>{busy === 'create-pr' ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} Create pull request</button>
                </div>
                <p className="sc-note">The head branch must already be pushed to GitHub. If you leave head empty, the GitHub CLI uses the branch checked out in this repository.</p>
              </div> : <p className="sc-empty-line">Link a GitHub repository first to create pull requests from NOVA LAB.</p>}
            </section>
          </>}
        </>}
      </div>}
    </> : null}
  </div>
}
