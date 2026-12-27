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
 const root=certificate.appHash;
 return settlementRead(client,certificate,async read=>{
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
 });
}
