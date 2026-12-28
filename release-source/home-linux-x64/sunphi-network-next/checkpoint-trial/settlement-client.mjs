import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {book,inbox} from './settlement-feed.mjs';
export async function settlementRead(client,certificate,fn){
 const valid=()=>{assert(client.bounded);if(client.verifiedServiceCertificate!==hash(certificate))throw new CertificateChanged('Refresh the verified wallet view')};
 valid();
 const root=certificate.appHash;
 return boundedHttpQuery(client.bounded.url).withLease(root,async query=>{
  const read=async(type,id)=>{
   valid();
   const request={type,id};
   const response=await query(request,root);
   valid();
   const result=verifyBoundedQuery(response,request,root,hash(client.config));
   assert(result.height===certificate.appHeight&&!result.isolatedIssuance);
   return result.data;
  };
  const report=await fn(read);
  valid();return report;
 });
}
export async function settlementView(client,certificate,owner,mode,page){
 assert(['offers','inbox','status'].includes(mode));
 assert(page===undefined||Number.isSafeInteger(page)&&page>=0);
 return settlementRead(client,certificate,read=>readPage(read,certificate,owner,mode,page));
}

// Called while the verified wallet and its signer proof still hold the same read lease.
export async function readLeasedPage(query,certificate,configHash,owner,options,state){
 const read=async(type,id)=>{
  const request={type,id};
  const response=await query(request,certificate.appHash);
  const result=verifyBoundedQuery(response,request,certificate.appHash,configHash);
  assert(result.height===certificate.appHeight&&!result.isolatedIssuance);
  return result.data;
 };
 // Only internal callers can supply a function. No signing or broadcast under a lease.
 if(typeof options==='function')return options(state,read);
 return readPage(read,certificate,owner,options.mode,options.page);
}

async function readPage(read,certificate,owner,mode,page){
  assert(['offers','inbox','status'].includes(mode));
  assert(page===undefined||Number.isSafeInteger(page)&&page>=0);
  const root=certificate.appHash;
  const work=[read('eth-observers','summary')];
  if(mode!=='status'){
   const key=mode==='offers'?book:inbox(owner);
   work.push(read('direct-settlement','feed-'+key+(page===undefined?'':'-'+page)));
  }
  const replies=await Promise.allSettled(work);
  for(const reply of replies)if(reply.status==='rejected')throw reply.reason;
  const {count,total,required,roster,checkpoint}=replies[0].value;
  const status={count,total,required,ready:!!roster,root,height:certificate.appHeight};
  if(checkpoint&&roster){
   const {anchorCheck}=await import('./indexed-settlement.mjs');
   const now=Math.floor(Date.now()/1000);
   if(now-checkpoint.anchor.time<1500){
    anchorCheck(roster,checkpoint,now);
    status.checkpoint=checkpoint;
   }
  }
  return mode==='status'?status:{...status,feed:replies[1].value};

}

const transient=e=>e?.retryIndexedRead===true||e?.name==='TimeoutError'||
 ['ECONNRESET','ETIMEDOUT','ECONNREFUSED','UND_ERR_SOCKET','EPIPE'].includes(e?.cause?.code??e?.code);

