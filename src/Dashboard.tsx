import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, ArrowUpRight, Bot, Braces, Check, Clock3, Code2, FolderKanban, GitBranch, LoaderCircle, Package, Plus, RefreshCw, ShieldCheck, Smartphone, Sparkles, Terminal, Workflow, X } from 'lucide-react'
import './Dashboard.css'

const REFRESH_INTERVAL_MS = 20000
const teamRoles = [
  { name: 'Antigravity', role: 'Architect & planner', initial: 'A', color: 'violet', state: 'Profile ready' },
  { name: 'Claude', role: 'UI & code generation', initial: 'C', color: 'orange', state: 'Needs setup' },
  { name: 'DeepSeek', role: 'Debug & optimization', initial: 'D', color: 'blue', state: 'Needs setup' },
  { name: 'ChatGPT', role: 'Review & project lead', initial: 'G', color: 'green', state: 'Needs setup' },
]

function describeError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  return raw.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '').trim() || 'Live metrics could not be refreshed.'
}

function pad(value: number) {
  return String(Math.max(0, Number(value) || 0)).padStart(2, '0')
}

function formatClock(value: string | null | undefined) {
  if (!value) return ''
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return ''
  return new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function formatWhen(value: string) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return value
  return new Date(time).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function relativeTime(value: string, now: number) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return ''
  const seconds = Math.max(0, Math.round((now - time) / 1000))
  if (seconds < 10) return 'Just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function activityTone(kind: string) {
  switch (kind) {
    case 'git': return 'violet'
    case 'pull': return 'green'
    case 'team': return 'orange'
    case 'build': return 'blue'
    case 'task': return 'violet'
    case 'command': return 'blue'
    case 'asset': return 'orange'
    case 'workspace': return 'green'
    default: return 'violet'
  }
}

function activityIcon(kind: string) {
  switch (kind) {
    case 'git': case 'pull': return <GitBranch size={14} />
    case 'team': return <Bot size={14} />
    case 'build': return <Package size={14} />
    case 'command': return <Terminal size={14} />
    case 'task': return <Workflow size={14} />
    case 'asset': return <Braces size={14} />
    case 'workspace': return <Sparkles size={14} />
    default: return <FolderKanban size={14} />
  }
}

function Metric({ icon, label, value, detail, tone, title }: { icon: React.ReactNode; label: string; value: string; detail: string; tone: string; title?: string }) {
  return <div className="metric-card" title={title}>
    <div className={`metric-icon ${tone}`}>{icon}</div>
    <div className="metric-label">{label}</div>
    <div className="metric-value">{value}</div>
    <div className="metric-detail" title={detail}><span className="metric-dot" /> {detail}</div>
  </div>
}

