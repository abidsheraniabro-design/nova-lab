const path=require('node:path')
function isInside(root,target){const relative=path.relative(root,target);return relative===''||(!relative.startsWith(`..${path.sep}`)&&relative!=='..'&&!path.isAbsolute(relative))}
function safeProjectName(value){const name=String(value||'').trim();if(!name||name.length>80||/[<>:"/\\|?*]/.test(name)||[...name].some(character=>character.charCodeAt(0)<32)||name==='.'||name==='..')throw new Error('Enter a valid project or file name.');return name}
module.exports={isInside,safeProjectName}
