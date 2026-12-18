import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {decimal,issuer,signPayment} from './vault.mjs';

export function signRequest(q,order){
 return {type:'RAMPS_SIGN_TRANSACTION',transaction:{
   chain:'stellar',asset:'USDC',tokenAddress:'USDC',requiredNetwork:'testnet',issuer,
   to:q.to,...(q.memo===null?{}:{memo:q.memo}),amount:decimal(BigInt(q.input),7)},order};
}
// A screen may request a signature, never authorise it. The locally reviewed
// offer is supplied by the authenticated Home action, not by the screen.
export function signReviewedCash(key,q,event,position,now){
 const order=hash(q);
 assert(q.route==='cash'&&q.environment==='simulation'&&event.origin===q.origin&&
   event.origin==='https://cash.duebyte.invalid','Unapproved signing origin');
 const expected=signRequest(q,order);
 const tx=event.data?.transaction;
 const data=tx?.requiredNetwork==='testnet'&&!Object.hasOwn(tx,'issuer')?
  {...event.data,transaction:{...tx,issuer}}:event.data;
 assert(hash(expected)===hash(data),'Different payment request');
 const {to,amount,memo}=event.data.transaction;
 const reviewed={...q.stellar,to:q.to,amount:decimal(BigInt(q.input),7),memo:q.memo,expires:q.expires,fee:q.networkFee,origin:q.origin,order};
 return signPayment(key,reviewed,{...reviewed,to,amount,memo:memo??null},position,now);
}
