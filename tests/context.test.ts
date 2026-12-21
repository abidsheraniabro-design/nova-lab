import {describe,expect,it} from 'vitest'
import {safeRelative,selectContext} from '../electron/project-context.cjs'

describe('project context privacy limits',()=>{
 it('excludes paths, secret files, suspected key values, and oversized files',()=>{
  expect(safeRelative('../secret.ts')).toBe(false)
  const result=selectContext([{path:'src/app.ts',content:'safe code'},{path:'.env',content:'TOKEN=123456789012'},{path:'src/key.ts',content:'api_key="abcd123456789"'},{path:'large.ts',content:'x'.repeat(500)}],{maxChars:1000,maxFileBytes:100})
  expect(result.included.map((item:{path:string})=>item.path)).toEqual(['src/app.ts'])
  expect(result.excluded).toHaveLength(3)
 })
 it('enforces the provider context character budget',()=>{
  const result=selectContext([{path:'a.ts',content:'a'.repeat(6)},{path:'b.ts',content:'b'.repeat(6)}],{maxChars:8})
  expect(result.included).toHaveLength(1);expect(result.chars).toBe(6);expect(result.excluded[0].reason).toBe('context limit reached')
 })
})
