class TaskQueue {
  constructor({concurrency=1,onState=()=>{}}={}){this.concurrency=Math.max(1,concurrency);this.onState=onState;this.pending=[];this.active=new Map()}
  submit(id,run){return new Promise((resolve,reject)=>{const controller=new AbortController();this.pending.push({id,run,resolve,reject,controller});this.onState(id,'queued');this.drain()})}
  cancel(id){const index=this.pending.findIndex(item=>item.id===id);if(index>=0){const [item]=this.pending.splice(index,1);item.controller.abort();this.onState(id,'cancelled');item.resolve({cancelled:true}) ;return true}const current=this.active.get(id);if(current){current.abort();return true}return false}
  drain(){while(this.active.size<this.concurrency&&this.pending.length){const item=this.pending.shift();if(item.controller.signal.aborted)continue;this.active.set(item.id,item.controller);this.onState(item.id,'running');Promise.resolve().then(()=>item.run(item.controller.signal)).then(item.resolve,item.reject).finally(()=>{this.active.delete(item.id);this.drain()})}}
}
module.exports={TaskQueue}
