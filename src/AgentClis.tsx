import { useCallback, useEffect, useState } from 'react'
import { Activity, Check, CircleStop, LoaderCircle, RefreshCw, Save, ShieldCheck, Terminal } from 'lucide-react'
import './AgentClis.css'

type Props={notify:(message:string)=>void;onOpenProviders:()=>void}

export function AgentClis({notify,onOpenProviders}:Props){
 const [items,setItems]=useState<NovaAgentCli[]>([])
 const [drafts,setDrafts]=useState<Record<string,string>>({})
 const [expanded,setExpanded]=useState<Record<string,boolean>>({})
 const [results,setResults]=useState<Record<string,string>>({})
 const [busy,setBusy]=useState('')
 const [loading,setLoading]=useState(true)

 const load=useCallback(async()=>{
  try{const list=await window.nova.agentClis.list();setItems(list);return list}catch(error){notify(String(error));return[]}
 },[notify])

 useEffect(()=>{let alive=true;void window.nova.agentClis.list().then(list=>{if(alive)setItems(list)}).catch(error=>notify(String(error))).finally(()=>{if(alive)setLoading(false)});return()=>{alive=false}},[notify])

 async function run(key:string,action:()=>Promise<void>){setBusy(key);try{await action()}catch(error){notify(String(error))}finally{setBusy('')}}

 function toggle(id:string){setExpanded(value=>({...value,[id]:!value[id]}))}

 function draftFor(item:NovaAgentCli){return drafts[item.id] ?? (item.source==='override'?item.binaryPath||'': '')}

 async function saveOverride(item:NovaAgentCli){
  const raw=draftFor(item).trim()
  await run(`override:${item.id}`,async()=>{
   const list=await window.nova.agentClis.setOverride(item.id,raw)
   setItems(list);setDrafts(value=>{const next={...value};delete next[item.id];return next});setResults(value=>{const next={...value};delete next[item.id];return next})
   notify(raw?'Custom CLI path saved. The next version check or bridge launch requires native approval.':'Custom CLI path cleared; PATH detection will be used.')
  })
 }

 async function probeVersion(item:NovaAgentCli){
  await run(`version:${item.id}`,async()=>{
   const list=await window.nova.agentClis.probeVersion(item.id)
   setItems(list);setExpanded(value=>({...value,[item.id]:true}))
   const next=list.find(entry=>entry.id===item.id)
   setResults(value=>({...value,[item.id]:next?.version?`Version checked: ${next.version}`:'Version check finished.'}))
   notify(next?.version?`${item.name} version: ${next.version}`:`${item.name} version check finished.`)
  })
 }

 async function testBridge(item:NovaAgentCli){
  await run(`test:${item.id}`,async()=>{
   const result=await window.nova.agentClis.test(item.id)
   setExpanded(value=>({...value,[item.id]:true}))
   setResults(value=>({...value,[item.id]:`Bridge test passed (${result.version}). ${result.text}`}))
   notify(`${item.name} bridge round-trip passed.`)
  })
 }

 async function stopBridges(){
  await run('stop',async()=>{
   await window.nova.agentClis.stop()
   setResults({})
   notify('All Agent CLI bridge processes were stopped.')
  })
 }

 return <section className="agent-clis-workspace">
  <header className="agent-clis-head">
   <div>
    <div className="eyebrow">LOCAL AGENT CLI DISCOVERY · APPROVAL-GATED JSON-RPC BRIDGE</div>
    <h1>Agent CLIs</h1>
    <p>NOVA LAB looks for installed agent CLIs on PATH without launching them. Version checks and bridge launches happen only after native approval, and the first bridge launch shows the canonical binary path and checked version.</p>
   </div>
   <div className="agent-clis-head-actions">
    <button className="secondary-btn" onClick={()=>void load()} disabled={busy!==''}><RefreshCw size={14}/> Refresh</button>
    <button className="secondary-btn" onClick={()=>void stopBridges()} disabled={busy!==''||loading}><CircleStop size={14}/> Stop bridges</button>
   </div>
  </header>

  <div className="agent-clis-notice"><ShieldCheck size={16}/><div><b>Nothing is bundled or automatically installed.</b><span>Install each CLI yourself and sign in through its official flow. NOVA LAB never invokes a detected CLI during discovery and never passes provider credentials into the bridge. One long-lived process per CLI runs with a fixed launch profile and sanitized environment.</span></div></div>

  <div className="agent-clis-grid">
   {items.map(item=>{
    const draft=draftFor(item)
    const isExpanded=expanded[item.id]===true||item.source==='override'||!item.available
    return <article className="agent-cli-card" key={item.id}>
     <div className="agent-cli-card-head">
      <div className="agent-cli-symbol"><Terminal size={18}/></div>
      <div className="agent-cli-summary">
       <div className="agent-cli-title"><b>{item.name}</b><code>{item.id}</code><span className={`agent-cli-badge ${item.available?'available':'missing'}`}>{item.available?'Detected':'Not detected'}</span></div>
       <small>Provider type: <code>{item.providerType}</code> · source: {item.source==='override'?'custom override':item.source==='path'?'PATH lookup':'none'}</small>
       <div className="agent-cli-path">{item.binaryPath||'No binary path resolved.'}</div>
       {item.error&&<div className="agent-cli-error">{item.error}</div>}
      </div>
     </div>

     <div className="agent-cli-meta">
      <span><b>Version:</b> {item.version||'Not checked yet'}</span>
      <span><b>Auto-launch:</b> never during discovery</span>
     </div>

     <div className="agent-cli-actions">
      <button className="secondary-btn" onClick={()=>void probeVersion(item)} disabled={!item.available||busy!==''}>
       {busy===`version:${item.id}`?<LoaderCircle size={14} className="spin"/>:<ShieldCheck size={14}/>} Check version
      </button>
      <button className="primary-btn" onClick={()=>void testBridge(item)} disabled={!item.available||busy!==''}>
       {busy===`test:${item.id}`?<LoaderCircle size={14} className="spin"/>:<Activity size={14}/>} Test bridge
      </button>
      <button className="secondary-btn" onClick={()=>toggle(item.id)}>{isExpanded?'Hide path override':'Custom path'}</button>
     </div>

     {isExpanded&&<div className="agent-cli-override">
      <label>Custom CLI path<small>Leave blank to use PATH detection. Absolute executable or Windows .cmd/.bat shim path; canonicalized and symlink escapes are rejected.</small>
       <input value={draft} onChange={event=>setDrafts(value=>({...value,[item.id]:event.target.value}))} placeholder={item.source==='override'?item.binaryPath||'':'/absolute/path/to/cli'}/>
      </label>
      <div className="agent-cli-override-actions">
       <button className="secondary-btn" onClick={()=>void saveOverride(item)} disabled={busy!==''}>
        {busy===`override:${item.id}`?<LoaderCircle size={14} className="spin"/>:<Save size={14}/>} Save path
       </button>
       <button className="secondary-btn" onClick={()=>{setDrafts(value=>({...value,[item.id]:''}));if(item.source==='override')void saveOverride({...item,binaryPath:''})}} disabled={busy!==''||!draft.trim()}>Clear override</button>
      </div>
     </div>}

     {results[item.id]&&<div className="agent-cli-result"><Check size={14}/><span>{results[item.id]}</span></div>}
    </article>
   })}
   {!items.length&&<div className="agent-clis-empty">{loading?'Loading agent CLI catalog…':'The Agent CLI catalog could not be loaded.'}</div>}
  </div>

  <footer className="agent-clis-foot">
   <div>
    <b>Use a detected CLI as an AI provider</b>
    <span>Open the AI workspace, add a provider with the matching “Agent CLI bridge” type, select it for any manager/leader/worker agent profile, then run Test. The connection test starts the first bridge only after approval and sends one short prompt. The bridge protocol is JSON-RPC 2.0 over line-delimited stdin/stdout; real CLI compatibility and sign-in flows remain unverified in this environment.</span>
   </div>
   <button className="primary-btn" onClick={onOpenProviders}>Open AI workspace</button>
  </footer>
 </section>
}
