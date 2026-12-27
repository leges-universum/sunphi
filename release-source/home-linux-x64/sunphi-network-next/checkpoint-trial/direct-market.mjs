// Versioned deterministic state transition for an isolated chain only.
// Monetary values are decimal strings in atomic units. No live chain imports this action.
import assert from 'node:assert/strict';
import {canonical,hash,hex,verify,sign,exact,integer,publicKey} from './crypto.mjs';
import {verifyMessage} from './ethers-v6.mjs';
import {validatePQOwner} from './pq-owner-address.mjs';

export const pairs = Object.freeze({USDC:6,USDT:6,DAI:18});
export const chain='duebyte-trial-direct-260', evm=31370;
export const paySeconds=900, releaseSeconds=1800, unpaidSeconds=86400;
const check=(v,m)=>{if(!v)throw Error(m)};
const fields=(o,s)=>exact(o,s.split(' '));
const address=x=>check(typeof x==='string'&&/^0x[0-9a-f]{40}$/.test(x)&&BigInt(x)>0n,'Invalid external address');
const tok=t=>check(typeof t==='string'&&Object.hasOwn(pairs,t),'Unsupported asset');
const atom=x=>{check(typeof x==='string'&&/^[1-9][0-9]{0,35}$/.test(x),'Positive atomic amount required');return BigInt(x)};
export function units(s,n){
 check(typeof s==='string'&&s.length<=38&&/^(0|[1-9]\d*)(\.\d+)?$/.test(s),'Enter a decimal amount');
 const [a,b='']=s.split('.');
 check(b.length<=n,'Too many decimal places');
 return atom(BigInt(a+b.padEnd(n,'0')).toString()).toString();
}
export function format(x,n){
 const s=String(x).padStart(n+1,'0'),frac=s.slice(-n).replace(/0+$/,'');
 return s.slice(0,-n)+(frac?'.'+frac:'');
}
export function quote(lot,token,amount){
 tok(token);
 const product=atom(lot.prices[token])*atom(amount);
 check(product%1000000n===0n,'Choose an exactly representable amount');
 return atom(String(product/1000000n)).toString();
}
export function init(cfg){
 fields(cfg,'chain trialOnly run evm contracts start observers balances');
 check(cfg.chain===chain&&cfg.trialOnly===true&&cfg.evm===evm,'Isolated direct-sale chain required');
 hex(cfg.run); integer(cfg.start,1);
 fields(cfg.contracts,'USDC USDT DAI');
 Object.values(cfg.contracts).forEach(address);
 check(new Set(Object.values(cfg.contracts)).size===3,'Separate test contracts required');
 check(Array.isArray(cfg.observers)&&cfg.observers.length===3&&new Set(cfg.observers).size===3,'Observer set');
 cfg.observers.forEach(publicKey);
 const accounts={};
 for(const [owner,v] of Object.entries(cfg.balances)){
  validatePQOwner(owner);if(v!=='0')atom(v);
  accounts[owner]={free:v,seq:0,addresses:[],abandoned:0};
 }
 const supply=Object.values(cfg.balances).reduce((a,v)=>a+BigInt(v),0n).toString();
 return {cfg,scope:hash(cfg),now:cfg.start,supply,accounts,lots:{},orders:{},events:{},routes:{},links:{},holds:{},log:hash(cfg)};
}
export const challenge=(s,owner,a)=>'DueByte Home 0.3.270 | Private network only\nVerify address control. No payment or allowance.\n'+
 canonical({scope:s.scope,owner,chainId:evm,address:a.address,nonce:a.nonce,until:a.until});
