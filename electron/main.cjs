const { app, BrowserWindow, shell, ipcMain, dialog, safeStorage, desktopCapturer, screen } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const os = require('node:os')
const { spawn } = require('node:child_process')
const initSqlJs = require('sql.js')
const { initializeSchema } = require('./database.cjs')
const { isInside, safeProjectName, canonicalExecutable } = require('./path-safety.cjs')
const { createAIEngine } = require('./ai-engine.cjs')
const { selectContext } = require('./project-context.cjs')
const { TaskQueue } = require('./task-queue.cjs')
const { TEAM_ROSTER } = require('./agent-roster.cjs')
const teamWorkflow = require('./team-workflow.cjs')
const agentWorkspaces = require('./agent-workspaces.cjs')
const { checkCli, runCli } = require('./cli-adapters.cjs')
const { createCredentialStore } = require('./credential-store.cjs')
const phase4=require('./phase4-services.cjs')
const gitServices=require('./git-services.cjs')
const dashboardServices=require('./dashboard-services.cjs')
const androidServices=require('./android-services.cjs')
const backendServices=require('./backend-services.cjs')
const updateCheck=require('./update-check.cjs')
const agentCliDiscovery=require('./agent-cli-discovery.cjs')
const agentCliRegistry=require('./agent-cli-registry.cjs')
const { CliInstaller }=require('./agent-cli-installer.cjs')
const { AgentCliAuthManager }=require('./agent-cli-auth.cjs')
const { createOAuthService, describeOAuthProviders }=require('./oauth-service.cjs')
const { ProviderAuthService }=require('./provider-auth-service.cjs')
const { PermissionEngine, ApprovalManager, normalizeMode }=require('./permission-engine.cjs')
const { createToolExecutor }=require('./agent-tools.cjs')
const { electronDesktopCapture, takeScreenshot }=require('./screenshot-tool.cjs')
const { createGitSnapshot, restoreGitSnapshot }=require('./task-snapshot.cjs')
const { AgentLoop, buildAgentSystemPrompt }=require('./agent-loop.cjs')
const { runCliAgentTurn }=require('./agent-cli-runner.cjs')
const { createAgentCliBridgeManager } = require('./agent-cli-bridge.cjs')
const terminalPty=require('./terminal-pty.cjs')
const credentialStore=createCredentialStore(safeStorage)
const aiEngine=createAIEngine()
const hardwareSampler=phase4.createHardwareSampler()
let taskQueue
const previewProcesses=new Map()
const ptySessionMeta=new Map()
let ptyService=null
let ptyServiceError=null
const AGENT_CLI_OVERRIDES_KEY='agentCliOverrides'
const AGENT_CLI_VERSIONS_KEY='agentCliVersions'
const AGENT_PERMISSION_DEFAULT_KEY='agentPermissionDefault'
const AGENT_PROTECTED_PATHS_KEY='agentProtectedPaths'
const AGENT_GIT_SNAPSHOT_KEY='agentGitSnapshot'
let cliInstallerService=null
let agentCliAuthService=null
const permissionEngine=new PermissionEngine({platform:process.platform,env:process.env})
const approvalManager=new ApprovalManager({
 onRequest:approval=>{recordApprovalPending(approval);broadcastToWindows('agent:approval-request',approval)},
 onResolved:approval=>{recordApprovalResolved(approval);broadcastToWindows('agent:approval-resolved',approval)},
})
const oauthService=createOAuthService({credentialStore,openExternal:url=>shell.openExternal(url),env:process.env})
const providerAuthService=new ProviderAuthService({
 oauth:oauthService,
 credentialStore,
 store:{
  get:providerType=>rows('SELECT * FROM provider_auth WHERE provider_type=?',[providerType])[0]||null,
  list:()=>rows('SELECT * FROM provider_auth ORDER BY provider_type'),
  upsert:row=>{run('INSERT INTO provider_auth(provider_type,access_token_enc,refresh_token_enc,token_type,scope,expires_at,account,status,status_message,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider_type) DO UPDATE SET access_token_enc=excluded.access_token_enc,refresh_token_enc=excluded.refresh_token_enc,token_type=excluded.token_type,scope=excluded.scope,expires_at=excluded.expires_at,account=excluded.account,status=excluded.status,status_message=excluded.status_message,updated_at=excluded.updated_at',[row.provider_type,row.access_token_enc,row.refresh_token_enc,row.token_type,row.scope,row.expires_at,row.account,row.status,row.status_message,row.created_at,row.updated_at]);return row},
  delete:providerType=>run('DELETE FROM provider_auth WHERE provider_type=?',[providerType]),
 },
})
const desktopCapture=electronDesktopCapture({desktopCapturer,screen})
function broadcastToWindows(channel,payload){for(const window of BrowserWindow.getAllWindows()){if(window.isDestroyed())continue;try{window.webContents.send(channel,payload)}catch{}}}
function recordApprovalPending(approval){if(!database)return;try{run('INSERT OR REPLACE INTO agent_approvals(id,project_id,conversation_id,task_id,kind,title,detail,target,preview,status,decision,created_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[approval.id,approval.projectId,approval.conversationId,approval.taskId,approval.kind,approval.title,approval.detail,approval.target,approval.preview,'pending',null,approval.createdAt,null])}catch{}}
function recordApprovalResolved(approval){if(!database)return;try{run('UPDATE agent_approvals SET status=?,decision=?,resolved_at=? WHERE id=?',[approval.status||'resolved',approval.decision||null,new Date().toISOString(),approval.id])}catch{}}
function persistAudit(entry){if(!database)return;const record={id:entry.id||randomUUID(),projectId:entry.projectId||null,conversationId:entry.conversationId||null,taskId:entry.taskId||null,actionType:String(entry.actionType||'action'),target:String(entry.target||'').slice(0,2000),detail:String(entry.detail||'').slice(0,4000),decision:String(entry.decision||'allowed'),createdAt:entry.createdAt||new Date().toISOString()};try{run('INSERT INTO audit_log(id,project_id,conversation_id,task_id,action_type,target,detail,decision,created_at) VALUES(?,?,?,?,?,?,?,?,?)',[record.id,record.projectId,record.conversationId,record.taskId,record.actionType,record.target,record.detail,record.decision,record.createdAt])}catch{}return record}
function auditRow(row){return{id:row.id,projectId:row.project_id||null,conversationId:row.conversation_id||null,taskId:row.task_id||null,actionType:row.action_type,target:row.target,detail:row.detail,decision:row.decision,createdAt:row.created_at}}
function getGlobalPermissionMode(){return normalizeMode(settingJson(AGENT_PERMISSION_DEFAULT_KEY,'ask'),'ask')}
function getPreTaskGitSnapshot(){return settingJson(AGENT_GIT_SNAPSHOT_KEY,false)===true}
function syncAgentSettings(){const custom=settingJson(AGENT_PROTECTED_PATHS_KEY,[]);permissionEngine.setCustomProtectedPaths(Array.isArray(custom)?custom:[])}
function agentSettingsSnapshot(){return{defaultPermissionMode:getGlobalPermissionMode(),protectedPaths:permissionEngine.protectedPaths(),defaultProtectedPaths:permissionEngine.defaultProtectedPaths,customProtectedPaths:permissionEngine.customProtectedPaths,preTaskGitSnapshot:getPreTaskGitSnapshot()}}
function getConversationPermission(conversationId){const row=conversationId?rows('SELECT permission_mode FROM ai_conversations WHERE id=?',[conversationId])[0]:null;const globalMode=getGlobalPermissionMode(),stored=row?.permission_mode;return{conversationId:conversationId||null,globalMode,conversationMode:stored||null,mode:normalizeMode(stored,globalMode)}}
function setConversationPermission(conversationId,mode){const next=mode==='allow_all'||mode==='ask'?mode:null;if(!next)throw new Error('Permission mode must be ask or allow_all.');if(conversationId)run('UPDATE ai_conversations SET permission_mode=? WHERE id=?',[next,conversationId]);else writeSettingJson(AGENT_PERMISSION_DEFAULT_KEY,next);return getConversationPermission(conversationId)}
function getCliInstaller(){if(!cliInstallerService)cliInstallerService=new CliInstaller({userData:app.getPath('userData'),onProgress:event=>broadcastToWindows('agent:cli-progress',event)});return cliInstallerService}
function getCliAuth(){if(!agentCliAuthService)agentCliAuthService=new AgentCliAuthManager({resolveBinary:async cliId=>{const entry=await resolveAgentCliEntry(cliId);return entry.binaryPath},credentialStore,platform:process.platform,env:process.env,openExternal:url=>shell.openExternal(url),onEvent:event=>broadcastToWindows('agent:cli-auth-event',event)});return agentCliAuthService}
async function installedCliMap(){const result={};for(const entry of agentCliDiscovery.CLI_CATALOG){const meta=await getCliInstaller().readInstalled(entry.id).catch(()=>null);if(meta)result[entry.id]=meta}return result}
async function discoverCliEntries(ids){return agentCliDiscovery.discoverAgentClis({platform:process.platform,env:process.env,overrides:agentCliOverrides(),versions:agentCliVersions(),installed:await installedCliMap(),allowedOverrideRoots:[getCliInstaller().cliRoot],...ids?{ids}:{}})}
async function createProjectSnapshot({projectId,conversationId=null,taskId=null}){const project=getProject(projectId);const snapshot=await createGitSnapshot({projectRoot:project.root,taskId:taskId||randomUUID()});const record={id:randomUUID(),projectId,conversationId,taskId,method:snapshot.method||'none',ref:snapshot.ref||null,commitSha:snapshot.commitSha||null,dirty:snapshot.dirty?1:0,createdAt:new Date().toISOString()};run('INSERT INTO task_snapshots(id,project_id,conversation_id,task_id,method,ref,commit_sha,dirty,created_at) VALUES(?,?,?,?,?,?,?,?,?)',[record.id,record.projectId,record.conversationId,record.taskId,record.method,record.ref,record.commitSha,record.dirty,record.createdAt]);return{...snapshot,id:record.id,createdAt:record.createdAt}}
function snapshotRow(row){return{id:row.id,projectId:row.project_id,conversationId:row.conversation_id||null,taskId:row.task_id||null,method:row.method,ref:row.ref||null,commitSha:row.commit_sha||null,dirty:Boolean(row.dirty),createdAt:row.created_at}}
const agentCliBridge=createAgentCliBridgeManager({
 platform:process.platform,
 env:process.env,
 clientVersion:app.getVersion(),
 resolveCli:resolveAgentCliForBridge,
 authorize:authorizeAgentCliLaunch,
})
let hardwareWindow=null
let backgroundHardwareTimer=null
let environmentToolsCache={at:0,items:[]}
let githubAuthCache={at:0,value:null}
let androidDashboardCache={at:0,value:null}

let database
let databasePath
let appIsQuitting=false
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
function settingJson(key,fallback){try{const row=rows('SELECT value FROM settings WHERE key=?',[key])[0];if(!row)return fallback;return JSON.parse(row.value)??fallback}catch{return fallback}}
function writeSettingJson(key,value){run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[key,JSON.stringify(value)])}
function agentCliOverrides(){const raw=settingJson(AGENT_CLI_OVERRIDES_KEY,{}),result={};if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const entry of agentCliDiscovery.CLI_CATALOG){const value=raw[entry.id];if(typeof value==='string'&&value.trim())result[entry.id]=value.trim()}return result}
function agentCliVersions(){const raw=settingJson(AGENT_CLI_VERSIONS_KEY,{});return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}}
const cliAuthStatusCache=new Map()
async function decorateAgentClis(entries){
 const result=[]
 for(const entry of entries){
  const runtime=agentCliRegistry.runtimeFor(entry.id)
  const cached=cliAuthStatusCache.get(entry.id)
  const auth=entry.available&&cached?cached:null
  result.push({...entry,providerType:entry.providerType,installSupported:agentCliRegistry.isInstallSupported(entry.id,process.platform),manualInstall:Boolean(runtime.install.manualOnly),installed:entry.source==='installed',authMode:runtime.auth.mode,authChecked:Boolean(auth),signedIn:Boolean(auth?.signedIn),authStatus:auth?{signedIn:Boolean(auth.signedIn),account:auth.account||'',message:auth.message||'',method:auth.method||runtime.auth.mode}:null,ready:Boolean(entry.available&&auth?.signedIn)})
 }
 return result
}
async function listAgentClis(){
 const entries=await discoverCliEntries()
 return decorateAgentClis(entries)
}
async function ensureAgentCliVersion(entry,{force=false}={}){
 if(entry.version&&!force)return entry.version
 const approval=await dialog.showMessageBox({type:'question',buttons:['Cancel','Check version'],defaultId:0,cancelId:0,title:`Check ${entry.name} version`,message:`Run ${entry.name} with --version?`,detail:`Binary: ${entry.binaryPath}\n\nThis runs only the fixed --version probe. No prompt, project file, or credential is sent.`})
 if(approval.response!==1)throw new Error('CLI version check was cancelled.')
 const version=await agentCliDiscovery.probeCliVersion(entry,{platform:process.platform,env:process.env}),all=agentCliVersions()
 all[entry.id]={binaryPath:entry.binaryPath,version,checkedAt:new Date().toISOString()}
 writeSettingJson(AGENT_CLI_VERSIONS_KEY,all)
 return version
}
async function resolveAgentCliEntry(cliId,{requireVersion=false}={}){
 const catalog=agentCliDiscovery.cliById(cliId)
 const [detected]=await discoverCliEntries([catalog.id])
 if(!detected.available)throw new Error(detected.error||`${detected.name} is not available on PATH.`)
 if(requireVersion&&!detected.version)detected.version=await ensureAgentCliVersion(detected)
 return detected
}
async function resolveAgentCliForBridge(cliId){
 const catalog=agentCliDiscovery.cliById(cliId),entry=await resolveAgentCliEntry(cliId,{requireVersion:true})
 return{id:entry.id,name:entry.name,providerType:entry.providerType,binaryPath:entry.binaryPath,version:entry.version,args:[...catalog.args]}
}
async function authorizeAgentCliLaunch({name,binaryPath,version,args}){
 const approval=await dialog.showMessageBox({type:'question',buttons:['Cancel','Allow CLI'],defaultId:0,cancelId:0,title:`Allow ${name}?`,message:`Start ${name} for this app session?`,detail:`Binary: ${binaryPath}\nVersion: ${version||'Not checked'}\nArguments: ${args.join(' ')}\nProtocol: JSON-RPC over stdin/stdout (NOVA Agent Bridge ${agentCliDiscovery.BRIDGE_PROTOCOL_VERSION}), no shell, no credentials.\n\nThe CLI may use its own signed-in account and provider quota. One process is kept alive until NOVA LAB exits or the bridge is stopped.`})
 return approval.response===1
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
  database.run("UPDATE terminal_sessions SET status='interrupted',last_used_at=? WHERE status='running'",[new Date().toISOString()])
  for(const [id,name,role] of TEAM_ROSTER)database.run('INSERT OR IGNORE INTO ai_agent_profiles(id,name,role,capacity) VALUES(?,?,?,1)',[id,name,role])
  const interruptedAt=new Date().toISOString()
  database.run('UPDATE ai_team_items SET status=\'cancelled\',error=CASE WHEN status IN (\'queued\',\'running\') THEN \'Interrupted when NOVA LAB closed.\' ELSE error END,completed_at=COALESCE(completed_at,?) WHERE status IN (\'queued\',\'running\')',[interruptedAt])
  database.run('UPDATE ai_team_runs SET status=\'cancelled\',error=CASE WHEN status IN (\'queued\',\'planning\',\'running\') THEN \'Interrupted when NOVA LAB closed.\' ELSE error END,completed_at=COALESCE(completed_at,?) WHERE status IN (\'queued\',\'planning\',\'running\')',[interruptedAt])
  const leftoverWorkspaces=rows('SELECT r.workspace_mode AS mode,r.workspace_root AS dir,p.root AS project_root FROM ai_team_runs r JOIN projects p ON p.id=r.project_id WHERE r.workspace_root<>\'\'')
  await agentWorkspaces.cleanupWorkspaces({baseDir:agentWorkspaces.workspaceBaseDir(app.getPath('userData')),entries:leftoverWorkspaces})
  database.run('UPDATE ai_team_runs SET workspace_status=\'cleaned\' WHERE workspace_root<>\'\'')
  saveDb()
  taskQueue=new TaskQueue({concurrency:1,onState:(id,status)=>{if(database){if(status==='running')run('UPDATE ai_tasks SET status=?,started_at=COALESCE(started_at,?) WHERE id=?',[status,new Date().toISOString(),id]);else run('UPDATE ai_tasks SET status=? WHERE id=?',[status,id])}for(const window of BrowserWindow.getAllWindows())window.webContents.send('ai:task-state',{id,status})}})
  syncBackgroundHardware()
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
ipcMain.handle('app:system-summary',()=>phase4.createSystemSummary({osModule:os,platform:process.platform}))
const UPDATE_CACHE_KEY='updateCheckCache'
function readStoredUpdateResult(){
 try{
  const row=rows('SELECT value FROM settings WHERE key=?',[UPDATE_CACHE_KEY])[0]
  if(!row)return null
  const stored=JSON.parse(row.value)
  if(!stored||typeof stored.at!=='number'||!stored.result)return null
  if(Date.now()-stored.at>=updateCheck.CACHE_TTL_MS)return null
  if(stored.result.currentVersion!==app.getVersion())return null
  return stored.result
 }catch{return null}
}
ipcMain.handle('update:check',async(_,options)=>{
 const force=Boolean(options?.force)
 if(!force){const stored=readStoredUpdateResult();if(stored)return{...stored,cached:true}}
 const result=await updateCheck.checkForUpdate({currentVersion:app.getVersion(),repo:updateCheck.DEFAULT_REPO,force})
 if(result.status!=='error'){
  try{run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[UPDATE_CACHE_KEY,JSON.stringify({at:Date.now(),result})])}catch{}
 }
 return result
})
ipcMain.handle('update:open-release',async(_,url)=>{
 const target=updateCheck.resolveOpenReleaseUrl(url)
 await shell.openExternal(target)
 return true
})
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
function ptyProfileLabel(profile,distro=''){return profile==='powershell'?'PowerShell':profile==='cmd'?'Command Prompt':profile==='wsl'?`WSL${distro?` · ${distro}`:''}`:'Bash'}
function ptySend(meta,channel,payload){if(meta?.owner&&!meta.owner.isDestroyed()){try{meta.owner.send(channel,payload)}catch{}}}
function persistPtyOutput(meta,output,exitCode=undefined){if(!meta)return;try{const snapshot=terminalPty.boundedPersistedOutput(output,{redact:phase4.redactTerminalLog});run('UPDATE terminal_logs SET output=?,exit_code=COALESCE(?,exit_code) WHERE id=?',[snapshot,exitCode===undefined?null:exitCode,meta.logId])}catch{}}
function flushPtyLog(id){const meta=ptySessionMeta.get(id);if(!meta)return;if(meta.flushTimer){clearTimeout(meta.flushTimer);meta.flushTimer=null}const output=ptyService?.outputFor(id);if(output!==undefined)persistPtyOutput(meta,output)}
function handlePtyOutput({id,chunk}){const meta=ptySessionMeta.get(id);if(!meta)return;meta.lastUsedAt=new Date().toISOString();ptySend(meta,'terminal:session-output',{id,chunk});if(!meta.flushTimer){meta.flushTimer=setTimeout(()=>{meta.flushTimer=null;flushPtyLog(id)},1000);meta.flushTimer.unref?.()}}
function handlePtyExit(event){const meta=ptySessionMeta.get(event.id);if(!meta)return;if(meta.flushTimer){clearTimeout(meta.flushTimer);meta.flushTimer=null}const status=appIsQuitting?'interrupted':event.status;try{persistPtyOutput(meta,event.output,event.exitCode??null);run('UPDATE terminal_sessions SET status=?,last_used_at=? WHERE id=?',[status,event.lastUsedAt||new Date().toISOString(),event.id])}catch{}ptySessionMeta.delete(event.id);ptySend(meta,'terminal:session-state',{id:event.id,status,error:event.error||''})}
function getPtyService(){if(ptyService)return ptyService;if(ptyServiceError)throw new Error(ptyServiceError);try{ptyService=terminalPty.createTerminalPtyService({pty:terminalPty.loadNodePty(),platform:process.platform,env:process.env,onOutput:handlePtyOutput,onExit:handlePtyExit,maxSessions:terminalPty.MAX_SESSIONS});return ptyService}catch(error){ptyServiceError=`Real PTY support is unavailable in this build: ${String(error?.message||error)}`;throw new Error(ptyServiceError)}}
ipcMain.handle('agent-clis:list',()=>listAgentClis())
ipcMain.handle('agent-clis:set-override',async(_,input)=>{
 const catalog=agentCliDiscovery.cliById(input?.id),rawPath=String(input?.binaryPath??'').trim(),overrides=agentCliOverrides()
 if(rawPath){
  if(rawPath.length>4096||/[\0\r\n]/.test(rawPath))throw new Error('Enter a valid CLI path.')
  if(!path.isAbsolute(rawPath))throw new Error('Enter an absolute path to the CLI executable or command shim.')
  overrides[catalog.id]=canonicalExecutable(rawPath,{platform:process.platform,allowedRoots:[]})
 }else delete overrides[catalog.id]
 writeSettingJson(AGENT_CLI_OVERRIDES_KEY,overrides)
 const versions=agentCliVersions();if(versions[catalog.id]){delete versions[catalog.id];writeSettingJson(AGENT_CLI_VERSIONS_KEY,versions)}
 agentCliBridge.dispose(catalog.id)
 return listAgentClis()
})
ipcMain.handle('agent-clis:probe-version',async(_,cliId)=>{
 const entry=await resolveAgentCliEntry(String(cliId||''))
 await ensureAgentCliVersion(entry,{force:true})
 return listAgentClis()
})
ipcMain.handle('agent-clis:test',async(_,cliId)=>{
 const entry=await resolveAgentCliEntry(String(cliId||''),{requireVersion:true})
 const result=await agentCliBridge.chat(entry.id,{messages:[{role:'user',content:'Reply with the exact text: NOVA LAB bridge verified.'}],cwd:app.getPath('userData'),timeoutMs:30000})
 return{ok:true,text:result.text,version:entry.version}
})
ipcMain.handle('agent-clis:stop',async()=>{await agentCliBridge.shutdown();return true})
const cliInstallControllers=new Map()
const cliSignInControllers=new Map()
ipcMain.handle('agent-clis:install',async(_,cliId)=>{
 const id=String(cliId||'')
 agentCliRegistry.runtimeFor(id)
 if(!agentCliRegistry.isInstallSupported(id,process.platform))throw new Error(`${id} has no verified direct download for this platform. Install it manually or set a custom path override in Agent CLIs.`)
 if(cliInstallControllers.has(id))throw new Error('This CLI is already installing.')
 const controller=new AbortController()
 cliInstallControllers.set(id,controller)
 try{
  const result=await getCliInstaller().install(id,{signal:controller.signal})
  const versions=agentCliVersions()
  if(versions[id]){delete versions[id];writeSettingJson(AGENT_CLI_VERSIONS_KEY,versions)}
  agentCliBridge.dispose(id)
  return result
 }finally{cliInstallControllers.delete(id)}
})
ipcMain.handle('agent-clis:cancel-install',(_,cliId)=>{
 const controller=cliInstallControllers.get(String(cliId||''))
 if(!controller)return false
 controller.abort()
 return true
})
ipcMain.handle('agent-clis:uninstall',async(_,cliId)=>{
 const id=String(cliId||'')
 const result=await getCliInstaller().uninstall(id)
 cliAuthStatusCache.delete(id)
 agentCliBridge.dispose(id)
 return result
})
ipcMain.handle('agent-clis:auth-status',async(_,cliId)=>{
 const id=String(cliId||'')
 agentCliRegistry.runtimeFor(id)
 const entry=await resolveAgentCliEntry(id).catch(()=>null)
 if(!entry){
  const status={cliId:id,signedIn:false,method:agentCliRegistry.authSpecFor(id).mode,configured:false,account:'',message:'CLI is not installed yet.',checkedAt:new Date().toISOString(),available:false}
  cliAuthStatusCache.set(id,status)
  return status
 }
 const status=await getCliAuth().checkStatus(id)
 const normalized={...status,checkedAt:new Date().toISOString(),available:true}
 cliAuthStatusCache.set(id,normalized)
 return normalized
})
ipcMain.handle('agent-clis:sign-in',async(_,cliId)=>{
 const id=String(cliId||'')
 agentCliRegistry.runtimeFor(id)
 if(cliSignInControllers.has(id))throw new Error('A sign-in is already running for this CLI.')
 const controller=new AbortController()
 cliSignInControllers.set(id,controller)
 try{
  const status=await getCliAuth().startLogin(id,{signal:controller.signal})
  const normalized={...status,checkedAt:new Date().toISOString(),available:true}
  cliAuthStatusCache.set(id,normalized)
  return normalized
 }catch(error){
  const failed={cliId:id,signedIn:false,method:'command',configured:true,account:'',message:String(error?.message||error),checkedAt:new Date().toISOString(),available:true}
  cliAuthStatusCache.set(id,failed)
  throw error
 }finally{cliSignInControllers.delete(id)}
})
ipcMain.handle('agent-clis:cancel-sign-in',(_,cliId)=>{
 const id=String(cliId||'')
 const controller=cliSignInControllers.get(id)
 getCliAuth().cancelLogin(id)
 if(controller)controller.abort()
 return true
})
ipcMain.handle('agent-clis:sign-out',async(_,cliId)=>{
 const id=String(cliId||'')
 const status=await getCliAuth().signOut(id)
 const normalized={...status,checkedAt:new Date().toISOString(),available:true}
 cliAuthStatusCache.set(id,normalized)
 return normalized
})
ipcMain.handle('agent-clis:save-token',async(_,input={})=>{
 const id=String(input.cliId||'')
 const status=await getCliAuth().saveToken(id,input.token,{account:input.account||''})
 const normalized={...status,checkedAt:new Date().toISOString(),available:true}
 cliAuthStatusCache.set(id,normalized)
 return normalized
})
ipcMain.handle('agent-clis:enable-provider',async(_,cliId)=>{
 const id=String(cliId||''),catalog=agentCliDiscovery.cliById(id)
 const entry=await resolveAgentCliEntry(id).catch(()=>null)
 if(!entry)throw new Error('Install the CLI first.')
 let auth=cliAuthStatusCache.get(id)
 if(!auth){auth=await getCliAuth().checkStatus(id);cliAuthStatusCache.set(id,{...auth,checkedAt:new Date().toISOString(),available:true})}
 if(!auth?.signedIn)throw new Error('Sign in to the CLI first.')
 const now=new Date().toISOString(),name=catalog.name
 const existing=rows('SELECT * FROM ai_providers WHERE provider_type=?',[catalog.providerType])[0]
 const providerId=existing?.id||randomUUID()
 if(existing)run('UPDATE ai_providers SET name=?,enabled=1,status=?,status_message=?,updated_at=? WHERE id=?',[name,'connected',`${name} CLI is signed in and ready.`,now,providerId])
 else run('INSERT INTO ai_providers(id,provider_type,name,endpoint,model,enabled,priority,timeout_ms,retry_limit,status,status_message,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[providerId,catalog.providerType,name,'','',1,100,120000,1,'connected',`${name} CLI is signed in and ready.`,now,now])
 const agentMap={claude:'claude',codex:'chatgpt',opencode:'antigravity',agy:'antigravity',dsh:'deepseek'}
 const agentId=agentMap[id]||'claude'
 run('UPDATE ai_agent_profiles SET provider_id=?,enabled=1 WHERE id=?',[providerId,agentId])
 return{providerId,agentId,providerType:catalog.providerType,status:'connected'}
})
ipcMain.handle('agent:settings:get',()=>{syncAgentSettings();return agentSettingsSnapshot()})
ipcMain.handle('agent:settings:set',(_,input={})=>{
 if(input.defaultPermissionMode!==undefined)writeSettingJson(AGENT_PERMISSION_DEFAULT_KEY,normalizeMode(input.defaultPermissionMode,'ask'))
 if(Array.isArray(input.customProtectedPaths)){
  const cleaned=[...new Set(input.customProtectedPaths.map(item=>String(item||'').trim()).filter(Boolean).slice(0,50))]
  for(const item of cleaned){if(item.length>500||/[\0\r\n]/.test(item))throw new Error('Enter a valid protected path.')}
  permissionEngine.setCustomProtectedPaths(cleaned)
  writeSettingJson(AGENT_PROTECTED_PATHS_KEY,cleaned)
 }
 if(input.preTaskGitSnapshot!==undefined)writeSettingJson(AGENT_GIT_SNAPSHOT_KEY,input.preTaskGitSnapshot===true)
 syncAgentSettings()
 return agentSettingsSnapshot()
})
ipcMain.handle('agent:permissions:get',(_,conversationId)=>getConversationPermission(conversationId||null))
ipcMain.handle('agent:permissions:set',(_,input={})=>{
 const conversationId=input.conversationId||null
 const result=setConversationPermission(conversationId,input.mode)
 broadcastToWindows('agent:permission-mode',{conversationId,...result})
 return result
})
ipcMain.handle('agent:approval:list',(_,conversationId)=>approvalManager.pendingFor(conversationId||null))
ipcMain.handle('agent:approval:resolve',(_,input={})=>{
 const id=String(input.id||'')
 const decision=['allow','deny','allow_all'].includes(input.decision)?input.decision:'deny'
 return approvalManager.resolve(id,decision)
})
ipcMain.handle('agent:audit:list',(_,input={})=>{
 const limit=Math.min(500,Math.max(1,Number(input.limit)||100))
 const params=[]
 let query='SELECT * FROM audit_log'
 if(input.projectId){query+=' WHERE project_id=?';params.push(String(input.projectId))}
 query+=' ORDER BY created_at DESC LIMIT ?'
 params.push(limit)
 return rows(query,params).map(auditRow)
})
ipcMain.handle('agent:snapshots:list',(_,input={})=>{
 const limit=Math.min(100,Math.max(1,Number(input.limit)||25))
 if(input.projectId)return rows('SELECT * FROM task_snapshots WHERE project_id=? ORDER BY created_at DESC LIMIT ?',[String(input.projectId),limit]).map(snapshotRow)
 return rows('SELECT * FROM task_snapshots ORDER BY created_at DESC LIMIT ?',[limit]).map(snapshotRow)
})
ipcMain.handle('agent:snapshot:restore',async(_,snapshotId)=>{
 const row=rows('SELECT * FROM task_snapshots WHERE id=?',[String(snapshotId||'')])[0]
 if(!row)throw new Error('Snapshot not found.')
 if(!row.commit_sha)throw new Error('This snapshot has no git commit to restore.')
 const project=getProject(row.project_id)
 return restoreGitSnapshot({projectRoot:project.root,commitSha:row.commit_sha})
})
ipcMain.handle('agent:screenshot',async(_,input={})=>{
 const project=getProject(input.projectId)
 const result=await takeScreenshot({projectRoot:project.root,capture:desktopCapture,outputDir:input.outputDir?String(input.outputDir):'.nova/screenshots',fileName:input.fileName})
 persistAudit({projectId:project.id,conversationId:input.conversationId||null,taskId:null,actionType:'screenshot',target:result.path,detail:`User-requested screenshot (${result.bytes} bytes).`,decision:'allowed'})
 broadcastToWindows('agent:tool-event',{type:'screenshot',projectId:project.id,conversationId:input.conversationId||null,path:result.path})
 return result
})
ipcMain.handle('ai:oauth:providers',()=>describeOAuthProviders(process.env))
ipcMain.handle('ai:oauth:status',()=>providerAuthService.list())
ipcMain.handle('ai:oauth:sign-in',async(_,providerType)=>{
 const state=await providerAuthService.startSignIn(String(providerType||''))
 broadcastToWindows('ai:provider-auth-update',state)
 return state
})
ipcMain.handle('ai:oauth:refresh',async(_,providerType)=>{
 const state=await providerAuthService.refresh(String(providerType||''))
 broadcastToWindows('ai:provider-auth-update',state)
 return state
})
ipcMain.handle('ai:oauth:disconnect',async(_,providerType)=>{
 const state=await providerAuthService.disconnect(String(providerType||''))
 broadcastToWindows('ai:provider-auth-update',state)
 return state
})
ipcMain.handle('ai:oauth:cancel',async()=>{await oauthService.cancelAll();return true})
ipcMain.handle('terminal:sessions:open',async(event,input)=>{
 const project=getProject(input?.projectId),profile=String(input?.profile||''),distro=String(input?.distro||'')
 const spec=terminalPty.shellSpec(profile,{platform:process.platform,distro,env:process.env})
 if(profile==='wsl'){
  const status=await wslRun(['--list','--verbose'])
  if(!status.available||!phase4.parseWslList(status.stdout).some(item=>item.name===distro))throw new Error(`WSL distribution “${distro}” is not installed or could not be listed.`)
 }
 const service=getPtyService()
 if(service.size>=terminalPty.MAX_SESSIONS)throw new Error('Four terminal sessions are already active. Stop one before opening another.')
 const activeWorkspaceRoots=rows("SELECT workspace_root FROM ai_team_runs WHERE project_id=? AND workspace_root<>'' AND workspace_status='active'",[project.id]).map(row=>row.workspace_root)
 const resolved=await terminalPty.resolvePtyCwd({projectRoot:project.root,workspaceRoot:input?.workspaceRoot,activeWorkspaceRoots})
 const duplicate=[...ptySessionMeta.values()].find(meta=>meta.cwd===resolved.cwd)
 if(duplicate)throw new Error('A PTY session is already open for this workspace. Switch to that session or stop it before opening another.')
 const label=ptyProfileLabel(profile,distro)
 const approval=await dialog.showMessageBox({type:resolved.outsideProjectRoot?'warning':'question',buttons:['Cancel','Open terminal'],defaultId:0,cancelId:0,title:resolved.outsideProjectRoot?'Approve terminal outside project folder':'Open PTY terminal session',message:`Open an interactive ${label} terminal in ${resolved.outsideProjectRoot?'an agent workspace outside the project':`“${project.name}”`}?`,detail:`Shell: ${spec.display}\nWorking directory: ${resolved.cwd}${resolved.outsideProjectRoot?'\n\nThis directory is outside the project root.':''}\n\nA native PTY will start this shell. After it opens, keyboard input goes directly to the shell without per-command approval prompts. Only continue if you trust the commands you will run.`})
 if(approval.response!==1)return{cancelled:true}
 const id=randomUUID(),logId=randomUUID(),now=new Date().toISOString(),createdMeta={id,projectId:project.id,profile,distro,cwd:resolved.cwd,owner:event.sender,ownerId:event.sender.id,logId,flushTimer:null,closing:false,createdAt:now,lastUsedAt:now}
 run('INSERT INTO terminal_sessions(id,project_id,profile,distro,cwd,status,created_at,last_used_at) VALUES(?,?,?,?,?,?,?,?)',[id,project.id,profile,distro,resolved.cwd,'running',now,now])
 run('INSERT INTO terminal_logs(id,project_id,session_id,command,exit_code,output,created_at) VALUES(?,?,?,?,?,?,?)',[logId,project.id,id,`[pty] ${label}`,null,'',now])
 run('DELETE FROM terminal_logs WHERE session_id IN (SELECT id FROM terminal_sessions WHERE project_id=? ORDER BY last_used_at DESC LIMIT -1 OFFSET 100)',[project.id])
 run("DELETE FROM terminal_sessions WHERE project_id=? AND status<>'running' AND id NOT IN (SELECT id FROM terminal_sessions WHERE project_id=? ORDER BY last_used_at DESC LIMIT 100)",[project.id,project.id])
 ptySessionMeta.set(id,createdMeta)
 let opened
 try{opened=service.open({id,projectId:project.id,cwd:resolved.cwd,profile,distro,cols:input?.cols,rows:input?.rows})}catch(error){ptySessionMeta.delete(id);try{run('DELETE FROM terminal_logs WHERE id=?',[logId]);run('DELETE FROM terminal_sessions WHERE id=?',[id])}catch{};throw error}
 return{...opened,outsideProjectRoot:resolved.outsideProjectRoot}
})
ipcMain.handle('terminal:sessions:list',(_,projectId)=>{
 getProject(projectId)
 return rows('SELECT * FROM terminal_sessions WHERE project_id=? ORDER BY last_used_at DESC LIMIT 30',[projectId]).map(row=>{
  const active=ptyService?.get(row.id),log=rows('SELECT output FROM terminal_logs WHERE session_id=? ORDER BY created_at DESC LIMIT 1',[row.id])[0]
  return{id:row.id,projectId:row.project_id,profile:row.profile,distro:row.distro,cwd:row.cwd,status:active?'running':row.status==='running'?'interrupted':row.status,kind:'pty',createdAt:row.created_at,lastUsedAt:row.last_used_at,output:active?active.output:(log?.output||''),cols:active?.cols||null,rows:active?.rows||null}
 })
})
ipcMain.handle('terminal:sessions:write',(event,id,data)=>{const meta=ptySessionMeta.get(id);if(!meta||meta.ownerId!==event.sender.id)throw new Error('Terminal session is no longer active in this workspace.');const service=getPtyService();if(!service.get(id))throw new Error('Terminal session is no longer running.');service.write(id,data);return true})
ipcMain.handle('terminal:sessions:resize',(event,id,cols,rowsCount)=>{const meta=ptySessionMeta.get(id);if(!meta||meta.ownerId!==event.sender.id)throw new Error('Terminal session is no longer active in this workspace.');const service=getPtyService();if(!service.get(id))throw new Error('Terminal session is no longer running.');return service.resize(id,cols,rowsCount)})
ipcMain.handle('terminal:sessions:close',async(event,id)=>{
 const meta=ptySessionMeta.get(id),service=getPtyService()
 if(!meta||meta.ownerId!==event.sender.id||!service.get(id))return false
 const approval=await dialog.showMessageBox({type:'warning',buttons:['Keep session','Stop session'],defaultId:0,cancelId:0,title:'Stop terminal session?',message:`Stop this ${ptyProfileLabel(meta.profile,meta.distro)} PTY session?`,detail:`Working directory: ${meta.cwd}\n\nAny running process in this terminal will be asked to stop.`})
 if(approval.response!==1)return false
 meta.closing=true
 service.close(id,{status:'stopped'})
 return true
})
ipcMain.handle('dialog:open-folder',async()=>{const result=await dialog.showOpenDialog({properties:['openDirectory']});return result.canceled?null:result.filePaths[0]})


function dbRows(query,params=[]){return rows(query,params)}
function aiProviderRow(row){return{id:row.id,providerType:row.provider_type,name:row.name,endpoint:row.endpoint,model:row.model,enabled:Boolean(row.enabled),priority:row.priority,timeoutMs:row.timeout_ms,retryLimit:row.retry_limit,status:row.status,statusMessage:row.status_message,credentialPresent:Boolean(row.credential_enc),lastTestedAt:row.last_tested_at}}
function getAiProvider(id){const row=dbRows('SELECT * FROM ai_providers WHERE id=?',[id])[0];if(!row)throw new Error('AI provider not found.');return row}
function getAgent(id){const row=dbRows('SELECT * FROM ai_agent_profiles WHERE id=?',[id])[0];if(!row)throw new Error('AI agent not found.');return row}
function aiAgentRow(row){return{id:row.id,name:row.name,role:row.role,providerId:row.provider_id,providerName:row.provider_name||null,providerType:row.provider_type||null,providerStatus:row.provider_status||'not_connected',providerMessage:row.provider_message||'No provider selected.',model:row.model||'',enabled:Boolean(row.enabled),instructions:row.instructions||'',maxContextChars:row.max_context_chars,capacity:teamWorkflow.clampCapacity(row.capacity)}}
function listAiAgents(){return dbRows('SELECT a.*,p.name AS provider_name,p.provider_type,p.status AS provider_status,p.status_message AS provider_message FROM ai_agent_profiles a LEFT JOIN ai_providers p ON a.provider_id=p.id ORDER BY a.id').map(aiAgentRow)}
async function encryptedCredential(value){return credentialStore.encrypt(value)}
async function decryptedCredential(row){return row.credential_enc?credentialStore.decrypt(row.credential_enc):''}
const oauthApiProviders=new Set(['openai','anthropic','google'])
async function providerAccessToken(provider){
 if(provider.credential_enc)return decryptedCredential(provider)
 if(oauthApiProviders.has(provider.provider_type)){
  const status=await providerAuthService.get(provider.provider_type).catch(()=>null)
  if(status?.signedIn)return providerAuthService.accessToken(provider.provider_type)
 }
 return ''
}
function insertEvent(taskId,type,detail=''){run('INSERT INTO ai_task_events(id,task_id,event_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),taskId,type,String(detail).slice(0,2000),new Date().toISOString()])}
async function cliCheck(provider){const result=await checkCli(provider.provider_type);if(result.status!=='installed')return{status:'not_connected',message:result.message,version:null};const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Send provider test'],defaultId:0,cancelId:0,title:'Test AI provider',message:'Send a short test prompt using this CLI?',detail:'This sends a real model request and may use provider quota or incur charges. No project files are included.'});if(approval.response!==1)return{status:'not_connected',message:`${result.version}. Test request cancelled by user.`,version:result.version};const request=await runCli(provider.provider_type,'Reply with the exact text: NOVA LAB connection verified. Do not inspect or modify files.',{cwd:app.getPath('userData'),timeoutMs:60000});return request.text?{status:'connected',message:`${result.version}. A real CLI model request succeeded.`,version:result.version}:{status:'error',message:`${result.version}. CLI returned no response.`}}
async function cliBridgeCheck(provider){
 const cliId=agentCliDiscovery.cliIdForProviderType(provider.provider_type)
 if(!cliId)return{status:'error',message:'Unknown Agent CLI provider type.'}
 let entry=null
 try{
  entry=await resolveAgentCliEntry(cliId,{requireVersion:true})
  const request=await agentCliBridge.chat(cliId,{messages:[{role:'user',content:'Reply with the exact text: NOVA LAB connection verified. Do not inspect or modify files.'}],cwd:app.getPath('userData'),model:provider.model||'',timeoutMs:Math.min(Number(provider.timeout_ms)||60000,120000)})
  return request.text?{status:'connected',message:`${entry.version}. A CLI bridge request succeeded.`,version:entry.version}:{status:'error',message:`${entry.version}. CLI returned no response.`,version:entry.version}
 }catch(error){
  const resolved=entry||await resolveAgentCliEntry(cliId).catch(()=>null)
  return{status:'error',message:`${resolved?.version?`${resolved.version}. `:''}${String(error?.message||error)}`.slice(0,1000),version:resolved?.version||null}
 }
}
async function testAiProvider(id){const provider=getAiProvider(id);let result;if(agentCliDiscovery.isCliProviderType(provider.provider_type))result=await cliBridgeCheck(provider);else if(provider.provider_type==='antigravity'||provider.provider_type==='opencode')result=await cliCheck(provider);else if(provider.provider_type!=='ollama'&&!provider.credential_enc){
  let oauthKey=''
  if(oauthApiProviders.has(provider.provider_type))oauthKey=await providerAccessToken(provider).catch(()=> '')
  if(oauthKey)result=await (async()=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),provider.timeout_ms);try{return await aiEngine.test({...provider,providerType:provider.provider_type,apiKey:oauthKey},{signal:controller.signal})}finally{clearTimeout(timer)}})()
  else result={status:'authentication_required',message:'Add an API key using the secure credential field or sign in with OAuth.'}
 }else{const key=await providerAccessToken(provider);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),provider.timeout_ms);try{result=await aiEngine.test({...provider,providerType:provider.provider_type,apiKey:key},{signal:controller.signal})}finally{clearTimeout(timer)}}const status=result.status==='connected'?'connected':result.status;run('UPDATE ai_providers SET status=?,status_message=?,last_tested_at=?,updated_at=? WHERE id=?',[status,result.message,new Date().toISOString(),new Date().toISOString(),id]);return{...result,providerId:id}}
