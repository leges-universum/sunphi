// A review is local to one unlocked wallet. No draft is broadcast or signed here.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {exact,hash,hex,integer} from './crypto.mjs';
import {getAddress,verifyMessage} from './ethers-v6.mjs';
import {units,quote} from './direct-market.mjs';
import {assets} from './exchange-ethereum.mjs';
import {trade,proofMessage,ticket} from './indexed-settlement.mjs';
import {spendPolicy} from './spend-protection.mjs';
import {paymentEnvelope} from './indexed-wallet-payment.mjs';

const address=a=>{
 const v=getAddress(a).toLowerCase();
 assert(BigInt(v)>0n&&!assets.some(t=>t.token===v),'Use a personal Ethereum address.');
 return v;
};
const fields=(v,list)=>exact(v,list.split(' '));
const operation=(id,kind)=>kind+'-'+hex(id);
export async function reviewTrade(owner,state,read,intent,seed){
 const now=integer(state.money.time,1),kind=intent.kind;
 const nonce=seed?hex(seed.nonce):randomBytes(32).toString('hex');
 let until=seed?integer(seed.until,now+5):now+240;
 assert(until<=now+300);
 const {roster,required,checkpoint}=await read('eth-observers','summary');
 if(['offer','request','reserve'].includes(kind)){
  assert(roster&&checkpoint,'Waiting for Ethereum observers.');
  const {anchorCheck}=await import('./indexed-settlement.mjs');
  anchorCheck(roster,checkpoint,now);
 }
 if(['offer','reserve','release'].includes(kind)){
  const guard=spendPolicy(state,owner);
  assert(!guard?.enabled&&!guard?.pending,'This wallet requires separate spending approval.');
 }
 const get=async(type,id)=>{
  const r=await read('direct-settlement',operation(id,type));
  assert(r&&r.id===id,'This item is no longer available.');
  return r;
 };
 let command,details;
 switch(kind){
 case 'offer':{
  fields(intent,'kind address total min max prices expires');
  const total=units(intent.total,6),min=units(intent.min,6),max=units(intent.max,6);
  assert(BigInt(min)<=BigInt(max)&&BigInt(max)<=BigInt(total),'Check the order limits.');
  const expires=integer(intent.expires,now+900);
  assert(expires<=now+604800);
  const prices={};
  for(const [name,price] of Object.entries(intent.prices)){
   const asset=assets.find(a=>a.symbol===name);
   assert(asset,'Unsupported token.');
   prices[name]=units(price,asset.decimals);
   quote({prices},name,min);quote({prices},name,max);
  }
  assert(Object.keys(prices).length,'Add a price.');
  let sum=0n;
  const inputs=[];
  const available=Object.entries(state.money.outputs).filter(([,v])=>v.owner===owner&&v.unlock<=now&&BigInt(v.value)>0n);
  available.sort(([a,x],[b,y])=>x.value===y.value?(a<b?-1:1):BigInt(x.value)>BigInt(y.value)?-1:1);
  for(const [id,coin] of available.slice(0,8)){
   inputs.push(hex(id));sum+=BigInt(coin.value);
   if(sum>=BigInt(total))break;
  }
  assert(sum>=BigInt(total),'Insufficient spendable funds in eight eligible outputs.');
  command={kind,total,min,max,prices,expires,address:address(intent.address),inputs:inputs.sort()};
  details={change:String(sum-BigInt(total))};break;
 }
 case 'request':{
  fields(intent,'kind address amount token lot');
  const {lot,token}=intent,l=await get('lot',lot),amount=units(intent.amount,6);
  const from=address(intent.address);
  assert(!l.closed&&l.expires>now&&l.seller!==owner&&l.address!==from);
  assert(assets.some(a=>a.symbol===token)&&Object.hasOwn(l.prices,token));
  assert(BigInt(amount)>=BigInt(l.min)&&BigInt(amount)<=BigInt(l.max)&&BigInt(amount)<=BigInt(l.remaining));
  command={kind,lot,token,amount,requestSeconds:900,due:quote(l,token,amount),address:from};
  details={seller:l.seller,to:l.address,price:l.prices[token]};break;
 }
 case 'reserve':case 'dismiss':{
  fields(intent,kind==='reserve'?'kind request checkpoint':'kind request');
  const request=intent.request,r=await get('request',request);
  assert(r.status==='open'&&[r.buyer,r.seller].includes(owner));
  // Transaction validity is inclusive. Request expiry is exclusive.
  until=Math.min(until,r.expires-1);
  assert(until>now+15,'Too little time for block inclusion.');
  if(kind==='reserve'){
   assert(owner===r.seller&&now<r.expires);
   const l=await get('lot',r.lot);
   assert(!l.closed&&l.seller===owner&&l.expires>now&&BigInt(l.remaining)>=BigInt(r.amount)&&l.address===r.to);
   assert(quote(l,r.token,r.amount)===r.due);
   const {anchorCheck}=await import('./indexed-settlement.mjs');
   // Refresh the anchor on initial review only. Confirm exactly what was reviewed.
   const selected=seed?seed.command.checkpoint:checkpoint;
   anchorCheck(roster,selected,now);
   command={kind,request,terms:hash(r),checkpoint:selected};
  }else command={kind,request};
  details=r;break;
 }
 case 'cancel':{
  fields(intent,'kind lot');
  const lot=intent.lot,l=await get('lot',lot);
  assert(l.seller===owner&&!l.closed);
  command={kind,lot};details={remaining:l.remaining};break;
 }
 case 'release':case 'appeal':{
  fields(intent,kind==='release'?'kind order':'kind order evidence');
  const order=intent.order,o=await get('order',order);
  if(kind==='release'){
   assert(o.status==='paid'&&o.seller===owner);
   command={kind,order,buyer:o.buyer,amount:o.amount,payment:hex(o.payment)};
  }else{
   assert([o.seller,o.buyer].includes(owner)&&['reserved','paid','review'].includes(o.status)&&!o.appeals?.[owner]&&now>=o.payBy);
   command={kind,order,evidence:hex(intent.evidence)};
  }
  details=o;break;
 }
 default:assert.fail('Unsupported exchange action.');
 }
 const action={type:trade,nonce,until,command};
 const message=command.address?proofMessage(owner,action):null;
 return structuredClone({owner,action,details,message,required});
}
export function signReviewed(key,config,review,fresh,proof){
 assert(key.signer?.asymmetricKeyType==='ml-dsa-44'&&key.publicKey===review.owner);
 assert.deepEqual(review,fresh,'Terms changed. Review again.');
 const action=structuredClone(review.action);
 if(review.message){
  assert(typeof proof==='string'&&/^0x[0-9a-fA-F]{130}$/.test(proof));
  assert.equal(review.message,proofMessage(key.publicKey,action));
  assert.equal(verifyMessage(review.message,proof).toLowerCase(),action.command.address,'Signature from a different Ethereum wallet.');
  action.command.proof=proof.toLowerCase();
 }else assert.equal(proof,null);
 const wire=paymentEnvelope(config,action,key);
 return {wire,id:ticket(key.publicKey,action)};
}
