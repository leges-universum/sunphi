import {strict,anchor,request as scopeRequest} from './scope.runtime.mjs';
import {challenge,verifyReview,reviewed} from './stage-review.runtime.mjs';
// Indicative signed messages. No spend authorization, custody or network transport.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,renameSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {getAddress,verifyTypedData} from './ethers-v6.mjs';
import {exact,hash,hex,verify,sign} from './crypto.mjs';
import {routes} from './routes.mjs';
const scope='DueByte/IndicativePhiMarket/2',unit=1000000n;
export const paymentsEnabled=false;
const nonce=()=>randomBytes(32).toString('hex');
function enough(ctx,size){
 const n=units(size),cap=privateHeads.get(ctx.oracle)?.feeCap;
 if(!cap)return n<=BigInt(ctx.available);
 const fee=n/100n<BigInt(cap)?n/100n:BigInt(cap);
 return fee>0n&&n+fee<=BigInt(ctx.available);
}
export function units(str,places=6){
 assert(typeof str==='string'&&/^(0|[1-9][0-9]{0,10})([.][0-9]+)?$/.test(str),'Use a positive decimal amount.');
 const [a,b='']=str.split('.');
 assert(b.length<=places,'Too many decimal places.');
 const n=BigInt(a+b.padEnd(places,'0'));assert(n>0n,'Amount must be positive.');return n;
}
export function decimal(n,p=6){
 const s=BigInt(n).toString().padStart(p+1,'0');
 return (s.slice(0,-p)+'.'+s.slice(-p)).replace(/0+$/,'').replace(/[.]$/,'');
}
export const route=id=>{const r=routes.find(t=>t.id===id);assert(r,'Unsupported network and token.');return r};
export function quote(b,qty){
 const r=route(b.route),n=units(qty),lot=units(b.size),min=units(b.minimum);
 assert(n<=lot&&n>=min&&(n===lot||lot-n>=min),'Fill would break the lot limits.');
 const cost=n*units(b.price,r.decimals);
 assert(cost%unit===0n,'Quantity cannot be quoted exactly.');
 return decimal(cost/unit,r.decimals);
}
// Read only a pinned checkpoint outside the wallet request and offer files.
// No authority or checkpoint has been approved for production in this build.
const approvedCheckpoint=null;
export function priceWindow(home,network,approval=approvedCheckpoint){
 if(!approval||approval.network!==network)return null;
 try{
  const path=join(home,'phi-price-window.json');
  assert(statSync(path).size<=512000);
  const data=JSON.parse(readFileSync(path,'utf8'));
  exact(data,['authority','current','history']);
  assert(hash(data)===hex(approval.pin)&&data.authority===approval.authority);
  for(const rows of Object.values(data.history))assert(Array.isArray(rows)&&rows.length<=32);
  return data;
 }catch{return null}
}
// No public price authority has been activated. Only the host can supply a
// pinned signer and its current route checkpoint, never the wallet request.
const privateHeads=new WeakMap();
export function privateContext(base,verified){
 const oracle={};
 privateHeads.set(oracle,verified);
 return {...base,network:verified.network,available:verified.free,oracle};
}
export function benchmark(network,id,now,oracle){
 const head=privateHeads.get(oracle);
 if(head){
  assert(network===head.network&&now>=head.time*1000&&now<(head.time+61)*1000,'Refresh verified offers.');
  return head.markets[id]?.reference??null;
 }
 const r=route(id);
 // Version 2 binds direction and explicit permission to retain an observation
 // once it stops being live. Expiry never extends an offer or its signature.
 function read(packet,close){
  if(!packet)return null;
  try{
   const {body:b,signature}=packet;
   exact(b,['domain','network','base','quote','route','token','chain','value','from','until','archive']);
   assert(b.base==='ΦX'&&b.quote===r.asset&&typeof b.archive==='boolean');
   assert(b.domain===(close?'DueByte/PhiClose/2':'DueByte/PhiBenchmark/2')&&b.network===network&&b.route===id&&b.token===r.token&&b.chain===r.chainId);
   assert(Number.isSafeInteger(b.from)&&b.from>0&&b.from<=now);
   if(close)assert(b.until===null);
   else assert(Number.isSafeInteger(b.until)&&b.until>b.from&&b.until-b.from<=3600000);
   const historical=close||now>=b.until;
   if(historical)assert(b.archive);
   assert(verify(b,signature,oracle.authority));
   const band=phiBand(b.value,r.decimals);assert(band.allowed(b.value));
   return {pin:hash([b,historical]),value:b.value,from:b.from,until:historical?null:b.until,min:band.min,max:band.max,historical};
  }catch{return null}
 }
 const active=read(oracle?.current?.[id],false);
 if(active&&!active.historical)return active;
 // The host supplies a verified history window, never user-provided listings.
 const past=(oracle?.history?.[id]??[]).map(x=>read(x,true));
 if(active)past.push(active);
 const valid=past.filter(Boolean).sort((a,b)=>b.from-a.from);
 if(!valid.length||valid.some(p=>p.from===valid[0].from&&p.value!==valid[0].value))return null;
 return valid[0];
}
export function admissible(b,network,now,oracle){
 const ref=benchmark(network,b.route,now,oracle);
 return !!ref&&b.pin===ref.pin&&b.created>=ref.from&&(!ref.until||b.expiry<=ref.until)&&b.expiry>now&&phiBand(ref.value,route(b.route).decimals).allowed(b.price);
}
function checkBody(b,network,now){
 exact(b,['scope','network','owner','action','order','revision','created','expiry','route','address','size','minimum','price','offer','pin']);hex(b.pin);
 assert(b.scope===scope&&b.network===hex(network)&&typeof b.owner==='string'&&b.owner.length<=96);
 assert(['sell','interest','cancel'].includes(b.action)&&hex(b.order));
 assert(b.revision===(b.action==='cancel'?2:1));
 assert(Number.isSafeInteger(b.created)&&Number.isSafeInteger(b.expiry)&&b.created<=now+30000&&b.expiry>b.created&&b.expiry-b.created<=86400000);
 assert(b.action==='interest'?hex(b.offer):b.offer===null);
 assert(getAddress(b.address)===b.address&&!/^0x0{40}$/.test(b.address));
 assert(b.address!==getAddress(route(b.route).token),'Use a wallet address, not the token contract.');
 quote(b,b.size);assert(units(b.minimum)<=units(b.size));
 assert(units(b.minimum)*units(b.price,route(b.route).decimals)%unit===0n);
}
export function typed(body){
 const r=route(body.route);
 return {domain:{name:'DueByte address proof',version:'1',chainId:r.chainId},primaryType:'Intent',
 types:{Intent:[['notice','string'],['wallet','string'],['address','address'],['token','address'],['purpose','string'],['size','string'],['price','string'],['expires','uint256'],['digest','bytes32']].map(([name,type])=>({name,type}))},
 message:{notice:'Indicative quote only. No payment or approval.',wallet:body.owner,address:body.address,token:r.token,purpose:body.action,size:body.size,price:body.price,expires:body.expiry,digest:'0x'+hash(body)}};
}
function addressProof(body,sig){
 const t=typed(body);
 assert(typeof sig==='string'&&/^0x[\da-fA-F]{130}$/.test(sig)&&verifyTypedData(t.domain,t.types,t.message,sig)===body.address,'Invalid address proof.');
}
export function verifyPacket(packet,network,now){
 exact(packet,['body','external','signature']);
 const {body,external,signature}=packet;
 checkBody(body,network,now);
 if(body.action==='cancel')assert(external===null);else addressProof(body,external);
 assert(typeof signature==='string'&&signature.length<6500&&verify({body,external},signature,body.owner),'Invalid wallet signature.');
 return body;
}
function reconcile(records,p,network,now){
 const b=verifyPacket(p,network,now);
 if(records.some(x=>hash(x)===hash(p)))return false;
 assert(b.expiry>now,'This quote has expired.');
 const same=records.find(x=>x.body.order===b.order);
 if(b.action==='cancel'){
  assert(same?.body.action==='sell'&&!records.some(x=>x.body.order===b.order&&x.body.action==='cancel'));
  assert.deepEqual(b,{...same.body,action:'cancel',revision:2});
 }else{
  assert(!same,'Order already recorded.');
  if(b.action==='interest'){
   const ask=records.find(x=>hash(x)===b.offer)?.body;
   assert(ask?.action==='sell'&&b.minimum===b.size&&b.created>=ask.created-30000&&ask.owner!==b.owner&&ask.route===b.route&&ask.pin===b.pin&&ask.price===b.price&&ask.expiry>=b.expiry);
   assert(!records.some(x=>x.body.order===ask.order&&x.body.action==='cancel'));
   assert(b.address!==ask.address);quote(ask,b.size);
  }
 }
 records.push(p);return true;
}
export function directory(records,network,now,oracle){
 const board=[];
 for(const p of records){
  // Validate historical signatures at their own start, then filter expiry.
  assert(p.body.created<=now+30000);
  assert(reconcile(board,p,network,p.body.created));
 }
 const revoked=new Set(board.filter(x=>x.body.action==='cancel').map(x=>x.body.order));
 return board.filter(x=>x.body.action==='sell'&&!revoked.has(x.body.order)&&admissible(x.body,network,now,oracle));
}
export function prepare(ctx,q,records,now){
 const {network,owner}=ctx,r=route(q.route);
 const ref=benchmark(network,r.id,now,ctx.oracle);
 assert(ref,'No current reference price.');
 const ask=q.action==='interest'?directory(records,network,now,ctx.oracle).find(x=>hash(x)===q.offer)?.body:null;
 assert(q.action==='sell'||(ask&&ask.owner!==owner&&ask.route===r.id),'Choose a current offer.');
 const body={scope,network,owner,action:q.action,order:nonce(),revision:1,created:now,
  pin:ref.pin,expiry:Math.min(ref.until??Infinity,ask?.expiry??Infinity,now+(ask?600000:3600000)),route:r.id,address:getAddress(q.address),
  size:q.size,minimum:ask?q.size:q.minimum,price:ask?ask.price:phiPriceInput(q.price),offer:ask?q.offer:null};
 if(ask){
  assert(ask.address!==body.address,'Buyer and seller addresses must differ.');
  quote(ask,q.size);
 }
 checkBody(body,network,now);assert(admissible(body,network,now,ctx.oracle),'Price outside permitted limits.');
 if(!ask)assert(enough(ctx,q.size),'Leave enough free ΦX for the seller fee.');
 return {body,typed:typed(body),total:quote(body,body.size),reference:ref};
}
// Local per-wallet file. Only validated, public signed messages are persisted.
export function market(ctx,q){
 const {owner,network,folder}=ctx,now=Date.now(),path=join(folder,'phi-offers-'+hash([owner,network])+'.json');
 if(existsSync(path))assert(statSync(path).size<=2000000);
 const all=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[];
 assert(Array.isArray(all)&&all.length<=160);
 const local=directory(all,network,now,ctx.oracle),head=privateHeads.get(ctx.oracle);
 const locked=new Map();
 if(head){
  for(const {rows} of Object.values(head.markets))for(const row of rows){
   assert(row.key===hash(row.packet)&&row.packet.body.action==='sell'&&!locked.has(row.key));
   assert(units(row.available)<=units(row.packet.body.size));
   locked.set(row.key,row);
  }
 }
 const offers=head?Array.from(locked.values(),r=>r.packet).filter(p=>{
  const b=verifyPacket(p,network,now);
  return admissible(b,network,now,ctx.oracle);
 }):local;
 const fit=(id,size)=>{
  if(!head)return;
  const row=locked.get(id);assert(row&&offers.some(x=>hash(x)===id));
  for(const limit of [row.available,row.other])quote({...row.packet.body,size:limit},size);
 };
 const cancelled=new Set(all.filter(p=>p.body.action==='cancel').map(p=>p.body.order));
 const ownAsks=new Set(all.filter(p=>p.body.action==='sell'&&p.body.owner===owner).map(p=>hash(p)));
 // Reconstruct both parties only from validated records, even after expiry.
 const sellers=new Map(all.filter(p=>p.body.action==='sell').map(p=>[hash(p),p.body]));
 const describe=p=>{
  const seller=p.body.action==='interest'?sellers.get(p.body.offer):null;
  const row=locked.get(hash(p));
  return {...p.body,...(row?{size:row.available,other:row.other,standing:row.standing??null}:{}),id:hash(p),mine:p.body.owner===owner,active:offers.includes(p),cancelled:cancelled.has(p.body.order),
   ...(seller?{seller:{owner:seller.owner,address:seller.address}}:{})};
 };
 const report=()=>({routes:routes.map(({id,name,asset,token,decimals,chainId})=>({id,name,asset,token,decimals,chainId,reference:benchmark(network,id,now,ctx.oracle)})),
  offers:offers.map(describe),history:all.filter(p=>p.body.owner===owner||ownAsks.has(p.body.offer)).reverse().map(describe),
  asOf:now,executable:false,feeCap:head?.feeCap??null,free:head?.free??null});
 if(q.op==='list')return report();
 if(q.op==='prepare'){
  if(q.action==='interest')fit(q.offer,q.size);
  return prepare(ctx,q,head?offers.filter(p=>hash(p)===q.offer):all,now);
 }
 if(q.op==='quote'){
  const ask=offers.find(p=>hash(p)===q.id)?.body;assert(ask);
  fit(q.id,q.size);return {total:quote(ask,q.size)};
 }
 if(['reviewTerms','checkReview','confirmReview'].includes(q.op)){
  const t=Math.floor(now/1000);
  assert(head&&head.tip===q.tip&&head.owner===owner&&head.time<=t&&t-head.time<=60);
  const row=head.recovery.find(x=>x.id===q.id),f=row?.terms;
  assert(f&&hash(f)===q.id&&f.buyer===owner&&row.status==='Reserved'&&t+60<f.until);
  if(q.op==='reviewTerms')return {typed:challenge(f,anchor(head.policy,f,head.tip))};
  verifyReview(f,anchor(head.policy,f,head.tip),q.signature);
  const op={kind:'confirm',id:q.id,signature:q.signature};
  if(q.op==='checkReview')return {op,network,tip:head.tip,policy:hash(head.policy),
   ...(strict(head.policy)?{scope:scopeRequest({...head,fills:{[q.id]:{terms:f}}},op)}:{})};
  const action={...op,approval:q.approval};
  reviewed({controls:head.controls,policy:head.policy,tip:head.tip,network,time:t,height:head.height+1,used:{},
   fills:{[q.id]:{terms:f,reservedAt:head.height}}},action,[owner]);
  const key=ctx.unlock(q.password);assert.equal(key.publicKey,owner);
  const msg={domain:'DueByte/PrivateAction/254',network,actor:owner,nonce:nonce(),expires:t+60,action};
  return {action,proofs:[{actor:owner,nonce:msg.nonce,expires:msg.expires,sig:sign(msg,key.privateKey)}]};
 }
 if(q.op==='export'){
  const p=all.find(x=>hash(x)===q.id&&x.body.owner===owner);assert(p);
  assert(p.body.action==='cancel'||admissible(p.body,network,now,ctx.oracle));
  return {packet:p};
 }
 let packet;
 if(q.op==='import'){
  packet=q.packet;
  assert(packet.body.action==='cancel'||admissible(packet.body,network,now,ctx.oracle));
 }
 else {
  assert(q.op==='sign'||q.op==='cancel','Unsupported action.');
  const cancellation=q.op==='cancel';
  const ask=cancellation?all.find(x=>hash(x)===q.id&&x.body.action==='sell'&&x.body.owner===owner&&!cancelled.has(x.body.order)):null;
  const body=cancellation?{...ask.body,action:'cancel',revision:2}:q.body;
  checkBody(body,network,now);
  assert(body.owner===owner&&(cancellation||['sell','interest'].includes(body.action))&&body.expiry>now);
  if(body.action==='sell')assert(enough(ctx,body.size),'Leave enough free ΦX for the seller fee.');
  const external=cancellation?null:q.external;
  if(!cancellation){
   assert(admissible(body,network,now,ctx.oracle),'Price outside permitted limits.');
   if(body.action==='interest'){
    fit(body.offer,body.size);const seller=offers.find(p=>hash(p)===body.offer)?.body;
    assert(seller&&seller.address!==body.address&&seller.owner!==owner&&seller.route===body.route,'Check the selected seller.');
   }
   addressProof(body,external);
  }
  const k=ctx.unlock(q.password);
  assert(k.publicKey===owner);
  if(!cancellation)assert(admissible(body,network,Date.now(),ctx.oracle));
  packet={body,external,signature:sign({body,external},k.privateKey)};
 }
 if(head&&packet?.body?.action==='interest'){
  const b=packet.body;
  fit(b.offer,b.size);
  const ask=locked.get(b.offer).packet;
  assert(b.owner===owner||ask.body.owner===owner);
  if(!all.some(x=>hash(x)===b.offer))reconcile(all,ask,network,now);
 }
 if(packet?.body?.action==='interest')assert(packet.body.owner===owner||ownAsks.has(packet.body.offer),'Unrelated buyer interest.');
 if(!reconcile(all,packet,network,now))return {id:hash(packet),duplicate:true};
 assert(all.length<=160,'Local directory full.');
 if(packet.body.action==='sell'){
  const existing=offers.filter(x=>x.body.owner===packet.body.owner);
  assert(!existing.some(x=>x.body.route===packet.body.route),'Cancel the existing route offer first.');
  if(packet.body.owner===owner)assert(existing.reduce((a,x)=>a+units(x.body.size),units(packet.body.size))<=BigInt(ctx.available),'Existing offers use this balance.');
 }
 const text=JSON.stringify(all);
 assert(Buffer.byteLength(text)<2000000);
 const tmp=path+'.'+nonce();
 writeFileSync(tmp,text,{flag:'wx',mode:0o600});renameSync(tmp,path);
 return {id:hash(packet)};
}

