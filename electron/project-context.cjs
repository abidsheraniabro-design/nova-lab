const path=require('node:path')
const SECRET_NAMES=/^(\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore)|credentials(?:\.json)?|secrets?(?:\.json)?)$/i
const SECRET_TEXT=/(?:api[_-]?key|secret|token|password|private[_-]?key)\s*[:=]\s*["']?[^\s"']{8,}/i
const EXCLUDED=new Set(['node_modules','.git','dist','build','coverage','.expo','.gradle','.next','vendor','target'])
function safeRelative(value){const normalized=String(value).replaceAll('\\','/');if(!normalized||normalized.startsWith('/')||normalized.split('/').some(part=>part==='..'||EXCLUDED.has(part)))return false;return true}
function selectContext(entries,{maxChars=40000,maxFileBytes=100000}={}){let chars=0;const included=[],excluded=[];for(const entry of entries){const rel=String(entry.path).replaceAll('\\','/'),reason=!safeRelative(rel)?'excluded path':SECRET_NAMES.test(path.posix.basename(rel))?'possible secret file':Buffer.byteLength(entry.content||'')>maxFileBytes?'file too large':SECRET_TEXT.test(entry.content||'')?'possible secret value':chars+String(entry.content||'').length>maxChars?'context limit reached':null;if(reason){excluded.push({path:rel,reason});continue}const content=String(entry.content||'');included.push({path:rel,content});chars+=content.length}return{included,excluded,chars}}
module.exports={safeRelative,selectContext,EXCLUDED}