export function Dashboard({ managerAgents, notice, onDismissNotice, onNavigate, onOpenComposer }: {
  managerAgents: NovaAgent[] | null
  notice: string
  onDismissNotice: () => void
  onNavigate: (view: string) => void
  onOpenComposer: () => void
}) {
  const [metrics, setMetrics] = useState<NovaDashboardMetrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [today] = useState(() => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase())
  const mountedRef = useRef(true)
  const inFlightRef = useRef(false)

  const load = useCallback(async (mode: 'initial' | 'manual' | 'auto') => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    if (mode === 'manual') setRefreshing(true)
    try {
      const next = await window.nova.dashboard.metrics()
      if (!mountedRef.current) return
      setMetrics(next)
      setError('')
      setNow(Date.now())
    } catch (loadError) {
      if (!mountedRef.current) return
      setError(describeError(loadError))
    } finally {
      inFlightRef.current = false
      if (mountedRef.current) {
        if (mode === 'initial') setLoading(false)
        if (mode === 'manual') setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void Promise.resolve().then(() => { if (mountedRef.current) return load('initial') })
    return () => { mountedRef.current = false }
  }, [load])

  useEffect(() => {
    const refreshTimer = window.setInterval(() => { if (!document.hidden) void load('auto') }, REFRESH_INTERVAL_MS)
    const clockTimer = window.setInterval(() => setNow(Date.now()), 15000)
    const onVisibility = () => { if (!document.hidden) void load('auto') }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(refreshTimer)
      window.clearInterval(clockTimer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [load])

  const refresh = () => { void load('manual') }
  const teamAgents = managerAgents ?? []
  const agentTotal = metrics?.agents.total ?? teamAgents.length
  const connectedCount = metrics?.agents.connected ?? teamAgents.filter(agent => agent.enabled && agent.providerStatus === 'connected').length
  const enabledCount = metrics?.agents.enabled ?? teamAgents.filter(agent => agent.enabled).length
  const agentState = (id: string, fallback: string) => {
    const live = managerAgents?.find(agent => agent.id === id)
    if (!live) return fallback
    if (!live.enabled) return 'Disabled'
    return live.providerStatus === 'connected' ? 'Connected' : 'Needs setup'
  }
  const busy = loading || refreshing
  const gitVersion = metrics?.git.available ? (metrics.git.version || '').replace(/^git version\s*/i, '') || 'Available' : 'Not found'
  const toolTitle = metrics ? metrics.tools.items.map(tool => `${tool.name}: ${tool.installed ? tool.version : 'not detected'}`).join('\n') : undefined
  const githubPill = !metrics ? 'Checking…' : metrics.github.authenticated ? (metrics.github.account ? `@${metrics.github.account}` : 'Signed in') : metrics.github.available ? 'Not signed in' : 'Not installed'
  const androidPill = !metrics ? 'Checking…' : metrics.android.available ? (metrics.android.deviceCount ? `${metrics.android.authorizedCount}/${metrics.android.deviceCount} ready` : 'None connected') : 'ADB unavailable'
  const terminalPill = !metrics ? 'Checking…' : `${metrics.terminal.activeSessions} active`
  const activity = metrics?.activity.slice(0, 6) ?? []

  return <div className="page-wrap dashboard-view">
    <div className="welcome-row">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" /> {today}</div>
        <h1>Good to see you, Abid <span className="wave">✳</span></h1>
        <p className="subtitle">Your development command center is ready.</p>
      </div>
      <button className="primary-btn" onClick={() => onNavigate('Projects')}><Plus size={17} /> New project</button>
    </div>

    {notice && <div className="notice"><Check size={16} />{notice}<button onClick={onDismissNotice} aria-label="Dismiss notice"><X size={14} /></button></div>}

    <section className="hero-card">
      <div className="hero-glow" />
      <div className="hero-content">
        <div className="hero-label"><Sparkles size={14} /> AI TEAM COMMAND CENTER</div>
        <h2>What are we building<br />today?</h2>
        <p>Describe your idea. Your team can turn it into a clear plan<br className="desktop-only" /> and a working project, one step at a time.</p>
        <button className="hero-btn" onClick={onOpenComposer}>Start with an idea <ArrowUpRight size={16} /></button>
        <div className="hero-note"><ShieldCheck size={14} /> You approve changes before they touch your files.</div>
      </div>
      <div className="hero-art">
        <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
        <div className="art-core"><Code2 size={34} /></div>
        <div className="float-chip chip-a"><Braces size={15} /><span>Build</span></div>
        <div className="float-chip chip-b"><Bot size={15} /><span>Agents</span></div>
        <div className="float-chip chip-c"><GitBranch size={15} /><span>Ship</span></div>
        <div className="art-stars">✦<br /><span>·</span></div>
      </div>
    </section>

    <div className="section-title dash-section-title">
      <div>
        <h3>Workspace overview</h3>
        <p>Live local metrics · auto-refreshes every 20s{metrics ? ` · last updated ${formatClock(metrics.refreshedAt)}` : ''}</p>
      </div>
      <div className="dash-section-actions">
        <button className="dash-refresh-btn" onClick={refresh} disabled={busy} title="Refresh live metrics">
          {busy ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />} {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
        <button className="text-btn" onClick={() => onNavigate('Environment')}>Manage environment <ArrowUpRight size={14} /></button>
      </div>
    </div>

    {error && <div className="dash-error" role="alert">
      <span>{metrics ? `Refresh failed: ${error} Showing the last snapshot from ${formatClock(metrics.refreshedAt)}.` : error}</span>
      <button onClick={refresh} disabled={busy}>Retry</button>
    </div>}

    {!metrics ? <section className="metrics-grid dash-metrics-grid" aria-busy={loading}>
      <Metric icon={<FolderKanban size={17} />} label="Active projects" value={loading ? '…' : '--'} detail={loading ? 'Reading local projects' : 'Projects are unavailable'} tone="violet" />
      <Metric icon={<Bot size={17} />} label="Connected agents" value={loading ? '…' : '--'} detail={loading ? 'Checking manager agents' : 'Agents are unavailable'} tone="orange" />
      <Metric icon={<Code2 size={17} />} label="Dev tools" value={loading ? '…' : '--'} detail={loading ? 'Scanning installed tools' : 'Tool scan is unavailable'} tone="blue" />
      <Metric icon={<Activity size={17} />} label="Local AI engine" value={loading ? '…' : '--'} detail={loading ? 'Checking Ollama on this device' : 'Ollama state is unavailable'} tone="green" />
    </section> : <section className="metrics-grid dash-metrics-grid">
      <Metric icon={<FolderKanban size={17} />} label="Active projects" value={pad(metrics.projects.active)} detail={`${metrics.projects.total} total · ${metrics.projects.archived} archived`} tone="violet" title="Counted from the local project database" />
      <Metric icon={<Bot size={17} />} label="Connected agents" value={`${pad(connectedCount)} / ${pad(agentTotal)}`} detail={`${enabledCount} enabled · real provider test results`} tone="orange" title="Agents enabled with a connected provider" />
      <Metric icon={<Code2 size={17} />} label="Dev tools" value={`${pad(metrics.tools.installed)} / ${pad(metrics.tools.total)}`} detail={metrics.tools.missing.length ? `Missing: ${metrics.tools.missing.join(', ')}` : 'All checked tools detected on PATH'} tone="blue" title={toolTitle} />
      <Metric icon={<Activity size={17} />} label="Local AI engine" value={metrics.ollama.status === 'running' ? 'Running' : metrics.ollama.status === 'installed' ? 'API offline' : 'Not installed'} detail={metrics.ollama.status === 'running' ? `${metrics.ollama.models} models · ${metrics.ollama.running} loaded` : metrics.ollama.message} tone={metrics.ollama.status === 'running' ? 'green' : metrics.ollama.status === 'installed' ? 'orange' : 'blue'} title={metrics.ollama.message} />
      <Metric icon={<GitBranch size={17} />} label="Git CLI" value={gitVersion} detail={metrics.git.available ? 'Available for source control' : 'Not detected on PATH'} tone="orange" title={metrics.git.message} />
      <Metric icon={<Braces size={17} />} label="GitHub CLI" value={metrics.github.authenticated ? 'Signed in' : metrics.github.available ? 'Not signed in' : 'Not installed'} detail={metrics.github.authenticated ? `${metrics.github.host || 'github.com'} · ${metrics.github.account || 'unknown account'}` : metrics.github.message} tone="violet" title={metrics.github.message} />
      <Metric icon={<Smartphone size={17} />} label="Android devices" value={metrics.android.available ? pad(metrics.android.deviceCount) : '--'} detail={metrics.android.available ? (metrics.android.deviceCount ? `${metrics.android.authorizedCount} authorized · adb devices` : 'No ADB devices connected') : metrics.android.message} tone="blue" title={metrics.android.message} />
      <Metric icon={<Terminal size={17} />} label="Terminal sessions" value={pad(metrics.terminal.activeSessions)} detail={`${metrics.terminal.recentCommands} commands in terminal history`} tone="green" title="Active persistent shell sessions and logged terminal commands" />
    </section>}

    <div className="lower-grid dash-lower-grid">
      <section className="panel agents-panel">
        <div className="panel-heading">
          <div><h3>Your AI team</h3><p>Four roles, configured independently</p></div>
          <button className="subtle-btn" onClick={() => onNavigate('AI Team')}>Open team <ArrowUpRight size={14} /></button>
        </div>
        <div className="agent-list">{teamRoles.map(agent => <div className="agent-row" key={agent.name}>
          <div className={`agent-avatar ${agent.color}`}>{agent.initial}</div>
          <div className="agent-info"><b>{agent.name}</b><small>{agent.role}</small></div>
          <span className={`agent-status ${agentState(agent.name.toLowerCase(), agent.state) === 'Connected' ? 'ready' : ''}`}><i />{agentState(agent.name.toLowerCase(), agent.state)}</span>
          <button className="more-btn" title={`${agent.name} options`} onClick={() => onNavigate('AI Team')}><ArrowUpRight size={15} /></button>
        </div>)}</div>
        <div className="panel-foot">
          <span><span className="status-pip" /> {connectedCount ? `${connectedCount} of ${agentTotal} manager agents connected` : `No providers connected · ${agentTotal} manager agents ready`}</span>
          <button onClick={() => onNavigate('AI Team')}>Configure agents <ArrowUpRight size={13} /></button>
        </div>
      </section>

      <section className="panel activity-panel">
        <div className="panel-heading">
          <div><h3>Recent activity</h3><p>Live from projects, Git, builds, terminals, and AI runs</p></div>
          <button className="more-btn" title="Refresh activity" onClick={refresh} disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}</button>
        </div>
        {activity.length ? <div className="dash-activity-list">
          {activity.map(item => <div className="dash-activity-entry" key={item.id}>
            <div className={`activity-icon ${activityTone(item.kind)}`}>{activityIcon(item.kind)}</div>
            <div className="dash-activity-info"><b>{item.title}</b><small title={item.detail}>{item.detail || '—'}</small></div>
            <span className="dash-activity-time" title={formatWhen(item.at)}>{relativeTime(item.at, now)}</span>
          </div>)}
        </div> : <div className="empty-activity">
          <div className="empty-clock"><Clock3 size={19} /></div>
          <b>It’s quiet in here</b>
          <p>Your project updates, Git commits, builds, and AI runs<br />will show up here.</p>
          <button onClick={onOpenComposer}>Create your first project <ArrowUpRight size={13} /></button>
        </div>}
      </section>
    </div>

    <div className="bottom-strip">
      <div className="bottom-item"><Terminal size={15} /><span>Terminal</span><span className="bottom-pill">{terminalPill}</span></div>
      <div className="bottom-item"><GitBranch size={15} /><span>GitHub</span><span className="bottom-pill">{githubPill}</span></div>
      <div className="bottom-item"><Smartphone size={15} /><span>Android device</span><span className="bottom-pill">{androidPill}</span></div>
      <button className="bottom-manage" onClick={() => onNavigate('GitHub')}>Open source control <ArrowUpRight size={13} /></button>
    </div>

    <footer className="footer"><span>NOVA LAB <span className="footer-muted">· v0.5.0 Android signing &amp; backend generation</span></span><span>Built for focus. Designed to ship.</span></footer>
  </div>
}
