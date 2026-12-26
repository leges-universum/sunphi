// A distinct chain configuration gates every new consensus rule. No CLI override.
import assert from 'node:assert/strict';
import {hash,hex,publicKey,integer} from '../crypto.mjs';
import {consensusAddress} from '../consensus-context.mjs';
import {membershipDelta} from '../validator-membership.mjs';

import {trialConfig} from './open-profile.mjs';export {trialConfig};
// Availability for the active voting set, independent of the draw key holders.
// The consensus engine still enforces strictly more than two thirds.
export const requiredOfflineTolerance=4;
export function committeeStatus(validators){
 assert(Array.isArray(validators)&&validators.length>0&&validators.length<=trialConfig.seats);
 const n=validators.length;
 const keys=new Set();
 for(const v of validators){
  publicKey(v.key);assert(v.power===1&&!keys.has(v.key),'distinct unit-power voters required');keys.add(v.key);
 }
 const quorum=Math.floor(2*n/3)+1;
 return {active:n,quorum,offlineTolerance:n-quorum,ready:n-quorum>=requiredOfflineTolerance};
}
assert.equal(trialConfig.seats,3*requiredOfflineTolerance+1);
export function checkHandoff(current,next){
 const before=committeeStatus(current),after=committeeStatus(next);
 // Only rotate a full committee. Fill a vacancy by adding one eligible signer.
 assert.equal(after.active,Math.min(trialConfig.seats,before.active+1));
 const previous=new Set(current.map(v=>v.key));
 assert.equal(next.filter(v=>!previous.has(v.key)).length,1);
 assert(!before.ready||after.ready);
}