async function createPromptContext(projectId,paths,agent,approved){if(!approved)return{system:'',files:[],excluded:[],chars:0};const project=getProject(projectId),entries=[];for(const relative of Array.isArray(paths)?paths.slice(0,40):[]){const target=await projectPath(projectId,relative);if(!isInside(await fs.realpath(project.root),target))continue;try{const stat=await fs.stat(target);if(!stat.isFile())continue;entries.push({path:relative,content:await fs.readFile(target,'utf8')})}catch{}}const memory=dbRows('SELECT title,content FROM project_memory WHERE project_id=? AND approved=1 ORDER BY updated_at DESC LIMIT 30',[projectId]);const selected=selectContext(entries,{maxChars:Math.min(Number(agent.max_context_chars)||40000,100000)});const blocks=[`Project: ${project.name}`,`Project root: ${project.root}`];if(memory.length)blocks.push('Approved project memory:\n'+memory.map(item=>`- ${item.title}: ${item.content}`).join('\n'));if(selected.included.length)blocks.push('User-selected project files:\n'+selected.included.map(item=>`--- ${item.path} ---\n${item.content}`).join('\n\n'));return{system:blocks.join('\n\n'),files:selected.included.map(item=>item.path),excluded:selected.excluded,chars:selected.chars}}
async function providerForAgent(agent){
 if(!agent.provider_id)throw new Error('Configure a provider for this agent first.')
 const row=getAiProvider(agent.provider_id)
 if(!row.enabled)throw new Error('This provider is disabled.')
 if(row.status!=='connected')throw new Error(`${row.name} is ${row.status.replaceAll('_',' ')}. Run a successful connection test first.`)
 if(agentCliDiscovery.isCliProviderType(row.provider_type))return{...row,model:agent.model||row.model,apiKey:''}
 if(row.provider_type==='antigravity'||row.provider_type==='opencode')return{...row,apiKey:''}
 const apiKey=await providerAccessToken(row)
 if(!apiKey&&oauthApiProviders.has(row.provider_type))throw new Error(`${row.name} is not signed in and has no stored API key. Sign in with OAuth or save an API key.`)
 return{...row,model:agent.model||row.model,apiKey}
}
async function confirmOllamaResources(provider){if(provider.provider_type!=='ollama')return;if(!provider.model)throw new Error('Choose an Ollama model before sending a request.');const permissions=hardwarePermissions(),sample=await hardwareSampler({diskPath:app.getPath('userData'),permissions}),base=require('./ai-engine.cjs').normalizeBase(provider.endpoint,'http://127.0.0.1:11434');let modelSize=null,modelFound=false;try{const response=await fetch(`${base}/api/tags`);if(response.ok){const payload=await response.json(),model=payload.models?.find(item=>item.name===provider.model);modelFound=Boolean(model);modelSize=model?.size??null}}catch{}if(!modelFound)throw new Error(`Ollama model “${provider.model}” was not returned by the local service. Pull it or choose an installed tag first.`);const ram=sample.ram?`${(sample.ram.availableBytes/1024**3).toFixed(2)} GB available of ${(sample.ram.totalBytes/1024**3).toFixed(1)} GB`:'RAM metric permission is off; available memory was not read.',gpu=sample.gpu?`${sample.gpu.name}: ${sample.gpu.percent}% GPU, ${(sample.gpu.vramUsedBytes/1024**3).toFixed(2)} / ${(sample.gpu.vramTotalBytes/1024**3).toFixed(1)} GB VRAM`:'GPU/VRAM data not available or permission is off.',size=modelSize==null?'Installed model file size not returned by Ollama.':`Ollama model file size: ${(modelSize/1024**3).toFixed(2)} GB. This is not a reliable RAM requirement.`;const result=await dialog.showMessageBox({type:'warning',buttons:['Cancel inference','Continue with Ollama'],defaultId:0,cancelId:0,title:'Local AI resource check',message:`Allow Ollama to run ${provider.model}?`,detail:`${ram}\n${gpu}\n${size}\n\nActual memory and acceleration requirements depend on model settings. NOVA LAB cannot guarantee that this model will fit or use GPU acceleration.`});if(result.response!==1)throw new Error('Local AI inference was cancelled after the resource check.')}
function flattenToolMessages(messages){return (Array.isArray(messages)?messages:[]).map(message=>`${String(message?.role||'user').toUpperCase()}:\n${String(message?.content??'')}`).join('\n\n')}
async function invokeAgent(provider,messages,{cwd,signal,onChunk}={}){
 if(agentCliDiscovery.isCliProviderType(provider.provider_type)){
  const cliId=agentCliDiscovery.cliIdForProviderType(provider.provider_type)
  try{
   const result=await agentCliBridge.chat(cliId,{messages,cwd:cwd||app.getPath('userData'),model:provider.model||'',signal,timeoutMs:provider.timeout_ms||180000,onDelta:onChunk})
   return{status:'completed',text:result.text}
  }catch(error){
   const status=signal?.aborted?'cancelled':error?.code==='CLI_ABORTED'?'cancelled':error?.code==='CLI_TIMEOUT'?'timeout':'error'
   return{status,message:String(error?.message||error).slice(0,1000)}
  }
 }
 if(provider.provider_type==='antigravity'||provider.provider_type==='opencode'){
  const result=await runCli(provider.provider_type,messages.map(message=>`${message.role.toUpperCase()}:\n${message.content}`).join('\n\n'),{cwd,signal,timeoutMs:provider.timeout_ms||180000,model:provider.model||''})
  return{status:'completed',text:result.text}
 }
 let streamed=false
 for(let attempt=0;attempt<=Math.max(0,Math.min(5,Number(provider.retry_limit)||0));attempt++){
  const result=await aiEngine.chat({...provider,providerType:provider.provider_type},messages,{signal,onChunk:chunk=>{streamed=true;onChunk?.(chunk)}})
  if(streamed||!['offline','service_unavailable','timeout'].includes(result.status)||attempt>=Math.max(0,Math.min(5,Number(provider.retry_limit)||0)))return result
 }
 return{status:'error',message:'Provider retry limit reached.'}
}
function conversationRow(row){return{id:row.id,projectId:row.project_id,title:row.title,permissionMode:row.permission_mode||null,createdAt:row.created_at,updatedAt:row.updated_at}}
ipcMain.handle('ai:providers:list',()=>dbRows('SELECT * FROM ai_providers ORDER BY priority,name').map(aiProviderRow))
ipcMain.handle('ai:provider:save',async(_,input)=>{
 const now=new Date().toISOString(),id=input.id||randomUUID(),providerType=String(input.providerType||'')
 const cliTypes=agentCliDiscovery.CLI_CATALOG.map(entry=>entry.providerType)
 const cliProvider=agentCliDiscovery.isCliProviderType(providerType),legacyCli=providerType==='antigravity'||providerType==='opencode'
 if(!['openai','anthropic','deepseek','google','ollama','compatible','antigravity','opencode',...cliTypes].includes(providerType))throw new Error('Unsupported provider type.')
 const existing=dbRows('SELECT * FROM ai_providers WHERE id=?',[id])[0]
 const endpoint=cliProvider?'':String(input.endpoint||'').trim(),model=String(input.model||'').trim(),name=String(input.name||providerType).trim().slice(0,80)
 if(!name||name.length>80)throw new Error('Enter a provider name.')
 if(endpoint&&!legacyCli&&!cliProvider)require('./ai-engine.cjs').normalizeBase(endpoint)
 let credential=existing?.credential_enc||null
 if(cliProvider)credential=null
 else{
  if(input.apiKey?.trim())credential=await encryptedCredential(input.apiKey.trim())
  if(input.clearCredential)credential=null
 }
 const status=providerType==='ollama'||legacyCli||cliProvider?'not_connected':credential?'not_connected':'authentication_required'
 const message=cliProvider?'CLI provider saved. Run a connection test to start the approval-gated bridge.':'Connection needs testing.'
 run('INSERT INTO ai_providers(id,provider_type,name,endpoint,model,enabled,priority,timeout_ms,retry_limit,status,status_message,credential_enc,last_tested_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET provider_type=excluded.provider_type,name=excluded.name,endpoint=excluded.endpoint,model=excluded.model,enabled=excluded.enabled,priority=excluded.priority,timeout_ms=excluded.timeout_ms,retry_limit=excluded.retry_limit,status=excluded.status,status_message=excluded.status_message,credential_enc=excluded.credential_enc,updated_at=excluded.updated_at',[id,providerType,name,endpoint,model,input.enabled===false?0:1,Number(input.priority)||100,Math.max(5000,Math.min(600000,Number(input.timeoutMs)||120000)),Math.max(0,Math.min(5,Number(input.retryLimit)||0)),status,message,credential,existing?.last_tested_at||null,existing?.created_at||now,now])
 return aiProviderRow(getAiProvider(id))
})
ipcMain.handle('ai:provider:delete',async(_,id)=>{getAiProvider(id);const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete provider'],defaultId:0,cancelId:0,message:'Delete this provider and its encrypted credential?'});if(answer.response!==1)return false;const row=dbRows('SELECT provider_type FROM ai_providers WHERE id=?',[id])[0];run('DELETE FROM ai_providers WHERE id=?',[id]);const cliId=agentCliDiscovery.cliIdForProviderType(row?.provider_type);if(cliId)agentCliBridge.dispose(cliId);return true})
ipcMain.handle('ai:provider:test',async(_,id)=>testAiProvider(id))
ipcMain.handle('ai:agents:list',()=>listAiAgents())
ipcMain.handle('ai:agent:save',(_,input)=>{const old=getAgent(input.id),providerId=input.providerId||null;if(providerId)getAiProvider(providerId);const capacity=input.capacity===undefined?teamWorkflow.clampCapacity(old.capacity):teamWorkflow.clampCapacity(input.capacity);run('UPDATE ai_agent_profiles SET provider_id=?,model=?,enabled=?,instructions=?,max_context_chars=?,capacity=? WHERE id=?',[providerId,String(input.model||''),input.enabled===false?0:1,String(input.instructions||'').slice(0,8000),Math.min(100000,Math.max(2000,Number(input.maxContextChars)||40000)),capacity,old.id]);return true})
ipcMain.handle('ai:conversations:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM ai_conversations WHERE project_id=? ORDER BY updated_at DESC LIMIT 100',[projectId]).map(conversationRow)})
ipcMain.handle('ai:conversation:create',(_,projectId,title='New conversation')=>{getProject(projectId);const id=randomUUID(),now=new Date().toISOString();run('INSERT INTO ai_conversations(id,project_id,title,created_at,updated_at) VALUES(?,?,?,?,?)',[id,projectId,String(title).slice(0,120),now,now]);return conversationRow(dbRows('SELECT * FROM ai_conversations WHERE id=?',[id])[0])})
ipcMain.handle('ai:conversation:messages',(_,id)=>dbRows('SELECT * FROM ai_messages WHERE conversation_id=? ORDER BY created_at',[id]).map(row=>{let meta={};try{meta=JSON.parse(row.meta_json||'{}')||{}}catch{meta={}}return{id:row.id,agentId:row.agent_id,role:row.role,content:row.content,status:row.status,meta,createdAt:row.created_at}}))
ipcMain.handle('ai:conversation:delete',async(_,id)=>{const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete conversation'],defaultId:0,cancelId:0,message:'Delete this conversation and its messages?'});if(answer.response!==1)return false;run('DELETE FROM ai_conversations WHERE id=?',[id]);return true})
ipcMain.handle('ai:send',async(event,input)=>{
 const project=getProject(input.projectId),agent=getAgent(input.agentId)
 if(!agent.enabled)throw new Error('This agent is disabled.')
 const provider=await providerForAgent(agent)
 await confirmOllamaResources(provider)
 const conversationId=input.conversationId||randomUUID(),requestId=String(input.requestId||randomUUID()),now=new Date().toISOString()
 const requestedMode=input.permissionMode==='allow_all'||input.permissionMode==='ask'?input.permissionMode:null
 if(!input.conversationId)run('INSERT INTO ai_conversations(id,project_id,title,permission_mode,created_at,updated_at) VALUES(?,?,?,?,?,?)',[conversationId,project.id,String(input.text||'New conversation').slice(0,120),requestedMode||'',now,now])
 else{
  const existing=dbRows('SELECT id,permission_mode FROM ai_conversations WHERE id=? AND project_id=?',[conversationId,project.id])[0]
  if(!existing)throw new Error('Conversation does not belong to this project.')
  if(requestedMode&&requestedMode!==existing.permission_mode)run('UPDATE ai_conversations SET permission_mode=?,updated_at=? WHERE id=?',[requestedMode,now,conversationId])
 }
 const text=String(input.text||'').trim()
 if(!text||text.length>20000)throw new Error('Enter a message up to 20,000 characters.')
 if(input.contextPaths?.length&&!input.shareContext)throw new Error('Project context was selected but external sharing was not approved.')
 const context=await createPromptContext(project.id,input.contextPaths||[],agent,input.shareContext===true)
 const initialMode=getConversationPermission(conversationId).mode
 const baseSystem=[`You are ${agent.name}. ${agent.role}`,agent.instructions||'',context.system].filter(Boolean).join('\n\n')
 const system=[baseSystem,buildAgentSystemPrompt(initialMode)].filter(Boolean).join('\n\n')
 const history=dbRows('SELECT role,content FROM ai_messages WHERE conversation_id=? ORDER BY created_at',[conversationId]).map(row=>({role:row.role,content:row.content}))
 const messages=[{role:'system',content:system},...history,{role:'user',content:text}]
 const userId=randomUUID()
 run('INSERT INTO ai_messages(id,conversation_id,agent_id,role,content,created_at) VALUES(?,?,?,?,?,?)',[userId,conversationId,agent.id,'user',text,now])
 run('UPDATE ai_conversations SET updated_at=? WHERE id=?',[now,conversationId])
 run('INSERT INTO ai_tasks(id,project_id,conversation_id,description,assigned_agent_id,status,created_at) VALUES(?,?,?,?,?,?,?)',[requestId,project.id,conversationId,text,agent.id,'queued',now])
 insertEvent(requestId,'created',`Assigned to ${agent.name}`)
 const cliId=agentCliDiscovery.isCliProviderType(provider.provider_type)?agentCliDiscovery.cliIdForProviderType(provider.provider_type):null
 const summarizeSteps=steps=>(Array.isArray(steps)?steps:[]).map(step=>({iteration:step.iteration,tool:step.tool,arguments:step.arguments,ok:Boolean(step.ok),error:step.error||step.result?.error||'',result:step.result&&typeof step.result==='object'?{ok:Boolean(step.result.ok),denied:Boolean(step.result.denied),path:step.result.path,command:step.result.command,exitCode:step.result.exitCode,error:step.result.error,bytes:step.result.bytes,cancelled:Boolean(step.result.cancelled)}:undefined}))
 const queuedResult=await taskQueue.submit(requestId,async signal=>{
  const onChunk=chunk=>{try{event.sender.send('ai:delta',{requestId,agentId:agent.id,chunk})}catch{}}
  const modeHolder={mode:initialMode}
  const tools=createToolExecutor({workspaceRoot:project.root,permissionEngine,approvalManager,onAudit:persistAudit,captureScreenshot:desktopCapture})
  if(getPreTaskGitSnapshot()){
   try{
    const snapshot=await createProjectSnapshot({projectId:project.id,conversationId,taskId:requestId})
    broadcastToWindows('agent:tool-event',{type:'snapshot',taskId:requestId,conversationId,snapshot})
   }catch(error){broadcastToWindows('agent:tool-event',{type:'snapshot',taskId:requestId,conversationId,error:String(error?.message||error)})}
  }
  if(signal.aborted)return{ok:false,status:'cancelled',message:'Cancelled by user.',requestId,conversationId,contextFiles:context.files,excluded:context.excluded}
  const invoke=async(loopMessages,{signal:turnSignal,onChunk:chunk})=>{
   if(cliId&&modeHolder.mode==='allow_all'){
    let entry
    try{entry=await resolveAgentCliEntry(cliId)}catch(error){return{status:'error',message:String(error?.message||error).slice(0,1000)}}
    return runCliAgentTurn({cliId,binaryPath:entry.binaryPath,prompt:flattenToolMessages(loopMessages),mode:'allow_all',model:provider.model||'',cwd:project.root,platform:process.platform,env:process.env,signal:turnSignal,timeoutMs:Math.min(Number(provider.timeout_ms)||180000,300000),onChunk})
   }
   const answer=await invokeAgent(provider,loopMessages,{cwd:project.root,signal:turnSignal,onChunk:chunk})
   return answer
  }
  const loop=new AgentLoop({
   invoke,
   tools,
   maxIterations:12,
   timeoutMs:Math.min(300000,Math.max(60000,Number(provider.timeout_ms)||180000)),
   onEvent:loopEvent=>{
    if(loopEvent?.type==='permission-mode')modeHolder.mode=loopEvent.mode
    broadcastToWindows('agent:tool-event',loopEvent)
   },
  })
  let result
  try{
   result=await loop.run({
    messages,
    mode:initialMode,
    projectId:project.id,
    conversationId,
    taskId:requestId,
    signal,
    onChunk,
    context:{
     createSnapshot:()=>createProjectSnapshot({projectId:project.id,conversationId,taskId:requestId}),
     setPermissionMode:async mode=>{
      setConversationPermission(conversationId,mode)
      broadcastToWindows('agent:permission-mode',{conversationId,...getConversationPermission(conversationId)})
     },
    },
   })
  }catch(error){
   result={status:signal.aborted?'cancelled':'error',message:signal.aborted?'Cancelled by user.':String(error?.message||error).slice(0,1000),partialOutput:'',steps:[],mode:modeHolder.mode}
  }
  if(result.status==='completed'){
   const assistantId=randomUUID(),completedAt=new Date().toISOString(),meta={mode:result.mode,iterations:result.iterations,steps:summarizeSteps(result.steps),durationMs:result.durationMs}
   run('INSERT INTO ai_messages(id,conversation_id,agent_id,role,content,status,meta_json,created_at) VALUES(?,?,?,?,?,?,?,?)',[assistantId,conversationId,agent.id,'assistant',result.text,'completed',JSON.stringify(meta),completedAt])
   run('UPDATE ai_tasks SET status="completed",output=?,completed_at=? WHERE id=?',[result.text,completedAt,requestId])
   run('UPDATE ai_conversations SET updated_at=? WHERE id=?',[completedAt,conversationId])
   insertEvent(requestId,'completed',`${context.files.length} context files · ${result.iterations||1} step(s)`)
   run('INSERT INTO ai_execution_logs(id,project_id,task_id,agent_id,action_type,detail,created_at) VALUES(?,?,?,?,?,?,?)',[randomUUID(),project.id,requestId,agent.id,'provider_request',`${agent.name} response completed; ${context.files.length} context files shared.`,completedAt])
   return{ok:true,text:result.text,status:'completed',mode:result.mode,iterations:result.iterations,steps:summarizeSteps(result.steps),requestId,conversationId,contextFiles:context.files,excluded:context.excluded}
  }
  const partial=String(result.partialOutput||'').trim()
  const completedAt=new Date().toISOString()
  const status=result.status==='cancelled'?'cancelled':(result.status==='timeout'?'failed':'failed')
  let message=result.status==='cancelled'?'Cancelled by user.':(result.message||'Request failed.')
  let content=''
  if(result.status==='cancelled'){
   content=partial?`${partial}\n\nCancelled by user.`:'Cancelled by user.'
  }else if(partial){
   content=`${partial}\n\n${message}`
  }else if(result.status==='timeout'||result.status==='max_iterations'){
   content=message
  }
  if(content){
   const assistantId=randomUUID(),meta={mode:result.mode,iterations:result.iterations||0,steps:summarizeSteps(result.steps),cancelled:result.status==='cancelled',timeout:result.status==='timeout',partialOutput:partial,durationMs:result.durationMs}
   run('INSERT INTO ai_messages(id,conversation_id,agent_id,role,content,status,meta_json,created_at) VALUES(?,?,?,?,?,?,?,?)',[assistantId,conversationId,agent.id,'assistant',content,result.status==='cancelled'?'cancelled':'failed',JSON.stringify(meta),completedAt])
  }
  run('UPDATE ai_tasks SET status=?,output=?,error=?,completed_at=? WHERE id=?',[status,partial,result.status==='cancelled'?'Cancelled by user.':message,completedAt,requestId])
  run('UPDATE ai_conversations SET updated_at=? WHERE id=?',[completedAt,conversationId])
  insertEvent(requestId,result.status||'failed',result.status==='cancelled'?'Cancelled by user.':message)
  return{ok:false,status:result.status||'error',message:result.status==='cancelled'?'Cancelled by user.':message,partialOutput:partial,mode:result.mode,iterations:result.iterations||0,requestId,conversationId,contextFiles:context.files,excluded:context.excluded}
 })
 return queuedResult?.cancelled?{ok:false,status:'cancelled',message:'Cancelled by user.',requestId,conversationId,contextFiles:context.files,excluded:context.excluded}:queuedResult
})
ipcMain.handle('ai:cancel',async(_,id)=>{
 const key=String(id||'')
 const queuedCancelled=taskQueue.cancel(key)
 const approvalsCancelled=approvalManager.cancelMatching(approval=>approval.taskId===key||approval.conversationId===key,'Task cancelled by user.')
 broadcastToWindows('agent:cancelled',{taskId:key,approvalsDismissed:approvalsCancelled})
 return queuedCancelled||approvalsCancelled>0
})
const activeTeamRuns=new Map()
function teamSenderOpen(sender){return Boolean(sender)&&(typeof sender.isDestroyed!=='function'||!sender.isDestroyed())}
function emitTeamUpdate(sender,projectId,runId){if(!teamSenderOpen(sender))return;try{sender.send('ai:team-update',{projectId,runId})}catch{}}
function teamItemDto(row,files=[]){return{id:row.id,runId:row.run_id,position:row.position,workerAgentId:row.worker_agent_id,workerName:row.worker_name||row.worker_agent_id,title:row.title,description:row.description,status:row.status,approvalState:row.approval_state,autoApproved:Boolean(row.auto_approved),output:row.output,error:row.error,startedAt:row.started_at||null,completedAt:row.completed_at||null,decidedAt:row.decided_at||null,changedFileCount:row.changed_file_count||0,changedFilesNote:row.changed_files_note||'',appliedAt:row.applied_at||null,files}}
function getTeamItems(runId){
 const items=dbRows('SELECT i.*,COALESCE(a.name,i.worker_agent_id) AS worker_name FROM ai_team_items i LEFT JOIN ai_agent_profiles a ON a.id=i.worker_agent_id WHERE i.run_id=? ORDER BY i.position',[runId])
 if(!items.length)return[]
 const grouped=new Map(items.map(item=>[item.id,[]]))
 const placeholders=items.map(()=>'?').join(',')
 for(const file of dbRows(`SELECT item_id,path,status,size,truncated FROM ai_team_item_files WHERE item_id IN (${placeholders}) ORDER BY path`,items.map(item=>item.id)))grouped.get(file.item_id)?.push({path:file.path,status:file.status,size:file.size,truncated:Boolean(file.truncated)})
 return items.map(row=>teamItemDto(row,grouped.get(row.id)||[]))
}
function teamRunDto(row){return{id:row.id,projectId:row.project_id,leaderAgentId:row.leader_agent_id,leaderName:row.leader_name||row.leader_agent_id,request:row.request,summary:row.summary,autoApprove:Boolean(row.auto_approve),status:row.status,error:row.error,workerCount:row.worker_count,totalCapacity:row.total_capacity,plannedCount:row.planned_count,createdAt:row.created_at,completedAt:row.completed_at||null,workspaceMode:row.workspace_mode||'none',workspaceRoot:row.workspace_root||'',workspaceStatus:row.workspace_status||'',items:getTeamItems(row.id)}}
function getTeamRunRow(runId){const row=dbRows('SELECT r.*,COALESCE(a.name,r.leader_agent_id) AS leader_name FROM ai_team_runs r LEFT JOIN ai_agent_profiles a ON a.id=r.leader_agent_id WHERE r.id=?',[runId])[0];if(!row)throw new Error('Team run not found.');return row}
function getTeamRunDto(runId){return teamRunDto(getTeamRunRow(runId))}
async function requestTeamAgent({project,agent,system,user,taskId,label,state,cwd}){
 if(state?.cancelled)return{ok:false,status:'cancelled',message:'Task cancelled before it started.'}
 const provider=await providerForAgent(agent)
 if(state?.cancelled)return{ok:false,status:'cancelled',message:'Task cancelled before it started.'}
 await confirmOllamaResources(provider)
 if(state?.cancelled)return{ok:false,status:'cancelled',message:'Task cancelled before it started.'}
 const startedAt=new Date().toISOString()
 run('INSERT INTO ai_tasks(id,project_id,conversation_id,description,assigned_agent_id,status,created_at) VALUES(?,?,?,?,?,?,?)',[taskId,project.id,null,String(label).slice(0,500),agent.id,'queued',startedAt])
 const queued=await taskQueue.submit(taskId,async signal=>{
  if(state?.cancelled){
   const cancelledAt=new Date().toISOString()
   run('UPDATE ai_tasks SET status=?,error=?,completed_at=? WHERE id=?',['cancelled','Task cancelled before it started.',cancelledAt,taskId])
   insertEvent(taskId,'cancelled','Task cancelled before it started.')
   return{ok:false,status:'cancelled',message:'Task cancelled before it started.'}
  }
  let answer
  try{answer=await invokeAgent(provider,[{role:'system',content:system},{role:'user',content:user}],{cwd:cwd||project.root,signal})}catch(error){answer={status:'error',message:String(error?.message||error)}}
  const finishedAt=new Date().toISOString()
  if(answer.status!=='completed'){
   const status=answer.status==='cancelled'?'cancelled':'failed',message=String(answer.message||'Request failed.').slice(0,1000)
   run('UPDATE ai_tasks SET status=?,error=?,completed_at=? WHERE id=?',[status,message,finishedAt,taskId])
   insertEvent(taskId,status,message)
   return{ok:false,status:answer.status||'error',message}
  }
  run('UPDATE ai_tasks SET status=\'completed\',output=?,completed_at=? WHERE id=?',[answer.text,finishedAt,taskId])
  insertEvent(taskId,'completed',`Team task for ${agent.name}`)
  run('INSERT INTO ai_execution_logs(id,project_id,task_id,agent_id,action_type,detail,created_at) VALUES(?,?,?,?,?,?,?)',[randomUUID(),project.id,taskId,agent.id,'team_request',`${agent.name} completed a team task.`,finishedAt])
  return{ok:true,text:answer.text}
 })
 if(queued?.cancelled)return{ok:false,status:'cancelled',message:'Task cancelled before it started.'}
 return queued||{ok:false,status:'error',message:'Team task did not run.'}
}
async function executeTeamRun({sender,runId,project,leader,workers,request,autoApprove,state}){
 const emit=()=>emitTeamUpdate(sender,project.id,runId),now=()=>new Date().toISOString()
 let workspace=null
 try{
  run('UPDATE ai_team_runs SET status=? WHERE id=?',['planning',runId]);emit()
  const leaderPrompt=teamWorkflow.buildLeaderPrompt({request,leader,workers})
  const leaderTaskId=randomUUID();state.currentTaskId=leaderTaskId
  const planResult=await requestTeamAgent({project,agent:leader,system:leaderPrompt.system,user:leaderPrompt.user,taskId:leaderTaskId,label:`Team leader plan: ${request.slice(0,180)}`,state})
  state.currentTaskId=null
  if(state.cancelled||planResult.status==='cancelled'||!planResult.ok){
   const cancelled=state.cancelled||planResult.status==='cancelled',message=cancelled?'Team run cancelled while the leader was planning.':(planResult.message||'Team leader planning failed.')
   run('UPDATE ai_team_runs SET status=?,error=?,completed_at=? WHERE id=?',[cancelled?'cancelled':'failed',message,now(),runId]);emit();return
  }
  const plan=teamWorkflow.parseLeaderPlan(planResult.text,workers)
  const totalCapacity=Math.min(teamWorkflow.MAX_TEAM_TASKS,workers.reduce((sum,worker)=>sum+worker.capacity,0))
  try{
   workspace=await agentWorkspaces.createWorkspace({projectRoot:project.root,baseDir:agentWorkspaces.workspaceBaseDir(app.getPath('userData')),runId})
   run('UPDATE ai_team_runs SET workspace_mode=?,workspace_root=?,workspace_status=? WHERE id=?',[workspace.mode,workspace.dir,'active',runId])
  }catch(error){
   const message=`An isolated workspace could not be created, so no work was delegated. ${String(error?.message||error)}`
   run('UPDATE ai_team_runs SET status=?,error=?,completed_at=?,workspace_status=? WHERE id=?',['failed',message.slice(0,1000),now(),'failed',runId]);emit();return
  }
  run('UPDATE ai_team_runs SET status=?,summary=?,planned_count=?,total_capacity=? WHERE id=?',['running',plan.summary||'',plan.items.length,totalCapacity,runId])
  const workerMap=new Map(workers.map(worker=>[worker.id,worker])),entries=[]
  plan.items.forEach((item,index)=>{const id=randomUUID();entries.push({...item,id,worker:workerMap.get(item.workerId)});run('INSERT INTO ai_team_items(id,run_id,position,worker_agent_id,title,description,status,approval_state) VALUES(?,?,?,?,?,?,?,?)',[id,runId,index,item.workerId,item.title,item.description,'queued','pending'])})
  emit()
  for(const entry of entries){
   if(state.cancelled){run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE id=?',['cancelled','Team run cancelled by user.',now(),entry.id]);emit();continue}
   if(!entry.worker){run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE id=?',['failed','Assigned worker profile is unavailable.',now(),entry.id]);emit();continue}
   run('UPDATE ai_team_items SET status=?,started_at=? WHERE id=?',['running',now(),entry.id]);emit()
   state.currentTaskId=entry.id
   const prompt=teamWorkflow.buildWorkerPrompt({run:{request,summary:plan.summary||''},leader,worker:entry.worker,item:{position:entry.position,title:entry.title,description:entry.description},total:entries.length,workspace:{dir:workspace.dir,mode:workspace.mode}})
   let result
   try{result=await requestTeamAgent({project,agent:entry.worker,system:prompt.system,user:prompt.user,taskId:entry.id,label:`Team worker: ${entry.title}`,state,cwd:workspace.dir})}catch(error){result={ok:false,status:'error',message:String(error?.message||error)}}
   state.currentTaskId=null
   let capture=null
   try{capture=await agentWorkspaces.captureChanges({workspaceDir:workspace.dir,projectRoot:project.root,previous:workspace.snapshot,baseline:workspace.baseline})}catch(error){capture={snapshot:workspace.snapshot,files:[],warnings:[`Workspace changes could not be captured: ${String(error?.message||error)}`]}}
   if(capture?.snapshot)workspace.snapshot=capture.snapshot
   if(state.cancelled||result.status==='cancelled')run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE id=?',['cancelled',state.cancelled?'Team run cancelled by user.':'Task cancelled.',now(),entry.id])
   else if(result.ok){
    const decision=teamWorkflow.approvalAfterCompletion(autoApprove),completed=now(),files=capture?.files||[]
    for(const file of files)run('INSERT INTO ai_team_item_files(id,item_id,path,status,size,truncated,content,diff_text) VALUES(?,?,?,?,?,?,?,?)',[randomUUID(),entry.id,file.path,file.status,file.size,file.truncated?1:0,file.content,file.diffText])
    run('UPDATE ai_team_items SET status=?,output=?,error=?,approval_state=?,auto_approved=?,completed_at=?,decided_at=?,changed_file_count=?,changed_files_note=? WHERE id=?',['completed',result.text||'','',decision.approvalState,decision.autoApproved?1:0,completed,decision.autoApproved?completed:null,files.length,(capture?.warnings||[]).join(' ').slice(0,1000),entry.id])
   }else run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE id=?',['failed',String(result.message||'Worker request failed.').slice(0,1000),now(),entry.id])
   emit()
  }
  const statuses=dbRows('SELECT status FROM ai_team_items WHERE run_id=?',[runId]),finalStatus=teamWorkflow.summarizeRun({cancelled:state.cancelled,items:statuses})
  const finalError=finalStatus==='cancelled'?'Team run cancelled by user.':finalStatus==='failed'?'All delegated work items failed.':finalStatus==='partial'?'Some work items failed. Review item errors.':''
  run('UPDATE ai_team_runs SET status=?,error=?,completed_at=? WHERE id=?',[finalStatus,finalError,now(),runId]);emit()
 }catch(error){
  const message=String(error?.message||error).slice(0,1000)
  try{
   run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE run_id=? AND status IN (\'queued\',\'running\')',['cancelled',state.cancelled?'Team run cancelled by user.':message,now(),runId])
   const row=getTeamRunRow(runId)
   if(row.status!=='cancelled'||!state.cancelled)run('UPDATE ai_team_runs SET status=?,error=?,completed_at=? WHERE id=?',[state.cancelled?'cancelled':'failed',state.cancelled?'Team run cancelled by user.':message,now(),runId])
  }catch{}
  emit()
 }finally{
  state.currentTaskId=null
  if(workspace){
   let cleaned=false
   try{cleaned=await agentWorkspaces.removeWorkspace({projectRoot:workspace.projectRoot,dir:workspace.dir,mode:workspace.mode})}catch{}
   try{run('UPDATE ai_team_runs SET workspace_status=? WHERE id=?',[cleaned?'removed':'cleanup_failed',runId])}catch{}
  }
  activeTeamRuns.delete(runId)
 }
}
ipcMain.handle('ai:team:runs',(_,projectId)=>{getProject(projectId);return dbRows('SELECT r.*,COALESCE(a.name,r.leader_agent_id) AS leader_name FROM ai_team_runs r LEFT JOIN ai_agent_profiles a ON a.id=r.leader_agent_id WHERE r.project_id=? ORDER BY r.created_at DESC LIMIT 20',[projectId]).map(teamRunDto)})
ipcMain.handle('ai:team:run',async(event,input)=>{
 const project=getProject(input?.projectId),request=String(input?.request||'').trim()
 if(!request||request.length>20000)throw new Error('Enter a team request up to 20,000 characters.')
 const agents=listAiAgents(),leader=agents.find(agent=>agent.id===input?.leaderId)
 if(!leader)throw new Error('Select a team leader.')
 if(!leader.enabled)throw new Error('The selected team leader is disabled.')
 if(leader.providerStatus!=='connected')throw new Error('Configure a provider and pass its connection test for the team leader first.')
 const workers=teamWorkflow.eligibleWorkers(agents,leader.id)
 if(!workers.length)throw new Error('At least one connected worker besides the team leader is required.')
 const autoApprove=input?.autoApprove===true,runId=randomUUID(),createdAt=new Date().toISOString(),totalCapacity=Math.min(teamWorkflow.MAX_TEAM_TASKS,workers.reduce((sum,worker)=>sum+worker.capacity,0))
 run('INSERT INTO ai_team_runs(id,project_id,leader_agent_id,request,summary,auto_approve,status,error,worker_count,total_capacity,planned_count,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[runId,project.id,leader.id,request,'',autoApprove?1:0,'queued','',workers.length,totalCapacity,0,createdAt])
 const state={cancelled:false,currentTaskId:null};activeTeamRuns.set(runId,state)
 void executeTeamRun({sender:event.sender,runId,project,leader,workers,request,autoApprove,state})
 return getTeamRunDto(runId)
})
ipcMain.handle('ai:team:cancel',(_,runId)=>{
 const row=getTeamRunRow(String(runId)),state=activeTeamRuns.get(row.id)
 if(state){state.cancelled=true;if(state.currentTaskId)taskQueue.cancel(state.currentTaskId);return true}
 if(['queued','planning','running'].includes(row.status)){
  const now=new Date().toISOString()
  run('UPDATE ai_team_items SET status=?,error=?,completed_at=? WHERE run_id=? AND status IN (\'queued\',\'running\')',['cancelled','Team run cancelled by user.',now,row.id])
  run('UPDATE ai_team_runs SET status=?,error=?,completed_at=? WHERE id=?',['cancelled','Team run cancelled by user.',now,row.id])
  for(const window of BrowserWindow.getAllWindows())if(!window.isDestroyed())window.webContents.send('ai:team-update',{projectId:row.project_id,runId:row.id})
  return true
 }
 return false
})
ipcMain.handle('ai:team:decide',(event,input)=>{
 const row=dbRows('SELECT i.*,r.project_id FROM ai_team_items i JOIN ai_team_runs r ON r.id=i.run_id WHERE i.id=? AND i.run_id=?',[String(input?.itemId||''),String(input?.runId||'')])[0]
 if(!row)throw new Error('Team work item not found.')
 if(row.applied_at&&input?.decision==='reject')throw new Error('This result was already applied to the project and cannot be rejected.')
 const outcome=teamWorkflow.resolveResultDecision({decision:input?.decision,status:row.status,approvalState:row.approval_state}),now=new Date().toISOString()
 run('UPDATE ai_team_items SET approval_state=?,decided_at=? WHERE id=?',[outcome.approvalState,now,row.id])
 run('INSERT INTO ai_execution_logs(id,project_id,task_id,agent_id,action_type,detail,created_at) VALUES(?,?,?,?,?,?,?)',[randomUUID(),row.project_id,row.id,row.worker_agent_id,`team_result_${outcome.approvalState}`,`User ${outcome.approvalState} result: ${row.title}`,now])
 const item=dbRows('SELECT i.*,COALESCE(a.name,i.worker_agent_id) AS worker_name FROM ai_team_items i LEFT JOIN ai_agent_profiles a ON a.id=i.worker_agent_id WHERE i.id=?',[row.id])[0]
 emitTeamUpdate(event.sender,row.project_id,row.run_id)
 return teamItemDto(item)
})
ipcMain.handle('ai:team:item:files',(_,input)=>{
 const row=dbRows('SELECT i.id FROM ai_team_items i WHERE i.id=? AND i.run_id=?',[String(input?.itemId||''),String(input?.runId||'')])[0]
 if(!row)throw new Error('Team work item not found.')
 return dbRows('SELECT path,status,size,truncated,content,diff_text FROM ai_team_item_files WHERE item_id=? ORDER BY path',[row.id]).map(file=>({path:file.path,status:file.status,size:file.size,truncated:Boolean(file.truncated),content:file.content,diffText:file.diff_text}))
})
ipcMain.handle('ai:team:item:apply',async(event,input)=>{
 const row=dbRows('SELECT i.*,r.project_id FROM ai_team_items i JOIN ai_team_runs r ON r.id=i.run_id WHERE i.id=? AND i.run_id=?',[String(input?.itemId||''),String(input?.runId||'')])[0]
 if(!row)throw new Error('Team work item not found.')
 if(row.status!=='completed')throw new Error('Only completed results can be applied to the project.')
 if(row.approval_state!=='approved')throw new Error('Approve this result before applying its files.')
 if(row.applied_at)throw new Error('This result was already applied to the project.')
 const files=dbRows('SELECT path,status,size,truncated,content FROM ai_team_item_files WHERE item_id=? ORDER BY path',[row.id])
 if(!files.length)throw new Error('This result did not change any project files.')
 if(files.some(file=>file.truncated))throw new Error('One or more changed files are too large or binary and cannot be applied automatically. Review them in the workspace and apply the change manually.')
 const project=getProject(row.project_id)
 let validated
 try{validated=await agentWorkspaces.validateChanges({projectRoot:project.root,files})}catch(error){throw new Error(`The isolated changes could not be applied: ${String(error?.message||error)}`)}
 const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Apply to project'],defaultId:0,cancelId:0,title:'Apply isolated workspace changes',message:`Apply ${validated.length} changed file(s) to ${project.name}?`,detail:`${validated.slice(0,15).map(file=>`${file.status.toUpperCase()} ${file.path}`).join('\n')}${validated.length>15?`\n…and ${validated.length-15} more`:''}\n\nExisting files are backed up first.`})
 if(answer.response!==1)return{applied:false,files:[],appliedAt:null}
 const result=await agentWorkspaces.applyChanges({projectRoot:project.root,files:validated,backup:target=>createBackup(project,target)})
 const now=new Date().toISOString()
 run('UPDATE ai_team_items SET applied_at=? WHERE id=?',[now,row.id])
 run('INSERT INTO ai_execution_logs(id,project_id,task_id,agent_id,action_type,detail,created_at) VALUES(?,?,?,?,?,?,?)',[randomUUID(),row.project_id,row.id,row.worker_agent_id,'team_result_applied',`User applied ${result.applied.length} workspace file(s): ${result.applied.slice(0,10).join(', ')}`,now])
 emitTeamUpdate(event.sender,row.project_id,row.run_id)
 return{applied:true,files:result.applied,appliedAt:now}
})
ipcMain.handle('ai:tasks:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT t.*,a.name AS agent_name FROM ai_tasks t LEFT JOIN ai_agent_profiles a ON a.id=t.assigned_agent_id WHERE t.project_id=? ORDER BY t.created_at DESC LIMIT 100',[projectId]).map(row=>({id:row.id,description:row.description,agentId:row.assigned_agent_id,agentName:row.agent_name,conversationId:row.conversation_id,status:row.status,output:row.output,error:row.error,createdAt:row.created_at,startedAt:row.started_at,completedAt:row.completed_at}))})
ipcMain.handle('ai:memory:list',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM project_memory WHERE project_id=? ORDER BY updated_at DESC',[projectId]).map(row=>({id:row.id,title:row.title,content:row.content,approved:Boolean(row.approved),updatedAt:row.updated_at}))})
ipcMain.handle('ai:memory:save',(_,input)=>{getProject(input.projectId);const now=new Date().toISOString(),id=input.id||randomUUID();run('INSERT INTO project_memory(id,project_id,title,content,approved,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,content=excluded.content,approved=excluded.approved,updated_at=excluded.updated_at',[id,input.projectId,String(input.title||'Technical note').slice(0,120),String(input.content||'').slice(0,10000),input.approved?1:0,now,now]);return id})
ipcMain.handle('ai:memory:delete',(_,id)=>{run('DELETE FROM project_memory WHERE id=?',[id]);return true})
ipcMain.handle('ai:apply-file',async(_,input)=>{const project=getProject(input.projectId),target=await projectPath(input.projectId,input.path),before=existsSync(target)?await fs.readFile(target,'utf8'):'';const action=await dialog.showMessageBox({type:'warning',buttons:['Reject','Apply approved change'],defaultId:0,cancelId:0,title:'Approve AI code change',message:`Apply AI-proposed changes to ${input.path}?`,detail:`The current file will be backed up before writing.\n\n${String(input.summary||'AI edit').slice(0,1500)}`});const id=randomUUID(),now=new Date().toISOString();if(action.response!==1){run('INSERT INTO ai_approvals(id,project_id,action_type,target,preview,risk_level,status,created_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,project.id,'file_write',input.path,String(input.content).slice(0,5000),'medium','rejected',now,now]);return{applied:false}}run('INSERT INTO ai_approvals(id,project_id,action_type,target,preview,risk_level,status,created_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,project.id,'file_write',input.path,String(input.content).slice(0,5000),'medium','approved',now,now]);await fs.mkdir(path.dirname(target),{recursive:true});await createBackup(project,target);const temp=`${target}.nova-${randomUUID()}.tmp`;await fs.writeFile(temp,String(input.content),{encoding:'utf8',flag:'wx'});await fs.rename(temp,target);run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),project.id,'approved_file_write',`${input.path} (previous bytes: ${Buffer.byteLength(before)})`,new Date().toISOString()]);return{applied:true}})
async function readOllamaState(endpoint='http://127.0.0.1:11434'){
 const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434')
 const signal=AbortSignal.timeout(2500)
 try{const [tags,ps,version]=await Promise.all([fetch(`${base}/api/tags`,{signal}),fetch(`${base}/api/ps`,{signal}),fetch(`${base}/api/version`,{signal})]);if(!tags.ok)throw new Error(`Ollama returned HTTP ${tags.status}.`);const list=await tags.json(),running=ps.ok?await ps.json():{models:[]},ver=version.ok?await version.json():{};return{status:'connected',version:ver.version||'unknown',models:list.models||[],running:running.models||[]}}catch(error){return{status:'offline',message:String(error.message||error).slice(0,300),models:[],running:[]}}
}
ipcMain.handle('ollama:state',(_,endpoint='http://127.0.0.1:11434')=>readOllamaState(endpoint))
ipcMain.handle('ollama:pull',async(event,endpoint,model)=>{const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434');if(!String(model).trim())throw new Error('Enter a model name.');const response=await fetch(`${base}/api/pull`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:String(model).trim(),stream:true})});if(!response.ok)return{ok:false,message:`Ollama returned HTTP ${response.status}.`};const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';for(;;){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);try{const progress=JSON.parse(line);event.sender.send('ollama:progress',{model,progress})}catch{}}}return{ok:true}})
ipcMain.handle('ollama:delete',async(_,endpoint,model)=>{const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Delete model'],defaultId:0,cancelId:0,message:`Delete local Ollama model “${model}”?`});if(answer.response!==1)return false;const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434'),response=await fetch(`${base}/api/delete`,{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({model})});if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}.`);return true})
ipcMain.handle('ollama:unload',async(_,endpoint,model)=>{const base=require('./ai-engine.cjs').normalizeBase(endpoint,'http://127.0.0.1:11434'),response=await fetch(`${base}/api/generate`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model,prompt:'',keep_alive:0,stream:false})});if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}.`);return true})
ipcMain.handle('cli:check',async(_,type)=>{if(!['antigravity','opencode'].includes(type))throw new Error('Unsupported CLI.');return checkCli(type)})

