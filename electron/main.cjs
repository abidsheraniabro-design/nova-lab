const { app, BrowserWindow, shell, ipcMain, dialog, safeStorage } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const initSqlJs = require('sql.js')
const { initializeSchema } = require('./database.cjs')
const { isInside, safeProjectName } = require('./path-safety.cjs')
const { createAIEngine } = require('./ai-engine.cjs')
const { selectContext } = require('./project-context.cjs')
const { TaskQueue } = require('./task-queue.cjs')
const { checkCli, runCli } = require('./cli-adapters.cjs')
const { createCredentialStore } = require('./credential-store.cjs')
const credentialStore=createCredentialStore(safeStorage)
const aiEngine=createAIEngine()
let taskQueue

let database
let databasePath
const protectedNames = new Set(['node_modules', '.git', 'dist', 'build', '.expo', '.gradle'])
function saveDb() {
  if (!database) return
  const temporary = `${databasePath}.tmp`
  require('node:fs').writeFileSync(temporary, Buffer.from(database.export()))
  require('node:fs').renameSync(temporary, databasePath)
}
function run(sqlText, params = []) { database.run(sqlText, params); saveDb() }
function rows(sqlText, params = []) {
  const statement = database.prepare(sqlText, params)
  const result = []
  while (statement.step()) result.push(statement.getAsObject())
  statement.free()
  return result
}
function projectRow(row) {
  return { id: row.id, name: row.name, root: row.root, archived: Boolean(row.archived), createdAt: row.created_at, updatedAt: row.updated_at, lastOpenedAt: row.last_opened_at || null }
}
function getProject(id) {
  const row = rows('SELECT * FROM projects WHERE id=?', [id])[0]
  if (!row) throw new Error('Project not found.')
  return projectRow(row)
}
async function projectPath(id, relative = '') {
  const project = getProject(id)
  const root = await fs.realpath(project.root)
  const target = path.resolve(root, relative || '.')
  if (!isInside(root, target)) throw new Error('Path must stay inside this project.')
  let existing = target
  while (!existsSync(existing) && existing !== root) existing = path.dirname(existing)
  const resolvedParent = await fs.realpath(existing)
  if (!isInside(root, resolvedParent)) throw new Error('Symbolic links outside the project are not allowed.')
  return target
}
async function listFiles(root, relative = '', depth = 0, limit = { n: 0 }) {
  if (depth > 12 || limit.n > 500) return []
  const base = relative ? path.join(root, relative) : root
  const names = await fs.readdir(base, { withFileTypes: true })
  const entries = []
  for (const entry of names.sort((a,b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') && ['.git', '.nova'].includes(entry.name)) continue
    if (protectedNames.has(entry.name)) continue
    if (++limit.n > 500) break
    const rel = path.posix.join(relative.replaceAll(path.sep, '/'), entry.name)
    const item = { name: entry.name, path: rel, type: entry.isDirectory() ? 'directory' : 'file' }
    if (entry.isDirectory()) item.children = await listFiles(root, rel, depth + 1, limit)
    entries.push(item)
  }
  return entries
}
async function createBackup(project, target) {
  const root = await fs.realpath(project.root)
  if (!existsSync(target) || (await fs.stat(target)).isDirectory()) return null
  const relative = path.relative(root, target)
  const backupRoot = path.join(app.getPath('userData'), 'backups', project.id)
  const backup = path.join(backupRoot, `${Date.now()}-${randomUUID()}`, relative)
  await fs.mkdir(path.dirname(backup), { recursive: true })
  await fs.copyFile(target, backup)
  const snapshots=(await fs.readdir(backupRoot)).sort()
  await Promise.all(snapshots.slice(0,Math.max(0,snapshots.length-20)).map(name=>fs.rm(path.join(backupRoot,name),{recursive:true,force:true})))
  return { id: path.relative(backupRoot, backup).replaceAll(path.sep, '/'), path: relative.replaceAll(path.sep, '/'), createdAt: new Date().toISOString() }
}
async function initializeDatabase() {
  const SQL = await initSqlJs({ locateFile: file => path.join(app.getAppPath(), 'node_modules/sql.js/dist', file) })
  databasePath = path.join(app.getPath('userData'), 'nova.sqlite')
  await fs.mkdir(path.dirname(databasePath), { recursive: true })
  database = new SQL.Database(existsSync(databasePath) ? new Uint8Array(await fs.readFile(databasePath)) : undefined)
  initializeSchema(database)
  const agents=[['antigravity','Google Antigravity','Architecture, planning, and multi-step development.'],['claude','Claude','UI, frontend, refactoring, and code quality.'],['deepseek','DeepSeek','Code generation, debugging, and optimization.'],['chatgpt','ChatGPT','Project planning, review, testing, and security.']]
  for(const [id,name,role] of agents)database.run('INSERT OR IGNORE INTO ai_agent_profiles(id,name,role) VALUES(?,?,?)',[id,name,role])
  saveDb()
  taskQueue=new TaskQueue({concurrency:1,onState:(id,status)=>{if(database){if(status==='running')run('UPDATE ai_tasks SET status=?,started_at=COALESCE(started_at,?) WHERE id=?',[status,new Date().toISOString(),id]);else run('UPDATE ai_tasks SET status=? WHERE id=?',[status,id])}for(const window of BrowserWindow.getAllWindows())window.webContents.send('ai:task-state',{id,status})}})
}

ipcMain.handle('projects:list', () => rows('SELECT * FROM projects ORDER BY archived ASC, COALESCE(last_opened_at, created_at) DESC').map(projectRow))
ipcMain.handle('projects:create', async (_, rawName) => {
  const name = safeProjectName(rawName)
  const base = path.join(app.getPath('documents'), 'NOVA LAB', 'Projects')
  await fs.mkdir(base, { recursive: true })
  const root = path.join(base, name)
  if (existsSync(root)) throw new Error('A folder with this name already exists in the chosen location.')
  await fs.mkdir(root)
  const id = randomUUID(), now = new Date().toISOString()
  run('INSERT INTO projects (id,name,root,created_at,updated_at) VALUES (?,?,?,?,?)', [id,name,root,now,now])
  await fs.mkdir(path.join(root,'.nova'), { recursive:true })
  return getProject(id)
})
ipcMain.handle('projects:import', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || !result.filePaths[0]) return null
  const root = await fs.realpath(result.filePaths[0])
  const existing = rows('SELECT * FROM projects WHERE root=?', [root])[0]
  if (existing) return projectRow(existing)
  const name = path.basename(root), id = randomUUID(), now = new Date().toISOString()
  run('INSERT INTO projects (id,name,root,created_at,updated_at) VALUES (?,?,?,?,?)', [id,name,root,now,now])
  return getProject(id)
})
ipcMain.handle('projects:open', async (_, id) => { const project = getProject(id); await fs.access(project.root); run('UPDATE projects SET last_opened_at=?,updated_at=? WHERE id=?', [new Date().toISOString(),new Date().toISOString(),id]); return getProject(id) })
ipcMain.handle('projects:rename', async (_, id, rawName) => {
  const name = safeProjectName(rawName), project = getProject(id), parent = path.dirname(project.root), target = path.join(parent,name)
  if (target !== project.root && existsSync(target)) throw new Error('A folder with this name already exists.')
  if (target !== project.root) await fs.rename(project.root, target)
  run('UPDATE projects SET name=?,root=?,updated_at=? WHERE id=?',[name,target,new Date().toISOString(),id]); return getProject(id)
})
ipcMain.handle('projects:duplicate', async (_, id) => {
  const project = getProject(id), parent = path.dirname(project.root), base = `${project.name} copy`; let name = base, index = 2
  while (existsSync(path.join(parent,name))) name = `${base} ${index++}`
  const target = path.join(parent,name); await fs.cp(project.root,target,{recursive:true,filter: source => !path.relative(project.root,source).split(path.sep).some(part => protectedNames.has(part))})
  const newId = randomUUID(), now = new Date().toISOString(); run('INSERT INTO projects (id,name,root,created_at,updated_at) VALUES (?,?,?,?,?)',[newId,name,target,now,now]); for(const setting of rows('SELECT key,value FROM project_settings WHERE project_id=?',[id])) run('INSERT INTO project_settings(project_id,key,value) VALUES(?,?,?)',[newId,setting.key,setting.value]); return getProject(newId)
})
ipcMain.handle('projects:archive', (_, id, archived) => { getProject(id); run('UPDATE projects SET archived=?,updated_at=? WHERE id=?',[archived?1:0,new Date().toISOString(),id]); return getProject(id) })
ipcMain.handle('projects:delete', async (_, id, deleteFiles) => {
  const project=getProject(id)
  if (deleteFiles) { const confirmed=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Move to Recycle Bin'],defaultId:0,cancelId:0,title:'Delete project files?',message:`Move “${project.name}” and all its files to the Recycle Bin?`}); if (confirmed.response!==1) return false; await shell.trashItem(project.root) }
  run('DELETE FROM projects WHERE id=?',[id]); return true
})
ipcMain.handle('projects:search', (_, query) => { const q=String(query); return rows('SELECT * FROM projects WHERE instr(lower(name),lower(?))>0 OR instr(lower(root),lower(?))>0 ORDER BY updated_at DESC',[q,q]).map(projectRow) })
ipcMain.handle('settings:get', (_, key) => { const row=rows('SELECT value FROM settings WHERE key=?',[key])[0]; return row ? JSON.parse(row.value) : null })
ipcMain.handle('settings:set', (_, key, value) => { run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[String(key),JSON.stringify(value)]); return true })
ipcMain.handle('project-settings:get', (_, id, key) => {getProject(id);const row=rows('SELECT value FROM project_settings WHERE project_id=? AND key=?',[id,key])[0];return row?JSON.parse(row.value):null})
ipcMain.handle('project-settings:set', (_, id,key,value)=>{getProject(id);run('INSERT INTO project_settings(project_id,key,value) VALUES(?,?,?) ON CONFLICT(project_id,key) DO UPDATE SET value=excluded.value',[id,String(key),JSON.stringify(value)]);return true})
ipcMain.handle('files:list', async (_, id) => listFiles(await fs.realpath(getProject(id).root)))
ipcMain.handle('files:read', async (_, id, relative) => { const target=await projectPath(id,relative); const stat=await fs.stat(target); if (!stat.isFile() || stat.size>2*1024*1024) throw new Error('Only files up to 2 MB can be opened in the editor.'); return await fs.readFile(target,'utf8') })
ipcMain.handle('files:write', async (_, id, relative, content) => {
  if(typeof content!=='string'||Buffer.byteLength(content)>2*1024*1024) throw new Error('File content exceeds the 2 MB editor limit.')
  const target=await projectPath(id,relative), project=getProject(id); await fs.mkdir(path.dirname(target),{recursive:true}); await createBackup(project,target)
  const temporary=`${target}.nova-${randomUUID()}.tmp`; await fs.writeFile(temporary,content,{encoding:'utf8',flag:'wx'}); await fs.rename(temporary,target); run('UPDATE projects SET updated_at=? WHERE id=?',[new Date().toISOString(),id]); return true
})
ipcMain.handle('files:create', async (_, id, relative, type) => { const target=await projectPath(id,relative); await fs.mkdir(path.dirname(target),{recursive:true}); if(type==='directory') await fs.mkdir(target); else await fs.writeFile(target,'',{flag:'wx'}); return true })
ipcMain.handle('files:rename', async (_, id, from, to) => {const source=await projectPath(id,from),target=await projectPath(id,to);await fs.rename(source,target);return true})
ipcMain.handle('files:move', async (_, id, from, to) => {const source=await projectPath(id,from),target=await projectPath(id,to);await fs.mkdir(path.dirname(target),{recursive:true});await fs.rename(source,target);return true})
ipcMain.handle('files:delete', async (_, id, relative) => { const target=await projectPath(id,relative); const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete'],defaultId:0,cancelId:0,message:`Permanently delete “${path.basename(target)}”?`});if(answer.response!==1)return false;await fs.rm(target,{recursive:true});return true })
ipcMain.handle('backup:list', async (_,id) => {getProject(id);const root=path.join(app.getPath('userData'),'backups',id);try{const dirs=await fs.readdir(root);const result=[];for(const dir of dirs){const full=path.join(root,dir);const walk=async current=>{for(const entry of await fs.readdir(current,{withFileTypes:true})){const item=path.join(current,entry.name);if(entry.isDirectory())await walk(item);else result.push({id:path.relative(root,item).replaceAll(path.sep,'/'),path:path.relative(path.join(root,dir),item).replaceAll(path.sep,'/'),createdAt:new Date(Number(dir.split('-')[0])).toISOString()})}};await walk(full)}return result.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))}catch{return []}})
ipcMain.handle('backup:restore',async(_,id,backupId)=>{const project=getProject(id),root=path.join(app.getPath('userData'),'backups',id),source=path.resolve(root,backupId);if(!isInside(root,source))throw new Error('Invalid backup path.');const parts=backupId.split('/'),relative=parts.slice(1).join('/'),target=await projectPath(id,relative);await createBackup(project,target);await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(source,target);return true})
ipcMain.handle('terminal:run', async (event,id,command) => {
  const project=getProject(id); const cwd=await fs.realpath(project.root); const text=String(command).trim();if(!text||text.length>2000)throw new Error('Enter a command under 2,000 characters.')
  const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Run command'],defaultId:0,cancelId:0,title:'Approve terminal command',message:'Run this command with your current user permissions?',detail:`${text}\n\nWorking directory: ${cwd}`});if(approval.response!==1)return{cancelled:true,exitCode:null,output:''}
  const shellPath=process.platform==='win32'?(process.env.ComSpec||'cmd.exe'):'/bin/sh'; const args=process.platform==='win32'?['/d','/s','/c',text]:['-lc',text]
  const child=spawn(shellPath,args,{cwd,windowsHide:true,env:{...process.env,FORCE_COLOR:'0'}});let output='',limit=256*1024
  const send=chunk=>{const value=chunk.toString();output=(output+value).slice(-limit);event.sender.send('terminal:output',{id,chunk:value})};child.stdout.on('data',send);child.stderr.on('data',send)
  const exitCode=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve(code??1))})
  run('INSERT INTO terminal_logs(id,project_id,command,exit_code,output,created_at) VALUES(?,?,?,?,?,?)',[randomUUID(),id,text,exitCode,output,new Date().toISOString()]);return {exitCode,output}
})
ipcMain.handle('terminal:logs',(_,id)=>{getProject(id);return rows('SELECT * FROM terminal_logs WHERE project_id=? ORDER BY created_at DESC LIMIT 100',[id]).map(r=>({id:r.id,command:r.command,exitCode:r.exit_code,output:r.output,createdAt:r.created_at}))})
ipcMain.handle('dialog:open-folder',async()=>{const result=await dialog.showOpenDialog({properties:['openDirectory']});return result.canceled?null:result.filePaths[0]})


