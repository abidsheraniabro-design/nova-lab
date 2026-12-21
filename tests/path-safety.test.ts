import { describe, expect, it } from 'vitest'
import { isInside, safeProjectName } from '../electron/path-safety.cjs'
import path from 'node:path'

describe('project path safety',()=>{
 it('accepts project-relative children and rejects traversal and absolute paths',()=>{
  const root=path.resolve('workspace/project')
  expect(isInside(root,path.join(root,'src','index.ts'))).toBe(true)
  expect(isInside(root,path.resolve(root,'..','secret.txt'))).toBe(false)
  expect(isInside(root,path.resolve('/outside/file'))).toBe(false)
 })
 it('validates names for project folder operations',()=>{
  expect(safeProjectName('Demo App')).toBe('Demo App')
  expect(()=>safeProjectName('../outside')).toThrow()
  expect(()=>safeProjectName('')).toThrow()
  expect(()=>safeProjectName('a'.repeat(81))).toThrow()
 })
})
