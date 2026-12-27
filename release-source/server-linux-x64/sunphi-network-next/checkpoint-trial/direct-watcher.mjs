// Serialized, replay-safe sweeps. The fixture clock advances independently of Home.
import {hash} from './crypto.mjs';
import assert from 'node:assert/strict';
export function watcher({read,submit,readers,now}){
 assert(readers.length===2);
 let busy=false;
 async function attest(at,order,anchor=false){
  const {scope}=await read();
  const results=await Promise.allSettled(readers.map(fn=>fn({scope,order,at,anchor})));
  if(results.some(r=>r.status!=='fulfilled'||r.value.unavailable))return 'unavailable';
  const [a,b]=results.map(r=>r.value);
  if(a.pending&&b.pending)return 'pending';
  if(!a.body||!b.body||hash(a.body)!==hash(b.body))return 'disagreement';
  assert(a.body.scope===scope&&a.body.at===at);
  await submit({body:a.body,proofs:[a.proof,b.proof]});
  return a.body.action.kind;
 }
 async function sweep(){
  if(busy)return;
  busy=true;
  try{
   const at=now(),out={};
   const before=await read();
   if(at<before.now||at>before.now&&await attest(at)!=='clock')return {offline:true};
   for(const order of Object.values((await read()).orders)){
    if(['reserved','checking'].includes(order.status))out[order.id]=await attest(at,order);
   }
   if(!before.anchor||at-before.anchor.at>=15){
    try{out.checkpoint=await attest(at,null,true)}catch{out.checkpoint='unavailable'}
   }
   return out;
  }finally{busy=false}
 }
 return {sweep,anchor:()=>attest(now(),null,true),start(onError){
  const timer=setInterval(()=>sweep().catch(onError),4000);return ()=>clearInterval(timer);
 }};
}
