// Outbound-only observer. No API for requesting signatures, changing an
// order, signing a wallet payment or submitting an Ethereum transaction.
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {hash,sign,integer} from './crypto.mjs';
import {attest,anchorCheck} from './indexed-settlement.mjs';
import {observerWorker} from './observer-worker.mjs';
import {openQueue} from './observer-queue.mjs';
import {openIndex} from './ethereum-index.mjs';
import {identity} from './observer-identity.mjs';
import {localLedger} from './observer-ledger.mjs';
import {selectSources,pacedSources} from './observer-pool.mjs';
import {observationReaders,header} from './exchange-ethereum.mjs';
import {tag} from './receipt-block.mjs';

export function service({ledger,id,queue,index,seat,pool,clock=()=>Math.floor(Date.now()/1000)}){
 const {key,enrollment}=id,who=key.publicKey;
 const providers=pacedSources(()=>observationReaders(AbortSignal.timeout(95000),true,seat));
 const choose=pool??(now=>selectSources(now,0,providers()));
 let recent=null,attempt=0,active=false;
 async function tick(){
  assert(!active);
  active=true;
  try{
   const state=await ledger.summary(),now=integer(clock(),1);
   const own=state.bindings.find(v=>v.validator===enrollment.registration.body.validator);
   if(!own)return 'unregistered';
   assert.deepEqual(own,enrollment.registration.body);
   const {roster,checkpoint}=state;
   if(!roster)return 'waiting';
   assert(roster.members.some(m=>m.observer===who));
   const page=await ledger.page(queue.cursor());
   if(page&&!queue.record(page))return 'catching up';
   const worker=source=>observerWorker({key:who,loadCommitted:ledger.loadCommitted,index,
    pool:source,offset:seat,clock,signBody:body=>sign(body,key.privateKey)});
   const publish=async result=>{
    const digest=hash(result);
    if(recent===digest&&clock()-attempt<60)return 'pending';
    const status=await ledger.submit({type:attest,observation:result});
    recent=digest;attempt=clock();
    return status;
   };
   const anchor=checkpoint?.anchor;
   if(!anchor||now-anchor.time>760){
    const source=await choose(now);
    const height=Math.floor(source.final.height/16)*16;
    if(!anchor||height>anchor.number){
     const expected=await header(source.readers[0],tag(height));
     if((!anchor||expected.time>=anchor.time+60)&&now-expected.time<=1500){
      const vote=await worker(async()=>source)({orderId:null,expected});
      assert(vote.result.body.roster===hash(roster));
      const status=await publish(vote.result);
      if(status==='admitted')return status;
     }
    }
   }
   const orderId=queue.next();
   if(!orderId||!checkpoint)return 'idle';
   const {order,roster:pinned}=await ledger.loadCommitted(orderId);
   if(order.status!=='reserved'||!pinned.members.some(m=>m.observer===who)){
    queue.drop(orderId);return 'completed';
   }
   anchorCheck(roster,checkpoint,clock());
   const expected={height:anchor.number,hash:'0x'+anchor.hash,time:anchor.time};
   if(expected.height-order.anchor.number>=9000){
    queue.checked(orderId,now);return 'review required';
   }
   try{
    const vote=await worker(choose)({expected,orderId});
    return vote.result?await publish(vote.result):vote.state;
   }finally{queue.checked(orderId,now)}
  }finally{active=false}
 }
 return tick;
}
async function main(){
 process.umask(0o077);
 const [mode,s,r,q]=process.argv.slice(2);
 assert(['check','register','run'].includes(mode)&&process.argv.length===6);
 const seat=integer(Number(s)),id=identity('observer.json');
 const {config}=JSON.parse(readFileSync(new URL('../../connection-profile.json',import.meta.url)));
 const ledger=localLedger(config,Number(r),Number(q),id);
 const summary=await ledger.summary();
 const {validator}=id.enrollment.registration.body;
 const registered=summary.bindings.find(b=>b.validator===validator);
 if(registered)assert.deepEqual(registered,id.enrollment.registration.body);
 if(mode==='check'){
  console.log(JSON.stringify({seat,registered:!!registered,count:summary.count,required:summary.required}));
  return;
 }
 if(mode==='register'){
  assert(!registered);
  console.log(await ledger.submit(id.enrollment));
  return;
 }
 assert(registered);
 const queue=openQueue('queue.sqlite',id.key.publicKey),index=openIndex('ethereum.sqlite');
 const tick=service({ledger,id,queue,index,seat});
 let last;
 while(true){
  let result;
  try{result=await tick()}catch{result='observation held'}
  if(result!==last){console.log(result);last=result}
  await sleep(['syncing','completed','catching up'].includes(result)?1500:result==='idle'?42000:17000);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main().catch(()=>{console.error('Observer unavailable. Verify local identity, service and committed ledger.');process.exitCode=1});
}
