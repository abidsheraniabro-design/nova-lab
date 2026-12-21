import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import initSqlJs, { type Database } from 'sql.js'
import { fileURLToPath } from 'node:url'
import { initializeSchema } from '../electron/database.cjs'

let SQL: Awaited<ReturnType<typeof initSqlJs>>
beforeAll(async()=>{SQL=await initSqlJs({locateFile:file=>fileURLToPath(new URL(`../node_modules/sql.js/dist/${file}`,import.meta.url))})})
function value(db:Database,sql:string,params:unknown[]=[]){const statement=db.prepare(sql,params);const result=statement.step()?statement.getAsObject():null;statement.free();return result}
describe('local SQLite persistence',()=>{
 let db:Database
 it('upgrades a Phase 2 database in place and keeps existing records',()=>{
  const previous=new SQL.Database()
  previous.run('CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_opened_at TEXT)')
  previous.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  previous.run('CREATE TABLE project_settings (project_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(project_id,key))')
  previous.run('CREATE TABLE terminal_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL)')
  previous.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['kept','Phase 2','/kept','2026-01-01','2026-01-01'])
  previous.run('INSERT INTO settings(key,value) VALUES(?,?)',['theme','"light"'])
  initializeSchema(previous)
  expect(value(previous,'SELECT name FROM projects WHERE id=?',['kept'])?.name).toBe('Phase 2')
  expect(value(previous,'SELECT value FROM settings WHERE key=?',['theme'])?.value).toBe('"light"')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='ai_tasks'")?.name).toBe('ai_tasks')
  expect(value(previous,'SELECT COUNT(*) AS count FROM schema_migrations')?.count).toBe(7)
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='ai_team_item_files'")?.name).toBe('ai_team_item_files')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='visual_builder_components'")?.name).toBe('visual_builder_components')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='terminal_sessions'")?.name).toBe('terminal_sessions')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='ai_team_runs'")?.name).toBe('ai_team_runs')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='ai_team_items'")?.name).toBe('ai_team_items')
  previous.run('INSERT INTO ai_agent_profiles(id,name,role) VALUES(?,?,?)',['migration-agent','Migration Agent','Testing'])
  expect(value(previous,'SELECT capacity FROM ai_agent_profiles WHERE id=?',['migration-agent'])?.capacity).toBe(1)
  previous.close()
 })
 it('creates the schema and persists workspace settings after export and reopen',()=>{
  db=new SQL.Database();initializeSchema(db)
  db.run('INSERT INTO settings(key,value) VALUES(?,?)',['theme',JSON.stringify('light')])
  const bytes=db.export();db.close();db=new SQL.Database(bytes);initializeSchema(db)
  expect(value(db,'SELECT value FROM settings WHERE key=?',['theme'])?.value).toBe('"light"')
 })
 it('stores projects, archive state, and project configuration',()=>{
  const now=new Date().toISOString();db.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['p1','Demo','/demo',now,now])
  db.run('INSERT INTO project_settings(project_id,key,value) VALUES(?,?,?)',['p1','language','"typescript"'])
  db.run('UPDATE projects SET archived=1 WHERE id=?',['p1'])
  expect(value(db,'SELECT archived FROM projects WHERE id=?',['p1'])?.archived).toBe(1)
  expect(value(db,'SELECT value FROM project_settings WHERE project_id=? AND key=?',['p1','language'])?.value).toBe('"typescript"')
 })
 it('cascades project configuration deletion',()=>{db.run('DELETE FROM projects WHERE id=?',['p1']);expect(value(db,'SELECT value FROM project_settings WHERE project_id=?',['p1'])).toBeNull()})
 it('persists terminal sessions and associates command logs with them',()=>{const now=new Date().toISOString();db.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['terminal-project','Terminal','/terminal',now,now]);db.run('INSERT INTO terminal_sessions(id,project_id,profile,cwd,status,created_at,last_used_at) VALUES(?,?,?,?,?,?,?)',['s1','terminal-project','bash','/terminal','running',now,now]);db.run('INSERT INTO terminal_logs(id,project_id,session_id,command,exit_code,output,created_at) VALUES(?,?,?,?,?,?,?)',['l1','terminal-project','s1','pwd',0,'/terminal',now]);expect(value(db,'SELECT profile,status FROM terminal_sessions WHERE id=?',['s1'])).toEqual({profile:'bash',status:'running'});expect(value(db,'SELECT command,output FROM terminal_logs WHERE session_id=?',['s1'])).toEqual({command:'pwd',output:'/terminal'})})
 it('persists nested builder nodes and screen backgrounds across database reopen',()=>{const now=new Date().toISOString();db.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['builder-project','Builder','/builder',now,now]);db.run('INSERT INTO visual_builder_screens(id,project_id,name,background,created_at) VALUES(?,?,?,?,?)',['home','builder-project','Home','#112233',now]);db.run('INSERT INTO visual_builder_components(id,screen_id,component_type,position,props_json) VALUES(?,?,?,?,?)',['group','home','container',0,'{}']);db.run('INSERT INTO visual_builder_components(id,screen_id,parent_id,component_type,position,props_json) VALUES(?,?,?,?,?,?)',['child','home','group','text',0,'{"text":"Inside"}']);const bytes=db.export();db.close();db=new SQL.Database(bytes);initializeSchema(db);expect(value(db,'SELECT background FROM visual_builder_screens WHERE id=?',['home'])).toEqual({background:'#112233'});expect(value(db,'SELECT parent_id,component_type FROM visual_builder_components WHERE id=?',['child'])).toEqual({parent_id:'group',component_type:'text'})})
 it('persists manager team runs and results and cascades them with the project',()=>{const now=new Date().toISOString();db.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['team-project','Team','/team',now,now]);db.run('INSERT INTO ai_team_runs(id,project_id,leader_agent_id,request,auto_approve,status,created_at) VALUES(?,?,?,?,?,?,?)',['run1','team-project','chatgpt','Ship a page',0,'running',now]);db.run('INSERT INTO ai_team_items(id,run_id,position,worker_agent_id,title,description,status) VALUES(?,?,?,?,?,?,?)',['item1','run1',0,'manager-01','Build UI','Create the screen','completed']);expect(value(db,'SELECT auto_approve,status FROM ai_team_runs WHERE id=?',['run1'])).toEqual({auto_approve:0,status:'running'});expect(value(db,'SELECT approval_state,auto_approved,worker_agent_id FROM ai_team_items WHERE id=?',['item1'])).toEqual({approval_state:'pending',auto_approved:0,worker_agent_id:'manager-01'});db.run('UPDATE ai_team_items SET approval_state=?,decided_at=? WHERE id=?',['approved',now,'item1']);expect(value(db,'SELECT approval_state,decided_at FROM ai_team_items WHERE id=?',['item1'])).toEqual({approval_state:'approved',decided_at:now});db.run('DELETE FROM projects WHERE id=?',['team-project']);expect(value(db,'SELECT COUNT(*) AS count FROM ai_team_runs')?.count).toBe(0);expect(value(db,'SELECT COUNT(*) AS count FROM ai_team_items')?.count).toBe(0)})
 it('persists isolated workspace metadata, captured item files, and cascades them with the project',()=>{
  const now=new Date().toISOString()
  db.run('INSERT INTO projects(id,name,root,created_at,updated_at) VALUES(?,?,?,?,?)',['ws-project','Workspace','/workspace',now,now])
  db.run('INSERT INTO ai_team_runs(id,project_id,leader_agent_id,request,status,workspace_mode,workspace_root,workspace_status,created_at) VALUES(?,?,?,?,?,?,?,?,?)',['ws-run','ws-project','chatgpt','Edit the page','completed','worktree','/tmp/team-workspaces/ws-run','removed',now])
  db.run('INSERT INTO ai_team_items(id,run_id,position,worker_agent_id,title,description,status,approval_state,changed_file_count,changed_files_note) VALUES(?,?,?,?,?,?,?,?,?,?)',['ws-item','ws-run',0,'manager-03','Update page','Change the heading','completed','approved',1,'Captured'])
  db.run('INSERT INTO ai_team_item_files(id,item_id,path,status,size,truncated,content,diff_text) VALUES(?,?,?,?,?,?,?,?)',['ws-file','ws-item','src/page.tsx','modified',12,0,'export default','-old\n+export default'])
  expect(value(db,'SELECT workspace_mode,workspace_root,workspace_status FROM ai_team_runs WHERE id=?',['ws-run'])).toEqual({workspace_mode:'worktree',workspace_root:'/tmp/team-workspaces/ws-run',workspace_status:'removed'})
  expect(value(db,'SELECT changed_file_count,changed_files_note,applied_at FROM ai_team_items WHERE id=?',['ws-item'])).toEqual({changed_file_count:1,changed_files_note:'Captured',applied_at:null})
  expect(value(db,'SELECT path,status,size,content,diff_text FROM ai_team_item_files WHERE id=?',['ws-file'])).toEqual({path:'src/page.tsx',status:'modified',size:12,content:'export default',diff_text:'-old\n+export default'})
  db.run('UPDATE ai_team_items SET applied_at=? WHERE id=?',[now,'ws-item'])
  expect(value(db,'SELECT applied_at FROM ai_team_items WHERE id=?',['ws-item'])?.applied_at).toBe(now)
  db.run('DELETE FROM projects WHERE id=?',['ws-project'])
  expect(value(db,'SELECT COUNT(*) AS count FROM ai_team_item_files')?.count).toBe(0)
  expect(value(db,'SELECT COUNT(*) AS count FROM ai_team_runs')?.count).toBe(0)
 })
 afterAll(()=>db?.close())
})
