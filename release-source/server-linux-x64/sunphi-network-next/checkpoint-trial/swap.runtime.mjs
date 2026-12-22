// Isolated DueByte lock model. Never registered with the network interpreter.
import assert from 'node:assert/strict';
import {hash,hex,verify,digest,exact} from './crypto.mjs';
import {getAddress} from './ethers-v6.mjs';
const valid=n=>{assert(typeof n==='string'&&/^[1-9][0-9]{0,21}$/.test(n));return BigInt(n)};
export const swapPolicy=Object.freeze({chain:31337,asset:'USDC',broadcast:false,activation:null});
export function bind(fill,proofs,env,now){
 exact(fill,['domain','network','order','nonce','seller','buyer','payer','recipient','asset','chain','token','contract','quantity','price','payment','fee','commitment','short','long']);
 assert(fill.domain==='DueByte/isolated-swap/1'&&fill.network===hex(env.network)&&hex(fill.order)&&hex(fill.nonce)&&hex(fill.commitment));
 assert(fill.asset===swapPolicy.asset&&fill.chain===swapPolicy.chain&&fill.token===env.token&&fill.contract===env.contract);
 for(const a of [fill.payer,fill.recipient,fill.token,fill.contract])assert(getAddress(a)===a&&!/^0x0{40}$/.test(a));
 assert(new Set([fill.payer,fill.recipient,fill.contract,fill.token]).size===4&&fill.seller!==fill.buyer);
 assert(valid(fill.quantity)*valid(fill.price)===valid(fill.payment)*1000000n);
 assert(valid(fill.fee)<=valid(fill.quantity)/100n);
 assert([now,fill.short,fill.long].every(Number.isSafeInteger)&&fill.short>=now+120&&fill.short<=now+3600&&fill.long>=fill.short+600&&fill.long<=now+86400);
 for(const k of ['seller','buyer'])assert(verify(fill,proofs[k],fill[k]));
 return hash(fill);
}
export function ledger(env,owner,balance){
 assert(env.chain===31337&&env.isolated===true);
 const balances=new Map([[owner,valid(balance)]]),locks=new Map(),used=new Set(),book=new Map();
 const free=who=>balances.get(who)??0n;
 const credit=(who,n)=>balances.set(who,free(who)+n);
 const locked=id=>{const row=locks.get(id);assert(row?.state==='locked');return row};
 function evidence(id,readings,state){
  const f=locked(id).fill;
  assert(Array.isArray(readings)&&readings.length===2&&readings[0].source!==readings[1].source);
  const block=hex(readings[0].block);
  for(const row of readings){
   assert(env.sources.includes(row.source)&&row.block===block);
   assert.deepEqual(row.lock,{id,chain:f.chain,token:f.token,contract:f.contract,payer:f.payer,recipient:f.recipient,
    amount:f.payment,commitment:f.commitment,until:f.short,state,finalized:true});
  }
 }
 const api={
  free,
  // Local maker reserves a single lot. No live wallet balance is accepted.
  list(order,total,minimum,price,expires){
   const n=valid(total);assert(hex(order)&&!book.has(order)&&free(owner)>=n&&valid(minimum)<=n&&valid(price)&&Number.isSafeInteger(expires));
   book.set(order,{remaining:n,min:valid(minimum),price,expires});credit(owner,-n);
  },
  cancel(order){const o=book.get(order);assert(o&&o.remaining);credit(owner,o.remaining);o.remaining=0n},
  reserve(f,proofs,now){
   const id=bind(f,proofs,env,now),size=valid(f.quantity),o=book.get(f.order);
   assert(f.seller===owner&&o&&now<o.expires&&o.price===f.price&&size>=o.min&&size<=o.remaining);
   assert(o.remaining===size||o.remaining-size>=o.min);
   assert(!locks.has(id)&&!used.has(f.commitment)&&!used.has(f.nonce)&&f.nonce!==f.commitment);
   assert(free(owner)>=valid(f.fee),'Insufficient maker fee budget');
   credit(owner,-valid(f.fee));o.remaining-=size;
   used.add(f.commitment);used.add(f.nonce);
   locks.set(id,{fill:structuredClone(f),state:'locked'});return id;
  },
  acceptEvidence(id,readings,now){
   const {fill:f}=locked(id);
   assert(Number.isSafeInteger(now)&&now<f.short-30);
   evidence(id,readings,1);
   return true;
  },
  claim(id,proof,now,paid){
   // A preimage can be public even when transfer reverted. Require paid state.
   evidence(id,paid,2);
   const row=locked(id),f=row.fill;
   assert(Number.isSafeInteger(now)&&now<f.long&&digest(Buffer.from(hex(proof),'hex'))===f.commitment);
   row.state='paid';credit(f.buyer,valid(f.quantity));
  },
  refund(id,now){
   const row=locked(id),f=row.fill;
   assert(Number.isSafeInteger(now)&&now>=f.long);
   row.state='returned';credit(f.seller,valid(f.quantity));
  },
  status:id=>structuredClone(locks.get(id))
 };
 return api;
}