const pin=hash(trialConfig);
export const trial=s=>s?.configHash===pin;
export const headKey='rotation/head',itemKey=key=>'rotation/q/'+consensusAddress(key);
export const historical=address=>'rotation/history/'+address;
const initial=()=>({first:null,last:null,count:0,next:0,day:null,remaining:0});
export const inWindow=time=>time%86400>=23*3600&&time%86400<86400-180;
const limit=trialConfig.capacity,ttl=86400,grace=12;
export function remove(tx,key){
 const e=tx.get(itemKey(key));if(!e)return false;
 assert.equal(e.key,key);
 const h=tx.get(headKey);
 if(e.prev){const p=tx.get(itemKey(e.prev));assert.equal(p.next,key);p.next=e.next;tx.set(itemKey(e.prev),p);}
 else{assert.equal(h.first,key);h.first=e.next;}
 if(e.next){const n=tx.get(itemKey(e.next));assert.equal(n.prev,key);n.prev=e.prev;tx.set(itemKey(e.next),n);}
 else{assert.equal(h.last,key);h.last=e.prev;}
 tx.delete(itemKey(key));assert(h.count>0);h.count--;tx.set(headKey,h);return true;
}
export function enqueue(tx,s,key,node){
 assert(trial(s));publicKey(key);hex(node);
 const h=tx.get(headKey)??initial(),k=itemKey(key),prior=tx.get(k);
 const fresh={height:s.height,readyUntil:s.money.time+ttl,wait:null};
 if(prior){
  assert(prior.node===node&&prior.key===key);
  if(prior.readyUntil>=s.money.time){tx.set(k,{...prior,...fresh,wait:prior.wait});return;}
  remove(tx,key);return enqueue(tx,s,key,node);
 }
 assert(h.count+s.authority.posSlashing.voting.validators.length<limit,'pool full');
 if(h.last){const last=tx.get(itemKey(h.last));assert.equal(last.next,null);last.next=key;tx.set(itemKey(h.last),last);}
 else h.first=key;
 tx.set(k,{key,node,joined:s.height,...fresh,prev:h.last,next:null});h.last=key;h.count++;tx.set(headKey,h);
}
// Frozen identities, eligibility debt and keys are split across bounded records.
// A trusted genesis registration is mandatory. There is no in-band committee replacement.
import {challenge,checkGroup,verifyCertificate,groupKey,proofType} from './beacon.mjs';
import {exact as exactProof} from '../crypto.mjs';
import {verifyRegistration} from './draw-dkg.mjs';
export function installBeacon(tx,s,group,registration,pins){
 assert(trial(s)&&s.height===1&&!tx.get(groupKey)&&!tx.get(headKey),'beacon must be provisioned at genesis');
 verifyRegistration(group,registration,pins);tx.set(groupKey,group);
}
export function pendingBeacon(get){
 const d=get(headKey)?.draw;
 if(!d||d.signature)return null;
 return challenge(pin,get(groupKey),d);
}
export function validateBeacon(get,proof){
 exactProof(proof,['type','request','signature']);
 const request=pendingBeacon(get);
 assert(request&&proof.type===proofType&&proof.request===request,'stale draw or unexpected certificate');
 return verifyCertificate(get(groupKey),request,proof.signature);
}
export function acceptBeacon(tx,s,proof){
 assert(trial(s));validateBeacon(tx.get,proof);
 const h=tx.get(headKey),d=h.draw;
 assert(s.height>d.at,'wait for the frozen roster to commit');
 d.signature=proof.signature;d.certified=s.height;
 d.plan=drawPlan(tx.get,d);
 h.remaining=Math.min(h.count,trialConfig.seats);
 tx.set(headKey,h);
 return s;
}
const drawRecords=['rotation/pool','rotation/keys','rotation/owed'];
const pack32=xs=>Buffer.from(xs.map(hex).join(''),'hex').toString('base64url');
function unpack32(raw){
 const a=Buffer.from(raw,'base64url').toString('hex').match(/.{64}/g)??[];
 assert(a.length<=limit&&pack32(a)===raw&&new Set(a).size===a.length);return a;
}
const lex=(a,b)=>a<b?-1:a>b?1:0;
function snapshotDraw(tx,s,h,day,emergency){
 const active=s.authority.posSlashing.voting.validators;
 const eligible=new Map(),served=new Set();
 for(const v of electorate(s,tx.get,active)){
  const address=consensusAddress(v.key),r=tx.get('pos/signing/'+address);
  if(!r||r.signing.key!==v.key||r.signing.jailed||r.signing.tombstoned||
    BigInt(r.signing.bond)<BigInt(s.authority.bondedAdmission.minimumMicro)||
    tx.get('pos/bonds/'+r.node)?.address!==address||v.standby&&v.standby!==r.node)continue;
  assert(!eligible.has(r.node));eligible.set(r.node,v.key);
  if(!v.standby)served.add(r.node);
 }
 const pool=[...eligible.keys()].sort(),prior=new Set(h.draw?unpack32(tx.get(drawRecords[2])).filter(id=>eligible.has(id)):[]);
 // Only actual duty counts. The tail of a partial round serves before the next one opens.
 let owed=[...prior].filter(id=>!served.has(id));
 if(!owed.length)owed=pool.filter(id=>!served.has(id)||prior.has(id));
 if(!owed.length)owed=pool.slice();
 // A replacement outside the daily window cannot charge a second day to anyone.
 if(emergency)owed=[...prior];
 const values=[pack32(pool),pack32(pool.map(id=>Buffer.from(eligible.get(id),'base64url').toString('hex'))),pack32(owed.sort())];
 values.forEach((value,i)=>tx.set(drawRecords[i],value));
 checkGroup(tx.get(groupKey));
 h.draw={at:s.height,serial:integer((h.draw?.serial??0)+1,1),day,emergency,commitment:hash(values),signature:null,certified:null,plan:null,skipped:[]};
 h.day=day;h.remaining=0;tx.set(headKey,h);
}
function readDraw(get,d){
 const values=drawRecords.map(k=>get(k));assert.equal(hash(values),d.commitment);
 const [pool,raw,owed]=values.map(unpack32);
 assert.equal(pool.length,raw.length);assert.deepEqual(pool,[...pool].sort());
 const set=new Set(pool);assert(owed.every(id=>set.has(id)));
 return {pool,keys:raw.map(x=>Buffer.from(x,'hex').toString('base64url')),owed:new Set(owed)};
}
function drawPlan(get,d){
 const {pool,keys,owed}=readDraw(get,d);
 const group=get(groupKey);
 const seed=verifyCertificate(group,challenge(pin,group,d),d.signature);
 const rows=pool.map((node,i)=>({node,key:keys[i],rank:hash([seed,node])}));
 rows.sort((a,b)=>Number(owed.has(b.node))-Number(owed.has(a.node))||lex(a.rank,b.rank)||lex(a.node,b.node));
 // Keep a bounded reserve list for cancellations and failures of liveness.
 return rows.slice(0,3*trialConfig.seats).map(({key,node})=>({key,node}));
}
export function turnOrder(get,turns){
 const owed=new Set(unpack32(get(drawRecords[2])));
 turns.sort((a,b)=>Number(owed.has(b))-Number(owed.has(a)));
}
function auditDraw(records,s,h){
 if(!h.draw)return;
 const d=h.draw,get=k=>records.get(k);
 assert(integer(d.at,1)<=s.height&&integer(d.day)<=h.day&&typeof d.emergency==='boolean');readDraw(get,d);
 assert(typeof d.emergency==='boolean');integer(d.serial,1);
 challenge(pin,get(groupKey),d);
 if(d.signature===null)assert(d.certified===null&&d.plan===null&&!d.skipped.length&&!h.remaining);
 else{
  assert(integer(d.certified,d.at+1)<=s.height);
  assert.deepEqual(d.plan,drawPlan(get,d));
 }
 assert(new Set(d.skipped).size===d.skipped.length&&d.skipped.every(k=>d.plan?.some(e=>e.key===k)));
}
export function due(get,key,height,time){
 const e=get(itemKey(key));if(!e)return true;
 if(e.readyUntil<=time+3600+parseInt(consensusAddress(key).slice(0,6),16)%21600)return true;
 const h=get(headKey),d=h.draw;
 if(!d?.plan||!h.remaining||h.day!==Math.floor(time/86400)||d.skipped.includes(key))return false;
 return d.plan.slice(0,trialConfig.seats+d.skipped.length).some(v=>v.key===key)&&height-e.height>=16;
}
export function rotate(tx,s,canSchedule,admit){
 assert(trial(s));const {height,money}=s,v=s.authority.posSlashing.voting;
 const current=v.validators;
 assert(current.length<=trialConfig.seats&&current.every(m=>m.power===1),'unexpected signing configuration');
 const replacement=current.length===trialConfig.seats,day=Math.floor(money.time/86400);
 let h=tx.get(headKey);if(!h)return;
 // Never abandon an unfinished request in favour of a different seed.
 if(v.pending||v.posNext||h.draw&&!h.draw.plan)return;
 // Reclaim expired applications in bounded batches even when no draw is pending.
 for(let i=0;i<8&&h.first;i++){
  const first=tx.get(itemKey(h.first));if(first.readyUntil>=money.time)break;
  remove(tx,first.key);h=tx.get(headKey);
 }
 const windowOpen=inWindow(money.time);
 if(replacement&&!windowOpen)return;
 // On prolonged withholding, execute the original plan during the next
 // available window. Delay cannot manufacture a second chance for the same draw.
 if(h.draw&&h.draw.day!==day&&h.draw.certified&&h.remaining&&!h.draw.emergency){
  h.day=day;tx.set(headKey,h);
 }
 if(!h.draw||h.day!==day||(windowOpen&&h.draw.emergency)){
  if(h.count||h.draw)snapshotDraw(tx,s,h,day,!windowOpen);
  return;
 }
 const d=h.draw;
 if(!replacement&&!h.remaining&&h.count&&height>=h.next){
  // Only fill vacancies. Preserve the existing order for the scheduled draw.
  if(d.emergency){snapshotDraw(tx,s,h,day,true);return;}
  h.remaining=1;tx.set(headKey,h);
 }
 if(!h.remaining||h.next>height)return;
 const liveKeys=new Set(current.map(m=>m.key));
 for(let i=0;i<8;i++){
  const targets=d.plan.filter(x=>!d.skipped.includes(x.key)).slice(0,trialConfig.seats);
  const incoming=targets.find(x=>!liveKeys.has(x.key));
  const out=current.find(m=>!targets.some(x=>x.key===m.key));
  if(!incoming||replacement&&!out){h.remaining=0;tx.set(headKey,h);return;}
  const {key,node}=incoming,e=tx.get(itemKey(key)),a=consensusAddress(key),row=tx.get('pos/signing/'+a);
  if(!e||e.joined>d.at||e.node!==node||e.readyUntil<money.time||!row||row.node!==node||
     row.signing.key!==key||row.signing.jailed||row.signing.tombstoned||
     BigInt(row.signing.bond)<BigInt(s.authority.bondedAdmission.minimumMicro)||tx.get('pos/bonds/'+node)?.address!==a){
   d.skipped.push(key);tx.set(headKey,h);continue;
  }
  if(height-e.height>32||!canSchedule(key,height,tx.get)){
   if(e.wait===null){e.wait=height;tx.set(itemKey(key),e);return;}
   if(height-e.wait<grace)return;
   d.skipped.push(key);tx.set(headKey,h);remove(tx,key);h=tx.get(headKey);h.draw=d;continue;
  }
  admit(tx.get,s,key);
  const group=s.authority.validators.find(m=>m.key===key)?.group??hash({domain:'JOIN_BONDED_VALIDATOR_V3',node});
  const validators=[...current.filter(m=>!replacement||m.key!==out.key),{key,group,power:1}];
  checkHandoff(current,validators);const updates=membershipDelta(current,validators);assert(updates.length<=2);
  remove(tx,key);
  const live=new Set([...current,...validators].map(m=>m.key));
  for(const old of v.usedKeys)if(!live.has(old))tx.set(historical(consensusAddress(old)),{key:old});
  v.usedKeys=[...live].sort();
  v.pending={activation:height+2,validators,updates,certificate:hash({domain:'ROTATION_V7',height,key,node,commitment:d.commitment,signature:d.signature})};
  const window=tx.get('pos/head').policy.signedBlocksWindow;
  tx.set(headKey,{...tx.get(headKey),draw:d,remaining:h.remaining-1,next:height+Math.max(trialConfig.interval,Math.ceil((window+1)/validators.length))});
  return;
 }
}

