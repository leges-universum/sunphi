// The commit already makes all before-images durable. Rebuild only paths changed
// since the requested root in an isolated reader. Never rewind the writer.
import assert from 'node:assert/strict';
import {parentPort,workerData,Worker} from 'node:worker_threads';
import {AuthenticatedRecordStore,verifyRecordProof} from './authenticated-record-store.mjs';
import {RECORD_DOMAIN} from './record-proof.mjs';
import {hash} from '../crypto.mjs';

export function recoverProof(file,head,root,key){
 const reader=AuthenticatedRecordStore.readOnly(file,head);
 try{
  const patch=new Map(),get=reader.getNode;
  let {rootKey,rootHash,sequence,journalHash}=reader.meta;
  let ref={key:rootKey,hash:rootHash};
  // Redirect every treap edit into memory. The base connection is read-only.
  const tree=Object.create(AuthenticatedRecordStore.prototype);
  Object.assign(tree,{
   snapshotMode:true,
   getNode:{get:k=>patch.has(k)?patch.get(k):get.get(k)},
   putNode:{run:(key,value,valueHash,left,leftHash,right,rightHash,digest)=>{
    patch.set(key,{key,value,valueHash,left,leftHash,right,rightHash,digest});
   }},
   db:{prepare:sql=>{
    assert.equal(sql,'DELETE FROM nodes WHERE key=?');
    return {run:k=>patch.set(k,null)};
   }}
  });
  let bytes=0;
  for(let depth=0;ref.hash!==root;depth++){
   assert(depth<512&&sequence>0,'history depth');
   const row=reader.journal.get(sequence);
   assert(row&&row.digest===journalHash&&row.root===ref.hash,'journal chain');
   bytes+=Buffer.byteLength(row.body);
   assert(bytes<=96*1024*1024,'history size');
   const batch=JSON.parse(row.body);
   assert(batch.domain===RECORD_DOMAIN+'/JOURNAL'&&batch.sequence===sequence&&
    batch.parent===row.parent&&batch.root===ref.hash&&hash(batch)===journalHash,'journal digest');
   for(const {key,before,after} of batch.changes){
    if(!before.present&&!after.present)continue;
    ref=tree._change(ref,key,before.present?before.value:undefined);
   }
   assert.equal(ref.hash,batch.parent,'historical state mismatch');
   sequence--;journalHash=batch.previousJournal;
  }
  Object.defineProperty(tree,'meta',{value:{rootKey:ref.key,rootHash:root}});
  const proof=tree.proof(key,root);
  assert(proof.found&&verifyRecordProof(proof,root));
  return proof;
 }finally{reader.close()}
}
if(workerData?.job==='recover-service-proof'){
 const {file,head,root,key}=workerData;
 parentPort.postMessage(recoverProof(file,head,root,key));
}

export function historyReader(handler){
 let running;
 return async(root,key)=>{
  const a=handler.serviceAnchors?.().find(x=>x.root===root);
  assert(a&&/^[a-f0-9]{64}$/.test(root)&&
   (key==='meta/blockHead'||(/^payment-events\/(0|[1-9][0-9]{0,15})$/.test(key)&&Number(key.slice(15))<a.events)));
  if(running){
   assert(running.root===root&&running.key===key,'history busy');
   return running.promise;
  }
  const worker=new Worker(new URL(import.meta.url),{workerData:{
   job:'recover-service-proof',file:handler.store.file,head:handler.root,root,key
  },resourceLimits:{maxOldGenerationSizeMb:256}});
  const promise=new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{reject(Error('history timeout'));void worker.terminate()},12000);
   worker.once('message',resolve);
   worker.once('error',reject);
   worker.once('exit',()=>{clearTimeout(timer);reject(Error('history ended'));running=null});
  });
  running={root,key,promise};
  return promise;
 };
}
