import { useCallback, useEffect, useState } from 'react'
import { Activity, AlertTriangle, CheckCircle2, Download, FolderLock, LoaderCircle, LogIn, Plus, RefreshCw, RotateCcw, Settings2, ShieldAlert, ShieldCheck, Square, Terminal, Trash2 } from 'lucide-react'
import './AgentControl.css'

type Notify = (message: string) => void

export function useAgentControl(projectId: string | undefined, conversationId: string | undefined, requestId: string, notify: Notify) {
  const [mode, setModeState] = useState<'ask' | 'allow_all'>('ask')
  const [approvals, setApprovals] = useState<NovaPendingApproval[]>([])
  const [toolEvents, setToolEvents] = useState<NovaAgentToolEvent[]>([])
  const [toolOutput, setToolOutput] = useState('')
  const [screenshotBusy, setScreenshotBusy] = useState(false)

  useEffect(() => {
    let active = true
    window.nova.agent.permissions(conversationId || null)
      .then(result => { if (active) setModeState(result.mode) })
      .catch(() => { /* keep the current toggle state */ })
    return () => { active = false }
  }, [conversationId])

  useEffect(() => {
    if (!projectId) { setApprovals([]); return }
    let active = true
    void window.nova.agent.pendingApprovals(conversationId || null).then(list => {
      if (!active) return
      setApprovals(list.filter(item => !item.projectId || item.projectId === projectId))
    }).catch(() => { /* ignore */ })
    return () => { active = false }
  }, [projectId, conversationId])

  useEffect(() => window.nova.agent.onApprovalRequest(event => {
    if (projectId && event.projectId && event.projectId !== projectId) return
    if (conversationId && event.conversationId && event.conversationId !== conversationId) return
    setApprovals(list => list.some(item => item.id === event.id) ? list : [...list, event])
  }), [projectId, conversationId])

  useEffect(() => window.nova.agent.onApprovalResolved(event => {
    setApprovals(list => list.filter(item => item.id !== event.id))
  }), [])

  useEffect(() => window.nova.agent.onPermissionMode(event => {
    if (event.conversationId === (conversationId || null) || (!event.conversationId && !conversationId)) setModeState(event.mode)
  }), [conversationId])

  useEffect(() => window.nova.agent.onCancelled(event => {
    setApprovals(list => list.filter(item => item.taskId !== event.taskId))
  }), [])

  useEffect(() => window.nova.agent.onToolEvent(event => {
    if (!event || event.type === 'delta') return
    if (conversationId && event.conversationId && event.conversationId !== conversationId) return
    if (!conversationId && requestId && event.taskId && event.taskId !== requestId) return
    if (event.type === 'tool-output') {
      setToolOutput(current => (current + String(event.chunk || '')).slice(-4000))
      return
    }
    if (['tool-start', 'tool-result', 'plan', 'snapshot', 'screenshot'].includes(event.type)) {
      if (event.type === 'tool-start') setToolOutput('')
      setToolEvents(list => [...list.slice(-19), event])
    }
  }), [conversationId, requestId])

  const setPermissionMode = useCallback(async (next: 'ask' | 'allow_all') => {
    setModeState(next)
    if (!conversationId) return
    try {
      const result = await window.nova.agent.setPermission({ conversationId, mode: next })
      setModeState(result.mode)
    } catch (error) {
      notify(String(error instanceof Error ? error.message : error))
    }
  }, [conversationId, notify])

  const resolveApproval = useCallback(async (id: string, decision: 'allow' | 'deny' | 'allow_all') => {
    setApprovals(list => list.filter(item => item.id !== id))
    if (decision === 'allow_all') setModeState('allow_all')
    try {
      await window.nova.agent.resolveApproval(id, decision)
    } catch (error) {
      notify(String(error instanceof Error ? error.message : error))
    }
  }, [notify])

  const clearToolEvents = useCallback(() => {
    setToolEvents([])
    setToolOutput('')
  }, [])

  const takeScreenshot = useCallback(async () => {
    if (!projectId) { notify('Select a project first.'); return null }
    setScreenshotBusy(true)
    try {
      const result = await window.nova.agent.screenshot({ projectId, conversationId: conversationId || null })
      setToolEvents(list => [...list.slice(-19), { type: 'screenshot', message: result.path }])
      notify(`Screenshot saved to ${result.path}`)
      return result
    } catch (error) {
      notify(String(error instanceof Error ? error.message : error))
      return null
    } finally {
      setScreenshotBusy(false)
    }
  }, [projectId, conversationId, notify])

  return { mode, approvals, toolEvents, toolOutput, screenshotBusy, setPermissionMode, resolveApproval, clearToolEvents, takeScreenshot }
}

