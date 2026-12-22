import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleStop, Plus, RefreshCw, Terminal } from 'lucide-react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import './TerminalWorkspace.css'

type Profile='powershell'|'cmd'|'wsl'|'bash'
const profileLabel:Record<Profile,string>={powershell:'Windows PowerShell',cmd:'Command Prompt',wsl:'WSL2 Linux',bash:'Bash (host)'}
const terminalTheme={background:'#080d14',foreground:'#d7e2ef',cursor:'#8fd6b0',cursorAccent:'#080d14',selectionBackground:'#3b4a6b',black:'#0b1119',red:'#ff7b86',green:'#6bd6a1',yellow:'#e6c07b',blue:'#7fb2f0',magenta:'#c79bf2',cyan:'#6fd0d8',white:'#d7e2ef',brightBlack:'#5d6a7d',brightRed:'#ff9aa3',brightGreen:'#8ce5b8',brightYellow:'#f0d29a',brightBlue:'#a4c7f5',brightMagenta:'#ddb8fa',brightCyan:'#93e0e6',brightWhite:'#f2f6fb'}

export function TerminalWorkspace({notify}:{notify:(message:string)=>void}){
 const isWindows=/windows/i.test(navigator.userAgent),isLinux=/linux/i.test(navigator.userAgent)&&!isWindows
 const [projects,setProjects]=useState<NovaProject[]>([]),[projectId,setProjectId]=useState(''),[profile,setProfile]=useState<Profile>(isWindows?'powershell':'bash'),[distro,setDistro]=useState(''),[distributions,setDistributions]=useState<string[]>([]),[workspaces,setWorkspaces]=useState<{id:string;workspaceRoot:string;leaderName:string;request:string}[]>([]),[workspaceRoot,setWorkspaceRoot]=useState(''),[sessions,setSessions]=useState<NovaPtySession[]>([]),[activeId,setActiveId]=useState(''),[loadedProjectId,setLoadedProjectId]=useState(''),[opening,setOpening]=useState(false)
 const terminalHost=useRef<HTMLDivElement>(null),termRef=useRef<XTerm|null>(null),fitRef=useRef<FitAddon|null>(null),activeIdRef=useRef('')
 const sessionsRef=useRef(sessions)
 useEffect(()=>{sessionsRef.current=sessions},[sessions])
 const active=useMemo(()=>sessions.find(item=>item.id===activeId)||null,[sessions,activeId])
 const sessionsApi=window.nova.terminal.sessions
 const loading=loadedProjectId!==projectId

 useEffect(()=>{
  let alive=true
  void window.nova.projects.list().then(items=>{if(!alive)return;const available=items.filter(item=>!item.archived);setProjects(available);if(available[0])setProjectId(current=>current||available[0].id)}).catch(error=>notify(String(error)))
  if(isWindows)void window.nova.phase4.linux.status().then(status=>{if(!alive)return;const names=status.distributions.map(item=>item.name);setDistributions(names);setDistro(current=>current||status.distributions.find(item=>item.isDefault)?.name||names[0]||'')}).catch(error=>notify(String(error)))
  return()=>{alive=false}
 },[isWindows,notify])

 useEffect(()=>{
  if(!projectId)return
  let alive=true
  void Promise.all([sessionsApi.list(projectId),window.nova.ai.team.runs(projectId)]).then(([items,runs])=>{
   if(!alive)return
   setSessions(items)
   setActiveId(current=>items.some(item=>item.id===current)?current:(items.find(item=>item.status==='running')?.id||items[0]?.id||''))
   const activeWorkspaces=runs.filter(run=>run.workspaceStatus==='active'&&run.workspaceRoot).map(run=>({id:run.id,workspaceRoot:run.workspaceRoot,leaderName:run.leaderName,request:run.request}))
   setWorkspaces(activeWorkspaces)
   setWorkspaceRoot(current=>activeWorkspaces.some(item=>item.workspaceRoot===current)?current:'')
  }).catch(error=>notify(String(error))).finally(()=>{if(alive)setLoadedProjectId(projectId)})
  return()=>{alive=false}
 },[projectId,sessionsApi,notify])

 useEffect(()=>{
  const offOutput=sessionsApi.onOutput(event=>{
   setSessions(items=>items.map(item=>item.id===event.id?{...item,output:(item.output+event.chunk).slice(-512*1024),lastUsedAt:new Date().toISOString()}:item))
   if(event.id===activeIdRef.current)termRef.current?.write(event.chunk)
  })
  const offState=sessionsApi.onState(event=>{
   setSessions(items=>items.map(item=>item.id===event.id?{...item,status:event.status}:item))
   if(event.error&&event.id===activeIdRef.current)termRef.current?.write(`\r\n\x1b[31m${event.error}\x1b[0m\r\n`)
  })
  return()=>{offOutput();offState()}
 },[sessionsApi])

 // Mount the xterm.js terminal once. A single terminal renders whichever PTY
 // session is selected; snapshots are replayed on switch and live chunks are
 // written straight into xterm without round-tripping through React state.
 useEffect(()=>{
  const host=terminalHost.current
  if(!host)return
  const term=new XTerm({allowTransparency:false,cursorBlink:true,disableStdin:true,fontFamily:'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',fontSize:12,lineHeight:1.2,scrollback:5000,theme:terminalTheme})
  const fit=new FitAddon()
  term.loadAddon(fit)
  term.open(host)
  termRef.current=term;fitRef.current=fit
  let lastSize=''
  const sendSize=()=>{
   const id=activeIdRef.current
   if(!id)return
   const session=sessionsRef.current.find(item=>item.id===id)
   if(!session||session.status!=='running')return
   const size=`${term.cols}x${term.rows}`
   if(size===lastSize)return
   lastSize=size
   void sessionsApi.resize(id,term.cols,term.rows).catch(()=>{/* status events report a closed session */})
  }
  const fitAndSend=()=>{
   try{fit.fit()}catch{return}
   sendSize()
  }
  const dataDisposable=term.onData(data=>{
   const id=activeIdRef.current
   if(!id)return
   void sessionsApi.write(id,data).catch(error=>notify(String(error)))
  })
  term.attachCustomKeyEventHandler(event=>{
   if(event.type==='keydown'&&(event.ctrlKey||event.metaKey)&&event.shiftKey){
    if(event.code==='KeyC'&&term.hasSelection()){
     const selection=term.getSelection()
     if(selection)void navigator.clipboard.writeText(selection)
     return false
    }
    if(event.code==='KeyV'){
     void navigator.clipboard.readText().then(text=>{if(text)term.paste(text)}).catch(error=>notify(String(error)))
     return false
    }
   }
   return true
  })
  let frame=0
  const observer=new ResizeObserver(()=>{
   if(frame)return
   frame=requestAnimationFrame(()=>{frame=0;fitAndSend()})
  })
  observer.observe(host)
  const sizeTimer=window.setTimeout(fitAndSend,30)
  return()=>{
   window.clearTimeout(sizeTimer)
   if(frame)cancelAnimationFrame(frame)
   observer.disconnect()
   dataDisposable.dispose()
   term.dispose()
   termRef.current=null;fitRef.current=null
  }
 },[notify,sessionsApi])

 useEffect(()=>{
  activeIdRef.current=activeId
  const term=termRef.current,fit=fitRef.current
  if(!term)return
  const current=sessionsRef.current.find(item=>item.id===activeId)||null
  term.reset()
  term.options.disableStdin=!current||current.status!=='running'
  if(current?.output)term.write(current.output)
  if(current?.status==='running'){
   try{fit?.fit()}catch{/* the panel may be hidden during a tab switch */}
   if(term.cols&&term.rows)void sessionsApi.resize(current.id,term.cols,term.rows).catch(()=>{})
   term.focus()
  }
 },[activeId,sessionsApi])

 useEffect(()=>{
  const term=termRef.current
  if(term&&activeIdRef.current===activeId)term.options.disableStdin=!active||active.status!=='running'
 },[active,activeId])

 async function refresh(){if(!projectId)return;try{const items=await sessionsApi.list(projectId);setSessions(items);setActiveId(current=>items.some(item=>item.id===current)?current:(items.find(item=>item.status==='running')?.id||items[0]?.id||''))}catch(error){notify(String(error))}}

 async function openSession(profileToOpen=profile,sessionDistro=distro){if(!projectId){notify('Create or select a project before opening a terminal.');return}if(profileToOpen==='wsl'&&!sessionDistro){notify('Install or select a WSL distribution first.');return}setOpening(true);try{const term=termRef.current;const opened=await sessionsApi.open({projectId,profile:profileToOpen,distro:sessionDistro,workspaceRoot:workspaceRoot||undefined,cols:term?.cols,rows:term?.rows});if('cancelled' in opened){notify('Terminal open was cancelled.');return}setSessions(items=>[opened,...items.filter(item=>item.id!==opened.id)]);setActiveId(opened.id);notify(opened.outsideProjectRoot?`${profileLabel[profileToOpen]} opened in an agent workspace outside the project.`:`${profileLabel[profileToOpen]} PTY session opened.`)}catch(error){notify(String(error))}finally{setOpening(false)}}

 async function stopSession(item:NovaPtySession){try{const stopped=await sessionsApi.close(item.id);if(!stopped)return;setSessions(items=>items.map(session=>session.id===item.id&&session.status==='running'?{...session,status:'stopping'}:session))}catch(error){notify(String(error))}}

 function selectProfile(next:Profile){setProfile(next)}
 const profiles:Profile[]=isWindows?['powershell','cmd','wsl']:isLinux?['bash']:[]
 return <section className="terminal-workspace">
  <header className="terminal-workspace-head"><div><div className="eyebrow">REAL PTY · XTERM.JS · BOUNDED PERSISTED OUTPUT</div><h1>Terminal</h1><p>Open a real pseudo-terminal in the project root or an active agent workspace. A native approval dialog gates each new shell; after it opens, keyboard input goes directly to the PTY.</p></div><button className="secondary-btn" onClick={()=>void refresh()} disabled={!projectId||opening}><RefreshCw size={14}/> Refresh sessions</button></header>
  <div className="terminal-toolbar">
   <label>Project<select value={projectId} onChange={event=>{setProjectId(event.target.value);setActiveId('');setSessions([]);setWorkspaceRoot('')}} disabled={opening}><option value="">Select project</option>{projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
   <label>Shell<select value={profile} onChange={event=>selectProfile(event.target.value as Profile)} disabled={opening}>{profiles.map(item=><option key={item} value={item}>{profileLabel[item]}</option>)}</select></label>
   {profile==='wsl'&&<label>Distribution<select value={distro} onChange={event=>setDistro(event.target.value)} disabled={opening}><option value="">Select installed WSL distro</option>{distributions.map(item=><option key={item}>{item}</option>)}</select></label>}
   <label className="terminal-workspace-select">Working directory<select value={workspaceRoot} onChange={event=>setWorkspaceRoot(event.target.value)} disabled={opening}><option value="">Project root</option>{workspaces.map(item=><option key={item.id} value={item.workspaceRoot}>Agent workspace · {item.leaderName} · {item.request.slice(0,40)}</option>)}</select></label>
   <button className="primary-btn" disabled={opening||!projectId||!profiles.length} onClick={()=>void openSession()}><Plus size={14}/> {opening?'Waiting for approval…':'New session'}</button>
  </div>
  {!projects.length&&!loading&&<div className="terminal-empty">Create a project first; terminal sessions are kept with each project.</div>}
  <div className="terminal-session-shell">
   <nav className="terminal-tabs">{sessions.map(item=><button key={item.id} className={item.id===activeId?'selected':''} onClick={()=>setActiveId(item.id)}><span className={`terminal-status ${item.status}`}/>{profileLabel[item.profile]}{item.distro?` · ${item.distro}`:''}<small>{item.status}</small></button>)}</nav>
   {active&&<div className="terminal-session-meta"><span><Terminal size={14}/><b>{profileLabel[active.profile]}</b>{active.distro&&<span>· {active.distro}</span>}<span>· {active.cwd}</span><span className={`terminal-session-state ${active.status}`}>{active.status}</span></span>{active.status==='running'?<button className="danger-btn" onClick={()=>void stopSession(active)}><CircleStop size={14}/> Stop session</button>:<button className="secondary-btn" disabled={opening||!projectId} onClick={()=>void openSession(active.profile,active.distro || distro)}><Plus size={14}/> Open new session</button>}</div>}
   <div className="terminal-stage">
    <div className={`terminal-xterm ${active?'':'terminal-xterm-idle'}`} ref={terminalHost} aria-label="Interactive terminal" />
    {!active&&<div className="terminal-empty-overlay">{loading?'Loading project sessions…':opening?'Waiting for the native terminal approval dialog…':'Open a new PTY session to start an interactive shell.'}</div>}
   </div>
  </div>
  <footer className="terminal-workspace-note"><Terminal size={14}/><span>Output and session metadata are saved locally in SQLite with common credential assignments redacted. App restarts mark live PTYs interrupted; old sessions are snapshots and cannot be reattached. Each shell runs with your OS permissions in the chosen project root or registered active agent workspace; opening a workspace outside the project root shows an explicit warning dialog. The per-command approval form was replaced by approval to open the shell, so commands run directly in the PTY after that approval.</span></footer>
 </section>
}
