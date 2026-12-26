// Read-only audit. A worker cannot publish the database or create receipts.
import {parentPort,workerData} from 'node:worker_threads';
import {auditSegment} from './archive-audit-session.mjs';
parentPort.on('message',entry=>{
 try{
  const rows=[];
  const stamp=auditSegment(workerData.target,entry,workerData.terms,p=>rows.push(p.verifiedThrough));
  parentPort.postMessage({stamp,hash:entry.hash,rows});
 }catch{parentPort.postMessage({failed:true});}
});
