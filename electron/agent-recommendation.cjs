const ROLE_SIGNALS={
  antigravity:['architecture','architect','plan','planning','multi-step','workflow','project structure','requirements','complex'],
  claude:['ui','ux','frontend','react','component','design','refactor','interface','accessibility'],
  deepseek:['debug','error','bug','optimize','backend','code','implementation','fix','performance'],
  chatgpt:['review','test','testing','security','documentation','quality','audit','risk','verify'],
}
const EXTENSIONS={ts:'TypeScript',tsx:'React/TypeScript',js:'JavaScript',jsx:'React/JavaScript',py:'Python',rs:'Rust',go:'Go',java:'Java',kt:'Kotlin',cpp:'C++',cc:'C++',c:'C',php:'PHP',html:'Web',css:'Web',sql:'SQL'}
function recommendLeader({task='',files=[],agents=[]}={}){
  const query=String(task).toLowerCase(),paths=files.map(file=>String(typeof file==='string'?file:file.path||'')),languages=[...new Set(paths.map(path=>EXTENSIONS[path.split('.').pop()?.toLowerCase()]).filter(Boolean))]
  const complexity=(query.length>500?2:query.length>180?1:0)+(paths.length>100?2:paths.length>25?1:0)+(query.match(/\b(and|also|plus|multiple|several|integrate|end-to-end)\b/g)?.length>2?1:0)
  const available=agents.filter(agent=>agent.enabled&&agent.providerStatus==='connected')
  const candidates=available.map(agent=>{const profile=`${agent.role||''} ${agent.instructions||''}`.toLowerCase(),profileTerms=new Set(profile.match(/[a-z][a-z0-9-]{2,}/g)||[]),taskTerms=query.match(/[a-z][a-z0-9-]{2,}/g)||[],profileMatches=taskTerms.filter(term=>profileTerms.has(term)),signals=ROLE_SIGNALS[agent.id]||[],explicitMatches=signals.filter(signal=>query.includes(signal)),matches=[...new Set([...explicitMatches,...profileMatches])];let score=explicitMatches.length*3+profileMatches.length*2;if(agent.id==='antigravity')score+=complexity*2;if(agent.id==='claude'&&languages.some(language=>language.startsWith('React')||language==='Web'))score+=2;if(agent.id==='deepseek'&&languages.some(language=>['Python','JavaScript','TypeScript','C++','C','Rust','Go'].includes(language)))score+=2;if(agent.id==='chatgpt'&&complexity>0)score+=1;return{agentId:agent.id,name:agent.name,score,matches}}).sort((a,b)=>b.score-a.score||a.agentId.localeCompare(b.agentId))
  if(!candidates.length)return{recommendedAgentId:null,reason:'No enabled agent has a provider connection that passed its connection test.',taskType:classifyTask(query),complexity,languages,candidates:[],missingCapabilities:['Connect and verify at least one supported provider.']}
  const winner=candidates[0],taskType=classifyTask(query),reason=winner.matches.length?`Recommended for ${taskType}: the saved agent profile matches ${winner.matches.slice(0,3).join(', ')}.`:`Recommended for ${taskType}: its enabled, connected profile is the strongest available fit for this task and project.`
  const missingCapabilities=[]
  if(/\b(adb|android device|install apk|wsl|linux command|terminal|run tests|build apk|gradle)\b/.test(query))missingCapabilities.push('This recommendation only selects a chat provider; device, terminal, and build operations still require their separate NOVA LAB workflows and approvals.')
  if(/\b(create|generate|edit|write|implement|refactor)\b/.test(query))missingCapabilities.push('Provider chat can propose code. It does not directly edit files; use the reviewed file-change flow to apply changes.')
  return{recommendedAgentId:winner.agentId,reason,taskType,complexity,languages,candidates,missingCapabilities}
}
function classifyTask(query){if(/\b(security|audit|review|test|verify|documentation)\b/.test(query))return'security, review, or verification';if(/\b(error|bug|debug|fix|failing|optimize)\b/.test(query))return'debugging or implementation';if(/\b(ui|ux|screen|interface|frontend|react|design)\b/.test(query))return'UI or frontend development';if(/\b(architecture|plan|requirements|workflow|integrate|end-to-end)\b/.test(query))return'planning or architecture';return'general development'}
function resolveLeaderId(manualLeaderId,selectedAgentIds=[]){if(manualLeaderId)return manualLeaderId;return selectedAgentIds.length===1?selectedAgentIds[0]:null}
module.exports={recommendLeader,classifyTask,resolveLeaderId}
