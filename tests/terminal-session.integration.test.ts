import {afterEach,describe,expect,it} from 'vitest'
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {parseTerminalExit,terminalCommandFrame,terminalSessionSpec} from '../electron/phase4-services.cjs'

const supported=process.platform==='win32'||process.platform==='linux'
let child:ChildProcessWithoutNullStreams|undefined
afterEach(()=>{child?.kill();child=undefined})

describe.skipIf(!supported)('persistent host shell integration',()=>{
 it('runs consecutive commands in the same session and returns exit codes',async()=>{
  const windows=process.platform==='win32',profile=windows?'powershell':'bash',shellPlatform=windows?'win32':'linux'
  const spec=terminalSessionSpec(profile,{platform:shellPlatform,cwd:process.cwd(),sessionId:'integration'})
  child=spawn(spec.executable,spec.args,{cwd:spec.cwd,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']})
  let output=''
  child.stdout.on('data',chunk=>{output+=chunk.toString()})
  child.stderr.on('data',chunk=>{output+=chunk.toString()})
  const execute=(command:string,token:string)=>new Promise<{exitCode:number;output:string}>((resolve,reject)=>{
   const frame=terminalCommandFrame(profile,command,'integration',token)
   let interval:ReturnType<typeof setInterval>
   const timer=setTimeout(()=>{clearInterval(interval);reject(new Error(`Shell did not finish ${command}; output: ${output.slice(-2000)}`))},12000)
   const check=()=>{const parsed=parseTerminalExit(output,frame.marker);if(parsed){clearTimeout(timer);output=parsed.output;resolve(parsed)}}
   interval=setInterval(check,20)
   child?.once('close',()=>{clearInterval(interval);clearTimeout(timer);reject(new Error('Shell closed during integration test.'))})
   child?.stdin.write(frame.input,error=>{if(error){clearInterval(interval);clearTimeout(timer);reject(error)}})
  })
  const first=await execute(windows?"$global:NOVA_SESSION_CHECK='persisted'; Set-Location $env:TEMP":'cd /','one')
  expect(first.exitCode).toBe(0)
  const second=await execute(windows?'[Console]::Out.WriteLine($global:NOVA_SESSION_CHECK)':'pwd','two')
  expect(second.exitCode).toBe(0)
  expect(second.output).toMatch(windows?/persisted/:/^\/$/m)
 },20000)
})
