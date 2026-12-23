// Consensus rules for the isolated replay domain. No RPC, signing key, production policy or broadcast.
import assert from 'node:assert/strict';
import {hash,hex,exact} from './crypto.mjs';
import {getAddress} from './ethers-v6.mjs';
import {units,decimal,route,quote,phiBand,verifyPacket} from './market.runtime.mjs';
import {terminal,outcome,storageKey} from './evidence.runtime.mjs';
const micro=n=>{assert(typeof n==='string'&&/^[1-9][0-9]{0,21}$/.test(n));return BigInt(n)};
const credit=(s,id,n)=>{
 const bal=BigInt(s.balances[id]??0)+n;
 assert(bal>=0n,'Insufficient spendable ΦX');s.balances[id]=String(bal);
};
// One isolated spendable ledger for native payments, additional node bonds and sales.
export function feeBudget(total,cap){
 const n=micro(total)/100n,limit=micro(cap);
 return n<limit?n:limit;
}
export function fillFee(pool,quantity){
 const total=BigInt(pool.initial),used=total-BigInt(pool.available),fee=BigInt(pool.budget);
 assert(quantity>0n&&used+quantity<=total);
 return String((used+quantity)*fee/total-used*fee/total);
}
export function initBook(s){
 s.additionalBonds={};s.pools={};s.asks={};s.fills={};s.consumed={};s.fees='0';s.references={};
 for(const [id,p] of Object.entries(s.policy.routes)){
  const r=route(id);
  assert(['1-USDC','1-USDT','1-DAI'].includes(id)&&p.scale===r.decimals&&p.scale===({USDC:6,USDT:6,DAI:18})[r.asset]);
  for(const addr of [p.contract,p.token])assert(addr===getAddress(addr)&&!/^0x0{40}$/.test(addr));
  assert(p.token!==p.contract&&/^0x[a-f0-9]{64}$/.test(p.code));
  assert(Number.isSafeInteger(p.floor)&&p.floor>=0);
  if(p.opening===null)continue;
  const n=units(p.opening,r.decimals);
  s.references[id]={value:decimal(n,r.decimals),kind:'opening',at:s.time,epoch:Math.floor(s.time/86400),history:[]};
 }
 assert(new Set(Object.values(s.policy.routes).map(x=>x.contract)).size===Object.keys(s.policy.routes).length);
 s.initial=String(Object.values(s.balances).reduce((a,b)=>a+micro(b),0n));
}
export function price(s,id){
 const ref=s.references[id];if(!ref)return null;
 const {min,max}=phiBand(ref.value,route(id).decimals);
 return {value:ref.value,min,max,source:ref.kind==='opening'?'opening':s.time-ref.at>3600?'historical':'current',
  last:structuredClone(ref.last??null),asOf:ref.at,pin:hash([s.network,id,ref.value,ref.at,ref.kind])};
}
function allowed(s,b){
 const ref=price(s,b.route);
 return ref&&b.pin===ref.pin&&b.expiry>s.time*1000&&phiBand(ref.value,route(b.route).decimals).allowed(b.price);
}
// One equal-weight observation per disjoint pair per completed UTC day.
// The anchor never follows a raw listing or a succession of small self trades.
export function roll(s){
 const epoch=Math.floor(s.time/86400);
 for(const [id,r] of Object.entries(s.references)){
  if(r.epoch===epoch)continue;
  const samples=[],seen=new Set(),scale=route(id).decimals;
  for(const k of Object.keys(s.fills).sort()){
   const {terms:f,result,closed}=s.fills[k];
   if(f.route!==id||result!=='paid'||Math.floor(closed/86400)!==r.epoch)continue;
   const parties=[f.seller,f.buyer,f.payer,f.recipient,...(s.fills[k].groups??[])];
   if(BigInt(f.quantity)<BigInt(s.policy.observationMinimum??'1000000'))continue;
   if(parties.some(w=>seen.has(w)))continue;
   parties.forEach(w=>seen.add(w));samples.push(units(f.price,scale));
  }
  if(samples.length>=3){
   samples.sort((a,b)=>a===b?0:a<b?-1:1);
   const m=samples[Math.floor((samples.length-1)/2)],old=units(r.value,scale);
   const cap=old/100n;
   const next=m>old+cap?old+cap:m<old-cap?old-cap:m;
   r.value=decimal(next,scale);r.kind='close';r.at=(r.epoch+1)*86400;
   r.history.push({at:r.at,value:r.value,pairs:samples.length});
   if(r.history.length>32)r.history.shift();
  }
  r.epoch=epoch;
 }
}
export function fillTerms(s,interest,ask,commitment,until,fee,start=s.time){
 assert(Number.isSafeInteger(start)&&start<=s.time&&s.time-start<=120);
 const a=s.asks[hex(ask)],b=a.packet.body,bid=verifyPacket(interest,s.network,s.time*1000);
 const p=s.policy.routes[b.route];
 assert(bid.action==='interest'&&bid.offer===ask&&bid.route===b.route&&bid.owner!==b.owner&&bid.address!==b.address);
 assert(bid.created<=start*1000&&bid.pin===b.pin&&bid.price===b.price&&bid.minimum===bid.size&&bid.expiry<=b.expiry&&bid.created>=b.created);
 assert(allowed(s,b)&&allowed(s,bid)&&!a.cancelled&&s.pools[a.pool].available!=='0','Expired, revoked or outside limits');
 const payment=units(quote(b,bid.size),p.scale);
 assert(Number.isSafeInteger(until)&&until>=s.time+300&&until<=s.time+86400);
 assert(hex(commitment)!=='0'.repeat(64));
 assert.equal(fee,fillFee(s.pools[a.pool],units(bid.size)),'Refresh the cumulative fee estimate');
 assert(!a.standing);
 assert(![b.address,bid.address].some(x=>[p.token,p.contract].includes(x)));
 return {network:s.network,ask,pool:a.pool,revision:a.revision,bid:hash(interest),seller:b.owner,buyer:bid.owner,
  payer:bid.address,recipient:b.address,route:b.route,token:p.token,contract:p.contract,code:p.code,chain:31337,floor:p.floor,
  quantity:String(units(bid.size)),payment:String(payment),price:b.price,fee,commitment,start,until};
}
export function applyBook(s,x,actors){
 const own=id=>assert(actors.length===1&&actors[0]===id);
 switch(x.kind){
 case 'transfer':{
  exact(x,['kind','owner','to','amount']);own(x.owner);
  assert(x.owner!==x.to&&/^[a-zA-Z0-9_-]{43,96}$/.test(x.to));
  const n=micro(x.amount);credit(s,x.owner,-n);credit(s,x.to,n);break;
 }
 case 'bond':{
  exact(x,['kind','owner','node','amount']);own(x.owner);
  assert(s.frame.positions.some(p=>p.owner===x.owner&&p.id===hex(x.node)));
  const n=micro(x.amount);credit(s,x.owner,-n);
  s.additionalBonds[x.node]=String(BigInt(s.additionalBonds[x.node]??0)+n);break;
 }
 case 'post':{
  exact(x,['kind','pool','revision','packet','total']);
  const b=verifyPacket(x.packet,s.network,s.time*1000);own(b.owner);
  assert(b.action==='sell'&&allowed(s,b)&&b.created<=s.time*1000&&Number.isSafeInteger(x.revision));
  const k=hash(x.packet),id=hex(x.pool);
  if(!s.pools[id]){
   assert(id===hash([s.network,b.owner,b.order])&&x.revision===1);
   const budget=feeBudget(x.total,s.policy.feeCap);
   assert(budget>0n);
   credit(s,b.owner,-micro(x.total)-budget);
   s.pools[id]={owner:b.owner,available:x.total,initial:x.total,budget:String(budget),feeLeft:String(budget),heads:{},closed:false};
  }
  const p=s.pools[id],last=p.heads[b.route];
  assert(p.owner===b.owner&&!p.closed&&p.initial===x.total&&units(b.size)<=BigInt(p.available));
  assert(!s.asks[k]&&!s.consumed[b.order]&&x.revision===(last?s.asks[last].revision+1:1));
  if(last)s.asks[last].cancelled=true;
  p.heads[b.route]=k;s.consumed[b.order]=true;
  s.asks[k]={packet:x.packet,standing:null,pool:id,revision:x.revision,available:String(units(b.size)),cancelled:false};break;
 }
 case 'cancel':{
  const p=s.pools[hex(x.pool)];own(p.owner);assert(!p.closed);
  for(const k of Object.values(p.heads))s.asks[k].cancelled=true;
  credit(s,p.owner,BigInt(p.available)+BigInt(p.feeLeft));p.feeLeft='0';p.closed=true;p.available='0';break;
 }
 case 'reserve':{
  exact(x,['kind','terms','interest']);
  const f=x.terms;
  assert.deepEqual(actors,[f.seller,f.buyer]);
  assert.deepEqual(f,fillTerms(s,x.interest,f.ask,f.commitment,f.until,f.fee,f.start));
  const p=s.pools[f.pool],a=s.asks[f.ask],n=micro(f.quantity),minimum=units(a.packet.body.minimum);
  assert([p,a].every(o=>BigInt(o.available)===n||BigInt(o.available)>=n+minimum),'Lot unavailable or dust');
  const recent=Object.values(s.fills).filter(v=>v.terms.buyer===f.buyer&&v.terms.start>s.time-3600);
  assert(recent.filter(v=>!v.result).length<3&&recent.filter(v=>['unfunded','refunded'].includes(v.result)).length<3,'Reservation limit');
  for(const id of [f.commitment,f.bid,x.interest.body.order]){assert(!s.consumed[id]);s.consumed[id]=true}
  for(const o of [p,a])o.available=String(BigInt(o.available)-n);
  assert(BigInt(p.feeLeft)>=BigInt(f.fee));p.feeLeft=String(BigInt(p.feeLeft)-BigInt(f.fee));
  s.fills[hash(f)]={terms:f,result:null,reservedAt:s.height};
  if(s.controls)s.fills[hash(f)].groups=[s.controls.groups[f.seller],s.controls.groups[f.buyer]];break;
 }
 case 'confirm':{
  exact(x,['kind','id','signature']);
  const item=s.fills[hex(x.id)];
  assert(item&&!item.result&&!item.confirmed&&!item.locked);
  own(item.terms.buyer);
  item.confirmed={at:s.time,height:s.height,signature:hash(x.signature)};
  break;
 }
 case 'observe':{
  exact(x,['kind','id','proof']);
  const item=s.fills[hex(x.id)],h=x.proof.header;
  assert(item&&!item.result&&!item.locked&&!actors.length);
  assert(h.time<=s.time&&s.time-h.time<=60);
  assert.equal(outcome(item.terms,x.proof,s.policy),'locked');
  remember(s,h);
  item.locked={height:h.height,time:h.time,proof:hash(x.proof)};
  break;
 }
 case 'finish':{
  exact(x,['kind','id','proof']);assert(!actors.length);
  const item=s.fills[hex(x.id)];assert(item&&!item.result);
  assert(x.proof.header.time<=s.time);
  const f=item.terms,r=terminal(f,x.proof,s.policy);
  if(item.locked)assert(x.proof.header.height>item.locked.height&&x.proof.header.time>=item.locked.time&&r!=='unfunded');
  remember(s,x.proof.header);
  const paid=r==='paid';
  credit(s,paid?f.buyer:f.seller,micro(f.quantity));
  if(paid){
   s.fees=String(BigInt(s.fees)+BigInt(f.fee));
   s.references[f.route].last={at:s.time,price:f.price};
  }else credit(s,f.seller,BigInt(f.fee));
  Object.assign(item,{result:r,closed:s.time,proof:hash(x.proof)});break;
 }
 default:throw Error('Unknown book action');
 }
}
export function checkSupply(s){
 let sum=BigInt(s.fees);
 for(const b of Object.values(s.balances)){assert(BigInt(b)>=0n);sum+=BigInt(b)}
 for(const held of Object.values(s.additionalBonds))sum+=micro(held);
 for(const p of Object.values(s.pools))sum+=BigInt(p.available)+BigInt(p.feeLeft);
 for(const {terms:f,result} of Object.values(s.fills))if(!result)sum+=micro(f.quantity)+BigInt(f.fee);
 assert.equal(String(sum),s.initial);
 const bonded=s.frame.positions.reduce((v,p)=>v+BigInt(p.posted),0n);
 assert(sum+bonded<=BigInt(s.frame.supply),'Collateral cannot back offers');
}
export function ranked(s,id,quantity,offset=0,limit=5){
 assert(Number.isSafeInteger(offset)&&offset>=0&&[3,5].includes(limit));
 const scale=route(id).decimals,rows=[],pools=new Set();let available=0n;
 for(const [key,a] of Object.entries(s.asks)){
  const b=a.packet.body;
  if(a.cancelled||b.route!==id||!allowed(s,b))continue;
  const p=s.pools[a.pool],n=BigInt(a.available)<BigInt(p.available)?BigInt(a.available):BigInt(p.available);
  if(n<units(b.minimum))continue;
  assert(!pools.has(a.pool));pools.add(a.pool);available+=n;
  let subtotal=null;
  if(quantity)try{const q=units(quantity);if([p,a].every(o=>BigInt(o.available)===q||BigInt(o.available)>=q+units(b.minimum)))subtotal=quote(b,quantity)}catch{}
  rows.push({key,standing:a.standing,feeLeft:p.feeLeft,available:decimal(n),other:decimal(BigInt(p.available)>BigInt(a.available)?p.available:a.available),revision:a.revision,subtotal,packet:structuredClone(a.packet)});
 }
 rows.sort((a,b)=>Number(!!b.subtotal)-Number(!!a.subtotal)||phiBand('1',scale).sort(a.packet.body,b.packet.body)||(a.key<b.key?-1:1));
 return {height:s.height,reference:price(s,id),available:decimal(available),total:rows.length,rows};
}
export function offers(s,id,quantity,offset=0,limit=5){
 const book=ranked(s,id,quantity,offset,limit);
 book.rows=book.rows.slice(offset,offset+limit);return book;
}
function remember(s,h){
 const key=String(h.height),root=hash(h);
 s.checkpoints??={};assert(!s.checkpoints[key]||s.checkpoints[key]===root,'Inconsistent finalized header');
 s.checkpoints[key]=root;
}
export function recovery(s,id){
 const {terms:f,result,confirmed,locked,proof,closed}=s.fills[hex(id)];
 return {id,terms:structuredClone(f),slot:storageKey(f),confirmed:confirmed??null,locked:locked??null,proof:proof??null,closed:closed??null,
  status:result??(s.time>=f.until?'Evidence required':locked?'Locked':confirmed?'Awaiting evidence':'Reserved')};
}