export function ApprovalCards({ approvals, onResolve }: { approvals: NovaPendingApproval[]; onResolve: (id: string, decision: 'allow' | 'deny' | 'allow_all') => void }) {
  if (!approvals.length) return null
  return (
    <div className="ac-approval-stack" aria-live="polite">
      {approvals.map(item => (
        <article className="ac-approval-card" key={item.id}>
          <div className="ac-approval-head">
            <ShieldAlert size={15} />
            <div>
              <b>{item.title}</b>
              <small>{item.detail || 'This action requires your approval.'}</small>
            </div>
          </div>
          {(item.target || item.preview) && <pre className="ac-approval-preview">{item.preview || item.target}</pre>}
          <div className="ac-approval-actions">
            <button type="button" className="primary-btn" onClick={() => onResolve(item.id, 'allow')}><CheckCircle2 size={13} /> Allow</button>
            <button type="button" className="secondary-btn" onClick={() => onResolve(item.id, 'deny')}><Square size={12} /> Deny</button>
            <button type="button" className="secondary-btn" onClick={() => onResolve(item.id, 'allow_all')}><ShieldCheck size={13} /> Allow All from now</button>
          </div>
        </article>
      ))}
    </div>
  )
}

export function PermissionToggle({ mode, onChange, disabled }: { mode: 'ask' | 'allow_all'; onChange: (mode: 'ask' | 'allow_all') => void; disabled?: boolean }) {
  return (
    <div className="ac-permission-toggle" role="group" aria-label="Agent permission mode">
      <button type="button" className={mode === 'ask' ? 'active' : ''} disabled={disabled} onClick={() => onChange('ask')} title="Ask before commands, file edits, deletes and directory operations">
        <ShieldAlert size={12} /> Ask First
      </button>
      <button type="button" className={mode === 'allow_all' ? 'active allow' : ''} disabled={disabled} onClick={() => onChange('allow_all')} title="Run commands and file operations without approval. Protected paths stay blocked.">
        <ShieldCheck size={12} /> Allow All
      </button>
    </div>
  )
}

export function ToolActivity({ events, output }: { events: NovaAgentToolEvent[]; output: string }) {
  if (!events.length && !output) return null
  const last = events[events.length - 1]
  return (
    <div className="ac-tool-activity">
      {events.map((event, index) => {
        if (event.type === 'plan') {
          return <div className="ac-tool-row plan" key={index}><b>Plan</b><span>{(event.plan || []).join(' → ')}</span></div>
        }
        if (event.type === 'snapshot') {
          const snapshot = event.snapshot as { available?: boolean; method?: string; commitSha?: string } | undefined
          return <div className="ac-tool-row" key={index}><b>Snapshot</b><span>{event.error || (snapshot?.available ? `${snapshot.method} ${snapshot.commitSha ? String(snapshot.commitSha).slice(0, 10) : ''}` : 'not available')}</span></div>
        }
        if (event.type === 'screenshot') {
          return <div className="ac-tool-row" key={index}><b>Screenshot</b><span>{event.message}</span></div>
        }
        if (event.type === 'tool-start') {
          const target = String(event.arguments?.command || event.arguments?.path || '')
          return <div className="ac-tool-row running" key={index}><Terminal size={12} /><b>{event.tool}</b><span>{target}</span></div>
        }
        if (event.type === 'tool-result') {
          const result = event.result || {}
          const ok = Boolean(result.ok)
          const detail = String(result.error || result.path || result.command || result.message || '')
          return <div className={`ac-tool-row ${ok ? 'ok' : 'failed'}`} key={index}>{ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}<b>{event.tool}</b><span>{detail.slice(0, 240)}</span></div>
        }
        return null
      })}
      {last?.type === 'tool-start' && output && <pre className="ac-tool-output">{output}</pre>}
    </div>
  )
}

