import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {book,inbox} from './settlement-feed.mjs';
export async function settlementRead(client,certificate,fn){
 const valid=()=>assert(client.bounded&&client.verifiedServiceCertificate===hash(certificate),'Refresh the verified wallet view');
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
  const {count,total,required,roster,checkpoint}=await read('eth-observers','summary');
  const status={count,total,required,ready:!!roster,root,height:certificate.appHeight};
  if(checkpoint&&roster){
   const {anchorCheck}=await import('./indexed-settlement.mjs');
   const now=Math.floor(Date.now()/1000);
   if(now-checkpoint.anchor.time<1500){
    anchorCheck(roster,checkpoint,now);
    status.checkpoint=checkpoint;
   }
  }
  if(mode==='status')return status;
  const key=mode==='offers'?book:inbox(owner);
  const result=await read('direct-settlement','feed-'+key+(page===undefined?'':'-'+page));
  return {...status,feed:result};
}

const transient=e=>e?.retryIndexedRead===true||e?.name==='TimeoutError'||
 ['ECONNRESET','ETIMEDOUT','ECONNREFUSED','UND_ERR_SOCKET','EPIPE'].includes(e?.cause?.code??e?.code);

// A cached certificate may still be authentic after the gateway has dropped its root.
// Never apply this retry loop to a review, signature, payment, or broadcast.
export async function readDesk({wallet,owner,mode,page,cached,valid,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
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
 const recent=state=>Math.abs(Date.now()/1000-state.money.time)<60;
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
   return finish(next,next.settlementPage);
  }catch(e){
   guard();
   if(attempt>=2||!transient(e))throw e;
   await pause(300*(attempt+1));
  }
 }
}
