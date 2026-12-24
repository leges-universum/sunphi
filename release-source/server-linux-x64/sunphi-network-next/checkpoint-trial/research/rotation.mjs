// A distinct chain configuration gates every new consensus rule. No CLI override.
import assert from 'node:assert/strict';
import {hash,hex,publicKey,integer} from '../crypto.mjs';
import {consensusAddress} from '../consensus-context.mjs';
import {membershipDelta} from '../validator-membership.mjs';

export const trialConfig=Object.freeze({chainId:'duebyte-rotation-lab-v3',seats:12,capacity:1024,interval:12,rewardPolicy:'PROGRESSIVE_DAILY_AFTER_ROUND_V2'});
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
 tx.set(k,{key,node,...fresh,prev:h.last,next:null});h.last=key;h.count++;tx.set(headKey,h);
}
export function due(get,key,height,time){
 const e=get(itemKey(key));if(!e)return true;
 // Spread renewals across six hours, then refresh only the front of the queue.
 if(e.readyUntil<=time+3600+parseInt(consensusAddress(key).slice(0,6),16)%21600)return true;
 const h=get(headKey);
 if(time%86400<22*3600+55*60||h.day===Math.floor(time/86400)&&!h.remaining)return false;
 let p=e;for(let i=0;i<5;i++){
  if(!p.prev)return height-e.height>=16;
  p=get(itemKey(p.prev));
 }
 return false;
}
export function rotate(tx,s,canSchedule,admit){
 assert(trial(s));const {height,money}=s,v=s.authority.posSlashing.voting;
 if(v.pending||v.posNext)return;
 const current=v.validators;
 assert(current.length<=trialConfig.seats&&current.every(m=>m.power===1),'unexpected signing configuration');
 const replacement=current.length===trialConfig.seats,day=Math.floor(money.time/86400);
 if(replacement&&!inWindow(money.time))return;
 const minimum=BigInt(s.authority.bondedAdmission.minimumMicro);
 const window=tx.get('pos/head').policy.signedBlocksWindow;
 for(let i=0;i<8;i++){
  const h=tx.get(headKey);if(!h?.first||h.next>height)return;
  if(replacement&&h.day===day&&!h.remaining)return;
  const key=h.first,e=tx.get(itemKey(key)),a=consensusAddress(key);
  const row=tx.get('pos/signing/'+a);
  if(!row||row.node!==e.node||row.signing.key!==key||row.signing.jailed||row.signing.tombstoned||
    BigInt(row.signing.bond)<minimum||tx.get('pos/bonds/'+e.node)?.address!==a||
    e.readyUntil<money.time||current.some(m=>m.key===key)){remove(tx,key);continue;}
  if(height-e.height>32||!canSchedule(key,height,tx.get)){
   if(e.wait===null){e.wait=height;tx.set(itemKey(key),e);return;}
   if(height-e.wait<grace)return;
   remove(tx,key);continue;
  }
  admit(tx.get,s,key);
  const group=s.authority.validators.find(m=>m.key===key)?.group??hash({domain:'JOIN_BONDED_VALIDATOR_V3',node:e.node});
  const validators=[...current.slice(current.length===trialConfig.seats?1:0),{key,group,power:1}];
  const updates=membershipDelta(current,validators);
  assert(updates.length<=2);
  const remaining=h.day===day?h.remaining:Math.min(h.count,trialConfig.seats);
  remove(tx,key);
  // Keep prior keys available to the misconduct path without an ever-growing header.
  const live=new Set([...current,...validators].map(m=>m.key));
  for(const old of v.usedKeys)if(!live.has(old))tx.set(historical(consensusAddress(old)),{key:old});
  v.usedKeys=[...live].sort();
  v.pending={activation:height+2,validators,updates,certificate:hash({domain:'ROTATION_V1',height,key,node:e.node})};
  tx.set(headKey,{...tx.get(headKey),...(replacement?{day,remaining:remaining-1}:{}),
   next:height+Math.max(trialConfig.interval,Math.ceil((window+1)/validators.length))});return;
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
  prev=key;key=e.next;
 }
 assert.equal(key,null);assert.equal(h.last,prev);
 for(const m of s.authority.posSlashing.voting.pending?.validators??[])if(!seen.has(m.key))yield m;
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
  if(k===headKey)continue;
  if(k.startsWith('rotation/history/')){publicKey(r.key);assert.equal(k,historical(consensusAddress(r.key)));continue;}
  if(k.startsWith('rotation/q/')){
   assert(h);publicKey(r.key);assert.equal(k,itemKey(r.key));hex(r.node);integer(r.readyUntil,1);integer(r.height,1);
  assert(r.height<=s.height);if(r.wait!==null)integer(r.wait,1);continue;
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
