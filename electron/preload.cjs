const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('nova', Object.freeze({
  projects: Object.freeze({ list:()=>ipcRenderer.invoke('projects:list'),create:name=>ipcRenderer.invoke('projects:create',name),import:()=>ipcRenderer.invoke('projects:import'),open:id=>ipcRenderer.invoke('projects:open',id),rename:(id,name)=>ipcRenderer.invoke('projects:rename',id,name),duplicate:id=>ipcRenderer.invoke('projects:duplicate',id),archive:(id,archived)=>ipcRenderer.invoke('projects:archive',id,archived),delete:(id,files)=>ipcRenderer.invoke('projects:delete',id,files),search:q=>ipcRenderer.invoke('projects:search',q) }),
  settings:Object.freeze({get:key=>ipcRenderer.invoke('settings:get',key),set:(key,value)=>ipcRenderer.invoke('settings:set',key,value)}),
  projectSettings:Object.freeze({get:(id,key)=>ipcRenderer.invoke('project-settings:get',id,key),set:(id,key,value)=>ipcRenderer.invoke('project-settings:set',id,key,value)}),
  files:Object.freeze({list:id=>ipcRenderer.invoke('files:list',id),read:(id,path)=>ipcRenderer.invoke('files:read',id,path),write:(id,path,content)=>ipcRenderer.invoke('files:write',id,path,content),create:(id,path,type)=>ipcRenderer.invoke('files:create',id,path,type),rename:(id,from,to)=>ipcRenderer.invoke('files:rename',id,from,to),move:(id,from,to)=>ipcRenderer.invoke('files:move',id,from,to),delete:(id,path)=>ipcRenderer.invoke('files:delete',id,path)}),
  backup:Object.freeze({list:id=>ipcRenderer.invoke('backup:list',id),restore:(id,backupId)=>ipcRenderer.invoke('backup:restore',id,backupId)}),
  terminal:Object.freeze({run:(id,command)=>ipcRenderer.invoke('terminal:run',id,command),logs:id=>ipcRenderer.invoke('terminal:logs',id),onOutput:callback=>{const listener=(_,event)=>callback(event);ipcRenderer.on('terminal:output',listener);return()=>ipcRenderer.removeListener('terminal:output',listener)}}),
  dialog:Object.freeze({openFolder:()=>ipcRenderer.invoke('dialog:open-folder')}),
}))
