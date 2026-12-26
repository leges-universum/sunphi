// Independent of setup, consensus, transfers and software installation.
import assert from 'node:assert/strict';
import {writeFileSync,renameSync} from 'node:fs';
import {exact,hex,verify,hash} from './crypto.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';

export const op='DUEBYTE_HOST_OBSERVATION_V1';
export const readOp=op+'/owner';
export const ageLimit=300000;
const version=x=>typeof x==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(x);
export function validate(packet,network,now=Date.now()){
 exact(packet,['key','body','signature']);
 const {body:b,key,signature}=packet;
 exact(b,['domain','network','node','version','at','ramTotal','ramAvailable','total','free','volume','host','audience']);
 assert(b.domain===op&&b.network===network&&version(b.version));
 assert(typeof key==='string'&&key.length===43&&hex(b.node)===paymentWorkerId(network,key));
 hex(b.host);hex(b.volume);hex(b.audience);
 for(const k of ['at','ramTotal','ramAvailable','total','free'])assert(Number.isSafeInteger(b[k])&&b[k]>=0);
 assert(b.at<=now+15000&&now-b.at<ageLimit&&b.ramTotal>0&&b.total>0&&b.ramAvailable<=b.ramTotal&&b.free<=b.total);
 assert(verify(b,signature,key));
 return b;
}
export function health(network,dir){
 const items=new Map();
 let second=0,count=0;
 function prune(now){
  for(const [node,{body:{at}}] of items)if(now-at>=ageLimit||at>now+15000)items.delete(node);
 }
 let busy=false,next=0;
 const known=new Map();
 async function accept(data,allowed,now=Date.now()){
  if(Math.floor(now/1000)!==second){second=Math.floor(now/1000);count=0;}
  assert(network&&++count<=24);
  if(data.operation===readOp){
   exact(data,['operation','query','key','signature']);
   const {query:q,key,signature}=data;
   exact(q,['domain','network','node','at','nonce']);
   assert(q.domain===readOp&&network===q.network&&Number.isSafeInteger(q.at)&&Math.abs(now-q.at)<30000);
   hex(q.nonce);
   prune(now);
   const row=items.get(hex(q.node));
   if(!row||row.body.audience!==hash({domain:readOp,network,node:q.node,key})||!verify(q,signature,key))return {packet:null};
   return {packet:row};
  }
  exact(data,['operation','packet']);assert(data.operation===op);
  const b=validate(data.packet,network,now);
  if(!allowed(b.node)&&!(known.get(b.node)>now)){
   assert(!busy&&now>=next&&typeof allowed.prove==='function');
   busy=true;next=now+500;
   try{await allowed.prove(b.node,data.packet.key);}finally{busy=false;}
   for(const [id,expires] of known)if(expires<=now)known.delete(id);
   assert(known.size<1024);
   known.set(b.node,now+300000);
  }
  prune(now);
  const old=items.get(b.node);
  if(old&&old.body.at+15000>b.at)return {accepted:false};
  assert(old||items.size<1024);
  items.set(b.node,data.packet);
  if(dir){
   // Private operator bridge. Never serialize these fields into GET /server-versions.
   const path=dir+'/observations.json';
   const tmp=path+'.new';
   writeFileSync(tmp,JSON.stringify([...items.values()]),{mode:0o600});
   renameSync(tmp,path);
  }
  return {accepted:true};
 }
 function versions(latest,now=Date.now()){
  prune(now);
  const result={};
  for(const [node,{body:b}] of items){
   let state='check-failed';
   if(version(latest)){
    const delta=b.version.split('.').map((v,i)=>Number(v)-Number(latest.split('.')[i])).find(n=>n!==0);
    if(delta===undefined)state='current';
    else if(delta<0)state='available';
   }
   result[node]={version:b.version,state,checkedAt:b.at};
  }
  return result;
 }
 return {accept,versions};
}
