// Ephemeral diagnostic messages only. No address, IP, login, path or credential.
// This domain is disjoint from admission, balance proofs and wallet consents.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {resources,publishConnected} from './connected-health.mjs';
import {hash,hex,sign,verify,exact} from './crypto.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
import {readRewardIdentity} from './reward-identity.mjs';
import {rpc} from './client.mjs';

export const statusOp='DUEBYTE_SETUP_PROGRESS_V1';
export const lookup=(network,node,audience)=>hash({domain:statusOp,network,node,audience});
export const audienceFor=(network,node,wallet)=>hash({domain:statusOp+'/recipient',network,node,wallet});
export function checkProgress(packet,network,id,now=Date.now()){
 exact(packet,['body','key','signature']);
 const {body:b,key,signature}=packet;
 exact(b,['domain','network','id','node','audience','at','version','stage','current','total','ramUsed','ramTotal','free','disk']);
 assert.equal(id,lookup(network,b.node,hex(b.audience)));
 assert(b.domain===statusOp&&b.network===network&&b.id===hex(id));
 assert(typeof key==='string'&&key.length===43&&b.node===paymentWorkerId(network,key));
 assert(['snapshot','archive','catchup','connecting','registration','closed','attention'].includes(b.stage));
 assert(typeof b.version==='string'&&/^0\.3\.\d{1,6}$/.test(b.version));
 for(const field of ['at','current','total','ramUsed','ramTotal','free','disk'])assert(Number.isSafeInteger(b[field])&&b[field]>=0);
 assert(b.at<=now+15000&&now-b.at<=90000&&b.free<=b.disk&&b.ramUsed<=b.ramTotal);
 assert(verify(b,signature,key));
 return b;
}
export function progressRelay(network){
 const cache=new Map();let second=0,count=0;
 return (query,now=Date.now())=>{
  assert(network&&query.operation===statusOp);
  const id=hex(query.id);
  if(Object.hasOwn(query,'packet')){
   exact(query,['operation','id','packet']);
   if(Math.floor(now/1000)!==second){count=0;second=Math.floor(now/1000);}
   assert(++count<=32);
   const b=checkProgress(query.packet,network,id,now);
   const old=cache.get(id);
   if(old&&old.body.at>=b.at)return {accepted:false};
   cache.delete(id);
   if(cache.size>=1024)cache.delete(cache.keys().next().value);
   cache.set(id,structuredClone(query.packet));
   return {accepted:true};
  }
  exact(query,['operation','id']);
  const packet=cache.get(id);
  if(packet&&now-packet.body.at>90000)cache.delete(id);
  return {packet:cache.get(id)??null};
 };
}
export function stageFor(info,anchor){
 const b=info.bootstrap??{},h=info.height;
 const n=x=>Number.isSafeInteger(x)&&x>0?x:0;
 if(info.phase==='ready'){
  const status=info.invitation?.status;
  const stage=status==='Waiting for network registration'?'closed':status==='Wallet linking needs attention'?'attention':'registration';
  return {stage,current:n(h),total:n(h)};
 }
 if(h)return {stage:'catchup',current:n(h),total:Math.max(n(anchor),n(h))};
 if(b.phase==='preparing-archive')return {stage:'archive',current:n(b.verifiedThrough),total:n(b.height)||n(anchor)};
 if(['snapshot','verifying','downloading'].includes(b.phase))return {stage:'snapshot',current:n(b.received),total:n(b.total)};
 return {stage:'connecting',current:0,total:0};
}
export function statusPublisher(p,state,anchor,version){
 const network=hash(p.config),work=readRewardIdentity(state,p.config.chainId).work;
 const node=paymentWorkerId(network,work.publicKey);
 let next=0,nextHealth=0,busy=false;
 return async info=>{
  const at=Date.now();
  if(busy)return;
  if(info.invitation?.status==='Wallet connected'){
   if(info.phase!=='ready'||at<nextHealth||info.invitation.node!==node)return;
   busy=true;nextHealth=at+20000;
   try{
    const {wallet}=JSON.parse(readFileSync(join(state,'requested-recipient.json')));
    if(wallet!==info.invitation.verifiedRecipient)return;
    const replies=await publishConnected(p,state,network,node,work,version,wallet);
    if(replies.some(r=>r.value?.response?.value&&JSON.parse(Buffer.from(r.value.response.value,'base64')).accepted))
      nextHealth=at+75000+Math.floor(Math.random()*15000);
   }finally{busy=false;}
   return;
  }
  if(at<next)return;
  busy=true;next=at+20000;
  try{
   const {wallet}=JSON.parse(readFileSync(join(state,'requested-recipient.json')));
   const audience=audienceFor(network,node,wallet),id=lookup(network,node,audience);
   const {ramTotal,ramAvailable,free,total}=resources(state);
   const body={domain:statusOp,network,id,node,audience,at,version,...stageFor(info,anchor),
    ramTotal,ramUsed:ramTotal-ramAvailable,free,disk:total};
   const packet={body,key:work.publicKey,signature:sign(body,work.privateKey)};
   const data=Buffer.from(JSON.stringify({operation:statusOp,id,packet})).toString('hex');
   await Promise.allSettled(p.rpcServers.slice(0,2).map(url=>rpc(url,'abci_query',{path:'/work',data})));
  }finally{busy=false;}
 };
}
