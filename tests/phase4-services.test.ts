import {describe,expect,it,vi} from 'vitest'
import ts from 'typescript'
import {commandRequiresApproval,createHardwareSampler,createSystemSummary,designReducer,generateAppCode,generateScreenCode,hasApkZipSignature,parseAdbDevices,parseNvidiaSmi,parseTerminalExit,parseWslList,parseWslOnline,redactTerminalLog,terminalCommandFrame,terminalSessionSpec,validateDesignTree} from '../electron/phase4-services.cjs'

describe('Phase 4 platform adapters',()=>{
 it('reports only host values exposed by the operating-system adapter',()=>{
  const summary=createSystemSummary({platform:'win32',osModule:{release:()=> '10.0.1',arch:()=> 'x64',cpus:()=>[{}, {}, {}],totalmem:()=>8*1024**3}})
  expect(summary).toEqual({platform:'win32',release:'10.0.1',architecture:'x64',logicalCpus:3,totalMemoryBytes:8*1024**3})
 })
 it('parses actual WSL distribution rows, online names, and default marker',()=>{
  expect(parseWslList('NAME                   STATE           VERSION\n* Ubuntu-24.04         Running         2\n  Debian               Stopped         2')).toEqual([{name:'Ubuntu-24.04',state:'running',version:2,isDefault:true},{name:'Debian',state:'stopped',version:2,isDefault:false}])
  expect(parseWslOnline('NAME              FRIENDLY NAME\nUbuntu            Ubuntu\nDebian            Debian GNU/Linux')).toEqual(['Ubuntu','Debian'])
 })
 it('parses ADB state and device attributes without inventing connected devices',()=>{
  expect(parseAdbDevices('List of devices attached\nR58M123 device product:phone model:Pixel_8 transport_id:2\nABC unauthorized usb:1')).toEqual([{serial:'R58M123',state:'device',model:'Pixel 8',transportId:'2'},{serial:'ABC',state:'unauthorized',model:'',transportId:null}])
  expect(parseAdbDevices('List of devices attached')).toEqual([])
 })
 it('validates the complete APK ZIP signature header',()=>{
  expect(hasApkZipSignature(Buffer.from([0x50,0x4b,0x03,0x04]))).toBe(true)
  expect(hasApkZipSignature(Buffer.from([0x50,0x4b,0x05,0x06]))).toBe(false)
  expect(hasApkZipSignature(Buffer.from([0x50,0x4b]))).toBe(false)
 })
 it('creates explicit persistent terminal profiles and frames commands for exit reporting',()=>{
  expect(terminalSessionSpec('powershell',{platform:'win32',cwd:'C:\\work',sessionId:'s'})).toMatchObject({executable:'powershell.exe',cwd:'C:\\work'})
  expect(terminalSessionSpec('cmd',{platform:'win32',comSpec:'C:\\Windows\\System32\\cmd.exe'}).args).toEqual(['/d','/q','/k'])
  expect(terminalSessionSpec('wsl',{platform:'win32',distro:'Ubuntu',cwd:'~'}).args).toContain('Ubuntu')
  expect(()=>terminalSessionSpec('wsl',{platform:'linux'})).toThrow(/not supported/)
  const frame=terminalCommandFrame('bash','pwd','sid','token')
  expect(frame.input).toContain('pwd\n__nova_status=$?')
  expect(parseTerminalExit(`hello\n${frame.marker}0\n`,frame.marker)).toEqual({exitCode:0,output:'hello\n'})
  expect(parseTerminalExit(`${frame.marker}`,frame.marker)).toBeNull()
 })
 it('flags elevated and destructive Linux commands for confirmation',()=>{
  expect(commandRequiresApproval('sudo apt install git')).toBe(true)
  expect(commandRequiresApproval('rm -rf build')).toBe(true)
  expect(commandRequiresApproval('ls -la')).toBe(false)
 })
 it('redacts credentials from persisted terminal history',()=>{expect(redactTerminalLog('API_KEY=abcd password: "hello world" Authorization: Bearer abc.def')).toBe('API_KEY=[REDACTED] password: [REDACTED] Authorization: Bearer [REDACTED]')})
 it('uses GPU values only from parsed nvidia-smi output',()=>{
  expect(parseNvidiaSmi('RTX 4060, 19, 1024, 8192, 48')).toMatchObject({name:'RTX 4060',percent:19,vramUsedBytes:1024*1024*1024,vramTotalBytes:8192*1024*1024,temperatureC:48})
  expect(parseNvidiaSmi('unknown, N/A, N/A, N/A, N/A')).toBeNull()
 })
 it('returns Not Available for unsupported GPU telemetry and samples CPU from deltas',async()=>{
  const cpu=(idle:number,total:number)=>[{times:{user:total-idle,idle,sys:0,irq:0,nice:0}}]
  const osModule={cpus:vi.fn().mockReturnValueOnce(cpu(100,100)).mockReturnValueOnce(cpu(150,200)),totalmem:()=>800,freemem:()=>300,homedir:()=>'.'}
  const run=vi.fn(),sample=createHardwareSampler({osModule,run,platform:'linux'})
  const first=await sample({diskPath:'.',permissions:{cpu:true,ram:true,disk:true,gpu:true}})
  const second=await sample({diskPath:'.',permissions:{cpu:true,ram:true,disk:true,gpu:true}})
  expect(first.cpu?.percent).toBeNull();expect(second.cpu?.percent).toBe(50);expect(second.ram).toEqual({usedBytes:500,totalBytes:800,availableBytes:300});expect(second.disk).not.toBeNull();expect(second.gpu).toBeNull();expect(run).not.toHaveBeenCalled()
 })
 it('does not read disabled system metrics',async()=>{
  const osModule={cpus:vi.fn(),totalmem:vi.fn(),freemem:vi.fn(),homedir:()=>'.'},sample=createHardwareSampler({osModule,run:vi.fn(),platform:'win32'})
  const value=await sample({permissions:{cpu:false,ram:false,disk:false,gpu:false,temperature:false}})
  expect(value).toMatchObject({cpu:null,ram:null,disk:null,gpu:null,temperature:null})
  expect(osModule.cpus).not.toHaveBeenCalled();expect(osModule.totalmem).not.toHaveBeenCalled();expect(osModule.freemem).not.toHaveBeenCalled()
 })
})

