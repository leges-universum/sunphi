import {demands,discovery,book,inbox,reservations,publishReference} from './settlement-feed.mjs';
// V2 uses the indexed ledger transaction overlay and its authenticated owner outputs.
// No test-chain configuration, privileged funds, local balance cache or wall clock.
import assert from 'node:assert/strict';
import {exact,hash,hex,integer,verify} from './crypto.mjs';
import {verifyMessage} from './ethers-v6.mjs';
import {amount,MAX} from './payment-model.mjs';
import {spendPolicy} from './spend-protection.mjs';
import {centuryRestrictedAccounts} from './century-funds.mjs';
import {centuryWarmupAccounts,memorialPolicy} from './economic-policy-v3.mjs';
import {reserveAddresses} from './network-reserves.mjs';
import {supportAccount} from './support-accounting.mjs';
import {quote} from './direct-market.mjs';
import {assets} from './exchange-ethereum.mjs';
import {ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';
import {registrationView,registryScope} from './observer-registry.mjs';
import {operationalApproval} from './settlement-decision.mjs';
import {threshold,checkCertificate,checkObservation} from './settlement-certificate.mjs';

export const trade='DIRECT_SETTLEMENT_V2',attest='ETHEREUM_SETTLEMENT_PROOF_V2';
export const checkpointKey='direct/v2/checkpoint';
const root='direct/v2/',locked=Number.MAX_SAFE_INTEGER;
const slot=(kind,id)=>root+kind+'/'+hex(id);
const fields=(o,s)=>exact(o,s.split(' '));
const positive=x=>{assert(typeof x==='string'&&/^[1-9][0-9]{0,35}$/.test(x)&&amount(x)<=MAX);return amount(x)};
const asset=t=>{const a=assets.find(a=>t===a.symbol);assert(a);return a};
export const output=(id,k)=>hash([registryScope,id,k]);
export const ticket=(owner,a)=>hash([registryScope,owner,a]);
const challenge=(owner,address,until,terms)=>['DueByte Ethereum address verification','Ethereum mainnet (1)',registryScope,owner,address,String(until),hash(terms)].join('\n');
// A route indexes its last reservation, not a permanent ban on the pair.
// Never infer settlement from elapsed time or accept a caller-supplied status.
export const paymentRoute=r=>hash([r.token,r.from,r.to,r.due]);
export function previousReservation(r,last,prior,eventOwner,now){
 if(last==null)return null;
 assert(prior&&prior.id===hex(last)&&paymentRoute(prior)===paymentRoute(r),'Payment history unavailable');
 assert(['released','expired'].includes(prior.status),'A previous payment on this route is still pending.');
 assert(integer(prior.closedAt,prior.payBy)<=now&&prior.payBy<=now);
 if(prior.status==='released'){
  assert(hex(prior.payment)&&eventOwner===last,'Missing prior transfer record');
 }else{
  assert(!prior.payment&&prior.closedAt>=prior.expireAt&&hex(prior.certificate),'Missing expiry confirmation');
 }
 return last;
}

export function proofMessage(owner,a){
 const {proof,...terms}=a.command;
 return challenge(owner,terms.address,a.until,{nonce:a.nonce,terms});
}
function verifyAddress(owner,a){
 const {address,proof}=a.command;
 assert(/^0x[0-9a-f]{40}$/.test(address)&&BigInt(address)!==0n&&!assets.some(x=>x.token===address));
 assert(typeof proof==='string'&&/^0x[0-9a-f]{130}$/.test(proof));
 assert.equal(verifyMessage(proofMessage(owner,a),proof).toLowerCase(),address);
}
export function anchorBody(roster,anchor){
 fields(anchor,'number hash time genesis chainId');
 assert(anchor.genesis===ETHEREUM_GENESIS&&anchor.chainId===1);
 integer(anchor.number,1);hex(anchor.hash);integer(anchor.time,1);
 return {domain:'DUEBYTE_ETHEREUM_CHECKPOINT_V2',scope:registryScope,roster:hash(roster),anchor};
}
export function anchorCheck(roster,checkpoint,now){
 fields(checkpoint,'anchor proofs');
 const {anchor,proofs}=checkpoint,body=anchorBody(roster,anchor);
 assert(anchor.time<now&&now-anchor.time<=1800);
 assert(Array.isArray(proofs)&&proofs.length>=threshold(roster.members.length)&&proofs.length<=roster.members.length);
 const seen=new Set();
 for(const p of proofs){
  fields(p,'key sig');
  assert(typeof p.key==='string'&&!seen.has(p.key)&&roster.members.some(x=>x.observer===p.key)&&verify(body,p.sig,p.key));
  seen.add(p.key);
 }
 return anchor;
}
export function viewTrade(get,query){
 fields(query,'kind id');
 assert(['lot','request','order','seller','buyer','event','roster'].includes(query.kind));
 return get(slot(query.kind,query.id))??null;
}
export function tradeRecord(records,k){
 if(!k.startsWith(root))return false;
 if(k===checkpointKey){
  const record=records.get(k);
  fields(record,'roster checkpoint');
  hex(record.roster);
  const roster=records.get(slot('roster',record.roster));
  assert(hash(roster)===record.roster);
  anchorCheck(roster,record.checkpoint,record.checkpoint.anchor.time+1);
  return true;
 }
 if(k.startsWith(root+'witness/')){
  const v=records.get(k);
  fields(v,'key body sig');
  assert.equal(k,slot('witness',hash([v.body.action?.order??null,v.key])));
  assert(verify(v.body,v.sig,v.key));
  return true;
 }
 assert(/^direct\/v2\/(lot|request|order|seller|buyer|roster|event|nonce|route|demand|reply|rate|duplicate|link|evidence)\/[a-f0-9]{64}$/.test(k));
 const r=records.get(k);
 assert(r!=null);
 if(k.startsWith(root+'evidence/')){
  const o=records.get(slot('order',k.split('/')[3]));
  assert(o?.format===1&&o.certificate===hash(r)&&r.body.action.kind==='receipt');
  const roster=records.get(slot('roster',o.roster));
  assert(hash(roster)===o.roster&&records.get(slot('event',o.payment))===o.id);
  checkCertificate(roster,o,r,o.confirmed,1);
 }
 if(['lot','order','request','demand','reply'].includes(k.split('/')[2]))assert(k.endsWith('/'+hex(r.id)));
 if(k.startsWith(root+'roster/'))assert(k.endsWith('/'+hash(r)));
 return true;
}
export function executeTrade(s,a,owner,tx,credential){
 assert(operationalApproval(s,tx.get,hash));
 const now=integer(s.money.time,1),coins=s.money.outputs;
 assert(now<locked&&s.money.unitScale==='1000000');
 const read=(kind,id)=>structuredClone(tx.get(slot(kind,id)));
 const freshObservers=()=>{
  const {roster}=registrationView(s,tx.get),latest=tx.get(checkpointKey);
  assert(roster&&latest?.roster===hash(roster),'Waiting for the current observation quorum');
  anchorCheck(roster,latest.checkpoint,now);
  return roster;
 };
 const save=(kind,id,r)=>{
  const key=slot(kind,id);
  if(['lot','order','request'].includes(kind)&&!tx.get(key)){
   if(kind==='lot')publishReference(tx,book,kind,id,now);
   if(kind==='order')publishReference(tx,reservations,kind,id,now);
   publishReference(tx,inbox(r.seller),kind,id,now);
   if(r.buyer)publishReference(tx,inbox(r.buyer),kind,id,now);
  }
  tx.set(key,r);
 };
 const orders=(role,who)=>read(role,hash(who))??[];
 const salesAllowed=who=>assert(orders('seller',who).every(id=>{
  const o=read('order',id);
  return o.status!=='paid'||now<=o.releaseBy;
 }),'Outstanding seller delivery');
 const take=(id,who,value,unlock)=>{
  assert.deepEqual(coins[id],{owner:who,value,unlock});
  delete coins[id];
 };
 const put=(id,who,v,unlock=0)=>{
  if(v===0n)return;
  assert(!coins[id]&&v>0n&&v<=MAX);
  coins[id]={owner:who,value:String(v),unlock};
 };
 function finish(o,status,recipient){
  take(output(o.id,'reserve'),o.seller,o.amount,locked);
  put(output(o.id,status),recipient,positive(o.amount));
  for(const role of ['seller','buyer']){
   const list=orders(role,o[role]);assert(list.includes(o.id));
   save(role,hash(o[role]),list.filter(id=>id!==o.id));
  }
  o.status=status;o.closedAt=now;
 }
 if(a.type===attest){
  // Each member broadcasts only its own observation. Keep at most one
  // pending contribution per signer and subject. Never change balances on
  // a partial vote. Recheck the entire certificate on the normal path.
  if(Object.hasOwn(a,'observation')){
   fields(a,'type observation');
   const v=a.observation;
   fields(v,'key body sig');
   const {key,body,sig}=v;
   assert(typeof key==='string'&&key===owner&&verify(body,sig,key));
   const x=body.action,subject=x?hex(x.order):null;
   const order=x?read('order',subject):null;
   const roster=x?read('roster',order.roster):registrationView(s,tx.get).roster;
   assert(roster&&roster.members.some(m=>m.observer===key));
   const prior=tx.get(checkpointKey)?.checkpoint.anchor;
   if(x){
    assert(order.status==='reserved'&&now>=order.payBy&&x.finalTime>=order.payBy);
    assert(hash(roster)===order.roster&&!(x.kind==='absent'&&order.appeals));
    checkObservation(roster,order,body,now,1);
    assert(prior&&x.finalBlock<=prior.number&&x.finalTime<=prior.time);
    if(x.finalBlock===prior.number)assert(x.finalHash===prior.hash&&x.finalTime===prior.time);
    const extra={receipt:'tx index block blockHash time from to value',exception:'reason',absent:'coveredFrom'};
    fields(x,'kind order chainId contract finalHash finalBlock finalTime '+extra[x.kind]);
    if(x.kind==='exception')assert(['late','partial','excess','duplicate','wrong payer','wrong recipient'].includes(x.reason));
   }else{
    const b=body.anchor;
    assert.deepEqual(body,anchorBody(roster,b));
    assert(b.time<now&&now-b.time<=1800);
    if(prior)assert(b.number>prior.number&&b.time>=prior.time+60);
   }
   const index=k=>hash([subject,k]);
   const height=b=>b.action?.finalBlock??b.anchor.number;
   const prev=read('witness',index(key));
   if(prev&&prev.body.roster===body.roster)assert(height(prev.body)<height(body),'Already observed');
   const proofs=[{key,sig}],digest=hash(body);
   for(const {observer} of roster.members){
    if(!observer||observer===key)continue;
    const row=read('witness',index(observer));
    if(row&&row.key===observer&&hash(row.body)===digest)proofs.push({key:observer,sig:row.sig});
   }
   save('witness',index(key),v);
   if(proofs.length<threshold(roster.members.length))return s;
   proofs.sort((a,b)=>a.key<b.key?-1:1);
   a=x?{type:attest,packet:{body,proofs}}:{type:attest,checkpoint:{anchor:body.anchor,proofs}};
  }
  if(Object.hasOwn(a,'checkpoint')){
   fields(a,'type checkpoint');
   const {roster}=registrationView(s,tx.get);
   assert(roster&&roster.members.some(m=>m.observer===owner));
   const anchor=anchorCheck(roster,a.checkpoint,now);
   const prior=tx.get(checkpointKey),key=hash(roster);
   if(prior){
    const last=prior.checkpoint.anchor;
    assert(anchor.number>last.number&&anchor.time>=last.time+60,'Checkpoint already covered');
   }
   if(!read('roster',key))save('roster',key,roster);
   tx.set(checkpointKey,{roster:key,checkpoint:a.checkpoint});
   return s;
  }
  fields(a,'type packet');
  const packet=a.packet,x=packet.body.action,o=read('order',x.order);
  assert(o&&o.status==='reserved'&&now>=o.payBy);
  const roster=read('roster',o.roster);
  assert(hash(roster)===o.roster&&roster.members.some(m=>m.observer===owner));
  checkCertificate(roster,o,packet,now,1);
  assert(x.finalTime>=o.payBy);
  if(x.kind==='receipt'){
   fields(x,'kind order chainId contract finalHash finalBlock finalTime tx index block blockHash time from to value');
   const event=hash([1,x.tx,x.index]);
   assert(!read('event',event),'Transfer already used');
   save('event',event,o.id);
   if(o.format===1)save('evidence',o.id,packet);
   Object.assign(o,{status:'paid',payment:event,confirmed:now,releaseBy:now+1800});
  }else if(x.kind==='absent'){
   fields(x,'kind order chainId contract finalHash finalBlock finalTime coveredFrom');
   assert(!o.appeals);
   finish(o,'expired',o.seller);
  }else{
   fields(x,'kind order chainId contract finalHash finalBlock finalTime reason');
   assert(['late','partial','excess','duplicate','wrong payer','wrong recipient'].includes(x.reason));
   o.status='review';o.reason=x.reason;
  }
  o.certificate=hash(packet);save('order',o.id,o);return s;
 }
 fields(a,'type command until nonce');
 assert(a.type===trade&&credential?.configHash===s.configHash&&credential.algorithm==='ml-dsa-44');
 const scope=s.configHash;
 assert(![...centuryRestrictedAccounts(scope),...centuryWarmupAccounts(scope),memorialPolicy(scope).account,...Object.values(reserveAddresses(scope)),supportAccount(scope)].includes(owner));
 assert(integer(a.until,now)<=now+300);
 const nonce=hash([owner,hex(a.nonce)]),id=ticket(owner,a),c=a.command;
 assert(!read('nonce',nonce));
 if(['offer','reserve','release'].includes(c.kind)){
  const p=spendPolicy(s,owner);
  assert(!p?.enabled&&!p?.pending,'Separate protected-wallet consent required');
 }
 // Signed discovery never spends an output. Only the existing reserve moves inventory.
 const limit=(key,cap)=>{
  const k=hash([owner,key]),recent=(read('rate',k)??[]).filter(t=>now-t<86400);
  assert(recent.length<cap,'Daily notice limit reached');
  save('rate',k,[...recent,now]);
 };
 const pending=d=>{
  const r=d.selected&&read('request',d.selected);
  return r&&r.status==='open'&&now<r.expires;
 };
 const active=d=>assert(d.status==='open'&&now<d.expires&&!pending(d),'Buy request unavailable');
 function eligible(d,l){
  active(d);salesAllowed(l.seller);
  assert(l.seller!==d.buyer&&!l.closed&&l.expires>now);
  const n=positive(d.amount);
  assert(n>=positive(l.min)&&n<=positive(l.max)&&n<=positive(l.remaining));
  const due=quote(l,d.token,d.amount);
  assert(BigInt(due)<=BigInt(d.ceiling));
  return due;
 }
 function linkOffer(d,l,replyId){
  assert.equal(l.seller,owner);
  const due=eligible(d,l),link=hash([d.id,l.id]);
  assert(!read('link',link),'Already linked');
  limit('respond',48);
  save('link',link,replyId);
  save('reply',replyId,{version:1,id:replyId,demand:d.id,lot:l.id,buyer:d.buyer,seller:owner,token:d.token,
   amount:d.amount,price:l.prices[d.token],due,expires:Math.min(d.expires,l.expires)});
  for(const who of [owner,d.buyer])publishReference(tx,discovery(who),'reply',replyId,now);
 }
 switch(c.kind){
 case 'demand':{
  fields(c,'kind version amount token price expires');
  assert.equal(c.version,1);asset(c.token);positive(c.amount);
  const {amount,token,price,expires}=c;
  assert(integer(expires,now+86000)<=now+86400);
  const ceiling=quote({prices:{[token]:price}},token,amount);
  const terms=hash([owner,amount,token,price]),last=read('duplicate',terms);
  if(last){
   const d=read('demand',last);
   assert(d.status!=='open'||(!pending(d)&&d.expires<=now),'Already published');
  }
  limit('demand',12);
  save('duplicate',terms,id);
  save('demand',id,{version:1,id,buyer:owner,amount,token,price,ceiling,expires,status:'open'});
  publishReference(tx,demands,'demand',id,now);
  publishReference(tx,discovery(owner),'demand',id,now);
  break;
 }
 case 'withdraw':{
  fields(c,'kind version demand');assert.equal(c.version,1);
  const d=read('demand',c.demand);active(d);assert.equal(d.buyer,owner);
  d.status='withdrawn';d.closedAt=now;save('demand',d.id,d);break;
 }
 case 'respond':{
  fields(c,'kind version demand lot');assert.equal(c.version,1);
  linkOffer(read('demand',c.demand),read('lot',c.lot),id);
  break;
 }
 case 'offer':{
  const answer=Object.hasOwn(c,'demand');
  fields(c,'kind total min max prices expires address proof inputs'+(answer?' demand':''));
  freshObservers();
  salesAllowed(owner);verifyAddress(owner,a);
  assert(positive(c.min)<=positive(c.max)&&positive(c.max)<=positive(c.total));
  assert(integer(c.expires,now+900)<=now+604800);
  assert(c.prices&&Object.getPrototypeOf(c.prices)===Object.prototype&&Object.keys(c.prices).length);
  for(const t of Object.keys(c.prices)){asset(t);quote(c,t,c.min);quote(c,t,c.max)}
  assert(Array.isArray(c.inputs)&&c.inputs.length>0&&c.inputs.length<=8);
  assert.deepEqual(c.inputs,[...new Set(c.inputs)].sort());
  let sum=0n;
  for(const key of c.inputs){
   const coin=coins[hex(key)];
   assert(coin&&coin.owner===owner&&integer(coin.unlock)<=now);
   fields(coin,'owner value unlock');sum+=positive(coin.value);
  }
  assert(sum>=positive(c.total)&&sum<=MAX);
  for(const k of c.inputs)delete coins[k];
  put(output(id,'inventory'),owner,positive(c.total),locked);
  put(output(id,'change'),owner,sum-positive(c.total));
  const {address,min,max,total,prices,expires}=c;
  const lot={id,address,min,max,total,prices,expires,seller:owner,remaining:total,closed:false};
  if(answer){
   const d=read('demand',hex(c.demand));
   assert(d.amount===total&&total===min&&total===max&&Object.keys(prices).length===1);
   linkOffer(d,lot,hash(['funded-reply-v1',id,d.id]));
  }
  save('lot',id,lot);
  break;
 }
 case 'cancel':{
  fields(c,'kind lot');
  const l=read('lot',c.lot);
  assert(!l.closed&&l.seller===owner);
  take(output(l.id,'inventory'),owner,l.remaining,locked);
  put(output(l.id,'refund'),owner,positive(l.remaining));
  l.remaining='0';l.closed=true;save('lot',l.id,l);break;
 }
 case 'request':{
  const extended=Object.hasOwn(c,'requestSeconds');
  const modern=Object.hasOwn(c,'format');
  fields(c,'kind lot token amount due address proof'+(extended?' requestSeconds':'')+(modern?' format':'')+(c.reply?' reply':''));
  if(modern)assert(c.format===1&&extended);
  if(c.reply)assert(modern);
  if(extended)assert.equal(c.requestSeconds,900);
  const l=read('lot',c.lot);asset(c.token);verifyAddress(owner,a);
  freshObservers();
  assert(!l.closed&&l.expires>now&&l.seller!==owner&&l.address!==c.address);
  salesAllowed(l.seller);
  const n=positive(c.amount);
  assert(n>=positive(l.min)&&n<=positive(l.max)&&n<=positive(l.remaining)&&quote(l,c.token,c.amount)===c.due);
  let selection={};
  if(c.reply){
   const reply=read('reply',c.reply),d=read('demand',reply.demand);
   assert(d.buyer===owner&&reply.lot===l.id&&reply.seller===l.seller&&reply.buyer===owner);
   assert(d.token===c.token&&d.amount===c.amount&&reply.due===c.due&&eligible(d,l)===c.due);
   d.selected=id;save('demand',d.id,d);
   selection={demand:d.id,reply:reply.id};
  }
  save('request',id,{id,...selection,...(modern?{format:1}:{}),lot:l.id,buyer:owner,seller:l.seller,from:c.address,to:l.address,token:c.token,
   amount:c.amount,due:c.due,expires:Math.min(l.expires,now+(extended?c.requestSeconds:300)),status:'open'});
  break;
 }
 case 'dismiss':{
  fields(c,'kind request');const r=read('request',c.request);
  assert(r.status==='open'&&[r.seller,r.buyer].includes(owner));
  r.status='dismissed';if(r.format)r.closedAt=now;save('request',r.id,r);break;
 }
 case 'reserve':{
  const repeat=Object.hasOwn(c,'previous');
  fields(c,repeat?'kind request terms checkpoint previous':'kind request terms checkpoint');
  const r=read('request',c.request);
  assert(r.seller===owner&&hash(r)===c.terms&&r.status==='open'&&now<r.expires);
  const l=read('lot',r.lot);
  assert(!l.closed&&l.seller===owner&&l.expires>now&&r.to===l.address&&r.due===quote(l,r.token,r.amount));
  salesAllowed(owner);
  if(r.demand){
   const d=read('demand',r.demand);
   assert(d.status==='open'&&d.selected===r.id);
   d.status='matched';d.closedAt=now;d.order=id;save('demand',d.id,d);
  }
  const left=positive(l.remaining)-positive(r.amount);assert(left>=0n);
  const route=paymentRoute(r),last=read('route',route);
  if(last!=null){
   // A legacy or stale reserve must never bind to a later use of these coordinates.
   assert(repeat&&c.previous===last,'Previous reservation changed');
   const prior=read('order',last);
   previousReservation(r,last,prior,prior?.payment?read('event',prior.payment):null,now);
  }else assert(!repeat,'Unexpected prior order');
  const roster=freshObservers();
  const anchor=anchorCheck(roster,c.checkpoint,now);
  const selling=orders('seller',owner),buying=orders('buyer',r.buyer);
  assert(selling.length<64&&buying.length<3);
  for(const i of buying){
   const prev=read('order',i);
   assert(prev.token!==r.token||prev.from!==r.from||prev.to!==r.to);
  }
  take(output(l.id,'inventory'),owner,l.remaining,locked);
  put(output(l.id,'inventory'),owner,left,locked);
  put(output(id,'reserve'),owner,positive(r.amount),locked);
  l.remaining=String(left);l.closed=!left;r.status='reserved';r.order=id;
  save('lot',l.id,l);save('request',r.id,r);save('route',route,id);
  save('seller',hash(owner),[...selling,id]);save('buyer',hash(r.buyer),[...buying,id]);
  const key=hash(roster);
  if(!read('roster',key))save('roster',key,roster);
  save('order',id,{id,...(r.format?{format:1,price:l.prices[r.token]}:{}),...(r.reply?{reply:r.reply,demand:r.demand}:{}),lot:l.id,request:r.id,seller:owner,buyer:r.buyer,from:r.from,to:r.to,token:r.token,
   contract:asset(r.token).token,chainId:1,amount:r.amount,due:r.due,start:now,payBy:now+900,expireAt:now+86400,
   status:'reserved',anchor,roster:key});
  break;
 }
 case 'appeal':{
  fields(c,'kind order evidence');
  const o=read('order',c.order);
  assert([o.buyer,o.seller].includes(owner)&&['reserved','paid','review'].includes(o.status)&&now>=o.payBy);
  o.appeals??={};assert(!o.appeals[owner]);
  o.appeals[owner]={digest:hex(c.evidence),at:now};save('order',o.id,o);break;
 }
 case 'release':{
  fields(c,'kind order buyer amount payment');
  const o=read('order',c.order);
  assert(o.seller===owner&&o.status==='paid'&&o.buyer===c.buyer&&o.payment===c.payment&&o.amount===c.amount);
  finish(o,'released',o.buyer);if(o.format)o.release=id;save('order',o.id,o);break;
 }
 default:assert.fail('Unknown settlement operation');
 }
 save('nonce',nonce,id);
 return s;
}
