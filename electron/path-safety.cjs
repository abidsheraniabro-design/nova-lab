const path=require('node:path')
const fs=require('node:fs')

function isInside(root,target){const relative=path.relative(root,target);return relative===''||(!relative.startsWith(`..${path.sep}`)&&relative!=='..'&&!path.isAbsolute(relative))}
function safeProjectName(value){const name=String(value||'').trim();if(!name||name.length>80||/[<>:"/\\|?*]/.test(name)||[...name].some(character=>character.charCodeAt(0)<32)||name==='.'||name==='..')throw new Error('Enter a valid project or file name.');return name}

function realpathSync(target){
 return fs.realpathSync.native ? fs.realpathSync.native(target) : fs.realpathSync(target)
}

function canonicalPath(target,label='path'){
 if(typeof target!=='string'||!target.trim()||target.includes('\0'))throw new Error(`A valid ${label} is required.`)
 try{return realpathSync(target)}catch(error){throw Object.assign(new Error(`The ${label} does not exist or cannot be resolved.`),{code:'PATH_NOT_FOUND',cause:error})}
}

function isDirectory(target){try{return fs.statSync(target).isDirectory()}catch{return false}}

function canonicalDirectory(target,label='directory'){
 const resolved=canonicalPath(target,label)
 if(!isDirectory(resolved))throw Object.assign(new Error(`The ${label} is not a directory.`),{code:'NOT_DIRECTORY'})
 return resolved
}

function canonicalInside(root,target,message='Path resolves outside the allowed folder.'){
 const realRoot=canonicalPath(root,'allowed root')
 const realTarget=canonicalPath(target,'path')
 if(!isInside(realRoot,realTarget))throw Object.assign(new Error(message),{code:'PATH_OUTSIDE_ROOT',root:realRoot,target:realTarget})
 return realTarget
}

function escapeRootsFor(candidate,allowedRoots=[]){
 const roots=[]
 const candidateDirectory=path.dirname(path.resolve(candidate))
 try{roots.push(realpathSync(candidateDirectory))}catch{roots.push(candidateDirectory)}
 for(const root of allowedRoots){
  if(typeof root!=='string'||!root.trim())continue
  try{roots.push(realpathSync(root))}catch{roots.push(path.resolve(root))}
 }
 return roots
}

function assertNoSymlinkEscape(candidate,canonicalTarget,allowedRoots=[]){
 const target=canonicalTarget||realpathSync(candidate)
 const roots=escapeRootsFor(candidate,allowedRoots)
 if(!roots.some(root=>isInside(root,target)))throw Object.assign(new Error('CLI path is a symbolic link that resolves outside its allowed folder.'),{code:'SYMLINK_ESCAPE'})
 return target
}

function canonicalExecutable(target,{platform=process.platform,allowedRoots=[]}={}){
 const raw=String(target??'').trim()
 if(!raw||raw.length>4096||/[\0\r\n]/.test(raw))throw new Error('Enter a valid CLI path.')
 const resolved=canonicalPath(raw,'CLI path')
 const stat=fs.statSync(resolved)
 if(!stat.isFile())throw Object.assign(new Error('CLI path must be an executable file.'),{code:'NOT_FILE'})
 if(platform==='win32'){
  const extension=path.extname(resolved).toLowerCase()
  if(!['.exe','.cmd','.bat','.com'].includes(extension))throw Object.assign(new Error('CLI path must be a Windows executable or command shim.'),{code:'UNSUPPORTED_EXECUTABLE'})
 }else{
  try{fs.accessSync(resolved,fs.constants.X_OK)}catch{throw Object.assign(new Error('CLI path is not executable.'),{code:'NOT_EXECUTABLE'})}
 }
 assertNoSymlinkEscape(raw,resolved,allowedRoots)
 return resolved
}

module.exports={isInside,safeProjectName,canonicalPath,canonicalDirectory,canonicalInside,assertNoSymlinkEscape,canonicalExecutable,isDirectory}
