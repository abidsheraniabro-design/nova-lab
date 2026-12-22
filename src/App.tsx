import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpRight, Bot, Box, Braces, Bug, ChevronDown, CircleHelp, Code2, Command, Cpu, Database, FolderKanban, GitBranch, HardDrive, LayoutDashboard, LayoutTemplate, MoreHorizontal, Package, Radio, RefreshCw, Search, Settings2, Smartphone, Sparkles, Terminal, Workflow, X } from 'lucide-react'
import './App.css'
import { ProjectsView } from './Workspace'
import { UpdateCheck } from './UpdateCheck'
const CodeStudio=lazy(()=>import('./CodeStudio').then(module=>({default:module.CodeStudio})))
const AIWorkspace=lazy(()=>import('./AIWorkspace').then(module=>({default:module.AIWorkspace})))
const Phase4Workspace=lazy(()=>import('./Phase4Workspace').then(module=>({default:module.Phase4Workspace})))
const TerminalWorkspace=lazy(()=>import('./TerminalWorkspace').then(module=>({default:module.TerminalWorkspace})))
const AgentClis=lazy(()=>import('./AgentClis').then(module=>({default:module.AgentClis})))
const HardwareFloat=lazy(()=>import('./HardwareFloat').then(module=>({default:module.HardwareFloat})))
const Dashboard=lazy(()=>import('./Dashboard').then(module=>({default:module.Dashboard})))
const SourceControl=lazy(()=>import('./SourceControl').then(module=>({default:module.SourceControl})))

const nav = [
  { title: 'WORKSPACE', items: [['Dashboard', LayoutDashboard], ['Projects', FolderKanban], ['AI Team', Bot], ['Team Chat', Radio]] },
  { title: 'BUILD', items: [['Code Studio', Code2], ['UI Designer', LayoutTemplate], ['Prompt to App', Sparkles], ['Live Preview', Smartphone], ['Android Devices', Smartphone], ['Bug Doctor', Bug], ['APK Builder', Package]] },
  { title: 'SYSTEM', items: [['Terminal', Terminal], ['Linux Terminal', Terminal], ['Hardware Monitor', HardDrive], ['Environment', Cpu]] },
  { title: 'CONNECT', items: [['GitHub', GitBranch], ['API Lab', Braces], ['Database Lab', Database], ['Extensions', Box]] },
]

function makeUpdateError(currentVersion: string, error: unknown): NovaUpdateResult {
  return {
    status: 'error',
    currentVersion,
    latestVersion: null,
    releaseUrl: null,
    publishedAt: null,
    releaseName: null,
    assets: [],
    error: error instanceof Error ? error.message : String(error),
    checkedAt: new Date().toISOString(),
    cached: false,
  }
}