function CliCard({ cli, status, progress, busy, signInRunning, note, token, onToken, onInstall, onCancelInstall, onSignIn, onCancelSignIn, onSaveToken, onEnable, onRecheck }: {
  cli: NovaAgentCli
  status: NovaAgentCliAuthStatus | null | undefined
  progress?: { phase: string; message?: string; percent?: number; received?: number; total?: number }
  busy: boolean
  signInRunning: boolean
  note: string
  token: string
  onToken: (value: string) => void
  onInstall: () => void
  onCancelInstall: () => void
  onSignIn: () => void
  onCancelSignIn: () => void
  onSaveToken: () => void
  onEnable: () => void
  onRecheck: () => void
}) {
  const signedIn = Boolean(status?.signedIn)
  const ready = cli.available && signedIn
  const installing = Boolean(progress && ['resolving', 'downloading', 'extracting', 'verifying'].includes(progress.phase))
  const percent = Math.max(0, Math.min(100, Number(progress?.percent || 0)))
  return (
    <article className="ac-card">
      <div className="ac-card-top">
        <div className="provider-symbol"><Terminal size={16} /></div>
        <div className="ac-card-title">
          <b>{cli.name}</b>
          <small>{cli.available ? `${cli.version ? `v${String(cli.version).replace(/^v/, '')} · ` : ''}${cli.source === 'installed' ? 'per-user install' : cli.source === 'override' ? 'custom path' : 'on PATH'}` : (cli.error || 'Not installed')}</small>
        </div>
        <div className="ac-badges">
          {cli.installed && <span className="ac-badge ok">Installed</span>}
          {signedIn && <span className="ac-badge ok">Signed in</span>}
          {ready && <span className="ac-badge ready">Ready</span>}
          {!cli.available && <span className="ac-badge warn">Needs install</span>}
        </div>
      </div>
      {cli.available && <small className="ac-path" title={cli.binaryPath || ''}>{cli.binaryPath}</small>}
      {progress && <div className="ac-progress">
        <div className="ac-progress-bar"><i style={{ width: `${percent}%` }} /></div>
        <small>{progress.message || progress.phase}{percent ? ` · ${percent}%` : ''}</small>
        {installing && <button type="button" className="secondary-btn" onClick={onCancelInstall}>Cancel</button>}
      </div>}
      {status?.message && <div className="ac-status-line"><span className={signedIn ? 'ok' : ''}>{signedIn ? (status.account ? `${status.account} · ` : '') : ''}{status.message}</span></div>}
      {note && <div className="ac-note">{note}</div>}
      <div className="ac-card-actions">
        {!cli.available && cli.installSupported && !installing && (
          <button type="button" className="primary-btn" disabled={busy} onClick={onInstall}><Download size={13} /> Install</button>
        )}
        {!cli.available && !cli.installSupported && (
          <span className="ac-hint">Manual install or set a custom path in Agent CLIs.</span>
        )}
        {cli.available && !signedIn && cli.authMode === 'command' && !signInRunning && (
          <button type="button" className="primary-btn" disabled={busy} onClick={onSignIn}><LogIn size={13} /> Sign in</button>
        )}
        {cli.available && !signedIn && cli.authMode === 'token' && (
          <>
            <input className="ac-token-input" type="password" value={token} onChange={event => onToken(event.target.value)} placeholder="NOVA LAB or CLI token" />
            <button type="button" className="primary-btn" disabled={busy || !token.trim()} onClick={onSaveToken}><ShieldCheck size={13} /> Save token</button>
          </>
        )}
        {signInRunning && (
          <button type="button" className="secondary-btn stop" onClick={onCancelSignIn}><Square size={12} /> Cancel sign-in</button>
        )}
        {cli.available && <button type="button" className="secondary-btn" onClick={onRecheck} disabled={busy || signInRunning}><RefreshCw size={12} /> Recheck</button>}
        {ready && <button type="button" className="primary-btn" onClick={onEnable}><CheckCircle2 size={13} /> Use in chat</button>}
      </div>
    </article>
  )
}