function builderProjectRow(projectId){
  getProject(projectId)
  let project=rows('SELECT * FROM visual_builder_projects WHERE project_id=?',[projectId])[0]
  if(!project){const now=new Date().toISOString();run('INSERT INTO visual_builder_projects(project_id,framework,updated_at) VALUES(?,?,?)',[projectId,'react',now]);project=rows('SELECT * FROM visual_builder_projects WHERE project_id=?',[projectId])[0]}
  return project
}
function builderBreakpoints(row){
  if(!row?.breakpoints_json)return phase4.normalizeBreakpoints(undefined)
  try{return phase4.normalizeBreakpoints(JSON.parse(row.breakpoints_json))}catch{return phase4.normalizeBreakpoints(undefined)}
}
function builderDefinitionDto(row){
  let components=[]
  try{components=JSON.parse(row.tree_json)}catch{components=[]}
  return{id:row.id,projectId:row.project_id,name:row.name,description:row.description,components,createdAt:row.created_at,updatedAt:row.updated_at}
}
function builderGenerationOptions(projectId,input={}){
  const projectRow=projectId?rows('SELECT breakpoints_json FROM visual_builder_projects WHERE project_id=?',[projectId])[0]:null
  const breakpoints=input.breakpoints!==undefined?phase4.normalizeBreakpoints(input.breakpoints):builderBreakpoints(projectRow)
  let definitions=[]
  if(input.definitions!==undefined){
    if(!Array.isArray(input.definitions)||input.definitions.length>200)throw new Error('Invalid reusable component list.')
    definitions=input.definitions.map(item=>{if(!item||!item.id)throw new Error('Invalid reusable component.');return{id:String(item.id),components:phase4.normalizeDefinitionTree(item.components)}})
  }else if(projectId){
    definitions=rows('SELECT * FROM visual_builder_definitions WHERE project_id=?',[projectId]).map(builderDefinitionDto)
  }
  return{breakpoints,definitions,navigation:input.navigation}
}
ipcMain.handle('builder:state:get',(_,projectId)=>{
  const project=builderProjectRow(projectId)
  const screens=rows('SELECT * FROM visual_builder_screens WHERE project_id=? ORDER BY position, created_at, rowid',[projectId]).map(screen=>{
    const nodes=rows('SELECT * FROM visual_builder_components WHERE screen_id=?',[screen.id]).map(node=>{let responsive={};try{responsive=JSON.parse(node.responsive_json||'{}')}catch{responsive={}}let props={};try{props=JSON.parse(node.props_json||'{}')}catch{props={}}return{id:node.id,type:node.component_type,parentId:node.parent_id,position:node.position,props,responsive}})
    return{id:screen.id,name:screen.name,width:screen.width,height:screen.height,background:screen.background,components:phase4.sortComponentsParentFirst(nodes)}
  })
  return{framework:project.framework,activeScreenId:project.active_screen_id,screens,breakpoints:builderBreakpoints(project)}
})
ipcMain.handle('builder:generate',(_,input)=>{
  if(!input?.screen||!Array.isArray(input.components))throw new Error('A screen and component list are required.')
  phase4.validateDesignTree(input.components)
  return phase4.generateScreenCode(input.screen,input.components,input.framework,builderGenerationOptions(input.projectId,input))
})
ipcMain.handle('builder:generate-app',(_,input)=>{
  if(!Array.isArray(input?.screens))throw new Error('A screen list is required.')
  for(const screen of input.screens)phase4.validateDesignTree(screen.components||[])
  return phase4.generateAppCode(input.screens,input.framework,builderGenerationOptions(input.projectId,input))
})
ipcMain.handle('builder:state:save',(_,input)=>{
  if(!input||typeof input!=='object')throw new Error('Invalid visual builder state.')
  getProject(input.projectId)
  if(!['react','react-native'].includes(input.framework))throw new Error('Unsupported visual builder framework.')
  if(!Array.isArray(input.screens)||input.screens.length>40)throw new Error('A visual design may contain up to 40 screens.')
  const existing=rows('SELECT breakpoints_json FROM visual_builder_projects WHERE project_id=?',[input.projectId])[0]
  const breakpoints=input.breakpoints!==undefined?phase4.normalizeBreakpoints(input.breakpoints):builderBreakpoints(existing)
  const breakpointIds=new Set(breakpoints.map(item=>item.id))
  const seenIds=new Set(),seenScreenIds=new Set()
  const normalized=[]
  for(const screen of input.screens){
    if(!screen||typeof screen.id!=='string'||!screen.id||screen.id.length>100)throw new Error('Invalid screen id.')
    if(seenScreenIds.has(screen.id))throw new Error('Screen ids must be unique.')
    seenScreenIds.add(screen.id)
    if(!Array.isArray(screen.components))throw new Error('Each screen must contain a component list.')
    if(typeof screen.background!=='undefined'&&!/^#[0-9a-fA-F]{6}$/.test(screen.background))throw new Error('Screen background must be a six-digit hexadecimal color.')
    phase4.validateDesignTree(screen.components)
    const nodes=[]
    for(const node of screen.components){
      if(!phase4.allowedComponentTypes.has(node.type))throw new Error(`Unsupported component type: ${node.type}`)
      if(!node.id||String(node.id).length>100)throw new Error('Invalid component id.')
      if(seenIds.has(node.id))throw new Error('Component ids must be unique across the design.')
      seenIds.add(node.id)
      const props=node.props&&typeof node.props==='object'&&!Array.isArray(node.props)?node.props:{}
      if(Buffer.byteLength(JSON.stringify(props))>12000)throw new Error('Component properties exceed the 12 KB limit.')
      if(node.type==='component'&&!String(props.definitionId||'').trim())throw new Error('Reusable component instances need a definition.')
      nodes.push({...node,props,position:Math.max(0,Math.trunc(Number(node.position)||0)),responsive:phase4.normalizeResponsive(node.responsive,breakpointIds)})
    }
    normalized.push({...screen,nodes:phase4.sortComponentsParentFirst(nodes)})
  }
  if(seenIds.size>500)throw new Error('A visual design may contain up to 500 components.')
  const now=new Date().toISOString()
  database.run('BEGIN IMMEDIATE')
  try{
    database.run('INSERT INTO visual_builder_projects(project_id,framework,active_screen_id,updated_at,breakpoints_json) VALUES(?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET framework=excluded.framework,active_screen_id=excluded.active_screen_id,updated_at=excluded.updated_at,breakpoints_json=excluded.breakpoints_json',[input.projectId,input.framework,input.activeScreenId||null,now,JSON.stringify(breakpoints)])
    for(const row of rows('SELECT id FROM visual_builder_screens WHERE project_id=?',[input.projectId]))database.run('DELETE FROM visual_builder_screens WHERE id=?',[row.id])
    for(const [screenIndex,screen] of normalized.entries()){
      database.run('INSERT INTO visual_builder_screens(id,project_id,name,width,height,background,created_at,position) VALUES(?,?,?,?,?,?,?,?)',[screen.id,input.projectId,String(screen.name||'Screen').slice(0,80),Math.max(240,Math.min(1600,Number(screen.width)||390)),Math.max(320,Math.min(2200,Number(screen.height)||844)),screen.background||'#ffffff',now,screenIndex])
      for(const node of screen.nodes)database.run('INSERT INTO visual_builder_components(id,screen_id,parent_id,component_type,position,props_json,responsive_json) VALUES(?,?,?,?,?,?,?)',[node.id,screen.id,node.parentId||null,node.type,node.position,JSON.stringify(node.props||{}),JSON.stringify(node.responsive||{})])
    }
    database.run('COMMIT');saveDb()
  }catch(error){database.run('ROLLBACK');throw error}
  return true
})
ipcMain.handle('builder:definitions:list',(_,projectId)=>{getProject(projectId);return rows('SELECT * FROM visual_builder_definitions WHERE project_id=? ORDER BY updated_at DESC, name ASC',[projectId]).map(builderDefinitionDto)})
ipcMain.handle('builder:definition:save',(_,input)=>{
  if(!input||typeof input!=='object')throw new Error('Invalid reusable component.')
  getProject(input.projectId)
  const name=String(input.name||'').trim().replace(/\s+/g,' ').slice(0,80)
  if(!name)throw new Error('Enter a name for the reusable component.')
  const description=String(input.description||'').trim().slice(0,300)
  const components=phase4.normalizeDefinitionTree(input.components)
  const tree=JSON.stringify(components)
  if(Buffer.byteLength(tree)>200*1024)throw new Error('Reusable component definition is too large.')
  const now=new Date().toISOString()
  if(input.id){
    const existing=rows('SELECT id FROM visual_builder_definitions WHERE id=? AND project_id=?',[input.id,input.projectId])[0]
    if(!existing)throw new Error('Reusable component not found.')
    const duplicate=rows('SELECT id FROM visual_builder_definitions WHERE project_id=? AND lower(name)=lower(?) AND id<>?',[input.projectId,name,input.id])[0]
    if(duplicate)throw new Error('A reusable component with this name already exists.')
    run('UPDATE visual_builder_definitions SET name=?,description=?,tree_json=?,updated_at=? WHERE id=? AND project_id=?',[name,description,tree,now,input.id,input.projectId])
    return builderDefinitionDto(rows('SELECT * FROM visual_builder_definitions WHERE id=?',[input.id])[0])
  }
  const duplicate=rows('SELECT id FROM visual_builder_definitions WHERE project_id=? AND lower(name)=lower(?)',[input.projectId,name])[0]
  if(duplicate)throw new Error('A reusable component with this name already exists.')
  const id=randomUUID()
  run('INSERT INTO visual_builder_definitions(id,project_id,name,description,tree_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',[id,input.projectId,name,description,tree,now,now])
  return builderDefinitionDto(rows('SELECT * FROM visual_builder_definitions WHERE id=?',[id])[0])
})
ipcMain.handle('builder:definition:delete',(_,projectId,id)=>{
  getProject(projectId)
  const existing=rows('SELECT id FROM visual_builder_definitions WHERE id=? AND project_id=?',[id,projectId])[0]
  if(!existing)throw new Error('Reusable component not found.')
  run('DELETE FROM visual_builder_definitions WHERE id=? AND project_id=?',[id,projectId])
  return true
})
async function listProjectAssets(projectId){
  const project=getProject(projectId)
  const root=await fs.realpath(project.root)
  const skip=new Set([...protectedNames,'.nova','.next','.cache','coverage','out','.turbo','release'])
  const assets=[]
  let visited=0
  async function walk(dir,relative,depth){
    if(depth>8||assets.length>=200||visited>=10000)return
    let entries
    try{entries=await fs.readdir(dir,{withFileTypes:true})}catch{return}
    entries.sort((a,b)=>a.name.localeCompare(b.name))
    for(const entry of entries){
      if(assets.length>=200||visited>=10000)break
      visited++
      if(entry.isSymbolicLink())continue
      if(entry.isDirectory()){if(skip.has(entry.name)||entry.name.startsWith('.'))continue;await walk(path.join(dir,entry.name),relative?`${relative}/${entry.name}`:entry.name,depth+1);continue}
      if(!entry.isFile()||!phase4.isImageAssetPath(entry.name))continue
      let size=0
      try{size=(await fs.stat(path.join(dir,entry.name))).size}catch{continue}
      assets.push({path:relative?`${relative}/${entry.name}`:entry.name,name:entry.name,size,mime:phase4.assetMimeType(entry.name)})
    }
  }
  await walk(root,'',0)
  return assets.sort((a,b)=>a.path.localeCompare(b.path))
}
ipcMain.handle('builder:assets:list',async(_,projectId)=>listProjectAssets(projectId))
ipcMain.handle('builder:asset:preview',async(_,input)=>{
  if(!input||!phase4.isImageAssetPath(input.path))throw new Error('Only image files can be previewed.')
  const target=await projectPath(input.projectId,input.path)
  const stat=await fs.lstat(target)
  if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Asset preview requires a regular project file.')
  if(stat.size>phase4.MAX_ASSET_PREVIEW_BYTES)throw new Error('Image preview is limited to 2 MB.')
  const data=await fs.readFile(target)
  return `data:${phase4.assetMimeType(input.path)};base64,${data.toString('base64')}`
})
ipcMain.handle('builder:asset:import',async(_,projectId)=>{
  getProject(projectId)
  const picked=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Images',extensions:['png','jpg','jpeg','gif','webp','svg','ico','bmp']}]})
  if(picked.canceled||!picked.filePaths[0])return null
  const source=picked.filePaths[0]
  if(!phase4.isImageAssetPath(source))throw new Error('Choose an image file (PNG, JPG, GIF, WebP, SVG, ICO, or BMP).')
  const stat=await fs.lstat(source)
  if(!stat.isFile())throw new Error('Choose a regular image file.')
  if(stat.size>phase4.MAX_ASSET_IMPORT_BYTES)throw new Error('Images up to 5 MB can be imported.')
  const assetDir=await projectPath(projectId,'assets')
  await fs.mkdir(assetDir,{recursive:true})
  const existing=await fs.readdir(assetDir).catch(()=>[])
  const filename=phase4.uniqueAssetName(existing,source)
  const relative=`assets/${filename}`
  const target=await projectPath(projectId,relative)
  const approval=await dialog.showMessageBox({type:'question',buttons:['Cancel','Copy into project'],defaultId:0,cancelId:0,title:'Import image asset',message:`Copy ${path.basename(source)} into the project?`,detail:`It will be copied to ${relative} (${stat.size} bytes).`})
  if(approval.response!==1)return null
  await fs.copyFile(source,target,require('node:fs').constants.COPYFILE_EXCL)
  run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),projectId,'builder_asset_import',relative,new Date().toISOString()])
  return{path:relative,name:filename,size:stat.size,mime:phase4.assetMimeType(relative)}
})
ipcMain.handle('builder:export',async(_,input)=>{const project=getProject(input.projectId),target=await projectPath(input.projectId,input.path);if(typeof input.content!=='string'||Buffer.byteLength(input.content)>2*1024*1024)throw new Error('Generated source exceeds the 2 MB file limit.');const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Write generated source'],defaultId:0,cancelId:0,title:'Approve generated UI source',message:`Write editable source to ${input.path}?`,detail:'The project file will be backed up before it is replaced.'});if(approval.response!==1)return false;await fs.mkdir(path.dirname(target),{recursive:true});await createBackup(project,target);const temporary=`${target}.nova-${randomUUID()}.tmp`;await fs.writeFile(temporary,input.content,{encoding:'utf8',flag:'wx'});await fs.rename(temporary,target);run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),project.id,'approved_visual_source_export',input.path,new Date().toISOString()]);return true})
function normalizeBackendInput(input){
 if(!input||typeof input!=='object')throw new Error('Invalid backend generation request.')
 return input.answer!==undefined?backendServices.parseBackendSpecAnswer(input.answer):backendServices.normalizeBackendSpec(input.spec)
}
ipcMain.handle('builder:backend:preview',(_,input)=>{
 getProject(input?.projectId)
 const {spec,files}=backendServices.generateBackendFiles(normalizeBackendInput(input))
 return{spec,files}
})
ipcMain.handle('builder:backend:export',async(_,input)=>{
 const project=getProject(input?.projectId),{spec,files}=backendServices.generateBackendFiles(normalizeBackendInput(input)),root=await fs.realpath(project.root),backendDir=path.join(root,'backend')
 if(existsSync(backendDir)&&!isInside(root,await fs.realpath(backendDir)))throw new Error('The backend folder resolves outside this project.')
 const targets=files.map(file=>{const target=path.resolve(root,file.path);if(!isInside(root,target)||!file.path.startsWith(backendServices.GENERATED_PREFIX)||file.path.includes('..'))throw new Error('Generated backend path is invalid.');return{...file,target}})
 const listing=files.map(file=>`${file.path} (${file.bytes} bytes)`).join('\n')
 const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Write backend files'],defaultId:0,cancelId:0,title:'Approve generated backend files',message:`Write ${files.length} generated files to ${backendDir}?`,detail:`${listing}\n\nExisting files are backed up before replacement. The generated local API has no authentication; review it before exposing it to a network.`})
 if(approval.response!==1)return{cancelled:true}
 const pairs=[],written=[],backups=[]
 try{
  for(const file of targets){
   await fs.mkdir(path.dirname(file.target),{recursive:true})
   if(existsSync(file.target)&&(await fs.stat(file.target)).isDirectory())throw new Error(`${file.path} is an existing folder.`)
   const temporary=`${file.target}.nova-${randomUUID()}.tmp`
   await fs.writeFile(temporary,file.content,{encoding:'utf8',flag:'wx'})
   pairs.push({file,temporary})
  }
  for(const {file,temporary} of pairs){
   if(existsSync(file.target)){const backup=await createBackup(project,file.target);if(backup)backups.push(backup.path)}
   await fs.rename(temporary,file.target)
   written.push(file.path)
  }
 }catch(error){await Promise.all(pairs.map(({temporary})=>fs.rm(temporary,{force:true}).catch(()=>{})));throw error}
 run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),project.id,'approved_backend_generation',`${written.length} files · ${spec.name}`.slice(0,500),new Date().toISOString()])
 return{written,backups,spec}
})