function dbRows(query,params=[]){return rows(query,params)}
function aiProviderRow(row){return{id:row.id,providerType:row.provider_type,name:row.name,endpoint:row.endpoint,model:row.model,enabled:Boolean(row.enabled),priority:row.priority,timeoutMs:row.timeout_ms,retryLimit:row.retry_limit,status:row.status,statusMessage:row.status_message,credentialPresent:Boolean(row.credential_enc),lastTestedAt:row.last_tested_at}}
function getAiProvider(id){const row=dbRows('SELECT * FROM ai_providers WHERE id=?',[id])[0];if(!row)throw new Error('AI provider not found.');return row}
function getAgent(id){const row=dbRows('SELECT * FROM ai_agent_profiles WHERE id=?',[id])[0];if(!row)throw new Error('AI agent not found.');return row}
async function encryptedCredential(value){return credentialStore.encrypt(value)}
async function decryptedCredential(row){return row.credential_enc?credentialStore.decrypt(row.credential_enc):''}
function insertEvent(taskId,type,detail=''){run('INSERT INTO ai_task_events(id,task_id,event_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),taskId,type,String(detail).slice(0,2000),new Date().toISOString()])}
async function cliCheck(provider){const result=await checkCli(provider.provider_type);if(result.status!=='installed')return{status:'not_connected',message:result.message,version:null};const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Send provider test'],defaultId:0,cancelId:0,title:'Test AI provider',message:'Send a short test prompt using this CLI?',detail:'This sends a real model request and may use provider quota or incur charges. No project files are included.'});if(approval.response!==1)return{status:'not_connected',message:`${result.version}. Test request cancelled by user.`,version:result.version};const request=await runCli(provider.provider_type,'Reply with the exact text: NOVA LAB connection verified. Do not inspect or modify files.',{cwd:app.getPath('userData'),timeoutMs:60000});return request.text?{status:'connected',message:`${result.version}. A real CLI model request succeeded.`,version:result.version}:{status:'error',message:`${result.version}. CLI returned no response.`}}
async function testAiProvider(id){const provider=getAiProvider(id);let result;if(provider.provider_type==='antigravity'||provider.provider_type==='opencode')result=await cliCheck(provider);else if(provider.provider_type!=='ollama'&&!provider.credential_enc)result={status:'authentication_required',message:'Add an API key using the secure credential field.'};else{const key=provider.credential_enc?await decryptedCredential(provider):'';const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),provider.timeout_ms);try{result=await aiEngine.test({...provider,providerType:provider.provider_type,apiKey:key},{signal:controller.signal})}finally{clearTimeout(timer)}}const status=result.status==='connected'?'connected':result.status;run('UPDATE ai_providers SET status=?,status_message=?,last_tested_at=?,updated_at=? WHERE id=?',[status,result.message,new Date().toISOString(),new Date().toISOString(),id]);return{...result,providerId:id}}
async function createPromptContext(projectId,paths,agent,approved){if(!approved)return{system:'',files:[],excluded:[],chars:0};const project=getProject(projectId),entries=[];for(const relative of Array.isArray(paths)?paths.slice(0,40):[]){const target=await projectPath(projectId,relative);if(!isInside(await fs.realpath(project.root),target))continue;try{const stat=await fs.stat(target);if(!stat.isFile())continue;entries.push({path:relative,content:await fs.readFile(target,'utf8')})}catch{}}const memory=dbRows('SELECT title,content FROM project_memory WHERE project_id=? AND approved=1 ORDER BY updated_at DESC LIMIT 30',[projectId]);const selected=selectContext(entries,{maxChars:Math.min(Number(agent.max_context_chars)||40000,100000)});const blocks=[`Project: ${project.name}`,`Project root: ${project.root}`];if(memory.length)blocks.push('Approved project memory:\n'+memory.map(item=>`- ${item.title}: ${item.content}`).join('\n'));if(selected.included.length)blocks.push('User-selected project files:\n'+selected.included.map(item=>`--- ${item.path} ---\n${item.content}`).join('\n\n'));return{system:blocks.join('\n\n'),files:selected.included.map(item=>item.path),excluded:selected.excluded,chars:selected.chars}}
async function providerForAgent(agent){if(!agent.provider_id)throw new Error('Configure a provider for this agent first.');const row=getAiProvider(agent.provider_id);if(!row.enabled)throw new Error('This provider is disabled.');if(row.status!=='connected')throw new Error(`${row.name} is ${row.status.replaceAll('_',' ')}. Run a successful connection test first.`);if(row.provider_type==='antigravity'||row.provider_type==='opencode')return{...row,apiKey:''};return{...row,model:agent.model||row.model,apiKey:row.credential_enc?await decryptedCredential(row):''}}
async function invokeAgent(provider,messages,{cwd,signal,onChunk}={}){if(provider.provider_type==='antigravity'||provider.provider_type==='opencode'){const result=await runCli(provider.provider_type,messages.map(message=>`${message.role.toUpperCase()}:\n${message.content}`).join('\n\n'),{cwd,signal,timeoutMs:provider.timeout_ms||180000,model:provider.model||''});return{status:'completed',text:result.text}}let streamed=false;for(let attempt=0;attempt<=Math.max(0,Math.min(5,Number(provider.retry_limit)||0));attempt++){const result=await aiEngine.chat({...provider,providerType:provider.provider_type},messages,{signal,onChunk:chunk=>{streamed=true;onChunk?.(chunk)}});if(streamed||!['offline','service_unavailable','timeout'].includes(result.status)||attempt>=Math.max(0,Math.min(5,Number(provider.retry_limit)||0)))return result}return{status:'error',message:'Provider retry limit reached.'}}
function conversationRow(row){return{id:row.id,projectId:row.project_id,title:row.title,createdAt:row.created_at,updatedAt:row.updated_at}}
ipcMain.handle('ai:providers:list',()=>dbRows('SELECT * FROM ai_providers ORDER BY priority,name').map(aiProviderRow))
ipcMain.handle('ai:provider:save',async(_,input)=>{const now=new Date().toISOString(),id=input.id||randomUUID(),providerType=String(input.providerType||'');if(!['openai','anthropic','deepseek','google','ollama','compatible','antigravity','opencode'].includes(providerType))throw new Error('Unsupported provider type.');const existing=dbRows('SELECT * FROM ai_providers WHERE id=?',[id])[0];const endpoint=String(input.endpoint||'').trim(),model=String(input.model||'').trim(),name=String(input.name||providerType).trim().slice(0,80);if(!name||name.length>80)throw new Error('Enter a provider name.');if(endpoint&&providerType!=='antigravity'&&providerType!=='opencode')require('./ai-engine.cjs').normalizeBase(endpoint);let credential=existing?.credential_enc||null;if(input.apiKey?.trim())credential=await encryptedCredential(input.apiKey.trim());if(input.clearCredential)credential=null;const status=providerType==='ollama'||providerType==='antigravity'||providerType==='opencode'?'not_connected':credential?'not_connected':'authentication_required';run('INSERT INTO ai_providers(id,provider_type,name,endpoint,model,enabled,priority,timeout_ms,retry_limit,status,status_message,credential_enc,last_tested_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET provider_type=excluded.provider_type,name=excluded.name,endpoint=excluded.endpoint,model=excluded.model,enabled=excluded.enabled,priority=excluded.priority,timeout_ms=excluded.timeout_ms,retry_limit=excluded.retry_limit,status=excluded.status,status_message=excluded.status_message,credential_enc=excluded.credential_enc,updated_at=excluded.updated_at',[id,providerType,name,endpoint,model,input.enabled===false?0:1,Number(input.priority)||100,Math.max(5000,Math.min(600000,Number(input.timeoutMs)||120000)),Math.max(0,Math.min(5,Number(input.retryLimit)||0)),status,'Connection needs testing.',credential,existing?.last_tested_at||null,existing?.created_at||now,now]);return aiProviderRow(getAiProvider(id))})
ipcMain.handle('ai:provider:delete',async(_,id)=>{const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete provider'],defaultId:0,cancelId:0,message:'Delete this provider and its encrypted credential?'});if(answer.response!==1)return false;run('DELETE FROM ai_providers WHERE id=?',[id]);return true})
ipcMain.handle('ai:provider:test',async(_,id)=>testAiProvider(id))
ipcMain.handle('ai:agents:list',()=>dbRows('SELECT a.*,p.name AS provider_name,p.provider_type,p.status AS provider_status,p.status_message AS provider_message FROM ai_agent_profiles a LEFT JOIN ai_providers p ON a.provider_id=p.id ORDER BY a.id').map(row=>({id:row.id,name:row.name,role:row.role,providerId:row.provider_id,providerName:row.provider_name||null,providerType:row.provider_type||null,providerStatus:row.provider_status||'not_connected',providerMessage:row.provider_message||'No provider selected.',model:row.model||'',enabled:Boolean(row.enabled),instructions:row.instructions||'',maxContextChars:row.max_context_chars})))
ipcMain.handle('ai:agent:save',(_,input)=>{const old=getAgent(input.id),providerId=input.providerId||null;if(providerId)getAiProvider(providerId);run('UPDATE ai_agent_profiles SET provider_id=?,model=?,enabled=?,instructions=?,max_context_chars=? WHERE id=?',[providerId,String(input.model||''),input.enabled===false?0:1,String(input.instructions||'').slice(0,8000),Math.min(100000,Math.max(2000,Number(input.maxContextChars)||40000)),old.id]);return true})
ipcMain.handle('ai:conversations:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM ai_conversations WHERE project_id=? ORDER BY updated_at DESC LIMIT 100',[projectId]).map(conversationRow)})
ipcMain.handle('ai:conversation:create',(_,projectId,title='New conversation')=>{getProject(projectId);const id=randomUUID(),now=new Date().toISOString();run('INSERT INTO ai_conversations(id,project_id,title,created_at,updated_at) VALUES(?,?,?,?,?)',[id,projectId,String(title).slice(0,120),now,now]);return conversationRow(dbRows('SELECT * FROM ai_conversations WHERE id=?',[id])[0])})
ipcMain.handle('ai:conversation:messages',(_,id)=>dbRows('SELECT * FROM ai_messages WHERE conversation_id=? ORDER BY created_at',[id]).map(row=>({id:row.id,agentId:row.agent_id,role:row.role,content:row.content,status:row.status,createdAt:row.created_at})))
ipcMain.handle('ai:conversation:delete',async(_,id)=>{const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete conversation'],defaultId:0,cancelId:0,message:'Delete this conversation and its messages?'});if(answer.response!==1)return false;run('DELETE FROM ai_conversations WHERE id=?',[id]);return true})
ipcMain.handle('ai:send',async(event,input)=>{const project=getProject(input.projectId),agent=getAgent(input.agentId);if(!agent.enabled)throw new Error('This agent is disabled.');const provider=await providerForAgent(agent),conversationId=input.conversationId||randomUUID(),requestId=String(input.requestId||randomUUID()),now=new Date().toISOString();if(!input.conversationId)run('INSERT INTO ai_conversations(id,project_id,title,created_at,updated_at) VALUES(?,?,?,?,?)',[conversationId,project.id,String(input.text||'New conversation').slice(0,120),now,now]);else{const existing=dbRows('SELECT id FROM ai_conversations WHERE id=? AND project_id=?',[conversationId,project.id])[0];if(!existing)throw new Error('Conversation does not belong to this project.')}const text=String(input.text||'').trim();if(!text||text.length>20000)throw new Error('Enter a message up to 20,000 characters.');if(input.contextPaths?.length&&!input.shareContext)throw new Error('Project context was selected but external sharing was not approved.');const context=await createPromptContext(project.id,input.contextPaths||[],agent,input.shareContext===true);const system=[`You are ${agent.name}. ${agent.role}`,agent.instructions||'',context.system].filter(Boolean).join('\n\n');const history=dbRows('SELECT role,content FROM ai_messages WHERE conversation_id=? ORDER BY created_at',[conversationId]).map(row=>({role:row.role,content:row.content}));const messages=[{role:'system',content:system},...history,{role:'user',content:text}];const userId=randomUUID();run('INSERT INTO ai_messages(id,conversation_id,agent_id,role,content,created_at) VALUES(?,?,?,?,?,?)',[userId,conversationId,agent.id,'user',text,now]);run('UPDATE ai_conversations SET updated_at=? WHERE id=?',[now,conversationId]);run('INSERT INTO ai_tasks(id,project_id,conversation_id,description,assigned_agent_id,status,created_at) VALUES(?,?,?,?,?,?,?)',[requestId,project.id,conversationId,text,agent.id,'queued',now]);insertEvent(requestId,'created',`Assigned to ${agent.name}`);const queuedResult=await taskQueue.submit(requestId,async signal=>{const onChunk=chunk=>event.sender.send('ai:delta',{requestId,agentId:agent.id,chunk});let answer;try{answer=await invokeAgent(provider,messages,{cwd:project.root,signal,onChunk})}catch(error){answer={status:'error',message:String(error?.message||error).slice(0,1000)}}if(answer.status!=='completed'){run('UPDATE ai_tasks SET status=?,error=?,completed_at=? WHERE id=?',[answer.status==='cancelled'?'cancelled':'failed',answer.message||'Request failed.',new Date().toISOString(),requestId]);insertEvent(requestId,answer.status||'failed',answer.message||'');return{ok:false,status:answer.status,message:answer.message,requestId,conversationId,contextFiles:context.files,excluded:context.excluded}}const assistantId=randomUUID();run('INSERT INTO ai_messages(id,conversation_id,agent_id,role,content,created_at) VALUES(?,?,?,?,?,?)',[assistantId,conversationId,agent.id,'assistant',answer.text, new Date().toISOString()]);run('UPDATE ai_tasks SET status="completed",output=?,completed_at=? WHERE id=?',[answer.text,new Date().toISOString(),requestId]);insertEvent(requestId,'completed',`${context.files.length} context files`);run('INSERT INTO ai_execution_logs(id,project_id,task_id,agent_id,action_type,detail,created_at) VALUES(?,?,?,?,?,?,?)',[randomUUID(),project.id,requestId,agent.id,'provider_request',`${agent.name} response completed; ${context.files.length} context files shared.`,new Date().toISOString()]);return{ok:true,text:answer.text,requestId,conversationId,contextFiles:context.files,excluded:context.excluded}});return queuedResult?.cancelled?{ok:false,status:'cancelled',message:'Task cancelled before it started.',requestId,conversationId,contextFiles:context.files,excluded:context.excluded}:queuedResult})
ipcMain.handle('ai:cancel',(_,id)=>taskQueue.cancel(String(id)))
ipcMain.handle('ai:tasks:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT t.*,a.name AS agent_name FROM ai_tasks t LEFT JOIN ai_agent_profiles a ON a.id=t.assigned_agent_id WHERE t.project_id=? ORDER BY t.created_at DESC LIMIT 100',[projectId]).map(row=>({id:row.id,description:row.description,agentId:row.assigned_agent_id,agentName:row.agent_name,conversationId:row.conversation_id,status:row.status,output:row.output,error:row.error,createdAt:row.created_at,startedAt:row.started_at,completedAt:row.completed_at}))})
ipcMain.handle('ai:memory:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM project_memory WHERE project_id=? ORDER BY updated_at DESC',[projectId]).map(row=>({id:row.id,title:row.title,content:row.content,approved:Boolean(row.approved),updatedAt:row.updated_at}))})
ipcMain.handle('ai:memory:save',(_,input)=>{getProject(input.projectId);const now=new Date().toISOString(),id=input.id||randomUUID();run('INSERT INTO project_memory(id,project_id,title,content,approved,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,content=excluded.content,approved=excluded.approved,updated_at=excluded.updated_at',[id,input.projectId,String(input.title||'Technical note').slice(0,120),String(input.content||'').slice(0,10000),input.approved?1:0,now,now]);return id})
ipcMain.handle('ai:memory:delete',(_,id)=>{run('DELETE FROM project_memory WHERE id=?',[id]);return true})
ipcMain.handle('ai:apply-file',async(_,input)=>{const project=getProject(input.projectId),target=await projectPath(input.projectId,input.path),before=existsSync(target)?await fs.readFile(target,'utf8'):'';const action=await dialog.showMessageBox({type:'warning',buttons:['Reject','Apply approved change'],defaultId:0,cancelId:0,title:'Approve AI code change',message:`Apply AI-proposed changes to ${input.path}?`,detail:`The current file will be backed up before writing.\n\n${String(input.summary||'AI edit').slice(0,1500)}`});const id=randomUUID(),now=new Date().toISOString();if(action.response!==1){run('INSERT INTO ai_approvals(id,project_id,action_type,target,preview,risk_level,status,created_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,project.id,'file_write',input.path,String(input.content).slice(0,5000),'medium','rejected',now,now]);return{applied:false}}run('INSERT INTO ai_approvals(id,project_id,action_type,target,preview,risk_level,status,created_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,project.id,'file_write',input.path,String(input.content).slice(0,5000),'medium','approved',now,now]);await fs.mkdir(path.dirname(target),{recursive:true});await createBackup(project,target);const temp=`${target}.nova-${randomUUID()}.tmp`;await fs.writeFile(temp,String(input.content),{encoding:'utf8',flag:'wx'});await fs.rename(temp,target);run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),project.id,'approved_file_write',`${input.path} (previous bytes: ${Buffer.byteLength(before)})`,new Date().toISOString()]);return{applied:true}})
ipcMain.handle('ollama:state',async(_,endpoint='http://127.0.0.1:11434')=>{const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434');try{const [tags,ps,version]=await Promise.all([fetch(`${base}/api/tags`),fetch(`${base}/api/ps`),fetch(`${base}/api/version`)]);if(!tags.ok)throw new Error(`Ollama returned HTTP ${tags.status}.`);const list=await tags.json(),running=ps.ok?await ps.json():{models:[]},ver=version.ok?await version.json():{};return{status:'connected',version:ver.version||'unknown',models:list.models||[],running:running.models||[]}}catch(error){return{status:'offline',message:String(error.message||error).slice(0,300),models:[],running:[]}}})
ipcMain.handle('ollama:pull',async(event,endpoint,model)=>{const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434');if(!String(model).trim())throw new Error('Enter a model name.');const response=await fetch(`${base}/api/pull`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:String(model).trim(),stream:true})});if(!response.ok)return{ok:false,message:`Ollama returned HTTP ${response.status}.`};const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';for(;;){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);try{const progress=JSON.parse(line);event.sender.send('ollama:progress',{model,progress})}catch{}}}return{ok:true}})
ipcMain.handle('ollama:delete',async(_,endpoint,model)=>{const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete model'],defaultId:0,cancelId:0,message:`Delete local Ollama model “${model}”?`});if(answer.response!==1)return false;const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434'),response=await fetch(`${base}/api/delete`,{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({model})});if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}.`);return true})
ipcMain.handle('ollama:unload',async(_,endpoint,model)=>{const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434'),response=await fetch(`${base}/api/generate`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model,prompt:'',keep_alive:0,stream:false})});if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}.`);return true})
ipcMain.handle('cli:check',async(_,type)=>{if(!['antigravity','opencode'].includes(type))throw new Error('Unsupported CLI.');return checkCli(type)})

function createWindow() {
  const window = new BrowserWindow({ width: 1440,height:960,minWidth:920,minHeight:680,backgroundColor:'#0b0b10',title:'NOVA LAB',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true} })
  window.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('https://'))shell.openExternal(url);return{action:'deny'}})
  if(process.env.NOVA_DEV_SERVER_URL)window.loadURL(process.env.NOVA_DEV_SERVER_URL);else window.loadFile(path.join(__dirname,'../dist/index.html'))
}
app.whenReady().then(async()=>{await initializeDatabase();createWindow();app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()})}).catch(error=>{console.error('NOVA LAB startup failed',error);app.quit()})
app.on('window-all-closed',()=>{saveDb();if(process.platform!=='darwin')app.quit()})
