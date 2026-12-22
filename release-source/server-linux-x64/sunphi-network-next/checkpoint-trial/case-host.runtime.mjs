// Bounded finalized log scan. No broadcast method.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {id} from './ethers-v6.mjs';
import {hash,integer} from './crypto.mjs';
import {observeOnce} from './observer.runtime.mjs';
import {resumeCase} from './case-delivery.runtime.mjs';
import {caseQueue} from './case-queue.runtime.mjs';
import {commonAnchor} from './monitor.runtime.mjs';
import {checkpoint} from './finality.runtime.mjs';
import {issue} from './statement-recovery.mjs';
import {derivedBatch} from './observer.runtime.mjs';
const topics=['Replaced(bytes32,uint32,address,bytes32)','Challenged(bytes32,uint32,address,bytes32)','Allocated(bytes32,uint32,uint128,bool)'].map(id);
const hex=n=>'0x'+n.toString(16);
function progress(folder,p,fn){
 const db=new DatabaseSync(join(folder,'case-scan.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS holds(id TEXT PRIMARY KEY,reason TEXT,deadline INTEGER)');
  return fn(db,hash([p.network,p.chain,p.contract,p.schedule]));
 }finally{db.close()}
}
export function caseHold({folder,policy}){
 return progress(folder,policy,(db,key)=>db.prepare('SELECT reason,deadline FROM holds WHERE id=?').get(key)??null);
}
export async function replayCases(host,start,successor){
 const {folder,policy:p}=host;
 let reason='Finalized chain or appointment unavailable',deadline=p.review;
 try{
  assert(host.route.chainId===p.chain&&host.manifest.body.contract===p.contract&&host.peers.length===2);
  const out=await scan(host,start,successor,(message,at)=>{reason=message;deadline=at??deadline});
  progress(folder,p,(db,key)=>db.prepare('DELETE FROM holds WHERE id=?').run(key));
  return out;
 }catch(e){
  progress(folder,p,(db,key)=>db.prepare('INSERT OR REPLACE INTO holds VALUES(?,?,?)').run(key,reason,deadline));
  throw e;
 }
}
async function scan(host,start,successor,stage){
 const {policy:p,peers,folder}=host,calls=peers.map(x=>x.call);
 const key=hash([p.network,p.chain,p.contract,p.schedule]);
 const db=new DatabaseSync(join(folder,'case-scan.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000;CREATE TABLE IF NOT EXISTS scan(id TEXT PRIMARY KEY,last INTEGER,block TEXT)');
  const last=db.prepare('SELECT * FROM scan WHERE id=?').get(key);
  const height=integer(Number((await commonAnchor(calls)).number),1);
  async function canonical(n){
   const blocks=await Promise.all(calls.map(c=>c('eth_getBlockByNumber',[hex(n),false])));
   assert(blocks.every(b=>b.number===hex(n)&&b.hash===blocks[0].hash&&/^0x[0-9a-f]{64}$/.test(b.hash)));
   return blocks[0].hash;
  }
  if(last)assert(height>=last.last&&await canonical(last.last)===last.block);
  const from=last?last.last+1:integer(start,1),to=Math.min(height,from+63);
  if(p.chain===11155111)assert(p.deployment===hash(host.manifest.body.deployment),'Deployment mismatch');
  let policy=resumeCase(folder,p);
  const before=await canonical(to);
  const filter={fromBlock:hex(from),toBlock:hex(to),address:p.contract,topics:[topics,p.schedule]};
  stage('Finalized event lists unavailable or inconsistent',policy.review);
  const lists=from>to?[[],[]]:await Promise.all(calls.map(async call=>{
   const logs=await call('eth_getLogs',[filter]);
   assert(Array.isArray(logs)&&logs.length<=256);
   return logs.map(l=>{
    assert(l.address===p.contract&&l.removed===false&&l.topics[1]===p.schedule&&topics.includes(l.topics[0]));
    const n=integer(Number(BigInt(l.blockNumber)));
    assert(n>=from&&n<=to);
    return {n,block:l.blockHash,tx:l.transactionHash,index:integer(Number(BigInt(l.transactionIndex))),log:integer(Number(BigInt(l.logIndex)))};
   }).sort((a,b)=>a.n-b.n||a.index-b.index||a.log-b.log);
  }));
  assert.deepEqual(...lists);
  // Even empty ranges require a signed, independently confirmed anchor.
  const clock=host.clock??Date.now;
  stage('Finality or contract verification failed');
  await checkpoint(folder,host.route,peers,host.manifest,host.issuer,clock(),async head=>{
   assert(Number(head.number)>=to&&await canonical(to)===before);
   if(p.chain===8453){
    const proofs=await Promise.all(peers.map(r=>derivedBatch(r,head)));
    assert.equal(proofs[0],proofs[1]);
   }
   return issue({route:host.route.id,contract:p.contract,height:Number(head.number),block:head.hash,range:hash(lists[0])},host.signer);
  });
  if(from>to)return {next:from,events:0,policy};
  stage('Event evidence incomplete or inconsistent');
  for(const [i,job] of lists[0].entries()){
   const prev=lists[0][i-1];
   if(prev&&prev.n===job.n)assert(prev.log<job.log&&prev.block===job.block);
   const active={...host,policy},queue=caseQueue(active),ref=queue.add(job.tx,job.log);
   let row=queue.query(ref);
   if(row.status==='Applied')continue;
   if(row.status==='Waiting'){
    const proof=await observeOnce(active,job);
    assert(proof.body.height===job.n&&proof.body.block===job.block&&proof.body.index===job.index);
    queue.accept(row,proof);
    row=queue.query(ref);
   }
   const event=JSON.parse(row.result);
   assert(event.body.block===job.block&&event.body.height===job.n&&event.body.index===job.index);
   stage('Pending case authorization',event.body.deadline??policy.review);
   policy=queue.apply(ref,event.body.phase==='Replaced'&&policy.round===1?await successor(event):undefined);
   stage('Event evidence incomplete or inconsistent',policy.review);
  }
  assert(await canonical(to)===before);
  const update=db.prepare('INSERT INTO scan VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET last=excluded.last,block=excluded.block WHERE last=?').run(key,to,before,from-1);
  assert(update.changes===1);
  return {next:to+1,events:lists[0].length,policy};
 }finally{db.close()}
}
