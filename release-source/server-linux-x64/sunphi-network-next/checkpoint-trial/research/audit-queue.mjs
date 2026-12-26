import {Worker} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import assert from 'node:assert/strict';

// Bounded parallelism, ordered acceptance. Stamps are checked again by
// the parent. No worker result is ever recovered from disk after a restart.
export class AuditQueue{
 constructor(session,signal){
  this.session=session;this.signal=signal;
  this.limit=Math.max(1,Math.min(3,availableParallelism()-1));
  this.queue=[];this.slots=[];
 }
 async submit(entry){
  if(this.queue.length>=this.limit)await this.commit();
  this.signal?.throwIfAborted();
  if(this.session.reusable(entry)){
   this.queue.push({entry,reused:true});return;
  }
  let slot=this.slots.find(s=>!s.busy);
  if(!slot){
   const {target,terms}=this.session;
   const worker=new Worker(new URL('./audit-worker.mjs',import.meta.url),{workerData:{target,terms}});
   slot={worker};this.slots.push(slot);
   worker.on('error',()=>{slot.failed=true;slot.finish?.({failed:true});});
   worker.on('exit',()=>{slot.failed=true;slot.finish?.({failed:true});});
   worker.on('message',m=>slot.finish?.(m));
  }
  assert(!slot.failed,'archive audit worker stopped');
  slot.busy=true;
  const task=new Promise(resolve=>{slot.finish=resolve;});
  this.queue.push({entry,slot,task});
  slot.worker.postMessage(entry);
 }
 async commit(){
  const {entry,slot,task,reused}=this.queue.shift();
  if(!reused){
   const result=await task;
   this.signal?.throwIfAborted();
   slot.busy=false;slot.finish=null;
   assert.equal(result.hash,entry.hash,'archive audit failed');
   assert.equal(result.rows.length,entry.last-entry.first+1);
   this.session.remember(entry,result.stamp);
   for(const verifiedThrough of result.rows)this.session.onProgress({verifiedThrough,reused:false});
  }else{
   assert(this.session.reusable(entry),'archive changed before reuse');
   this.session.onProgress({verifiedThrough:entry.last,reused:true});
  }
 }
 async finish(){while(this.queue.length)await this.commit();}
 async close(){await Promise.all(this.slots.map(s=>s.worker.terminate()));}
}
