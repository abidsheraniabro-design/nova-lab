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
  expect(value(previous,'SELECT COUNT(*) AS count FROM schema_migrations')?.count).toBe(5)
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='visual_builder_components'")?.name).toBe('visual_builder_components')
  expect(value(previous,"SELECT name FROM sqlite_master WHERE type='table' AND name='terminal_sessions'")?.name).toBe('terminal_sessions')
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
 afterAll(()=>db?.close())
})
