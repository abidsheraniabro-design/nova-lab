import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Activity, ArrowDownToLine, ArrowUpRight, Bot, Box, Braces, Bug, Check, ChevronDown, CircleHelp, Clock3, Code2, Command, Cpu, Database, FolderKanban, GitBranch, LayoutDashboard, LayoutTemplate, MoreHorizontal, Package, Plus, Radio, Search, Settings2, ShieldCheck, Smartphone, Sparkles, Terminal, Workflow, X } from 'lucide-react'
import './App.css'
import { ProjectsView } from './Workspace'
const CodeStudio=lazy(()=>import('./CodeStudio').then(module=>({default:module.CodeStudio})))

const nav = [
  { title: 'WORKSPACE', items: [['Dashboard', LayoutDashboard], ['Projects', FolderKanban], ['AI Team', Bot], ['Team Chat', Radio]] },
  { title: 'BUILD', items: [['Code Studio', Code2], ['UI Designer', LayoutTemplate], ['Live Preview', Smartphone], ['Bug Doctor', Bug], ['APK Builder', Package]] },
  { title: 'CONNECT', items: [['GitHub', GitBranch], ['API Lab', Braces], ['Database Lab', Database], ['Extensions', Box]] },
]
const agents = [
  { name: 'Antigravity', role: 'Architect & planner', initial: 'A', color: 'violet', state: 'Profile ready' },
  { name: 'Claude', role: 'UI & code generation', initial: 'C', color: 'orange', state: 'Needs setup' },
  { name: 'DeepSeek', role: 'Debug & optimization', initial: 'D', color: 'blue', state: 'Needs setup' },
  { name: 'ChatGPT', role: 'Review & project lead', initial: 'G', color: 'green', state: 'Needs setup' },
]

