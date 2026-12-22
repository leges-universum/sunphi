// Bounded finalized log scan. No broadcast method.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {id} from './ethers-v6.mjs';
import {hash,integer} from './crypto.mjs';
import {abi,observeOnce} from './observer.runtime.mjs';
import {projection,resumeCase} from './case-delivery.runtime.mjs';
import {caseQueue} from './case-queue.runtime.mjs';
import {commonAnchor} from './monitor.runtime.mjs';
import {checkpoint} from './finality.runtime.mjs';
import {seal,issue} from './statement-recovery.mjs';
import {derivedBatch} from './observer.runtime.mjs';
const topics=['Dispute(bytes32,uint32,uint64,bool)','Replaced(bytes32,uint32,address,bytes32)','Challenged(bytes32,uint32,address,bytes32)','Allocated(bytes32,uint32,uint128,bool)'].map(id);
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
 const pause=(why,until)=>progress(folder,p,(db,key)=>db.prepare('INSERT OR REPLACE INTO holds VALUES(?,?,?)').run(key,why,until));
 pause('Reconciling finalized case events',p.review);
 let reason='Finalized chain or appointment unavailable',deadline=p.review;
 try{
  assert(host.route.chainId===p.chain&&host.manifest.body.contract===p.contract&&host.peers.length===2);
  const out=await scan(host,start,successor,(message,at)=>{reason=message;deadline=at??deadline});
  if(out.pending){
   pause('Catching up with finalized blocks',out.state.deadline);
   return out;
  }
  progress(folder,p,(db,key)=>db.prepare('DELETE FROM holds WHERE id=?').run(key));
  return out;
 }catch(e){
  pause(reason,deadline);
  throw e;
 }
}
async function scan(host,start,successor,stage){
 const {policy:p,peers,folder}=host,calls=peers.map(x=>x.call);
 const key=hash([p.network,p.chain,p.contract,p.schedule]);
 const db=new DatabaseSync(join(folder,'case-scan.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000;CREATE TABLE IF NOT EXISTS scan_verified(id TEXT PRIMARY KEY,last INTEGER,block TEXT)');
  const last=db.prepare('SELECT * FROM scan_verified WHERE id=?').get(key);
  const height=integer(Number((await commonAnchor(calls)).number),1);
  async function canonical(n){
   const blocks=await Promise.all(calls.map(c=>c('eth_getBlockByNumber',[hex(n),false])));
   assert(blocks.every(b=>b.number===hex(n)&&b.hash===blocks[0].hash&&/^0x[0-9a-f]{64}$/.test(b.hash)));
   return blocks[0].hash;
  }
  if(last)assert(height>=last.last&&await canonical(last.last)===last.block);
  // Legacy scan cursors could advance past an omission. Revalidate from the last applied block.
  let policy=resumeCase(folder,p);
  const applied=projection(folder,policy).height;
  assert(height>=applied,'Finalized state behind the applied case');
  const from=last?last.last+1:Math.max(integer(start,1),applied),to=Math.min(height,from+63);
  assert(last||from<=height,'Start is beyond finality');
  if(p.chain===11155111)assert(p.deployment===hash(host.manifest.body.deployment),'Deployment mismatch');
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
    return {n,topic:l.topics[0],block:l.blockHash,tx:l.transactionHash,index:integer(Number(BigInt(l.transactionIndex))),log:integer(Number(BigInt(l.logIndex)))};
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
  stage('Finalized contract and case history disagree',policy.review);
 const [left,right]=await Promise.all(calls.map(call=>call('eth_call',[{to:p.contract,data:abi.encodeFunctionData('read',[p.schedule])},hex(to)])));
 assert.equal(left,right,'State readers disagree');
 const [deal]=abi.decodeFunctionResult('read',left);
 const round=Number(deal.round),deadline=Number(deal.deadline)*1000;
 assert(deal.terms.commitment===p.terms.commitment&&deal.terms.appeal.toLowerCase()===p.appeal&&[1,2].includes(round));
 assert(Number.isSafeInteger(deadline)&&deadline>0);
 const expected=['Empty','Held','Held',deal.missed?'Missed':'Disputed','Closed'][Number(deal.phase)];
 assert(expected&&expected!=='Empty','Funding not confirmed');
 function reconcile(){
  const row=projection(folder,policy);
  assert(row.phase===expected&&row.round===round,'Backfill required');
  // An already closed second round needs no grant for the former reviewer.
  const archived=expected==='Closed'&&round===2&&policy.round===1;
  assert(archived||policy.reviewer===deal.terms.reviewer.toLowerCase(),'Reviewer mismatch');
  if(expected==='Disputed')assert(row.report===deal.report);
  if(expected!=='Closed'&&deal.phase!==2n)assert(row.deadline===deadline,'Review deadline mismatch');
  return {round,deadline,phase:deal.phase===2n?'Reported':expected,height:to,block:before};
 }
 if(from>to){const state=reconcile();assert(await canonical(to)===before);return {next:from,events:0,policy,state}}
 const completed=expected==='Closed';
 const previous=projection(folder,policy);
 if(previous.phase!==expected||previous.round!==round){
  const required=completed?3:expected==='Disputed'?2:expected==='Missed'?0:1;
  assert(lists[0].some(job=>job.topic===topics[required]),'Backfill required');
 }
 // Finalized closure overrides older interim grants in the same range.
  stage('Event evidence incomplete or inconsistent');
  for(const [i,job] of lists[0].entries()){
   const prev=lists[0][i-1];
   if(prev&&prev.n===job.n)assert(prev.log<job.log&&prev.block===job.block);
   if(completed&&job.topic!==topics[3]&&lists[0].some(x=>x.topic===topics[3]&&x.n>job.n))continue;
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
  stage('Finalized contract and case history disagree',deadline);
  const state=reconcile();
  const update=db.prepare('INSERT INTO scan_verified VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET last=excluded.last,block=excluded.block WHERE last=?').run(key,to,before,from-1);
  assert(update.changes===1);
  return {next:to+1,events:lists[0].length,policy,state,pending:to<height};
 }finally{db.close()}
}

// One authenticated synchronization cycle. No plaintext report or keys in the output.
export async function synchronize(host,start,successor,agreement,passphrase){
 assert(host.isolated===true&&host.paymentsEnabled===false);
 const p=host.policy;
 assert(host.signer.publicKey===host.manifest.body.statementKey&&p.schedule===agreement.schedule&&p.terms.commitment===agreement.commitment);
 const record=p.chain===11155111?host.manifest.body.deployment:null;
 if(record)assert(p.deployment===hash(record));
 let state;
 try{
  const out=await replayCases(host,start,successor);
  state=out.pending?{phase:'Paused',...caseHold(host)}:out.state;
 }
 catch(error){
  const hold=caseHold(host);
  if(!hold)throw error;
  state={phase:'Paused',...hold};
 }
 const at=(host.clock??Date.now)();
 const body={scope:'DueByte/case-status/1',schedule:p.schedule,commitment:p.terms.commitment,record,reason:'',...state,at,until:at+120000,paymentsEnabled:false};
 return seal({id:agreement.id,envelope:issue(body,host.signer)},passphrase);
}

import {qualifyTest,activate,testSchedule} from './case-delivery.runtime.mjs';
import {settlementPlan} from './standard.mjs';
export async function prepareAppointment(host,packet,ctx,roles,catalog,grant,consents,passphrase){
 const now=(host.clock??Date.now)();
 assert(host.issuer===ctx.issuer&&host.signer.publicKey===ctx.escrowReader);
 const policy=await qualifyTest(packet,ctx,roles,catalog,grant,consents,host,now);
 const plan=await testSchedule(packet,ctx,roles,host,now);
 const local=settlementPlan(packet,ctx,roles,now);
 const at=(host.clock??Date.now)(),record=host.deployment;
 assert(plan.id===policy.schedule&&policy.deployment===hash(record)&&at>=now&&at-now<120000&&at<record.body.until);
 const body={scope:'DueByte/approved-appointment/1',record,network:ctx.network,schedule:plan.id,local:local.id,
  commitment:policy.terms.commitment,at,until:Math.min(record.body.until,at+120000),paymentsEnabled:false};
 const archive=seal({id:packet.proposal.id,roles,envelope:issue(body,host.signer)},passphrase);
 activate(ctx.folder,policy,at);
 return {archive,policy};
}