export function* electorate(s,get,active){
 const seen=new Set();
 for(const m of active){seen.add(m.key);yield m;}
 if(!trial(s))return;
 const h=get(headKey)??initial();let key=h.first,prev=null;
 for(let i=0;i<h.count;i++){
  assert(key&&!seen.has(key)&&i<limit);seen.add(key);
  const e=get(itemKey(key));assert(e.key===key&&e.prev===prev);
  if(e.readyUntil>=s.money.time)yield {key,standby:e.node};
  else seen.delete(key);
  prev=key;key=e.next;
 }
 assert.equal(key,null);assert.equal(h.last,prev);
 for(const plan of [s.authority.posSlashing.voting.pending,s.authority.posSlashing.voting.posNext])
  for(const m of plan?.validators??[])if(!seen.has(m.key)){seen.add(m.key);yield m;}
}
const pageKey=(id,i)=>'rotation/ballot/'+id+'/'+i;
export function snapshot(tx,r){
 const rows=Object.entries(r.weights).sort(([a],[b])=>a<b?-1:a>b?1:0);
 assert(rows.length>0&&rows.length<=limit);
 const pages=[];
 for(let i=0;i<rows.length;i+=128){
  const entries=rows.slice(i,i+128);pages.push({first:entries[0][0],digest:hash(entries)});
  tx.set(pageKey(r.id,pages.length-1),{entries,votes:{},consents:{}});
 }
 r.weights={format:'PAGED_V1',count:rows.length,pages};r.consentCount=0;
}
export function recordChoice(tx,r,author,choice,height){
 const {pages,count}=r.weights;
 const i=pages.findLastIndex(p=>p.first<=author);assert(i>=0,'ineligible owner');
 const k=pageKey(r.id,i),p=tx.get(k);assert.equal(hash(p.entries),pages[i].digest);
 const weight=p.entries.find(([id])=>id===author)?.[1];assert(weight&&BigInt(weight)>0n,'ineligible owner');
 if(choice==='consent'){
  if(!Object.hasOwn(p.consents,author)){p.consents[author]=height;r.consentCount++;}
 }else{
  assert(['yes','no'].includes(choice)&&!Object.hasOwn(p.votes,author),'invalid or duplicate vote');
  p.votes[author]=choice;r[choice]=String(BigInt(r[choice])+BigInt(weight));
 }
 tx.set(k,p);return r.consentCount===count;
}
export function auditRotation(records,s){
 const keys=[...records.keys()].filter(k=>k.startsWith('rotation/'));if(!keys.length)return;
 assert(trial(s));const h=records.get(headKey);
 if(h){
  integer(h.count);integer(h.next);assert(h.count<=limit);
  integer(h.remaining);assert(h.remaining<=trialConfig.seats);if(h.day!==null)integer(h.day);
  assert.equal(keys.filter(k=>k.startsWith('rotation/q/')).length,h.count);
  for(const m of electorate(s,k=>records.get(k),s.authority.posSlashing.voting.validators))publicKey(m.key);
 }
 const ballots=new Set([...records].filter(([k,b])=>/^operator-ballots\/[a-f0-9]{64}$/.test(k)&&b.weights?.format==='PAGED_V1').map(([,b])=>b));
 for(const k of keys){
  const r=records.get(k);
  if(k===groupKey){checkGroup(r);continue;}
  if(k===headKey){auditDraw(records,s,h);continue;}
  if(drawRecords.includes(k)){assert(h?.draw);continue;}
  if(k.startsWith('rotation/history/')){publicKey(r.key);assert.equal(k,historical(consensusAddress(r.key)));continue;}
  if(k.startsWith('rotation/q/')){
   assert(h);publicKey(r.key);assert.equal(k,itemKey(r.key));hex(r.node);integer(r.readyUntil,1);integer(r.height,1);
  assert(integer(r.joined,1)<=r.height&&r.height<=s.height);if(r.wait!==null)integer(r.wait,1);continue;
  }
  const m=/^rotation\/ballot\/([a-f0-9]{64})\/(0|[1-9][0-9]*)$/.exec(k);assert(m);
  const b=records.get('operator-ballots/'+m[1]);assert(b?.weights?.pages?.[+m[2]]);
  ballots.add(b);
 }
 for(const b of ballots){
  let n=0,total=0n,yes=0n,no=0n,last='',consents=0;
  for(const [i,d] of b.weights.pages.entries()){
   const p=records.get(pageKey(b.id,i));assert.equal(d.digest,hash(p.entries));assert.equal(d.first,p.entries[0][0]);
   for(const [owner,value] of p.entries){
    assert(owner>last&&BigInt(value)>0n);last=owner;n++;total+=BigInt(value);
    if(p.votes[owner]==='yes')yes+=BigInt(value);else if(p.votes[owner]==='no')no+=BigInt(value);
    else assert(!Object.hasOwn(p.votes,owner));
    if(Object.hasOwn(p.consents,owner))consents++;
   }
  }
  assert.deepEqual([n,String(total),String(yes),String(no),consents],[b.weights.count,b.total,b.yes,b.no,b.consentCount]);
 }
}
