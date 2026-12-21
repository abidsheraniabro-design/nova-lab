import {describe,expect,it,vi} from 'vitest'
import {createAIEngine,normalizeBase,parseEvents} from '../electron/ai-engine.cjs'

describe('AI provider adapters',()=>{
 it('uses local loopback for Ollama and requires HTTPS for remote providers',()=>{
  expect(normalizeBase('http://localhost:11434','')).toBe('http://localhost:11434')
  expect(()=>normalizeBase('http://example.com','')).toThrow(/HTTPS/)
 })
 it('streams OpenAI Responses API deltas without placing a key in the renderer response',async()=>{
  const fetchImpl=vi.fn().mockResolvedValue(new Response('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hello"}\n\nevent: response.completed\ndata: {"type":"response.completed"}\n\n',{status:200}))
  const engine=createAIEngine({fetchImpl}),chunks:string[]=[]
  const result=await engine.chat({providerType:'openai',endpoint:'https://api.openai.com/v1',model:'unit-test',apiKey:'test_secret'},[{role:'user',content:'hi'}],{onChunk:(chunk:string)=>chunks.push(chunk)})
  expect(result).toEqual({status:'completed',text:'hello'});expect(chunks).toEqual(['hello'])
  expect(fetchImpl.mock.calls[0][0]).toBe('https://api.openai.com/v1/responses')
  expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe('Bearer test_secret')
 })
 it('uses official Anthropic headers and maps an invalid key status',async()=>{
  const fetchImpl=vi.fn().mockResolvedValue(new Response(JSON.stringify({error:{message:'invalid key'}}),{status:401}))
  const engine=createAIEngine({fetchImpl}),result=await engine.test({providerType:'anthropic',endpoint:'https://api.anthropic.com',apiKey:'bad'})
  expect(result.status).toBe('invalid_api_key');expect(fetchImpl.mock.calls[0][0]).toContain('/v1/models');expect(fetchImpl.mock.calls[0][1].headers['x-api-key']).toBe('bad')
 })
 it('decodes DeepSeek-compatible streamed deltas',()=>{
  const chunks:string[]=[];const text=parseEvents('data: {"choices":[{"delta":{"content":"code"}}]}\n\ndata: [DONE]\n','deepseek',(value:string)=>chunks.push(value))
  expect(text).toBe('code');expect(chunks).toEqual(['code'])
 })
 it('returns an honest offline status on network failure',async()=>{
  const engine=createAIEngine({fetchImpl:vi.fn().mockRejectedValue(new TypeError('fetch failed'))})
  await expect(engine.test({providerType:'openai',endpoint:'https://api.openai.com/v1',apiKey:'key'})).resolves.toMatchObject({status:'offline'})
 })
 it('detects Ollama and lists only models returned by its real local API',async()=>{
  const fetchImpl=vi.fn().mockResolvedValue(new Response(JSON.stringify({models:[{name:'qwen2.5-coder:1.5b',size:123}]}),{status:200}))
  const engine=createAIEngine({fetchImpl})
  await expect(engine.test({providerType:'ollama',endpoint:'http://127.0.0.1:11434'})).resolves.toMatchObject({status:'connected',models:['qwen2.5-coder:1.5b']})
  expect(fetchImpl.mock.calls[0][0]).toBe('http://127.0.0.1:11434/api/tags')
 })
 it('returns authentication required without making a request when a cloud key is missing',async()=>{
  const fetchImpl=vi.fn(),engine=createAIEngine({fetchImpl})
  await expect(engine.chat({providerType:'openai',endpoint:'https://api.openai.com/v1',model:'example'},[{role:'user',content:'hello'}])).resolves.toMatchObject({status:'authentication_required'})
  expect(fetchImpl).not.toHaveBeenCalled()
 })
})