export function ProviderAccessPanel({ notify, onChanged }: { notify: Notify; onChanged?: () => void }) {
  const [clis, setClis] = useState<NovaAgentCli[]>([])
  const [statuses, setStatuses] = useState<Record<string, NovaAgentCliAuthStatus>>({})
  const [progress, setProgress] = useState<Record<string, { phase: string; message?: string; percent?: number; received?: number; total?: number }>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [tokens, setTokens] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState('')
  const [signInId, setSignInId] = useState('')
  const [loading, setLoading] = useState(true)
  const [oauthProviders, setOauthProviders] = useState<NovaOAuthProvider[]>([])
  const [oauthStates, setOauthStates] = useState<Record<string, NovaProviderAuthState>>({})
  const [oauthBusy, setOauthBusy] = useState('')

  const refresh = useCallback(async () => {
    try {
      const list = await window.nova.agentClis.list()
      setClis(list)
      setLoading(false)
      for (const cli of list.filter(item => item.available)) {
        const cliStatus = await window.nova.agentClis.authStatus(cli.id).catch(() => null)
        if (cliStatus) setStatuses(previous => ({ ...previous, [cli.id]: cliStatus }))
      }
    } catch (error) {
      setLoading(false)
      notify(String(error instanceof Error ? error.message : error))
    }
  }, [notify])

  const refreshOAuth = useCallback(async () => {
    try {
      const [providers, states] = await Promise.all([window.nova.ai.oauth.providers(), window.nova.ai.oauth.status()])
      setOauthProviders(providers)
      const map: Record<string, NovaProviderAuthState> = {}
      for (const state of states) if (state.providerType) map[state.providerType] = state
      setOauthStates(map)
    } catch { /* OAuth status is optional */ }
  }, [])

  useEffect(() => { void refresh(); void refreshOAuth() }, [refresh, refreshOAuth])

  useEffect(() => window.nova.agentClis.onProgress(event => {
    setProgress(previous => ({ ...previous, [event.cliId]: { phase: event.phase, message: event.message, percent: event.percent, received: event.received, total: event.total } }))
    if (['ready', 'error', 'uninstalled'].includes(event.phase)) void refresh()
  }), [refresh])

  useEffect(() => window.nova.agentClis.onAuthEvent(event => {
    if (event.message) setNotes(previous => ({ ...previous, [event.cliId]: event.message || '' }))
    else if (event.type === 'output' && event.chunk) setNotes(previous => ({ ...previous, [event.cliId]: `${previous[event.cliId] || ''}${event.chunk}`.slice(-1200) }))
    else if (event.type === 'browser' && event.url) setNotes(previous => ({ ...previous, [event.cliId]: `Opened browser: ${event.url}` }))
    if (event.type === 'signed-in') void refresh()
  }), [refresh])

  useEffect(() => window.nova.ai.oauth.onUpdate(state => {
    if (state.providerType) setOauthStates(previous => ({ ...previous, [state.providerType as string]: state }))
  }), [])

  const install = async (id: string) => {
    setBusyId(id); setNotes(previous => ({ ...previous, [id]: '' }))
    try {
      const result = await window.nova.agentClis.install(id)
      notify(`${id} installed (${result.version}).`)
      await refresh()
    } catch (error) {
      notify(String(error instanceof Error ? error.message : error))
    } finally { setBusyId('') }
  }
  const signIn = async (id: string) => {
    setSignInId(id); setNotes(previous => ({ ...previous, [id]: 'Starting CLI browser sign-in…' }))
    try {
      const result = await window.nova.agentClis.signIn(id)
      setStatuses(previous => ({ ...previous, [id]: result }))
      notify(`${id} is signed in.`)
      await refresh()
    } catch (error) {
      notify(String(error instanceof Error ? error.message : error))
    } finally { setSignInId('') }
  }
  const saveToken = async (id: string) => {
    setBusyId(id)
    try {
      const result = await window.nova.agentClis.saveToken({ cliId: id, token: tokens[id] || '' })
      setStatuses(previous => ({ ...previous, [id]: result }))
      setTokens(previous => ({ ...previous, [id]: '' }))
      notify(`${id} token saved with OS encryption.`)
    } catch (error) { notify(String(error instanceof Error ? error.message : error)) }
    finally { setBusyId('') }
  }
  const enableProvider = async (id: string) => {
    setBusyId(id)
    try {
      const result = await window.nova.agentClis.enableProvider(id)
      notify(`${id} is ready and assigned to an agent. Select it in Chat.`)
      onChanged?.()
      void result
    } catch (error) { notify(String(error instanceof Error ? error.message : error)) }
    finally { setBusyId('') }
  }
  const oauthAction = async (providerType: string, action: 'signIn' | 'refresh' | 'disconnect') => {
    setOauthBusy(providerType)
    try {
      const state = await window.nova.ai.oauth[action](providerType)
      if (state.providerType) setOauthStates(previous => ({ ...previous, [state.providerType as string]: state }))
      notify(state.message || (action === 'disconnect' ? 'Signed out.' : 'Provider sign-in updated.'))
    } catch (error) { notify(String(error instanceof Error ? error.message : error)) }
    finally { setOauthBusy('') }
  }

  return (
    <section className="ac-panel">
      <div className="ai-section-title">
        <div><h2>Agent CLI install & sign-in</h2><p>Per-user install under NOVA LAB app data. Browser sign-in runs the CLI's own auth command; credentials stay with the CLI or OS secure storage.</p></div>
        <button type="button" className="secondary-btn" onClick={() => { void refresh(); void refreshOAuth() }}><RefreshCw size={13} /> Refresh</button>
      </div>
      {loading && <div className="ac-loading"><LoaderCircle size={14} className="spin" /> Checking installed CLIs…</div>}
      <div className="ac-card-grid">
        {clis.map(cli => (
          <CliCard
            key={cli.id}
            cli={cli}
            status={statuses[cli.id] || cli.authStatus}
            progress={progress[cli.id]}
            busy={busyId === cli.id}
            signInRunning={signInId === cli.id}
            note={notes[cli.id] || ''}
            token={tokens[cli.id] || ''}
            onToken={value => setTokens(previous => ({ ...previous, [cli.id]: value }))}
            onInstall={() => void install(cli.id)}
            onCancelInstall={() => void window.nova.agentClis.cancelInstall(cli.id)}
            onSignIn={() => void signIn(cli.id)}
            onCancelSignIn={() => void window.nova.agentClis.cancelSignIn(cli.id)}
            onSaveToken={() => void saveToken(cli.id)}
            onEnable={() => void enableProvider(cli.id)}
            onRecheck={() => void window.nova.agentClis.authStatus(cli.id).then(status => setStatuses(previous => ({ ...previous, [cli.id]: status }))).catch(error => notify(String(error)))}
          />
        ))}
      </div>
      <div className="ai-section-title ac-oauth-title">
        <div><h2>Provider OAuth sign-in</h2><p>Loopback callback on 127.0.0.1, CSRF state verification, PKCE, encrypted refresh tokens, and silent token refresh. API keys remain available in Quick Add.</p></div>
      </div>
      <div className="ac-card-grid">
        {oauthProviders.map(provider => {
          const state = oauthStates[provider.providerType]
          const signedIn = Boolean(state?.signedIn)
          return (
            <article className="ac-card" key={provider.providerType}>
              <div className="ac-card-top">
                <div className="provider-symbol"><ShieldCheck size={16} /></div>
                <div className="ac-card-title">
                  <b>{provider.label}</b>
                  <small>{provider.configured ? 'OAuth client configured' : `Set ${provider.clientIdEnv} to enable browser sign-in`}</small>
                </div>
                <div className="ac-badges">{signedIn ? <span className="ac-badge ready">Signed in</span> : <span className="ac-badge">Not connected</span>}</div>
              </div>
              {state?.message && <div className="ac-status-line"><span className={signedIn ? 'ok' : ''}>{state.message}</span></div>}
              <div className="ac-card-actions">
                {provider.configured && !signedIn && <button type="button" className="primary-btn" disabled={oauthBusy === provider.providerType} onClick={() => void oauthAction(provider.providerType, 'signIn')}>{oauthBusy === provider.providerType ? <LoaderCircle size={13} className="spin" /> : <LogIn size={13} />} Sign in</button>}
                {signedIn && <button type="button" className="secondary-btn" disabled={oauthBusy === provider.providerType} onClick={() => void oauthAction(provider.providerType, 'refresh')}><RefreshCw size={12} /> Refresh token</button>}
                {signedIn && <button type="button" className="secondary-btn" disabled={oauthBusy === provider.providerType} onClick={() => void oauthAction(provider.providerType, 'disconnect')}><Trash2 size={12} /> Sign out</button>}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

export function AgentSettingsPanel({ projectId, notify }: { projectId?: string; notify: Notify }) {
  const [settings, setSettings] = useState<NovaAgentSettings | null>(null)
  const [audit, setAudit] = useState<NovaAuditEntry[]>([])
  const [snapshots, setSnapshots] = useState<NovaTaskSnapshot[]>([])
  const [newPath, setNewPath] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const [nextSettings, entries, snapshotsList] = await Promise.all([
        window.nova.agent.settings(),
        window.nova.agent.audit({ projectId, limit: 200 }),
        window.nova.agent.snapshots({ projectId, limit: 25 }),
      ])
      setSettings(nextSettings)
      setAudit(entries)
      setSnapshots(snapshotsList)
    } catch (error) { notify(String(error instanceof Error ? error.message : error)) }
  }, [projectId, notify])

  useEffect(() => { void refresh() }, [refresh])

  const save = async (input: { defaultPermissionMode?: 'ask' | 'allow_all'; customProtectedPaths?: string[]; preTaskGitSnapshot?: boolean }) => {
    setBusy(true)
    try {
      const next = await window.nova.agent.saveSettings(input)
      setSettings(next)
      notify('Agent settings saved.')
    } catch (error) { notify(String(error instanceof Error ? error.message : error)) }
    finally { setBusy(false) }
  }

  const addProtectedPath = () => {
    const value = newPath.trim()
    if (!value || !settings) return
    if (settings.customProtectedPaths.includes(value)) { setNewPath(''); return }
    void save({ customProtectedPaths: [...settings.customProtectedPaths, value] }).then(() => setNewPath(''))
  }

  if (!settings) return <div className="ac-loading"><LoaderCircle size={14} className="spin" /> Loading agent settings…</div>

  return (
    <div className="ac-settings-page">
      <div className="ai-section-title">
        <div><h2>Agent permissions, protected paths & audit</h2><p>Ask First prompts inline in chat. Allow All skips approvals for workspace commands and file operations, but protected paths stay blocked. Per-chat toggles can override the global default.</p></div>
        <button type="button" className="secondary-btn" onClick={() => void refresh()}><RefreshCw size={13} /> Refresh</button>
      </div>
      <div className="ac-settings-grid">
        <section className="ac-settings-card">
          <h3><ShieldAlert size={15} /> Global permission default</h3>
          <p>Used for new chats and chats without a saved per-chat toggle.</p>
          <div className="ac-mode-row">
            <button type="button" className={settings.defaultPermissionMode === 'ask' ? 'active' : ''} disabled={busy} onClick={() => void save({ defaultPermissionMode: 'ask' })}><ShieldAlert size={13} /> Ask First</button>
            <button type="button" className={settings.defaultPermissionMode === 'allow_all' ? 'active allow' : ''} disabled={busy} onClick={() => void save({ defaultPermissionMode: 'allow_all' })}><ShieldCheck size={13} /> Allow All</button>
          </div>
          <label className="ac-check-row"><input type="checkbox" checked={settings.preTaskGitSnapshot} onChange={event => void save({ preTaskGitSnapshot: event.target.checked })} /> Create a git snapshot before each agent task when possible</label>
        </section>
        <section className="ac-settings-card">
          <h3><FolderLock size={15} /> Protected paths</h3>
          <p>Always blocked in both Ask First and Allow All modes. Defaults include Windows system folders and credential folders such as ~/.ssh, ~/.aws and ~/.gnupg.</p>
          <div className="ac-protected-list">
            {settings.defaultProtectedPaths.map(item => <div className="ac-protected-row default" key={item}><code>{item}</code><span>system default</span></div>)}
            {settings.customProtectedPaths.map(item => <div className="ac-protected-row" key={item}><code>{item}</code><button type="button" title="Remove protected path" onClick={() => void save({ customProtectedPaths: settings.customProtectedPaths.filter(entry => entry !== item) })}><Trash2 size={12} /></button></div>)}
          </div>
          <div className="ac-add-row">
            <input value={newPath} onChange={event => setNewPath(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addProtectedPath() }} placeholder="Add protected path, e.g. D:\CompanySecrets" />
            <button type="button" className="secondary-btn" disabled={busy || !newPath.trim()} onClick={addProtectedPath}><Plus size={13} /> Add</button>
          </div>
        </section>
      </div>
      <div className="ac-settings-grid">
        <section className="ac-settings-card wide">
          <div className="ac-card-heading"><h3><Activity size={15} /> Audit log</h3><button type="button" className="secondary-btn" onClick={() => void refresh()}><RefreshCw size={12} /> Reload</button></div>
          <div className="ac-audit-list">
            {audit.length ? audit.map(entry => (
              <div className="ac-audit-row" key={entry.id}>
                <time>{new Date(entry.createdAt).toLocaleString()}</time>
                <b>{entry.actionType}</b>
                <code title={entry.target}>{entry.target || '—'}</code>
                <span className={`ac-decision ${entry.decision}`}>{entry.decision}</span>
                {entry.detail && <small>{entry.detail.slice(0, 240)}</small>}
              </div>
            )) : <div className="ac-empty">No agent actions have been audited yet.</div>}
          </div>
        </section>
        <section className="ac-settings-card">
          <h3><RotateCcw size={15} /> Pre-task git snapshots</h3>
          <p>Restore a project to the captured pre-task state. Snapshots only exist for git repositories.</p>
          <div className="ac-snapshot-list">
            {snapshots.length ? snapshots.map(snapshot => (
              <div className="ac-snapshot-row" key={snapshot.id}>
                <div><b>{new Date(snapshot.createdAt).toLocaleString()}</b><small>{snapshot.method}{snapshot.commitSha ? ` · ${snapshot.commitSha.slice(0, 10)}` : ''}{snapshot.dirty ? ' · dirty tree' : ''}</small></div>
                <button type="button" className="secondary-btn" disabled={!snapshot.commitSha} onClick={() => { if (window.confirm('Restore the project working tree to this snapshot? Uncommitted changes will be replaced.')) void window.nova.agent.restoreSnapshot(snapshot.id).then(() => { notify('Project restored to snapshot.'); return refresh() }).catch(error => notify(String(error))) }}>Restore</button>
              </div>
            )) : <div className="ac-empty">No snapshots captured yet.</div>}
          </div>
        </section>
      </div>
      <div className="ac-hint-row"><Settings2 size={13} /> Screenshots are saved to <code>.nova/screenshots</code> inside the active project and recorded in the audit log.</div>
    </div>
  )
}