function App() {
  if(window.location.search.includes('hardware-meter=1'))return <Suspense fallback={<div className="module-placeholder">Starting hardware monitor…</div>}><HardwareFloat/></Suspense>
  return <MainApp/>
}
function MainApp() {
  const [active, setActive] = useState('AI Team')
  const [showComposer, setShowComposer] = useState(false)
  const [idea, setIdea] = useState('')
  const [notice, setNotice] = useState('')
  const [light, setLight] = useState(() => localStorage.getItem('nova-theme') === 'light')
  const [selectedProject, setSelectedProject] = useState<NovaProject | null>(null)
  const [showSetup, setShowSetup] = useState(false)
  const [teamAgents, setTeamAgents] = useState<NovaAgent[] | null>(null)
  const [openProviderSetup, setOpenProviderSetup] = useState(false)
  const [systemSummary, setSystemSummary] = useState<{platform:string;release:string;architecture:string;logicalCpus:number;totalMemoryBytes:number;online:boolean}|null>(null)
  const [updateStatus, setUpdateStatus] = useState<NovaUpdateResult | null>(null)
  const [updateBusy, setUpdateBusy] = useState(true)
  useEffect(()=>{const listener=(event:Event)=>{const id=(event as CustomEvent<string>).detail,route:Record<string,string>={visual:'UI Designer',prompt:'Prompt to App',preview:'Live Preview',android:'Android Devices',linux:'Linux Terminal',hardware:'Hardware Monitor',environment:'Environment'};if(route[id])setActive(route[id])};window.addEventListener('nova:navigate',listener);return()=>window.removeEventListener('nova:navigate',listener)},[])
  useEffect(() => { let active=true;void window.nova.ai.agents.list().then(items=>{if(active)setTeamAgents(items)}).catch(()=>undefined);return()=>{active=false} }, [])
  useEffect(() => { let active=true;void Promise.all([window.nova.settings.get('setupComplete'),window.nova.system.summary()]).then(([complete,summary])=>{if(!active)return;setSystemSummary({...summary,online:navigator.onLine});setShowSetup(complete!==true)}).catch(()=>undefined);return()=>{active=false} }, [])
  useEffect(() => { void window.nova.settings.get('theme').then(value => { if (value === 'light' || value === 'dark') setLight(value === 'light') }) }, [])
  useEffect(() => { let active = true; void window.nova.update.check().then(result => { if (active) setUpdateStatus(result) }).catch(error => { if (active) setUpdateStatus(makeUpdateError('', error)) }).finally(() => { if (active) setUpdateBusy(false) }); return () => { active = false } }, [])
  const notify = useCallback((message:string) => { setNotice(message); setTimeout(() => setNotice(''), 5000) }, [])
  const checkForUpdates = async (force: boolean) => {
    setUpdateBusy(true)
    try {
      const next = await window.nova.update.check(force ? { force: true } : undefined)
      setUpdateStatus(next)
    } catch (error) {
      setUpdateStatus(current => makeUpdateError(current?.currentVersion || '', error))
    } finally {
      setUpdateBusy(false)
    }
  }
  const managerAgents = teamAgents ?? []
  const managerCount = managerAgents.length || 20
  const finishSetup = () => { setShowSetup(false);void window.nova.settings.set('setupComplete',true) }
  const submitIdea = () => {
    const brief = idea.trim()
    if (!brief) return
    let existing: string[] = []
    try { existing = JSON.parse(localStorage.getItem('nova-project-briefs') ?? '[]') as string[] } catch { existing = [] }
    if (!Array.isArray(existing)) existing = []
    const next = [brief, ...existing]
    localStorage.setItem('nova-project-briefs', JSON.stringify(next))
    void window.nova.settings.set('projectBriefs', next)
    notify('Project brief saved locally. Connect an AI provider to generate a plan.')
    setIdea('')
    setShowComposer(false)
    setTimeout(() => setNotice(''), 5000)
  }
  return <div className={`app-shell ${light ? 'light' : ''}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Sparkles size={19} /></div><div><b>NOVA<span>LAB</span></b><small>NEW GENERATION DEVELOPERS</small></div></div>
      <button className="workspace-switch"><span className="workspace-dot">N</span><span className="workspace-name">Personal workspace<small>Local environment</small></span><ChevronDown size={14} /></button>
      <div className="nav-scroll">{nav.map(group => <section className="nav-group" key={group.title}><div className="nav-heading">{group.title}</div>{group.items.map(([label, Icon]) => <button key={label as string} onClick={() => setActive(label as string)} className={`nav-item ${active === label ? 'selected' : ''}`}><Icon size={16} strokeWidth={1.8} /><span>{label as string}</span>{label === 'AI Team' && <span className="nav-count">{managerCount}</span>}</button>)}</section>)}
        <section className="nav-group"><div className="nav-heading">TOOLS</div><button className={`nav-item ${active === 'Agent CLIs' ? 'selected' : ''}`} onClick={() => setActive('Agent CLIs')}><Terminal size={16}/><span>Agent CLIs</span></button><button className="nav-item" onClick={() => setActive('Software Installer')}><ArrowDownToLine size={16}/><span>Software Installer</span></button><button className={`nav-item ${active === 'Updates' ? 'selected' : ''}`} onClick={() => setActive('Updates')}><RefreshCw size={16}/><span>Updates</span>{updateStatus?.status === 'update-available' && <span className="update-nav-dot" title="Update available" />}</button><button className="nav-item" onClick={() => setActive('Settings')}><Settings2 size={16}/><span>Settings</span></button></section>
      </div>
      <div className="sidebar-bottom"><div className="offline-card"><div className="offline-icon"><Cpu size={17}/></div><div><b>Offline ready</b><small>Local tools work anytime</small></div><span className="status-pip"/></div><button className="user-profile"><div className="user-avatar">AS</div><div><b>Abid Sherani</b><small>Free workspace</small></div><MoreHorizontal size={17}/></button></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{active}</b></div><div className="top-actions"><div className="connection"><span className="status-pip"/> Offline mode</div><button className="help-btn" onClick={()=>setShowSetup(true)}>Setup</button><button className="icon-btn" title="Search"><Search size={17}/></button><button className="icon-btn" title="Command palette"><Command size={17}/></button><button className="help-btn"><CircleHelp size={16}/><span>Help</span></button><button className="theme-btn" onClick={() => { const next=!light;setLight(next);localStorage.setItem('nova-theme',next?'light':'dark');void window.nova.settings.set('theme',next?'light':'dark') }} title="Toggle theme">{light ? '☾' : '☼'}</button></div></header>
      {active==='Dashboard'?<Suspense fallback={<div className="module-placeholder">Loading live dashboard…</div>}><Dashboard managerAgents={teamAgents} notice={notice} onDismissNotice={() => setNotice('')} onNavigate={setActive} onOpenComposer={() => setShowComposer(true)}/></Suspense>:active==='Projects'?<ProjectsView notify={notify} onOpen={project=>{setSelectedProject(project);setActive('Code Studio')}}/>:active==='Code Studio'&&selectedProject?<Suspense fallback={<div className="module-placeholder">Loading the code editor…</div>}><CodeStudio project={selectedProject} notify={notify} onBack={()=>setActive('Projects')}/></Suspense>:active==='AI Team'||active==='Team Chat'?<Suspense fallback={<div className="module-placeholder">Loading AI workspace…</div>}><AIWorkspace initialProject={selectedProject} notify={notify} initialTab={openProviderSetup?'providers':'chat'}/></Suspense>:active==='Agent CLIs'?<Suspense fallback={<div className="module-placeholder">Loading Agent CLIs…</div>}><AgentClis notify={notify} onOpenProviders={()=>setActive('AI Team')}/></Suspense>:active==='Terminal'?<Suspense fallback={<div className="module-placeholder">Loading terminal sessions…</div>}><TerminalWorkspace notify={notify}/></Suspense>:active==='GitHub'?<Suspense fallback={<div className="module-placeholder">Loading source control…</div>}><SourceControl initialProject={selectedProject} onNavigate={setActive}/></Suspense>:active==='Bug Doctor'?<Suspense fallback={<div className="module-placeholder">Loading Bug Doctor…</div>}><AIWorkspace initialProject={selectedProject} notify={notify} mode="doctor"/></Suspense>:['UI Designer','Prompt to App','Live Preview','Android Devices','APK Builder','Linux Terminal','Hardware Monitor','Environment'].includes(active)?<Suspense fallback={<div className="module-placeholder">Loading development workspace…</div>}><Phase4Workspace mode={({'UI Designer':'visual','Prompt to App':'prompt','Live Preview':'preview','Android Devices':'android','APK Builder':'android','Linux Terminal':'linux','Hardware Monitor':'hardware','Environment':'environment'} as const)[active as 'UI Designer'|'Prompt to App'|'Live Preview'|'Android Devices'|'APK Builder'|'Linux Terminal'|'Hardware Monitor'|'Environment']} initialProject={selectedProject} notify={notify}/></Suspense>:active==='Updates'?<UpdateCheck result={updateStatus} busy={updateBusy} onCheck={() => void checkForUpdates(true)} notify={notify}/>:<div className="module-placeholder"><div className="eyebrow">NOVA LAB · DEVELOPMENT ROADMAP</div><h1>{active}</h1><p>This module is scheduled for a later development phase. Project, AI, editor, and Phase 4 environment workspaces are available.</p><button className="secondary-btn" onClick={()=>setActive('Dashboard')}>Back to dashboard <ArrowUpRight size={14}/></button></div>}
    </main>
    {showComposer && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowComposer(false)}><div className="idea-modal"><button className="modal-close" onClick={() => setShowComposer(false)}><X size={17}/></button><div className="modal-icon"><Workflow size={20}/></div><div className="eyebrow">NEW PROJECT</div><h2>Start with your idea</h2><p>Write a short brief. NOVA LAB saves it in this workspace so you can turn it into a plan as integrations become available.</p><label htmlFor="idea">Project idea</label><textarea id="idea" autoFocus placeholder="For example: a simple habit tracker for Android…" value={idea} onChange={e => setIdea(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submitIdea() }}/><div className="modal-actions"><span>Saved only on this device</span><button className="primary-btn" onClick={submitIdea} disabled={!idea.trim()}>Save project brief <ArrowUpRight size={15}/></button></div></div></div>}
    {showSetup&&<div className="setup-backdrop"><section className="setup-dialog"><div className="brand-mark"><Sparkles size={18}/></div><div className="eyebrow">NOVA LAB · FIRST LAUNCH</div><h1>Set up your workspace</h1><p>Choose what to configure now. NOVA LAB stays local-first; cloud providers and large development tools are optional.</p><div className="setup-summary">{systemSummary?<><span>{systemSummary.platform} · {systemSummary.architecture} · {systemSummary.logicalCpus} logical CPUs</span><b>{(systemSummary.totalMemoryBytes/1024**3).toFixed(1)} GB · OS network {systemSummary.online?'online':'offline'}</b></>:<span>Reading operating-system information…</span>}</div><small className="setup-local-note">Network state is the operating system online hint, not a provider connection test.</small><div className="setup-options"><button onClick={()=>{finishSetup();setOpenProviderSetup(true);setActive('AI Team')}}><Bot size={18}/><span><b>Configure an AI provider</b><small>Open provider settings. Credentials are optional and cloud APIs may bill separately.</small></span><ArrowUpRight size={15}/></button><button onClick={()=>{finishSetup();setActive('Environment')}}><Cpu size={18}/><span><b>Check development tools</b><small>Detect local tools. Nothing installs until you request it and approve.</small></span><ArrowUpRight size={15}/></button></div><div className="setup-actions"><button className="secondary-btn" onClick={finishSetup}>Skip optional setup and open AI chat</button></div><small className="setup-local-note">You can reopen this guide with Setup in the top bar. No provider is connected until a real connection test succeeds.</small></section></div>}
  </div>
}
export default App