function hardwarePermissions(){return Object.fromEntries(dbRows('SELECT metric,enabled FROM hardware_permission_settings').map(row=>[row.metric,Boolean(row.enabled)]))}
async function captureHardware(){const permissions=hardwarePermissions(),sample=await hardwareSampler({diskPath:app.getPath('userData'),permissions});if(permissions.background||hardwareWindow){database.run('BEGIN IMMEDIATE');try{database.run('INSERT INTO hardware_usage_history(id,captured_at,cpu_percent,ram_used_bytes,ram_total_bytes,disk_used_bytes,disk_total_bytes,gpu_name,gpu_percent,vram_used_bytes,vram_total_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[randomUUID(),sample.capturedAt,sample.cpu?.percent,sample.ram?.usedBytes,sample.ram?.totalBytes,sample.disk?.usedBytes,sample.disk?.totalBytes,sample.gpu?.name,sample.gpu?.percent,sample.gpu?.vramUsedBytes,sample.gpu?.vramTotalBytes]);database.run('DELETE FROM hardware_usage_history WHERE id NOT IN (SELECT id FROM hardware_usage_history ORDER BY captured_at DESC LIMIT 120)');database.run('COMMIT');saveDb()}catch(error){database.run('ROLLBACK');throw error}}return sample}
function syncBackgroundHardware(){if(backgroundHardwareTimer){clearInterval(backgroundHardwareTimer);backgroundHardwareTimer=null}if(!database||!hardwarePermissions().background)return;const interval=Number(dbRows('SELECT value FROM hardware_monitor_settings WHERE key=?',['intervalMs'])[0]?.value)||5000;backgroundHardwareTimer=setInterval(()=>{void captureHardware().catch(error=>console.warn('Background hardware sample failed:',error.message))},Math.max(2000,Math.min(30000,interval)))}
ipcMain.handle('hardware:permissions:get',()=>hardwarePermissions())
ipcMain.handle('hardware:permissions:set',(_,input)=>{if(!['cpu','ram','disk','gpu','temperature','fan','background','floating'].includes(input.metric))throw new Error('Unknown hardware permission.');run('INSERT INTO hardware_permission_settings(metric,enabled,updated_at) VALUES(?,?,?) ON CONFLICT(metric) DO UPDATE SET enabled=excluded.enabled,updated_at=excluded.updated_at',[input.metric,input.enabled?1:0,new Date().toISOString()]);if(input.metric==='background')syncBackgroundHardware();if(input.metric==='floating'&&!input.enabled&&hardwareWindow)hardwareWindow.close();return true})
ipcMain.handle('hardware:settings:get',()=>Object.fromEntries(dbRows('SELECT key,value FROM hardware_monitor_settings').map(row=>[row.key,JSON.parse(row.value)])))
ipcMain.handle('hardware:settings:set',(_,key,value)=>{if(!['intervalMs','compact','alwaysOnTop','position'].includes(key))throw new Error('Unknown hardware monitor setting.');if(key==='intervalMs')value=Math.max(2000,Math.min(30000,Number(value)||5000));run('INSERT INTO hardware_monitor_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[key,JSON.stringify(value)]);if(key==='alwaysOnTop'&&hardwareWindow)hardwareWindow.setAlwaysOnTop(Boolean(value));if(key==='intervalMs')syncBackgroundHardware();return true})
ipcMain.handle('hardware:sample',()=>captureHardware())
ipcMain.handle('hardware:float:open',async()=>{if(!hardwarePermissions().floating)throw new Error('Enable Floating meter permission first.');if(hardwareWindow&&!hardwareWindow.isDestroyed()){hardwareWindow.show();hardwareWindow.focus();return true}hardwareWindow=new BrowserWindow({width:340,height:220,minWidth:280,minHeight:180,frame:true,resizable:true,skipTaskbar:false,title:'NOVA LAB · Hardware Monitor',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});hardwareWindow.setAlwaysOnTop(Boolean(Object.fromEntries(dbRows('SELECT key,value FROM hardware_monitor_settings').map(row=>[row.key,JSON.parse(row.value)])).alwaysOnTop));if(process.env.NOVA_DEV_SERVER_URL)hardwareWindow.loadURL(`${process.env.NOVA_DEV_SERVER_URL}/?hardware-meter=1`);else hardwareWindow.loadFile(path.join(__dirname,'../dist/index.html'),{query:{'hardware-meter':'1'}});hardwareWindow.on('closed',()=>{hardwareWindow=null});return true})
ipcMain.handle('hardware:float:hide',()=>{if(hardwareWindow&&!hardwareWindow.isDestroyed())hardwareWindow.hide();return true})

const wslBinary=()=>process.platform==='win32'?'wsl.exe':'wsl'
async function wslRun(args,opts={}){if(process.platform!=='win32')return{available:false,platform:process.platform,message:'WSL is a Windows feature. This host is not Windows; no WSL status is inferred.'};try{const result=await phase4.spawnProcess(wslBinary(),args,{timeoutMs:opts.timeoutMs||20000,encoding:'utf16le'});if(result.code!==0)return{available:false,platform:process.platform,message:result.stderr||result.stdout||`wsl.exe exited ${result.code}.`};return{available:true,stdout:result.stdout}}catch(error){return{available:false,platform:process.platform,message:String(error.message||error)}}}
ipcMain.handle('linux:status',async()=>{if(process.platform!=='win32')return{supported:false,status:'unsupported',message:'WSL2 can only be detected and managed from Windows 11.',distributions:[],online:[]};const [installed,online,status]=await Promise.all([wslRun(['--list','--verbose']),wslRun(['--list','--online']),wslRun(['--status'])]);return{supported:true,status:installed.available?'available':'not_installed',message:installed.available?'WSL command responded.':installed.message,distributions:installed.available?phase4.parseWslList(installed.stdout):[],online:online.available?phase4.parseWslOnline(online.stdout):[],details:status.stdout||status.message||''}})
ipcMain.handle('linux:install-distro',async(_,name)=>{if(process.platform!=='win32')throw new Error('WSL distribution installation is only available on Windows.');if(!/^[\w.-]{1,80}$/.test(name))throw new Error('Invalid distribution name.');const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Run WSL install'],defaultId:0,cancelId:0,title:'Install WSL distribution',message:`Ask Windows to install ${name}?`,detail:'This uses the official wsl.exe installer and may require Windows administrator approval. NOVA LAB will not elevate itself.'});if(approval.response!==1)return{cancelled:true};const result=await phase4.spawnProcess('wsl.exe',['--install','--distribution',name,'--no-launch'],{timeoutMs:900000,encoding:'utf16le'});return{ok:result.code===0,output:result.stdout||result.stderr,code:result.code}})
ipcMain.handle('linux:distro-action',async(_,action,name)=>{if(process.platform!=='win32')throw new Error('WSL management is only available on Windows.');if(!/^[\w.-]{1,80}$/.test(name))throw new Error('Invalid distribution name.');const args=action==='stop'?['--terminate',name]:action==='default'?['--set-default',name]:[];if(action==='remove'){const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Unregister distribution'],defaultId:0,cancelId:0,title:'Remove WSL distribution',message:`Unregister ${name} and delete its Linux filesystem?`,detail:'This cannot be undone. Create a WSL export backup first if you need the data.'});if(approval.response!==1)return{cancelled:true};args.push('--unregister',name)}if(!args.length)throw new Error('Unsupported WSL action.');const result=await phase4.spawnProcess('wsl.exe',args,{timeoutMs:120000,encoding:'utf16le'});return{ok:result.code===0,output:result.stdout||result.stderr,code:result.code}})
ipcMain.handle('linux:run',async(_,input)=>{const command=String(input.command||'').trim(),distro=String(input.distro||'').trim(),cwd=String(input.cwd||'~');if(!command||command.length>5000)throw new Error('Enter a Linux command up to 5,000 characters.');if(process.platform==='win32'&&!/^[\w.-]{1,80}$/.test(distro))throw new Error('Choose an installed WSL distribution.');const executable=process.platform==='win32'?'wsl.exe':process.platform==='linux'?'/bin/bash':null;if(!executable)throw new Error('A Linux shell is not supported on this host.');const args=process.platform==='win32'?['--distribution',distro,'--cd',cwd,'--exec','bash','-lc',command]:['-lc',command];const risk=phase4.commandRequiresApproval(command),approval=await dialog.showMessageBox({type:risk?'warning':'question',buttons:['Cancel','Run command'],defaultId:0,cancelId:0,title:risk?'Approve potentially destructive Linux command':'Approve Linux command',message:command,detail:`Environment: ${process.platform==='win32'?`WSL2 · ${distro}`:'Native Linux'}\nWorking directory: ${cwd}\n${risk?'This command may delete data, change system state, or request elevated access. Review it carefully.':''}`});if(approval.response!==1)return{cancelled:true,exitCode:null,output:''};const result=await phase4.spawnProcess(executable,args,{timeoutMs:900000,encoding:'utf8'}),now=new Date().toISOString();run('INSERT INTO linux_command_history(id,session_id,distro,cwd,command,exit_code,output,created_at) VALUES(?,?,?,?,?,?,?,?)',[randomUUID(),input.sessionId||null,process.platform==='win32'?distro:'Native Linux',cwd,command,result.code,result.stdout+(result.stderr?`\n${result.stderr}`:''),now]);return{cancelled:false,exitCode:result.code,output:result.stdout+(result.stderr?`\n${result.stderr}`:'')}})
ipcMain.handle('linux:history',(_,limit=100)=>dbRows('SELECT * FROM linux_command_history ORDER BY created_at DESC LIMIT ?',[Math.max(1,Math.min(500,Number(limit)||100))]).map(row=>({id:row.id,command:row.command,distro:row.distro,cwd:row.cwd,exitCode:row.exit_code,output:row.output,createdAt:row.created_at})))

function findAdb(){const candidate=process.env.ANDROID_SDK_ROOT||process.env.ANDROID_HOME;if(candidate){const local=path.join(candidate,'platform-tools',process.platform==='win32'?'adb.exe':'adb');if(existsSync(local))return local}return process.platform==='win32'?'adb.exe':'adb'}
ipcMain.handle('android:devices',async()=>{try{const result=await phase4.spawnProcess(findAdb(),['devices','-l'],{timeoutMs:10000});if(result.code!==0)return{available:false,message:result.stderr||'adb devices failed.',devices:[]};const devices=phase4.parseAdbDevices(result.stdout);return{available:true,message:'Device list returned by Android Debug Bridge.',devices:await Promise.all(devices.map(async device=>{if(device.state!=='device')return device;try{const [model,version,size,storage]=await Promise.all(['ro.product.model','ro.build.version.release'].map(prop=>phase4.spawnProcess(findAdb(),['-s',device.serial,'shell','getprop',prop],{timeoutMs:7000})).concat([phase4.spawnProcess(findAdb(),['-s',device.serial,'shell','wm','size'],{timeoutMs:7000}),phase4.spawnProcess(findAdb(),['-s',device.serial,'shell','df','-k','/data'],{timeoutMs:7000})]));return{...device,model:model.stdout||device.model,androidVersion:version.stdout,resolution:size.stdout.match(/Physical size:\s*(\d+x\d+)/)?.[1]||null,storage:storage.stdout.split('\n').at(-1)?.trim()||null}}catch{return device}}))}}catch(error){return{available:false,message:String(error.message||error),devices:[]}}})
ipcMain.handle('android:choose-apk',async()=>{const answer=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Android package',extensions:['apk']}]});return answer.canceled?null:answer.filePaths[0]})
ipcMain.handle('android:open-output',async(_,projectId,relative)=>{const target=await projectPath(projectId,relative);await shell.showItemInFolder(target);return true})
ipcMain.handle('android:adb-action',async(_,action,serial,arg='')=>{if(action==='restart')return phase4.spawnProcess(findAdb(),['kill-server'],{timeoutMs:10000});if(!serial)throw new Error('Select a device.');if(action==='connect'){if(!/^([\da-fA-F.:]+)$/.test(serial))throw new Error('Enter an Android device address such as 192.168.1.20:5555.');const answer=await dialog.showMessageBox({type:'question',buttons:['Cancel','Connect'],defaultId:0,cancelId:0,message:`Connect to Android device ${serial} over Wi-Fi?`});if(answer.response!==1)return{cancelled:true};return phase4.spawnProcess(findAdb(),['connect',serial],{timeoutMs:15000})}if(action==='disconnect')return phase4.spawnProcess(findAdb(),['disconnect',serial],{timeoutMs:10000});if(action==='install'){const apk=path.resolve(String(arg));const stat=await fs.stat(apk);if(path.extname(apk).toLowerCase()!=='.apk'||stat.size<4)throw new Error('Select an existing APK file.');const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Install APK'],defaultId:0,cancelId:0,message:`Install ${path.basename(apk)} on ${serial}?`,detail:'Android will receive the APK through adb install -r.'});if(approval.response!==1)return{cancelled:true};return phase4.spawnProcess(findAdb(),['-s',serial,'install','-r',apk],{timeoutMs:300000})}if(action==='uninstall'){if(!/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/.test(arg))throw new Error('Enter a valid Android package name.');const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Uninstall app'],defaultId:0,cancelId:0,message:`Uninstall ${arg} from ${serial}?`});if(approval.response!==1)return{cancelled:true};return phase4.spawnProcess(findAdb(),['-s',serial,'uninstall',arg],{timeoutMs:120000})}if(action==='logs')return phase4.spawnProcess(findAdb(),['-s',serial,'logcat','-d','-t','500'],{timeoutMs:15000});if(action==='launch'){if(!/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/.test(arg))throw new Error('Enter a valid package name.');return phase4.spawnProcess(findAdb(),['-s',serial,'shell','monkey','-p',arg,'1'],{timeoutMs:15000})}throw new Error('Unsupported Android device action.')})
ipcMain.handle('android:build',async(_,input)=>{const project=getProject(input.projectId),root=await fs.realpath(project.root),variant=input.variant==='release'?'release':'debug',wrapperCandidates=process.platform==='win32'?['gradlew.bat','android/gradlew.bat']:['gradlew','android/gradlew'],wrapper=wrapperCandidates.map(item=>path.join(root,item)).find(item=>existsSync(item));if(!wrapper)throw new Error('No Gradle wrapper found in project root or android/ subfolder. Open an Android or React Native project with its Gradle wrapper.');const working=path.dirname(wrapper),task=`assemble${variant[0].toUpperCase()+variant.slice(1)}`,isWindows=process.platform==='win32',args=isWindows?['/d','/s','/c',`call "${wrapper}" ${task}`]:[wrapper,task],executable=isWindows?'cmd.exe':'/bin/sh',shellArgs=isWindows?args:[wrapper,task];const command=isWindows?`cmd.exe ${args.join(' ')}`:`/bin/sh ${wrapper} ${task}`,approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel',`Build ${variant} APK`],defaultId:0,cancelId:0,title:'Approve Android Gradle build',message:`Run ${task} in ${working}?`,detail:command});const id=randomUUID(),created=new Date().toISOString();if(approval.response!==1){run('INSERT INTO android_build_history(id,project_id,variant,status,command,output,created_at) VALUES(?,?,?,?,?,?,?)',[id,project.id,variant,'cancelled',command,'Build cancelled by user.',created]);return{status:'cancelled',id}}const start=Date.now();let result;try{result=await phase4.spawnProcess(executable,shellArgs,{cwd:working,timeoutMs:1800000})}catch(error){result={code:-1,stdout:'',stderr:String(error.message||error)}}const apkRoot=path.join(working,'app','build','outputs','apk',variant),apkFiles=[];async function scan(directory,depth=0){if(depth>4)return;try{for(const entry of await fs.readdir(directory,{withFileTypes:true})){const target=path.join(directory,entry.name);if(entry.isDirectory())await scan(target,depth+1);else if(entry.name.toLowerCase().endsWith('.apk'))apkFiles.push(target)}}catch{}}await scan(apkRoot);const outputPath=apkFiles.sort((a,b)=>existsSync(b)?0:-1)[0]||null;let valid=false;if(outputPath)try{const bytes=await fs.open(outputPath,'r');const head=Buffer.alloc(4);const read=await bytes.read(head,0,4,0);await bytes.close();valid=read.bytesRead===4&&phase4.hasApkZipSignature(head)}catch{}const success=result.code===0&&valid,log=(result.stdout+(result.stderr?`\n${result.stderr}`:'')).slice(-500000);run('INSERT INTO android_build_history(id,project_id,variant,status,command,output_path,output,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?)',[id,project.id,variant,success?'completed':'failed',command,success?outputPath:null,log,Date.now()-start,created]);return{status:success?'completed':'failed',id,outputPath:success?outputPath:null,durationMs:Date.now()-start,output:log,message:result.code===0&&!valid?'Gradle exited successfully but no valid APK was found.':undefined}})
ipcMain.handle('android:builds',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM android_build_history WHERE project_id=? ORDER BY created_at DESC LIMIT 50',[projectId]).map(row=>({id:row.id,variant:row.variant,status:row.status,command:row.command,outputPath:row.output_path,output:row.output,durationMs:row.duration_ms,createdAt:row.created_at}))})
async function resolveProjectApk(project,inputPath){
 const root=await fs.realpath(project.root),raw=String(inputPath||'').trim()
 if(!raw||raw.length>androidServices.LIMITS.maxPathLength||/[\0\r\n]/.test(raw))throw new Error('Choose an APK file inside this project.')
 let target
 try{target=path.isAbsolute(raw)?await fs.realpath(raw):await fs.realpath(await projectPath(project.id,raw))}catch{throw new Error('APK file was not found inside the project folder.')}
 if(!isInside(root,target))throw new Error('APK must be inside the project folder.')
 const stat=await fs.stat(target)
 if(!stat.isFile()||path.extname(target).toLowerCase()!=='.apk')throw new Error('Choose an existing .apk file.')
 if(stat.size<4)throw new Error('APK file is too small to be a valid package.')
 const handle=await fs.open(target,'r'),header=Buffer.alloc(4),read=await handle.read(header,0,4,0);await handle.close()
 if(read.bytesRead!==4||!phase4.hasApkZipSignature(header))throw new Error('Selected file does not start with an APK/ZIP header.')
 return{root,target,relative:path.relative(root,target).replaceAll(path.sep,'/')}
}
async function resolveKeystorePath(project,rawPath){
 const raw=String(rawPath||'').trim()
 if(!raw||raw.length>androidServices.LIMITS.maxPathLength||/[\0\r\n]/.test(raw))throw new Error('Choose an Android keystore file.')
 const root=await fs.realpath(project.root),candidate=path.isAbsolute(raw)?path.resolve(raw):path.resolve(root,raw)
 let resolved
 try{resolved=await fs.realpath(candidate)}catch{throw new Error('Keystore file was not found.')}
 const stat=await fs.stat(resolved)
 if(!stat.isFile())throw new Error('Keystore path must be a file.')
 if(stat.size<1||stat.size>androidServices.LIMITS.maxKeystoreBytes)throw new Error('Keystore file is empty or larger than 5 MB.')
 return resolved
}
async function runApksigner(apksignerPath,args,{cwd,env,timeoutMs}){
 const spec=androidServices.commandSpec(apksignerPath,args,process.platform)
 return phase4.spawnProcess(spec.command,spec.args,{cwd,env,timeoutMs})
}
ipcMain.handle('android:sdk-status',async()=>{try{return await androidServices.inspectAndroidSdk()}catch(error){return{sdkRoot:null,sdkSource:null,available:false,platforms:[],buildTools:[],platformTools:false,cmdlineTools:false,adb:{path:null,found:false},apksigner:{path:null,source:null,buildToolsVersion:null,found:false},keytool:{path:null,source:null,found:false},sdkmanager:{path:null,source:null,found:false},javaHome:null,message:String(error.message||error)}}})
ipcMain.handle('android:choose-keystore',async()=>{const answer=await dialog.showOpenDialog({title:'Choose Android keystore',properties:['openFile'],filters:[{name:'Android keystore',extensions:['jks','keystore','p12','pfx','bks']}]});return answer.canceled?null:answer.filePaths[0]})
ipcMain.handle('android:verify-apk',async(_,input)=>{
 try{
  const project=getProject(input?.projectId),apk=await resolveProjectApk(project,input?.apkPath),sdk=await androidServices.inspectAndroidSdk()
  if(!sdk.apksigner.path)return{available:false,verified:false,schemes:null,signers:[],apkPath:apk.relative,message:'apksigner was not found. Install Android SDK Build-Tools and set ANDROID_SDK_ROOT or ANDROID_HOME, or add apksigner to PATH.'}
  const result=await runApksigner(sdk.apksigner.path,androidServices.apksignerVerifyArgs(apk.target),{cwd:apk.root,env:process.env,timeoutMs:60000})
  const parsed=androidServices.parseApksignerVerify(result.stdout),combined=`${result.stdout}${result.stderr?`\n${result.stderr}`:''}`.slice(0,androidServices.LIMITS.maxVerifyOutputBytes).trim()
  if(result.code!==0)return{available:true,verified:false,schemes:parsed.schemes,signers:parsed.signers,apkPath:apk.relative,message:combined||`apksigner verify exited with code ${result.code}.`}
  const verified=parsed.verified===true
  return{available:true,verified,schemes:parsed.schemes,signers:parsed.signers,apkPath:apk.relative,message:verified?'APK signature verified by apksigner.':'apksigner did not confirm a valid signature.'}
 }catch(error){return{available:true,verified:false,schemes:null,signers:[],apkPath:'',message:String(error.message||error)}}
})
ipcMain.handle('android:sign-apk',async(_,input)=>{
 const project=getProject(input?.projectId),request=androidServices.validateSigningInput(input),apk=await resolveProjectApk(project,request.apkPath),keystore=await resolveKeystorePath(project,request.keystorePath),sdk=await androidServices.inspectAndroidSdk()
 if(!sdk.apksigner.path)throw new Error('apksigner was not found. Install Android SDK Build-Tools and set ANDROID_SDK_ROOT or ANDROID_HOME, or add apksigner to PATH.')
 const output=androidServices.signedApkPath(apk.target)
 if(!isInside(apk.root,output))throw new Error('Signed APK output would leave the project folder.')
 const relativeOut=path.relative(apk.root,output).replaceAll(path.sep,'/'),signArgs=androidServices.apksignerSignArgs({keystorePath:keystore,alias:request.alias,outputPath:output,inputPath:apk.target}),signSpec=androidServices.commandSpec(sdk.apksigner.path,signArgs,process.platform),signEnv=androidServices.signingEnvironment(request),secrets=[request.storePassword,request.keyPassword],cleanup=text=>androidServices.scrubSecrets(String(text||''),secrets).slice(-androidServices.LIMITS.maxSigningOutputBytes),commandText=`apksigner ${androidServices.formatCommand(signArgs)}`
 const approval=await dialog.showMessageBox({type:'warning',buttons:['Cancel','Sign APK'],defaultId:0,cancelId:0,title:'Approve Android APK signing',message:`Sign ${apk.relative} with alias ${request.alias}?`,detail:`Command: ${commandText}\nWorking directory: ${apk.root}\nOutput: ${relativeOut}\n\nPasswords are passed to apksigner only through child-process environment variables (${androidServices.PASSWORD_ENV.store}, ${androidServices.PASSWORD_ENV.key}). They are never stored, logged, or shown. An existing signed APK is backed up before replacement.`})
 if(approval.response!==1)return{cancelled:true,status:'cancelled',verify:{verified:false,schemes:null,signers:[]}}
 const id=randomUUID(),created=new Date().toISOString(),start=Date.now()
 let result={code:-1,stdout:'',stderr:''},verify={verified:false,schemes:null,signers:[]},outputText='',outputIsApk=false,backup=null,errorText=''
 try{
  if(existsSync(output)){
   if((await fs.stat(output)).isDirectory())throw new Error('A folder exists at the signed APK output path.')
   backup=await createBackup(project,output)
  }
  result=await phase4.spawnProcess(signSpec.command,signSpec.args,{cwd:apk.root,env:{...process.env,...signEnv},timeoutMs:180000})
  outputText=`${result.stdout}${result.stderr?`\n${result.stderr}`:''}`.trim()
  if(result.code===0&&existsSync(output)){
   try{const handle=await fs.open(output,'r'),head=Buffer.alloc(4),read=await handle.read(head,0,4,0);await handle.close();outputIsApk=read.bytesRead===4&&phase4.hasApkZipSignature(head)}catch{outputIsApk=false}
   if(outputIsApk){
    const verifiedResult=await runApksigner(sdk.apksigner.path,androidServices.apksignerVerifyArgs(output),{cwd:apk.root,env:process.env,timeoutMs:60000})
    const parsed=androidServices.parseApksignerVerify(verifiedResult.stdout)
    verify={verified:verifiedResult.code===0&&parsed.verified===true,schemes:parsed.schemes,signers:parsed.signers}
    const verifyText=`${verifiedResult.stdout}${verifiedResult.stderr?`\n${verifiedResult.stderr}`:''}`.trim()
    if(verifyText&&!verify.verified)outputText=`${outputText}${outputText?'\n':''}${verifyText}`.trim()
   }
  }
 }catch(error){errorText=String(error.message||error)}
 const status=result.code===0&&outputIsApk&&verify.verified?'completed':'failed',safeOutput=cleanup(`${outputText}${errorText?`\n${errorText}`:''}`),safeCommand=cleanup(commandText),certSha256=verify.signers?.[0]?.sha256||null,persistedOutput=status==='completed'?relativeOut:null
 run('INSERT INTO android_signing_history(id,project_id,source_apk,signed_apk,alias,keystore_name,status,command,output,verified,cert_sha256,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[id,project.id,apk.relative,persistedOutput,request.alias,path.basename(keystore),status,safeCommand,safeOutput,verify.verified?1:0,certSha256,Date.now()-start,created])
 if(status==='completed')logWorkspaceAction(project.id,'approved_android_signing',`${relativeOut} (${request.alias})`)
 return{id,status,cancelled:false,completed:status==='completed',sourceApk:apk.relative,signedPath:persistedOutput,output:safeOutput,verify,durationMs:Date.now()-start,backedUp:Boolean(backup)}
})
ipcMain.handle('android:signing-history',(_,projectId)=>{getProject(projectId);return dbRows('SELECT * FROM android_signing_history WHERE project_id=? ORDER BY created_at DESC LIMIT 30',[projectId]).map(row=>({id:row.id,sourceApk:row.source_apk,signedApk:row.signed_apk,alias:row.alias,keystoreName:row.keystore_name,status:row.status,command:row.command,output:row.output,verified:Boolean(row.verified),certSha256:row.cert_sha256,durationMs:row.duration_ms,createdAt:row.created_at}))})

ipcMain.handle('preview:start',async(_,input)=>{const project=getProject(input.projectId),root=await fs.realpath(project.root),manager=input.manager==='npm'?'npm':'pnpm',port=Math.max(4000,Math.min(49000,Number(input.port)||4174)),command=manager==='npm'?`npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`:`pnpm dev -- --host 127.0.0.1 --port ${port} --strictPort`,approval=await dialog.showMessageBox({type:'question',buttons:['Cancel','Run dev server'],defaultId:0,cancelId:0,message:`Run in ${project.root}?`,detail:command});if(approval.response!==1)return{cancelled:true};if(previewProcesses.has(project.id))throw new Error('A preview process is already running for this project.');const args=manager==='npm'?['run','dev','--','--host','127.0.0.1','--port',String(port),'--strictPort']:['dev','--','--host','127.0.0.1','--port',String(port),'--strictPort'];const executable=process.platform==='win32'?'cmd.exe':manager;const actualArgs=process.platform==='win32'?['/d','/s','/c',`${manager} ${args.map(value=>`"${value}"`).join(' ')}`]:args;const child=spawn(executable,actualArgs,{cwd:root,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output=(output+chunk.toString()).slice(-100000);for(const window of BrowserWindow.getAllWindows())window.webContents.send('preview:output',{projectId:project.id,chunk:chunk.toString()})});previewProcesses.set(project.id,child);const id=randomUUID(),url=`http://127.0.0.1:${port}`;run('INSERT INTO preview_sessions(id,project_id,command,url,status,started_at) VALUES(?,?,?,?,?,?)',[id,project.id,command,url,'starting',new Date().toISOString()]);child.on('close',code=>{previewProcesses.delete(project.id);if(database)run('UPDATE preview_sessions SET status=?,output=?,stopped_at=? WHERE id=?',[code===0?'stopped':'failed',output,new Date().toISOString(),id]);for(const window of BrowserWindow.getAllWindows())window.webContents.send('preview:exit',{projectId:project.id,code})});child.on('error',error=>{previewProcesses.delete(project.id);if(database)run('UPDATE preview_sessions SET status="failed",output=?,stopped_at=? WHERE id=?',[String(error.message),new Date().toISOString(),id])});return{id,url,command,status:'starting'}})
ipcMain.handle('preview:stop',(_,projectId)=>{const child=previewProcesses.get(projectId);if(!child)return false;child.kill();return true})

const environmentToolSpecs=[['node','node',['--version']],['pnpm','pnpm',['--version']],['npm','npm',['--version']],['python','python',['--version']],['git','git',['--version']],['gh','gh',['--version']],['java','java',['-version']],['gradle','gradle',['--version']],['adb',findAdb(),['version']],['ollama','ollama',['--version']],['opencode','opencode',['--version']]]
async function detectEnvironmentTools({force=false}={}){
 if(!force&&environmentToolsCache.items.length&&Date.now()-environmentToolsCache.at<60000)return environmentToolsCache.items
 const items=await Promise.all(environmentToolSpecs.map(async([name,binary,args])=>{try{const result=await phase4.spawnProcess(binary,args,{timeoutMs:5000});return{name,installed:result.code===0,version:(result.stdout||result.stderr).split('\n')[0]||`exit ${result.code}`}}catch{return{name,installed:false,version:'Not detected on PATH'}}}))
 environmentToolsCache={at:Date.now(),items}
 return items
}
ipcMain.handle('environment:detect',()=>detectEnvironmentTools({force:true}))
const wingetPackages=[{id:'Git.Git',name:'Git'},{id:'OpenJS.NodeJS.LTS',name:'Node.js LTS'},{id:'Python.Python.3.14',name:'Python'},{id:'Ollama.Ollama',name:'Ollama'},{id:'EclipseAdoptium.Temurin.21.JDK',name:'Eclipse Temurin JDK 21'}]
ipcMain.handle('environment:packages',async()=>{if(process.platform!=='win32')return{supported:false,message:'WinGet package management is available only in the Windows desktop runtime.',items:[]};try{const version=await phase4.spawnProcess('winget.exe',['--version'],{timeoutMs:10000}),items=await Promise.all(wingetPackages.map(async packageInfo=>{let availableVersion=null,installedVersion=null,available=false,installed=false;try{const show=await phase4.spawnProcess('winget.exe',['show','--id',packageInfo.id,'--exact','--source','winget','--accept-source-agreements','--disable-interactivity'],{timeoutMs:30000});available=show.code===0;availableVersion=show.stdout.match(/^Version:\s*(.+)$/im)?.[1]?.trim()||null}catch{}try{const list=await phase4.spawnProcess('winget.exe',['list','--id',packageInfo.id,'--exact','--source','winget','--accept-source-agreements','--disable-interactivity'],{timeoutMs:30000});installed=list.code===0&&new RegExp(packageInfo.id.replaceAll('.','\\.'),'i').test(list.stdout);installedVersion=list.stdout.split('\n').find(line=>line.includes(packageInfo.id))?.trim()||null}catch{}return{...packageInfo,available,installed,availableVersion,installedVersion,downloadSize:null,installedSize:null}}));return{supported:version.code===0,message:version.code===0?`WinGet ${version.stdout} · source metadata returned by winget show.`:'WinGet is not responding.',items}}catch(error){return{supported:false,message:String(error.message||error),items:[]}}})
ipcMain.handle('environment:package-action',async(_,action,id)=>{const item=wingetPackages.find(packageInfo=>packageInfo.id===id);if(!item)throw new Error('Package is not in the NOVA LAB curated WinGet catalogue.');if(!['install','upgrade','uninstall'].includes(action))throw new Error('Unsupported package operation.');const command=`winget ${action} --id ${item.id} --exact --source winget`;const answer=await dialog.showMessageBox({type:action==='uninstall'?'warning':'question',buttons:['Cancel',`Run ${action}`],defaultId:0,cancelId:0,title:'Approve software environment operation',message:`${action}: ${item.name}`,detail:`${command}\n\nDownload and installed sizes are not provided by the current catalogue query. WinGet resolves signed manifest metadata; NOVA LAB will not invent a size. The installer may request Windows approval.`});if(answer.response!==1)return{cancelled:true};const args=[action,'--id',item.id,'--exact','--source','winget','--accept-source-agreements','--accept-package-agreements','--disable-interactivity'];const result=await phase4.spawnProcess('winget.exe',args,{timeoutMs:1800000,encoding:'utf8'});return{ok:result.code===0,code:result.code,output:result.stdout+(result.stderr?`\n${result.stderr}`:''),item:item.name}})

const emptyGitStatus={available:false,isRepo:false,message:'',root:'',branch:null,upstream:null,ahead:0,behind:0,detached:false,unborn:false,gone:false,clean:true,changedCount:0,files:[],staged:[],unstaged:[],untracked:[],conflicted:[]}
function sameFilesystemPath(left,right){const a=path.resolve(left),b=path.resolve(right);return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b}
async function gitRepoInfo(projectId){
 const project=getProject(projectId)
 const root=await fs.realpath(project.root)
 const inside=await gitServices.runProcess('git',['rev-parse','--is-inside-work-tree'],{cwd:root,timeoutMs:10000,env:gitServices.gitEnv()})
 if(inside.code!==0)return{project,root,available:inside.code!==-1,isRepo:false,message:inside.code===-1?'Git is not installed or not on PATH.':'This project is not a Git repository. Run git init to create one.'}
 const top=await gitServices.runProcess('git',['rev-parse','--show-toplevel'],{cwd:root,timeoutMs:10000,env:gitServices.gitEnv()})
 if(top.code!==0||!sameFilesystemPath(gitServices.cleanOutput(top.stdout),root))return{project,root,available:true,isRepo:false,message:'This project folder is inside another Git repository. Open the repository top level as a project.'}
 return{project,root,available:true,isRepo:true,message:'Git repository detected at the project root.'}
}
async function readGitStatus(projectId){
 const info=await gitRepoInfo(projectId)
 if(!info.available||!info.isRepo)return{...emptyGitStatus,available:info.available,isRepo:false,message:info.message,root:info.root}
 const result=await gitServices.runProcess('git',['status','--porcelain=v1','-z','--branch','--untracked-files=all'],{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 if(result.code!==0)return{...emptyGitStatus,available:true,isRepo:true,message:gitServices.cleanOutput(result.stderr)||gitServices.cleanOutput(result.stdout)||'git status failed.',root:info.root}
 return{available:true,isRepo:true,message:'Working tree status read from Git.',root:info.root,...gitServices.parseStatus(result.stdout)}
}
async function confirmGitAction(title,message,detail,actionLabel){
 const answer=await dialog.showMessageBox({type:'warning',buttons:['Cancel',actionLabel],defaultId:0,cancelId:0,title,message,detail})
 return answer.response===1
}
function gitDisplayCommand(args){return args.map(value=>/\s/.test(value)?JSON.stringify(value):value).join(' ').slice(0,2400)}
function logWorkspaceAction(projectId,actionType,detail){run('INSERT INTO ai_execution_logs(id,project_id,action_type,detail,created_at) VALUES(?,?,?,?,?)',[randomUUID(),projectId,actionType,String(detail).slice(0,500),new Date().toISOString()])}
ipcMain.handle('git:status',(_,projectId)=>readGitStatus(projectId))
ipcMain.handle('git:diff',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid Git diff request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const relative=input.path?gitServices.normalizeRelativePath(input.path):null
 const args=['diff','--no-color','--no-ext-diff','--unified=3']
 if(input.staged)args.push('--cached')
 if(relative)args.push('--',relative)
 const result=await gitServices.runProcess('git',args,{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 const full=String(result.stdout||'')
 const diff=full.slice(0,gitServices.LIMITS.maxDiffBytes)
 return{path:relative,staged:Boolean(input.staged),diff,truncated:full.length>gitServices.LIMITS.maxDiffBytes,message:result.code===0?(diff?'':(relative?'No Git diff to show. Untracked or unchanged files may not have a diff.':'No unstaged differences to show.')):gitServices.cleanOutput(result.stderr)||'git diff failed.'}
})
ipcMain.handle('git:log',async(_,projectId,limit=30)=>{
 const info=await gitRepoInfo(projectId)
 if(!info.isRepo)return{commits:[],message:info.message}
 const count=Math.max(1,Math.min(gitServices.LIMITS.maxLogEntries,Number(limit)||30))
 const result=await gitServices.runProcess('git',['log',`-n`,String(count),'--date=iso-strict','--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e'],{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 if(result.code!==0)return{commits:[],message:gitServices.cleanOutput(result.stderr)||'No commits to read yet.'}
 const commits=gitServices.parseLog(result.stdout)
 return{commits,message:commits.length?'Recent commits read from Git.':'No commits to read yet.'}
})
ipcMain.handle('git:branches',async(_,projectId)=>{
 const info=await gitRepoInfo(projectId)
 if(!info.isRepo)return{branches:[],message:info.message}
 const result=await gitServices.runProcess('git',['for-each-ref','--format=%(refname:short)%09%(objectname:short)%09%(upstream:short)%09%(HEAD)%09%(committerdate:iso-strict)','refs/heads'],{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 if(result.code!==0)return{branches:[],message:gitServices.cleanOutput(result.stderr)||'Local branches could not be read.'}
 return{branches:gitServices.parseBranches(result.stdout),message:'Local branches read from Git.'}
})
ipcMain.handle('git:remotes',async(_,projectId)=>{
 const info=await gitRepoInfo(projectId)
 if(!info.isRepo)return{remotes:[],message:info.message}
 const result=await gitServices.runProcess('git',['remote','-v'],{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 if(result.code!==0)return{remotes:[],message:gitServices.cleanOutput(result.stderr)||'Git remotes could not be read.'}
 return{remotes:gitServices.parseRemotes(result.stdout),message:'Git remotes read from Git.'}
})
async function changeGitIndex(input,stage){
 if(!input||typeof input!=='object')throw new Error('Invalid Git index request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const paths=gitServices.normalizePathList(input.paths)
 let args=stage?['add','--',...paths]:['restore','--staged','--',...paths]
 if(!stage){
  const head=await gitServices.runProcess('git',['rev-parse','--verify','HEAD'],{cwd:info.root,timeoutMs:10000,env:gitServices.gitEnv()})
  if(head.code!==0)args=['rm','--cached','-r','--ignore-unmatch','--',...paths]
 }
 const actionLabel=stage?'Stage selected':'Unstage selected'
 const approved=await confirmGitAction(stage?'Approve staging files':'Approve unstaging files',`${stage?'Stage':'Unstage'} ${paths.length} file${paths.length===1?'':'s'}?`,`${gitDisplayCommand(['git',...args])}\n\nWorking directory: ${info.root}`,actionLabel)
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'Git index update failed.')
 logWorkspaceAction(input.projectId,stage?'git_stage':'git_unstage',paths.slice(0,3).join(', '))
 return{ok:true,output,status:await readGitStatus(input.projectId)}
}
ipcMain.handle('git:stage',(_,input)=>changeGitIndex(input,true))
ipcMain.handle('git:unstage',(_,input)=>changeGitIndex(input,false))
ipcMain.handle('git:commit',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid Git commit request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const status=await readGitStatus(input.projectId)
 if(!status.staged.length)throw new Error('Stage at least one file before committing.')
 const message=gitServices.validateCommitMessage(input.message)
 const args=['commit','-m',message]
 const approved=await confirmGitAction('Approve Git commit',`Commit ${status.staged.length} staged file${status.staged.length===1?'':'s'} on ${status.branch||'HEAD'}?`,`${gitDisplayCommand(['git',...args])}\n\nWorking directory: ${info.root}`, 'Create commit')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:info.root,timeoutMs:120000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git commit failed. Git hooks may have blocked the commit.')
 logWorkspaceAction(input.projectId,'git_commit',`${status.branch||'HEAD'}: ${message.split('\n')[0].slice(0,120)}`)
 return{ok:true,output,status:await readGitStatus(input.projectId)}
})
ipcMain.handle('git:init',async(_,projectId)=>{
 const info=await gitRepoInfo(projectId)
 if(info.isRepo)return{ok:true,output:'This project is already a Git repository.',status:await readGitStatus(projectId)}
 if(!info.available)throw new Error(info.message)
 const approved=await confirmGitAction('Approve git init',`Initialize a Git repository in ${info.root}?`,`${gitDisplayCommand(['git','init'])}\n\nWorking directory: ${info.root}`, 'Initialize repository')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',['init'],{cwd:info.root,timeoutMs:30000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git init failed.')
 logWorkspaceAction(projectId,'git_init','Initialized Git repository')
 return{ok:true,output,status:await readGitStatus(projectId)}
})
ipcMain.handle('git:branch-create',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid branch request.')
 const name=gitServices.validateBranchName(input.name)
 const status=await readGitStatus(input.projectId)
 if(!status.isRepo)throw new Error(status.message)
 if(status.branch===name)throw new Error('That branch is already active.')
 const args=['checkout','-b',name]
 const approved=await confirmGitAction('Approve new branch',`Create and switch to branch ${name}?`,`${gitDisplayCommand(['git',...args])}\n\nWorking directory: ${status.root}`, 'Create branch')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:status.root,timeoutMs:60000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git checkout -b failed. The branch may already exist or the working tree may conflict.')
 logWorkspaceAction(input.projectId,'git_branch_create',name)
 return{ok:true,output,status:await readGitStatus(input.projectId)}
})
ipcMain.handle('git:branch-switch',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid branch request.')
 const name=gitServices.validateBranchName(input.name)
 const status=await readGitStatus(input.projectId)
 if(!status.isRepo)throw new Error(status.message)
 if(status.branch===name)return{ok:true,output:`Already on ${name}.`,status}
 const exists=await gitServices.runProcess('git',['show-ref','--verify','--quiet',`refs/heads/${name}`],{cwd:status.root,timeoutMs:10000,env:gitServices.gitEnv()})
 if(exists.code!==0)throw new Error(`Local branch ${name} was not found.`)
 const args=['checkout',name]
 const approved=await confirmGitAction('Approve branch switch',`Switch from ${status.branch||'HEAD'} to ${name}?`,`${gitDisplayCommand(['git',...args])}\n\nUncommitted changes may carry over or block the switch. Working directory: ${status.root}`, 'Switch branch')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:status.root,timeoutMs:60000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git checkout failed. Commit or stash uncommitted changes first.')
 logWorkspaceAction(input.projectId,'git_branch_switch',name)
 return{ok:true,output,status:await readGitStatus(input.projectId)}
})
function chooseGitRemote(input,remotes){
 const requested=String(input?.remote||'').trim()
 const remote=requested||(remotes.some(item=>item.name==='origin')?'origin':remotes[0]?.name||'')
 if(!remote||!remotes.some(item=>item.name===remote))throw new Error('Add a Git remote or choose an existing remote first.')
 return remote
}
ipcMain.handle('git:pull',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid Git pull request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const status=await readGitStatus(input.projectId)
 if(status.detached||!status.branch)throw new Error('Check out a branch before pulling.')
 const remoteList=await gitServices.runProcess('git',['remote'],{cwd:info.root,timeoutMs:10000,env:gitServices.gitEnv()})
 const remotes=String(remoteList.stdout||'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean)
 const remote=input.remote?chooseGitRemote(input,remotes.map(name=>({name}))):''
 const args=status.upstream&&(!remote||status.upstream.split('/')[0]===remote)?['pull','--ff-only']:['pull','--ff-only',chooseGitRemote(input,remotes.map(name=>({name}))),status.branch]
 const approved=await confirmGitAction('Approve Git pull',`Fast-forward ${status.branch} from ${status.upstream||remote||'remote'}?`,`${gitDisplayCommand(['git',...args])}\n\nOnly fast-forward pulls are allowed; NOVA LAB will not create a merge commit. Working directory: ${info.root}`, 'Pull changes')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:info.root,timeoutMs:180000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git pull failed. Resolve local changes or divergence first.')
 logWorkspaceAction(input.projectId,'git_pull',`${status.branch} · ${output.slice(0,160)||'updated'}`)
 return{ok:true,output,status:await readGitStatus(input.projectId)}
})
ipcMain.handle('git:push',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid Git push request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const status=await readGitStatus(input.projectId)
 if(status.detached||!status.branch)throw new Error('Check out a branch before pushing.')
 const remoteList=await gitServices.runProcess('git',['remote'],{cwd:info.root,timeoutMs:10000,env:gitServices.gitEnv()})
 const remotes=String(remoteList.stdout||'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean).map(name=>({name}))
 const remote=chooseGitRemote(input,remotes)
 const args=['push','-u',remote,status.branch]
 const approved=await confirmGitAction('Approve Git push',`Push ${status.branch} to ${remote}?`,`${gitDisplayCommand(['git',...args])}\n\nThis contacts the configured remote and sets the upstream branch. Working directory: ${info.root}`, 'Push commits')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('git',args,{cwd:info.root,timeoutMs:180000,env:gitServices.gitEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'git push failed. Check remote permissions, credentials, and divergence.')
 logWorkspaceAction(input.projectId,'git_push',`${remote}/${status.branch} · ${output.slice(0,160)||'pushed'}`)
 return{ok:true,output,status:await readGitStatus(input.projectId)}
})

async function readGithubAuth(){
 if(githubAuthCache.value&&Date.now()-githubAuthCache.at<60000)return githubAuthCache.value
 const result=await gitServices.runProcess('gh',['auth','status'],{timeoutMs:6000,env:gitServices.ghEnv()})
 const parsed=gitServices.parseGitHubAuth(`${result.stdout||''}\n${result.stderr||''}`)
 const missing=result.code===-1&&/ENOENT|not recognized|not found/i.test(result.stderr||'')
 const value={available:!missing,...parsed,message:missing?'GitHub CLI (gh) is not installed or not on PATH.':(result.code===-2?'GitHub CLI authentication check timed out.':parsed.message)}
 githubAuthCache={at:Date.now(),value}
 return value
}
async function readGithubRepo(projectId){
 const info=await gitRepoInfo(projectId)
 if(!info.isRepo)return{repo:null,message:info.message}
 const result=await gitServices.runProcess('gh',['repo','view','--json','nameWithOwner,description,url,defaultBranchRef,isPrivate,viewerPermission,stargazerCount'],{cwd:info.root,timeoutMs:20000,env:gitServices.ghEnv()})
 if(result.code!==0)return{repo:null,message:gitServices.cleanOutput(result.stderr)||gitServices.cleanOutput(result.stdout)||'No GitHub repository is linked to this project.'}
 return{repo:gitServices.parseGitHubRepo(result.stdout),message:'GitHub repository read through the GitHub CLI.'}
}
ipcMain.handle('github:status',async(_,projectId)=>{
 const auth=await readGithubAuth()
 let repo=null,repoMessage=''
 if(auth.authenticated){
  const linked=await readGithubRepo(projectId)
  repo=linked.repo
  repoMessage=linked.message
 }
 return{...auth,repo,repoMessage}
})
async function readGithubList(projectId,args,kind){
 const auth=await readGithubAuth()
 if(!auth.available)return{items:[],message:'GitHub CLI (gh) is not installed or not on PATH.'}
 if(!auth.authenticated)return{items:[],message:'Authenticate the GitHub CLI with gh auth login first.'}
 const info=await gitRepoInfo(projectId)
 if(!info.isRepo)return{items:[],message:info.message}
 const result=await gitServices.runProcess('gh',args,{cwd:info.root,timeoutMs:25000,env:gitServices.ghEnv()})
 if(result.code!==0)return{items:[],message:gitServices.cleanOutput(result.stderr)||gitServices.cleanOutput(result.stdout)||'GitHub CLI request failed.'}
 let items
 if(kind==='pulls')items=gitServices.parseGitHubPulls(result.stdout)
 else if(kind==='issues')items=gitServices.parseGitHubIssues(result.stdout)
 else{
  const linked=await readGithubRepo(projectId)
  items=gitServices.parseGitHubReleases(result.stdout,linked.repo?.url||'')
 }
 const label=kind==='pulls'?'pull requests':kind
 const empty=kind==='pulls'?'No open pull requests returned for this repository.':kind==='issues'?'No open issues returned for this repository.':'No releases returned for this repository.'
 return{items,message:items.length?`Read ${items.length} ${label} from GitHub.`:empty}
}
ipcMain.handle('github:pulls',(_,projectId)=>readGithubList(projectId,['pr','list','--limit','20','--json','number,title,state,isDraft,url,headRefName,baseRefName,author,updatedAt,reviewDecision'],'pulls'))
ipcMain.handle('github:issues',(_,projectId)=>readGithubList(projectId,['issue','list','--limit','20','--json','number,title,state,url,author,updatedAt,labels'],'issues'))
ipcMain.handle('github:releases',(_,projectId)=>readGithubList(projectId,['release','list','--limit','10','--json','tagName,name,isDraft,isPrerelease,isLatest,publishedAt'],'releases'))
ipcMain.handle('github:create-pull',async(_,input)=>{
 if(!input||typeof input!=='object')throw new Error('Invalid pull request.')
 const info=await gitRepoInfo(input.projectId)
 if(!info.isRepo)throw new Error(info.message)
 const auth=await readGithubAuth()
 if(!auth.authenticated)throw new Error('Authenticate the GitHub CLI with gh auth login first.')
 const title=String(input.title||'').replace(/[\r\n]+/g,' ').trim().slice(0,256)
 if(!title)throw new Error('Enter a pull request title.')
 const body=String(input.body||'').replaceAll('\0','').slice(0,gitServices.LIMITS.maxPullBody)
 const base=input.base?gitServices.validateBranchName(input.base):''
 const head=input.head?gitServices.validateBranchName(input.head):''
 const draft=Boolean(input.draft)
 const args=['pr','create','--title',title,'--body',body]
 if(base)args.push('--base',base)
 if(head)args.push('--head',head)
 if(draft)args.push('--draft')
 const approved=await confirmGitAction('Create GitHub pull request',`Create pull request “${title}”?`,`${gitDisplayCommand(['gh',...args])}\n\nWorking directory: ${info.root}\nThe GitHub CLI will use its own authenticated session.`, 'Create pull request')
 if(!approved)return{cancelled:true}
 const result=await gitServices.runProcess('gh',args,{cwd:info.root,timeoutMs:120000,env:gitServices.ghEnv()})
 const output=gitServices.cleanOutput(`${result.stdout||''}\n${result.stderr||''}`)
 if(result.code!==0)throw new Error(output||'gh pr create failed. Check the branch is pushed and has an upstream.')
 const url=(output.match(/https:\/\/\S+\/pull\/\d+/)||[])[0]||null
 logWorkspaceAction(input.projectId,'github_pull_request_create',`${title}${url?` · ${url}`:''}`)
 return{ok:true,url,output}
})

async function readAndroidDashboard(){
 if(androidDashboardCache.value&&Date.now()-androidDashboardCache.at<30000)return androidDashboardCache.value
 let value
 try{
  const result=await gitServices.runProcess(findAdb(),['devices','-l'],{timeoutMs:5000})
  if(result.code!==0)value={available:false,deviceCount:0,authorizedCount:0,message:gitServices.cleanOutput(result.stderr)||gitServices.cleanOutput(result.stdout)||'ADB device list unavailable.'}
  else{
   const devices=phase4.parseAdbDevices(result.stdout)
   value={available:true,deviceCount:devices.length,authorizedCount:devices.filter(device=>device.state==='device').length,message:devices.length?`${devices.length} ADB device(s) reported.`:'No ADB devices are currently connected.'}
  }
 }catch(error){value={available:false,deviceCount:0,authorizedCount:0,message:String(error.message||error)}}
 androidDashboardCache={at:Date.now(),value}
 return value
}
function dashboardActivity(){
 const entries=[]
 for(const row of rows('SELECT id,name,created_at,updated_at,last_opened_at FROM projects ORDER BY COALESCE(last_opened_at,updated_at,created_at) DESC LIMIT 6'))entries.push(dashboardServices.activityEntry({id:`project:${row.id}`,kind:'project',title:row.last_opened_at?'Project opened':'Project updated',detail:row.name,at:row.last_opened_at||row.updated_at||row.created_at,projectId:row.id}))
 for(const row of rows('SELECT r.id,r.status,r.request,r.created_at,p.name AS project_name FROM ai_team_runs r JOIN projects p ON p.id=r.project_id ORDER BY r.created_at DESC LIMIT 5'))entries.push(dashboardServices.activityEntry({id:`team:${row.id}`,kind:'team',title:`Team run ${row.status||'updated'}`,detail:`${row.project_name} · ${row.request||''}`,at:row.created_at,projectId:row.id}))
 for(const row of rows('SELECT t.id,t.status,t.description,t.created_at,t.project_id,p.name AS project_name FROM ai_tasks t JOIN projects p ON p.id=t.project_id ORDER BY t.created_at DESC LIMIT 5'))entries.push(dashboardServices.activityEntry({id:`task:${row.id}`,kind:'task',title:`AI task ${row.status||'updated'}`,detail:`${row.project_name} · ${row.description||''}`,at:row.created_at,projectId:row.project_id}))
 for(const row of rows('SELECT b.id,b.variant,b.status,b.created_at,b.project_id,p.name AS project_name FROM android_build_history b JOIN projects p ON p.id=b.project_id ORDER BY b.created_at DESC LIMIT 4'))entries.push(dashboardServices.activityEntry({id:`build:${row.id}`,kind:'build',title:`Android ${row.variant||''} build ${row.status||'finished'}`.trim(),detail:row.project_name,at:row.created_at,projectId:row.project_id}))
 for(const row of rows('SELECT id,command,distro,exit_code,created_at FROM linux_command_history ORDER BY created_at DESC LIMIT 4'))entries.push(dashboardServices.activityEntry({id:`linux:${row.id}`,kind:'command',title:`Linux command · exit ${row.exit_code??'unknown'}`,detail:`${row.distro||'Linux'} · ${row.command||''}`,at:row.created_at}))
 for(const row of rows('SELECT l.id,l.action_type,l.detail,l.created_at,l.project_id,p.name AS project_name FROM ai_execution_logs l LEFT JOIN projects p ON p.id=l.project_id ORDER BY l.created_at DESC LIMIT 6')){
  const type=String(row.action_type||'workspace_action')
  const kind=type.startsWith('git_')?'git':type.startsWith('github_')?'pull':type.includes('asset')?'asset':'workspace'
  const label=type.replaceAll('_',' ')
  entries.push(dashboardServices.activityEntry({id:`log:${row.id}`,kind,title:`${label.charAt(0).toUpperCase()}${label.slice(1)}`,detail:`${row.project_name||'Workspace'}${row.detail?` · ${row.detail}`:''}`,at:row.created_at,projectId:row.project_id}))
 }
 for(const row of rows('SELECT id,command,exit_code,created_at FROM terminal_logs ORDER BY created_at DESC LIMIT 3'))entries.push(dashboardServices.activityEntry({id:`terminal:${row.id}`,kind:'command',title:`Terminal command · exit ${row.exit_code??'unknown'}`,detail:row.command||'',at:row.created_at}))
 return dashboardServices.buildActivityFeed(entries,8)
}
ipcMain.handle('dashboard:metrics',async()=>{
 const projectRows=rows('SELECT archived FROM projects')
 const [tools,ollamaState,auth,android]=await Promise.all([detectEnvironmentTools(),readOllamaState(),readGithubAuth(),readAndroidDashboard()])
 const toolSummary=dashboardServices.summarizeTools(tools)
 const gitTool=tools.find(tool=>tool.name==='git')
 const ollama=dashboardServices.summarizeOllama(ollamaState,{installed:tools.some(tool=>tool.name==='ollama'&&tool.installed)})
 return{
  refreshedAt:new Date().toISOString(),
  projects:dashboardServices.summarizeProjects(projectRows),
  agents:dashboardServices.summarizeAgents(listAiAgents()),
  tools:{...toolSummary,items:tools,scannedAt:new Date(environmentToolsCache.at||Date.now()).toISOString()},
  ollama,
  git:{available:Boolean(gitTool?.installed),version:gitTool?.installed?String(gitTool.version||''):null,message:gitTool?.installed?'Git is available on PATH.':'Git was not detected on PATH.'},
  github:auth,
  android,
  terminal:{activeSessions:ptyService?.size||0,recentCommands:Number(rows('SELECT COUNT(*) AS count FROM terminal_logs')[0]?.count||0)},
  activity:dashboardActivity(),
 }
})

function stopPtySessions({ownerId=null,status='stopped'}={}){
 const now=new Date().toISOString()
 for(const meta of [...ptySessionMeta.values()]){
  if(ownerId!==null&&meta.ownerId!==ownerId)continue
  if(meta.flushTimer){clearTimeout(meta.flushTimer);meta.flushTimer=null}
  const output=ptyService?.outputFor(meta.id)
  try{
   if(output!==undefined)persistPtyOutput(meta,output)
   run('UPDATE terminal_sessions SET status=?,last_used_at=? WHERE id=?',[status,now,meta.id])
  }catch{}
  meta.closeStatus=status
  meta.closing=true
  if(ptyService?.get(meta.id)){try{ptyService.close(meta.id,{status})}catch{}}
  ptySessionMeta.delete(meta.id)
 }
}
function stopAgentCliProcesses(){try{agentCliBridge.disposeAll()}catch{}}
function shutdownRuntime(status='interrupted'){
 appIsQuitting=true
 stopPtySessions({status})
 try{ptyService?.disposeAll({status})}catch{}
 approvalManager.dismissAll('App is shutting down.')
 try{oauthService.cancelAll()}catch{}
 try{getCliAuth().cancelAll()}catch{}
 for(const controller of cliInstallControllers.values()){try{controller.abort()}catch{}}
 stopAgentCliProcesses()
 try{saveDb()}catch{}
}
function createWindow() {
  const window = new BrowserWindow({ width: 1440,height:960,minWidth:920,minHeight:680,backgroundColor:'#0b0b10',title:'NOVA LAB',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true} })
  window.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('https://'))shell.openExternal(url);return{action:'deny'}})
  const ownerId=window.webContents.id
  const cleanup=async(status)=>{stopPtySessions({ownerId,status});try{await agentCliBridge.shutdown()}catch{}}
  window.webContents.once('render-process-gone',()=>{void cleanup('failed')})
  window.once('closed',()=>{void cleanup('interrupted')})
  if(process.env.NOVA_DEV_SERVER_URL)window.loadURL(process.env.NOVA_DEV_SERVER_URL);else window.loadFile(path.join(__dirname,'../dist/index.html'))
}
app.whenReady().then(async()=>{
 await initializeDatabase()
 syncAgentSettings()
 try{run("UPDATE agent_approvals SET status='cancelled',decision='cancelled',resolved_at=? WHERE status='pending'",[new Date().toISOString()])}catch{}
 createWindow()
 app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()})
 void providerAuthService.refreshExpiredOnStartup().catch(()=>{})
}).catch(error=>{console.error('NOVA LAB startup failed',error);app.quit()})
let quitShutdownStarted=false
app.on('before-quit',(event)=>{
 if(quitShutdownStarted){shutdownRuntime('interrupted');return}
 quitShutdownStarted=true
 event.preventDefault()
 appIsQuitting=true
 stopPtySessions({status:'interrupted'})
 try{ptyService?.disposeAll({status:'interrupted'})}catch{}
 Promise.resolve(agentCliBridge.shutdown()).catch(()=>{}).finally(()=>{try{saveDb()}catch{};app.quit()})
})
app.on('window-all-closed',()=>{if(process.platform!=='darwin'){app.quit()}else{stopPtySessions({status:'interrupted'});try{ptyService?.disposeAll({status:'interrupted'})}catch{};void agentCliBridge.shutdown().catch(()=>{});saveDb()}})