function App() {
  const [active, setActive] = useState('Dashboard')
  const [showComposer, setShowComposer] = useState(false)
  const [idea, setIdea] = useState('')
  const [projects, setProjects] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('nova-project-briefs') ?? '[]') as string[] } catch { return [] } })
  const [notice, setNotice] = useState('')
  const [light, setLight] = useState(() => localStorage.getItem('nova-theme') === 'light')
  const [selectedProject, setSelectedProject] = useState<NovaProject | null>(null)
  const [activeProjectCount, setActiveProjectCount] = useState<number|null>(null)
  useEffect(() => { void window.nova.projects.list().then(items => setActiveProjectCount(items.filter(item => !item.archived).length)) }, [])
  useEffect(() => { void window.nova.settings.get('theme').then(value => { if (value === 'light' || value === 'dark') setLight(value === 'light') }); void window.nova.settings.get('projectBriefs').then(value => { if (Array.isArray(value)) setProjects(value as string[]) }) }, [])
  const notify = useCallback((message:string) => { setNotice(message); setTimeout(() => setNotice(''), 5000) }, [])
  const submitIdea = () => {
    if (!idea.trim()) return
    setProjects((items) => { const next = [idea.trim(), ...items]; void window.nova.settings.set('projectBriefs', next); return next })
    notify('Project brief saved locally. Connect an AI provider to generate a plan.')
    setIdea('')
    setShowComposer(false)
    setTimeout(() => setNotice(''), 5000)
  }
  return <div className={`app-shell ${light ? 'light' : ''}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Sparkles size={19} /></div><div><b>NOVA<span>LAB</span></b><small>NEW GENERATION DEVELOPERS</small></div></div>
      <button className="workspace-switch"><span className="workspace-dot">N</span><span className="workspace-name">Personal workspace<small>Local environment</small></span><ChevronDown size={14} /></button>
      <div className="nav-scroll">{nav.map(group => <section className="nav-group" key={group.title}><div className="nav-heading">{group.title}</div>{group.items.map(([label, Icon]) => <button key={label as string} onClick={() => setActive(label as string)} className={`nav-item ${active === label ? 'selected' : ''}`}><Icon size={16} strokeWidth={1.8} /><span>{label as string}</span>{label === 'AI Team' && <span className="nav-count">4</span>}</button>)}</section>)}
        <section className="nav-group"><div className="nav-heading">TOOLS</div><button className="nav-item" onClick={() => setActive('Software Installer')}><ArrowDownToLine size={16}/><span>Software Installer</span></button><button className="nav-item" onClick={() => setActive('Settings')}><Settings2 size={16}/><span>Settings</span></button></section>
      </div>
      <div className="sidebar-bottom"><div className="offline-card"><div className="offline-icon"><Cpu size={17}/></div><div><b>Offline ready</b><small>Local tools work anytime</small></div><span className="status-pip"/></div><button className="user-profile"><div className="user-avatar">AS</div><div><b>Abid Sherani</b><small>Free workspace</small></div><MoreHorizontal size={17}/></button></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{active}</b></div><div className="top-actions"><div className="connection"><span className="status-pip"/> Offline mode</div><button className="icon-btn" title="Search"><Search size={17}/></button><button className="icon-btn" title="Command palette"><Command size={17}/></button><button className="help-btn"><CircleHelp size={16}/><span>Help</span></button><button className="theme-btn" onClick={() => { const next=!light;setLight(next);localStorage.setItem('nova-theme',next?'light':'dark');void window.nova.settings.set('theme',next?'light':'dark') }} title="Toggle theme">{light ? '☾' : '☼'}</button></div></header>
      {active==='Dashboard'?<div className="page-wrap"><div className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line"/> MONDAY, DECEMBER 21, 2026</div><h1>Good to see you, Abid <span className="wave">✳</span></h1><p className="subtitle">Your development command center is ready.</p></div><button className="primary-btn" onClick={() => setActive('Projects')}><Plus size={17}/> New project</button></div>
        {notice && <div className="notice"><Check size={16}/>{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
        <section className="hero-card"><div className="hero-glow"/><div className="hero-content"><div className="hero-label"><Sparkles size={14}/> AI TEAM COMMAND CENTER</div><h2>What are we building<br/>today?</h2><p>Describe your idea. Your team can turn it into a clear plan<br className="desktop-only"/> and a working project, one step at a time.</p><button className="hero-btn" onClick={() => setShowComposer(true)}>Start with an idea <ArrowUpRight size={16}/></button><div className="hero-note"><ShieldCheck size={14}/> You approve changes before they touch your files.</div></div><div className="hero-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-core"><Code2 size={34}/></div><div className="float-chip chip-a"><Braces size={15}/><span>Build</span></div><div className="float-chip chip-b"><Bot size={15}/><span>Agents</span></div><div className="float-chip chip-c"><GitBranch size={15}/><span>Ship</span></div><div className="art-stars">✦<br/><span>·</span></div></div></section>
        <div className="section-title"><div><h3>Workspace overview</h3><p>A quick look at your local development environment</p></div><button className="text-btn" onClick={() => setActive('Settings')}>Manage environment <ArrowUpRight size={14}/></button></div>
        <section className="metrics-grid"><Metric icon={<FolderKanban size={17}/>} label="Active projects" value={String(activeProjectCount ?? 0).padStart(2,'0')} detail={activeProjectCount ? 'Local project folders' : 'Ready for your first build'} tone="violet"/><Metric icon={<Bot size={17}/>} label="Connected agents" value="00 / 04" detail="Agent profiles need providers" tone="orange"/><Metric icon={<Package size={17}/>} label="Dev tools" value="Detecting…" detail="Environment scan not available yet" tone="blue"/><Metric icon={<Activity size={17}/>} label="Local AI engine" value="Not installed" detail="Ollama can be added later" tone="green"/></section>
        <div className="lower-grid"><section className="panel agents-panel"><div className="panel-heading"><div><h3>Your AI team</h3><p>Four roles, configured independently</p></div><button className="subtle-btn" onClick={() => setActive('AI Team')}>Open team <ArrowUpRight size={14}/></button></div><div className="agent-list">{agents.map(agent => <div className="agent-row" key={agent.name}><div className={`agent-avatar ${agent.color}`}>{agent.initial}</div><div className="agent-info"><b>{agent.name}</b><small>{agent.role}</small></div><span className={`agent-status ${agent.state === 'Connected' ? 'ready' : ''}`}><i/>{agent.state}</span><button className="more-btn" title={`${agent.name} options`} onClick={() => setActive('AI Team')}><MoreHorizontal size={17}/></button></div>)}</div><div className="panel-foot"><span><span className="status-pip"/> No providers connected · profiles are placeholders</span><button onClick={() => setActive('AI Team')}>Configure agents <ArrowUpRight size={13}/></button></div></section>
          <section className="panel activity-panel"><div className="panel-heading"><div><h3>Recent activity</h3><p>Your latest workspace updates</p></div><button className="more-btn" title="More activity"><MoreHorizontal size={17}/></button></div>{projects.length ? <div className="activity-entry"><div className="activity-icon violet"><Sparkles size={15}/></div><div><b>Project brief saved</b><small>{projects[0]}</small></div><span>Just now</span></div> : <div className="empty-activity"><div className="empty-clock"><Clock3 size={19}/></div><b>It’s quiet in here</b><p>Your project updates and build activity<br/>will show up here.</p><button onClick={() => setShowComposer(true)}>Create your first project <ArrowUpRight size={13}/></button></div>}</section></div>
        <div className="bottom-strip"><div className="bottom-item"><Terminal size={15}/><span>Terminal</span><span className="bottom-pill">Not connected</span></div><div className="bottom-item"><GitBranch size={15}/><span>GitHub</span><span className="bottom-pill">Not connected</span></div><div className="bottom-item"><Smartphone size={15}/><span>Android device</span><span className="bottom-pill">Not detected</span></div><button className="bottom-manage" onClick={() => setActive('Settings')}>Configure <ArrowUpRight size={13}/></button></div>
        <footer className="footer"><span>NOVA LAB <span className="footer-muted">· Phase 2 development</span></span><span>Built for focus. Designed to ship.</span></footer>
      </div>:active==='Projects'?<ProjectsView notify={notify} onOpen={project=>{setSelectedProject(project);setActive('Code Studio')}}/>:active==='Code Studio'&&selectedProject?<Suspense fallback={<div className="module-placeholder">Loading the code editor…</div>}><CodeStudio project={selectedProject} notify={notify} onBack={()=>setActive('Projects')}/></Suspense>:<div className="module-placeholder"><div className="eyebrow">NOVA LAB · DEVELOPMENT ROADMAP</div><h1>{active}</h1><p>This module is scheduled for a later development phase. The Phase 2 project manager and code studio are available now.</p><button className="secondary-btn" onClick={()=>setActive('Dashboard')}>Back to dashboard <ArrowUpRight size={14}/></button></div>}
    </main>
    {showComposer && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowComposer(false)}><div className="idea-modal"><button className="modal-close" onClick={() => setShowComposer(false)}><X size={17}/></button><div className="modal-icon"><Workflow size={20}/></div><div className="eyebrow">NEW PROJECT</div><h2>Start with your idea</h2><p>Write a short brief. NOVA LAB saves it in this workspace so you can turn it into a plan as integrations become available.</p><label htmlFor="idea">Project idea</label><textarea id="idea" autoFocus placeholder="For example: a simple habit tracker for Android…" value={idea} onChange={e => setIdea(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submitIdea() }}/><div className="modal-actions"><span>Saved only on this device</span><button className="primary-btn" onClick={submitIdea} disabled={!idea.trim()}>Save project brief <ArrowUpRight size={15}/></button></div></div></div>}
  </div>
}
function Metric({icon,label,value,detail,tone}:{icon:React.ReactNode,label:string,value:string,detail:string,tone:string}) { return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-detail"><span className="metric-dot"/> {detail}</div></div> }
export default App