// Human input only. Signed prices remain canonical decimal strings with a dot.
// One unit of ΦX is priced in the selected settlement asset throughout.
function phiPriceInput(text){
 if(typeof text!=='string')return '';
 return text.trim().replace(/^([0-9]+),([0-9]+)$/,'$1.$2');
}
// Prices and endpoints in token atomic units, no floating point.
function phiBand(reference,decimals){
 const price=s=>{
  if(typeof s!=='string'||!/^(0|[1-9][0-9]{0,10})([.][0-9]+)?$/.test(s))return 0n;
  const [a,b='']=s.split('.');
  return b.length>decimals?0n:BigInt(a+b.padEnd(decimals,'0'));
 };
 const fmt=n=>{
  const s=n.toString().padStart(decimals+1,'0');
  return (s.slice(0,-decimals)+'.'+s.slice(-decimals)).replace(/0+$/,'').replace(/[.]$/,'');
 };
 const base=price(reference),lower=(base*95n+99n)/100n,upper=base*115n/100n;
 const allowed=s=>base>0n&&price(s)>=lower&&price(s)<=upper;
 const sort=(a,b)=>price(a.price)<price(b.price)?-1:price(a.price)>price(b.price)?1:a.created-b.created||a.order.localeCompare(b.order);
 return {price,sort,allowed,min:fmt(lower),max:fmt(upper)};
}

export {phiBand};
