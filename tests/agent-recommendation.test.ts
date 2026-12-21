import {describe,expect,it} from 'vitest'
import {classifyTask,recommendLeader,resolveLeaderId} from '../electron/agent-recommendation.cjs'

const agents=[
 {id:'antigravity',name:'Google Antigravity',enabled:true,providerStatus:'connected'},
 {id:'claude',name:'Claude',enabled:true,providerStatus:'connected'},
 {id:'deepseek',name:'DeepSeek',enabled:true,providerStatus:'connected'},
 {id:'chatgpt',name:'ChatGPT',enabled:true,providerStatus:'connected'},
]
describe('AI team leader recommendation',()=>{
 it('uses task language and project file types to explain a frontend recommendation',()=>{const result=recommendLeader({task:'Design the React registration screen and improve its component layout',files:[{path:'src/App.tsx'}],agents});expect(result.recommendedAgentId).toBe('claude');expect(result.taskType).toBe('UI or frontend development');expect(result.languages).toEqual(['React/TypeScript']);expect(result.reason).toContain('component')})
 it('recommends coding and debugging profiles for a build failure',()=>{expect(recommendLeader({task:'Fix the Python build error and optimize the backend',files:['app.py'],agents}).recommendedAgentId).toBe('deepseek')})
 it('recommends review profiles for security and test work',()=>{expect(recommendLeader({task:'Review security risks and test the authentication flow',agents}).recommendedAgentId).toBe('chatgpt')})
 it('uses custom saved role instructions instead of relying only on built-in agent names',()=>{const custom={id:'custom',name:'Custom specialist',role:'Python dependency management',instructions:'Resolve package conflicts',enabled:true,providerStatus:'connected'};expect(recommendLeader({task:'Resolve Python dependency conflicts',agents:[...agents,custom]}).recommendedAgentId).toBe('custom')})
 it('returns no leader when every profile is unavailable',()=>{const result=recommendLeader({task:'Plan the app',agents:agents.map(agent=>({...agent,providerStatus:'offline'}))});expect(result.recommendedAgentId).toBeNull();expect(result.missingCapabilities[0]).toContain('verify at least one supported provider')})
 it('reports approval-based terminal and device limits',()=>{const result=recommendLeader({task:'Run tests and install APK using ADB',agents});expect(result.missingCapabilities).toHaveLength(1);expect(result.missingCapabilities[0]).toContain('separate NOVA LAB workflows')})
 it('classifies planning tasks',()=>expect(classifyTask('Plan architecture and requirements')).toBe('planning or architecture'))
 it('requires an explicit choice for a multi-agent team and honors a manual leader',()=>{expect(resolveLeaderId(null,['antigravity','claude'])).toBeNull();expect(resolveLeaderId(null,['deepseek'])).toBe('deepseek');expect(resolveLeaderId('chatgpt',['antigravity','claude'])).toBe('chatgpt')})
})