export function intent(s,who,action,ttl=120){
 return {domain:'DUEBYTE_DIRECT_LAB_V1',scope:s.scope,who,seq:s.accounts[who].seq+1,until:s.now+ttl,action};
}
export const signed=(body,key)=>({body,sig:sign(body,key.privateKey)});
export const observation=(s,at,action)=>({domain:'DUEBYTE_ATTEST_LAB_V1',scope:s.scope,at,action});
export const held=o=>['reserved','checking','review','paid','overdue'].includes(o.status);
export const restricted=(s,id)=>!!s.holds[id]||Object.values(s.orders).some(o=>o.seller===id&&o.status==='overdue');
const plus=(r,k,v)=>{const x=BigInt(r[k])+v;check(x>=0n,'Insufficient inventory');r[k]=String(x)};
export function audit(s){
 let sum=0n;
 for(const a of Object.values(s.accounts)){assert(BigInt(a.free)>=0n);sum+=BigInt(a.free)}
 for(const lot of Object.values(s.lots)){
  const spent=Object.values(s.orders).filter(o=>o.lot===lot.id).reduce((v,o)=>v+BigInt(o.amount),0n);
  assert.equal(spent+BigInt(lot.remaining)+BigInt(lot.returned),BigInt(lot.total));
  sum+=BigInt(lot.remaining);
 }
 for(const o of Object.values(s.orders)){
  if(held(o))sum+=atom(o.amount);
  if(o.payment)assert.equal(s.events[o.payment],o.id);
  if(['paid','overdue','released'].includes(o.status))assert(o.payment);
  if(o.status==='expired')assert(!o.payment);
 }
 assert.equal(sum.toString(),s.supply,'Conservation');
}
function close(s,l){
 plus(s.accounts[l.seller],'free',BigInt(l.remaining));l.returned=l.remaining;l.remaining='0';l.closed=true;
}
function clock(s,at){
 integer(at,s.now);s.now=at;
 for(const l of Object.values(s.lots))if(!l.closed&&at>=l.expires)close(s,l);
 for(const o of Object.values(s.orders)){
  if(o.status==='reserved'&&at>=o.payBy)o.status='checking';
  if(o.status==='paid'&&at>o.releaseBy)o.status='overdue';
 }
}
function user(s,b){
 const {who,action:a}=b,account=s.accounts[who];
 check(account&&b.seq===account.seq+1&&integer(b.until,s.now+1)<=s.now+300,'Expired or repeated request');
 account.seq++;
 const id=hash(b);
 switch(a.kind){
 case 'link':{
  fields(a,'kind address until nonce proof');address(a.address);hex(a.nonce);
  check(integer(a.until,s.now+1)<=s.now+300&&!s.links[a.address],'Expired or already linked');
  check(verifyMessage(challenge(s,who,a),a.proof).toLowerCase()===a.address,'Wrong address proof');
  check(!Object.values(s.cfg.contracts).includes(a.address),'Token contract cannot receive orders');
  account.addresses.push(a.address);s.links[a.address]=who;break;
 }
 case 'offer':{
  fields(a,'kind total min max prices expires address'+(Object.hasOwn(a,'inputs')?' inputs':''));
  check(!restricted(s,who)&&s.links[a.address]===who,'Sales restricted or receiving account unverified');
  check(atom(a.min)<=atom(a.max)&&atom(a.max)<=atom(a.total),'Invalid lot size');
  check(integer(a.expires,s.now+paySeconds)<=s.now+604800,'Invalid offer expiry');
  check(a.prices&&Object.getPrototypeOf(a.prices)===Object.prototype,'Invalid price list');
  const entries=Object.entries(a.prices);check(entries.length>0,'Price required');
  for(const [t,p] of entries){tok(t);atom(p);quote(a,t,a.min);quote(a,t,a.max)}
  plus(account,'free',-atom(a.total));
  s.lots[id]={...a,id,seller:who,remaining:a.total,returned:'0',closed:false};break;
 }
 case 'cancel':{
  fields(a,'kind lot');const l=s.lots[hex(a.lot)];
  check(l&&l.seller===who&&!l.closed,'Not an open offer');close(s,l);break;
 }
 case 'reserve':{
  fields(a,'kind lot token amount due address');tok(a.token);
  check(s.anchor&&s.now-s.anchor.at<=30,'External checkpoint stale. Wait for fresh data.');
  const l=s.lots[hex(a.lot)];
  check(l&&!l.closed&&l.seller!==who&&!restricted(s,l.seller)&&!s.holds[who],'Unavailable offer');
  check(s.links[a.address]===who&&a.address!==l.address,'Unverified payment source');
  check(atom(a.amount)>=atom(l.min)&&atom(a.amount)<=atom(l.max),'Outside offer limits');
  check(a.due===quote(l,a.token,a.amount),'Changed terms');
  const active=Object.values(s.orders).filter(o=>held(o)&&o.buyer===who);
  check(active.length<3&&account.abandoned<3,'Reservation limit');
  check(!active.some(o=>o.token===a.token&&o.from===a.address&&o.to===l.address),'Pending payment on this route');
  // Never recycle identical ERC-20 coordinates. A plain Transfer carries no order ID.
  const route=hash([a.token,a.address,l.address,a.due]);
  check(!s.routes[route],'Use fresh payment coordinates');
  s.routes[route]=id;
  plus(l,'remaining',-atom(a.amount));
  s.orders[id]={id,lot:a.lot,token:a.token,contract:s.cfg.contracts[a.token],buyer:who,seller:l.seller,
   from:a.address,to:l.address,amount:a.amount,due:a.due,start:s.now,payBy:s.now+paySeconds,
   anchor:s.anchor,expireAt:s.now+unpaidSeconds,status:'reserved'};break;
 }
 case 'appeal':{
  fields(a,'kind order evidence');const o=s.orders[hex(a.order)];
  check(o&&[o.buyer,o.seller].includes(who)&&['checking','review','overdue'].includes(o.status),'No exception to review');
  o.appeals??={};check(!o.appeals[who],'Already submitted');
  o.appeals[who]={digest:hex(a.evidence),at:s.now};break;
 }
 case 'release':{
  fields(a,'kind order buyer amount payment');const o=s.orders[hex(a.order)];
  check(o&&!s.holds[o.seller]&&!s.holds[o.buyer],'Eligibility review pending');
  check(o&&o.seller===who&&['paid','overdue'].includes(o.status)&&a.buyer===o.buyer&&a.amount===o.amount&&a.payment===o.payment,'Unverified release');
  plus(s.accounts[o.buyer],'free',atom(o.amount));o.released=s.now;o.status='released';o.releaseId=id;break;
 }
 default:throw Error('Unsupported command');
 }
}
export function userPreview(s,b){user(structuredClone(s),b)}
function evidence(s,b){
 const a=b.action;
 if(a.kind==='clock'){fields(a,'kind');return}
 if(a.kind==='eligibility'){
  fields(a,'kind account hold reference');
  check(b.proofsCount===3&&Object.hasOwn(s.accounts,a.account)&&typeof a.hold==='boolean','Eligibility review requires full quorum');
  hex(a.reference);
  if(a.hold)s.holds[a.account]=a.reference;
  else{check(s.holds[a.account]===a.reference,'Wrong review reference');delete s.holds[a.account]}
  return;
 }
 if(a.kind==='anchor'){
  fields(a,'kind chainId number hash time');
  integer(a.number,s.anchor?.number??1);hex(a.hash);integer(a.time,1);
  check(a.chainId===evm&&Math.abs(s.now-a.time)<=30,'External clock out of range');
  if(s.anchor?.number===a.number)check(a.hash===s.anchor.hash&&a.time===s.anchor.time,'Anchor conflict');
  s.anchor={...a,at:s.now};return;
 }
 const o=s.orders[hex(a.order)];
 check(o&&['reserved','checking','review'].includes(o.status),'No pending order');
 check(a.chainId===evm&&a.contract===o.contract,'Incorrect payment network');
 hex(a.finalHash);integer(a.finalBlock,1);integer(a.finalTime,o.start);check(a.finalTime<=s.now,'Future checkpoint');
 check(a.finalBlock>o.anchor.number,'Checkpoint predates order');
 if(a.kind==='absent'){
  fields(a,'kind order chainId contract finalHash finalBlock finalTime coveredFrom');
  check(o.status==='checking'&&s.now>=o.expireAt&&a.finalTime>=o.expireAt&&a.coveredFrom===o.start,'Incomplete negative evidence');
  o.status='expired';o.nonpayment=hash(b);plus(s.accounts[o.seller],'free',atom(o.amount));s.accounts[o.buyer].abandoned++;return;
 }
 if(a.kind==='exception'){
  fields(a,'kind order chainId contract finalHash finalBlock finalTime reason');
  check(['late','partial','excess','duplicate','wrong payer','wrong recipient'].includes(a.reason),'Invalid exception');
  o.status='review';o.reason=a.reason;return;
 }
 fields(a,'kind order chainId contract finalHash finalBlock finalTime tx index block blockHash time from to value');
 check(a.kind==='receipt'&&(o.status!=='review'||(o.appeals&&b.proofsCount===3)),'Payment needs review');
 hex(a.tx);hex(a.blockHash);integer(a.index);integer(a.block,1);integer(a.time,o.start);
 check(a.time<o.payBy&&a.block>o.anchor.number&&a.block<=a.finalBlock&&a.time<=a.finalTime&&a.from===o.from&&a.to===o.to&&a.value===o.due,'Payment mismatch');
 const event=hash([a.chainId,a.tx,a.index]);check(!s.events[event],'Duplicate event');
 s.events[event]=o.id;
 Object.assign(o,{status:'paid',payment:event,receipt:a,confirmed:s.now,releaseBy:s.now+releaseSeconds});
}
export function applyDirect(prev,packet){
 const s=structuredClone(prev),b=packet.body;
 check(s.cfg.trialOnly===true&&s.cfg.chain===chain&&b.scope===s.scope,'Different chain');
 if(b.domain==='DUEBYTE_ATTEST_LAB_V1'){
  fields(packet,'body proofs');fields(b,'domain scope at action');
  const seen=new Set();
  check(Array.isArray(packet.proofs)&&packet.proofs.length>=2&&packet.proofs.length<=3,'Evidence quorum');
  for(const {key,sig} of packet.proofs){
   check(s.cfg.observers.includes(key)&&!seen.has(key)&&verify(b,sig,key),'Invalid observer');seen.add(key);
  }
  clock(s,b.at);evidence(s,{...b,proofsCount:seen.size});
 }else{
  fields(packet,'body sig');fields(b,'domain scope who seq until action');
  check(b.domain==='DUEBYTE_DIRECT_LAB_V1'&&Object.hasOwn(s.accounts,b.who)&&verify(b,packet.sig,b.who),'Signature required');
  user(s,b);
 }
 s.log=hash([s.log,b]);audit(s);return s;
}