// A cached certificate may still be authentic after the gateway has dropped its root.
// Never apply this retry loop to a review, signature, payment, or broadcast.
export async function readDesk({wallet,owner,mode,page,cached,valid,remember,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 const {assertBoundedWalletView}=await import('./research/bounded-wallet-view.mjs');
 const {client}=wallet;
 const guard=()=>assert(valid()&&owner===wallet.key.publicKey,'Wallet changed.');
 guard();
 assert(['offers','inbox','status'].includes(mode));
 assert(page===undefined||Number.isSafeInteger(page)&&page>=0);
 const verified=({state,certificate})=>{
  guard();
  assert(hash(certificate)===client.verifiedServiceCertificate);
  assertBoundedWalletView(state,certificate,client.config,owner);
 };

 const finish=({state,certificate},report)=>{
  guard();
  assert(recent(state),'Refresh the verified wallet view');
  assert(hash(certificate)===client.verifiedServiceCertificate);
  assert(report.root===certificate.appHash&&report.height===certificate.appHeight);
  return report;
 };
 if(cached&&hash(cached.certificate)===client.verifiedServiceCertificate&&recent(cached.state)){
  verified(cached);
  try{
   const data=await settlementView(client,cached.certificate,owner,mode,page);
   if(recent(cached.state))return finish(cached,data);
  }catch(e){if(!transient(e))throw e}
 }
 for(let attempt=0;;attempt++){
  guard();
  try{
   const next=await wallet.view({settlementPage:{mode,page}});
   verified(next);
   const report=finish(next,next.settlementPage);
   remember?.(next);
   return report;
  }catch(e){
   guard();
   if(attempt>=2||!transient(e))throw e;
   await pause(300*(attempt+1));
  }
 }
}

// Only deduplicate in-flight reads. A refresh always verifies a new proof.
// Neither this snapshot nor this queue is used for review or confirmation.
const desks=new WeakMap();
export async function loadDesk({wallet,epoch,owner,mode,page,valid,snapshot,exclusive}){
 assert(['offers','inbox','status'].includes(mode));
 assert(page===undefined||Number.isSafeInteger(page)&&page>=0);
 const client=wallet.client;
 let desk=desks.get(wallet);
 if(!desk||desk.epoch!==epoch||desk.owner!==owner){
  desk={epoch,owner,inflight:new Map(),last:null};
  desks.set(wallet,desk);
 }
 const guard=()=>assert(valid()&&desks.get(wallet)===desk&&wallet.key.publicKey===owner,'Wallet changed.');
 guard();
 const key=JSON.stringify([mode,page]);
 const current=()=>{
  guard();
  const {view,checkedAt,error}=snapshot();
  if(error)return null;
  for(const entry of [{view,checkedAt},desk.last]){
   if(!entry?.view?.certificate||!entry.checkedAt)continue;
   const age=Date.now()-entry.checkedAt;
   if(age>=0&&age<12000&&recent(entry.view.state)&&
      hash(entry.view.certificate)===client.verifiedServiceCertificate)return entry.view;
  }
  return null;
 };
 const run=async()=>{
  let missed;
  const fast=async()=>{
   const cached=current();
   if(!cached||cached.certificate.appHash===missed)return;
   try{
    const result=await cachedPage({wallet,owner,mode,page,cached,valid});
    guard();
    if(result&&current()===cached)return result;
   }catch(e){
    guard();
    if(!transient(e)&&!(e instanceof CertificateChanged))throw e;
   }
   missed=cached.certificate.appHash;
  };
  // A pinned lease is independent of the mutable sync cursor. A concurrent
  // refresh may replace its certificate, in which case discard the whole read.
  const ready=await fast();
  if(ready)return ready;
  return exclusive(async()=>{
   guard();
   const newer=await fast();
   if(newer)return newer;
   return readDesk({wallet,owner,mode,page,valid,remember:next=>{
    desk.last={view:{state:next.state,certificate:next.certificate},checkedAt:Date.now()};
   }});
  });
 };
 let task=desk.inflight.get(key);
 if(!task){
  assert(desk.inflight.size<8,'Exchange list queue full.');
  task=run().finally(()=>desk.inflight.delete(key));
  desk.inflight.set(key,task);
 }
 const report=await task;
 guard();
 return report;
}

const recent=state=>Math.abs(Date.now()/1000-state.money.time)<60;
class CertificateChanged extends Error {}
async function cachedPage({wallet,owner,mode,page,cached,valid}){
 const {client}=wallet;
 const {assertBoundedWalletView}=await import('./research/bounded-wallet-view.mjs');
 const {state,certificate}=cached;
 const check=()=>{
  assert(valid()&&owner===wallet.key.publicKey,'Wallet changed.');
  if(hash(certificate)!==client.verifiedServiceCertificate)throw new CertificateChanged();
  assertBoundedWalletView(state,certificate,client.config,owner);
 };
 check();
 const report=await settlementView(client,certificate,owner,mode,page);
 check();
 assert(report.root===certificate.appHash&&report.height===certificate.appHeight);
 if(recent(state))return report;
}
