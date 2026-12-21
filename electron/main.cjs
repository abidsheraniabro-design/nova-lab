const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const initSqlJs = require('sql.js')
const { initializeSchema } = require('./database.cjs')
const { isInside, safeProjectName } = require('./path-safety.cjs')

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
  saveDb()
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

function createWindow() {
  const window = new BrowserWindow({ width: 1440,height:960,minWidth:920,minHeight:680,backgroundColor:'#0b0b10',title:'NOVA LAB',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true} })
  window.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('https://'))shell.openExternal(url);return{action:'deny'}})
  if(process.env.NOVA_DEV_SERVER_URL)window.loadURL(process.env.NOVA_DEV_SERVER_URL);else window.loadFile(path.join(__dirname,'../dist/index.html'))
}
app.whenReady().then(async()=>{await initializeDatabase();createWindow();app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()})}).catch(error=>{console.error('NOVA LAB startup failed',error);app.quit()})
app.on('window-all-closed',()=>{saveDb();if(process.platform!=='darwin')app.quit()})
