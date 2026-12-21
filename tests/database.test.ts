import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import initSqlJs, { type Database } from 'sql.js'
import { initializeSchema } from '../electron/database.cjs'

let SQL: Awaited<ReturnType<typeof initSqlJs>>
beforeAll(async()=>{SQL=await initSqlJs({locateFile:file=>new URL(`../node_modules/sql.js/dist/${file}`,import.meta.url).pathname})})
function value(db:Database,sql:string,params:unknown[]=[]){const statement=db.prepare(sql,params);const result=statement.step()?statement.getAsObject():null;statement.free();return result}
describe('local SQLite persistence',()=>{
 let db:Database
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
 afterAll(()=>db?.close())
})