describe('Visual Builder model',()=>{
 it('adds, updates, moves, and deletes components',()=>{
  const empty={id:'s',name:'Home',width:390,height:844,components:[]}
  const added=designReducer(empty,{type:'add',component:{id:'n',type:'button',parentId:null,position:0,props:{label:'Go'}}})
  const updated=designReducer(added,{type:'update',id:'n',props:{label:'Next'}})
  const moved=designReducer(updated,{type:'move',id:'n',parentId:null,position:3})
  expect(moved.components[0].props.label).toBe('Next');expect(moved.components[0].position).toBe(3)
  expect(designReducer(moved,{type:'delete',id:'n'}).components).toEqual([])
 })
 it('supports nested groups and rejects cycles or non-container parents',()=>{
  const state={id:'s',name:'Home',width:390,height:844,components:[]}
  const group=designReducer(state,{type:'add',component:{id:'group',type:'container',parentId:null,position:0,props:{}}})
  const nested=designReducer(group,{type:'add',parentId:'group',component:{id:'child',type:'text',parentId:'group',position:0,props:{text:'Child'}}})
  const nestedGroup=designReducer(nested,{type:'add',parentId:'child',component:{id:'invalid',type:'text',parentId:'child',position:0,props:{}}})
  expect(nested.components[1].parentId).toBe('group');expect(nestedGroup).toBe(nested)
  expect(designReducer(nested,{type:'move',id:'group',parentId:'child',position:0})).toBe(nested)
  expect(validateDesignTree(nested.components)).toBe(true)
  expect(()=>validateDesignTree([{id:'a',type:'container',parentId:'b'},{id:'b',type:'container',parentId:'a'}])).toThrow(/cycle/)
  expect(designReducer(nested,{type:'delete',id:'group'}).components).toEqual([])
 })
 it('generates editable React and React Native source from saved components',()=>{
  const screen={name:'Ride Home',background:'#fff'},components=[{id:'a',type:'text',parentId:null,position:0,props:{text:'Book a ride'}},{id:'b',type:'button',parentId:null,position:1,props:{label:'Continue'}}]
  const react=generateScreenCode(screen,components,'react'),native=generateScreenCode(screen,components,'react-native')
  expect(react).toContain('export default function RideHome()');expect(react).toContain('<button')
  expect(native).toContain("from 'react-native'");expect(native).toContain('<Pressable')
  expect(ts.transpileModule(react,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).diagnostics).toEqual([])
  expect(ts.transpileModule(native,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).diagnostics).toEqual([])
 })
 it('generates nested group children and spacing as editable framework source',()=>{const code=generateScreenCode({name:'Nested'},[{id:'group',type:'container',parentId:null,position:0,props:{padding:12,gap:6}},{id:'child',type:'text',parentId:'group',position:0,props:{text:'Inside',margin:4,width:160}}],'react');expect(code).toContain('<div');expect(code).toContain('<p');expect(code.indexOf('<p')).toBeGreaterThan(code.indexOf('<div'));expect(code).toContain('gap: 6');expect(code).toContain('margin: 4');expect(code).toContain('width: 160')})
 it('generates navigable multi-screen React and React Native app source',()=>{const screens=[{name:'Home',background:'#fff',components:[{id:'home',type:'text',parentId:null,position:0,props:{text:'Welcome'}},{id:'hero',type:'image',parentId:null,position:1,props:{label:'Hero'}}]},{name:'Profile',components:[{id:'profile',type:'button',parentId:null,position:0,props:{label:'Save'}},{id:'field',type:'input',parentId:null,position:1,props:{placeholder:'Name'}}]}];for(const framework of ['react','react-native']){const code=generateAppCode(screens,framework);expect(code).toContain('useState(0)');expect(code).toContain('setActive(1)');expect(code).toContain('function NovaScreenHome()');expect(code).toContain('function NovaScreenProfile()');if(framework==='react-native'){expect(code).toContain('ScrollView');expect(code).toContain('TextInput');expect(code).toContain('Image')}expect(ts.transpileModule(code,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).diagnostics).toEqual([])}})
})
