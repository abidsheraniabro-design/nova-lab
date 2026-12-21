import {describe,expect,it,vi} from 'vitest'
import {TaskQueue} from '../electron/task-queue.cjs'

describe('AI task queue',()=>{
 it('runs one task at a time and emits queued/running states',async()=>{
  const states:string[]=[],queue=new TaskQueue({concurrency:1,onState:(_id:string,status:string)=>states.push(status)})
  const first=queue.submit('one',async()=>{await new Promise(resolve=>setTimeout(resolve,10));return 1})
  const second=queue.submit('two',async()=>2)
  await expect(first).resolves.toBe(1);await expect(second).resolves.toBe(2)
  expect(states).toEqual(['queued','running','queued','running'])
 })
 it('cancels a queued task before it starts',async()=>{
  const queue=new TaskQueue({concurrency:1});let release:()=>void=()=>{}
  const blocker=queue.submit('active',()=>new Promise<number>(resolve=>{release=()=>resolve(1)}))
  const cancelled=queue.submit('cancel',vi.fn(async()=>2));expect(queue.cancel('cancel')).toBe(true)
  await expect(cancelled).resolves.toMatchObject({cancelled:true});release();await blocker
 })
})
