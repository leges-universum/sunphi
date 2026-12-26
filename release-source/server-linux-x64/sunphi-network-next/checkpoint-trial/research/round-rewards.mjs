import {full,rounds,scheduleAt,factor} from '../full-stake.mjs';
// Private rotation profile. Calendar units are integer micro-amounts throughout.
import assert from 'node:assert/strict';
import {hash,hex,integer} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {consensusAddress} from '../consensus-context.mjs';
import {lockedSupport} from '../support-accounting.mjs';
import {grantBalance} from './warmup-grant-principal.mjs';
import {signingKey} from './bounded-pos-records.mjs';
import {trial,trialConfig,electorate,turnOrder} from './rotation.mjs';
import {START,END,DAY} from './calendar-node-emission-policy.mjs';
import {calendarSourceCeiling} from './calendar-service-custody.mjs';
import {award,cap,ordinary,terms,credited} from './issuance-v3.mjs';

const unit=1000000n,base=[120n,1000n,10000n,100000n].map(x=>x*unit);
const firstEnd=Date.UTC(2028,0,1)/1000;
const prefix='issuance-v3/',page=i=>prefix+'rotation/'+i;
const row=(d,id)=>prefix+'node/'+d+'/'+hex(id),key=d=>prefix+'day/'+d;
export const latest=id=>prefix+'latest/'+hex(id);
const maximum=trialConfig.capacity,width=128;
const min=(a,b)=>a<b?a:b;
export function levels(s,day,indexAt){
 if(full(s)){
  if(indexAt!==undefined)assert(indexAt<day+DAY&&indexAt>=s.authority.bondedAdmission.fullStake.approvedAt);
  return scheduleAt(indexAt??day).levels;
 }
 assert(trial(s)&&day>=START&&day<END&&day%DAY===0);
 const end=Date.UTC(new Date(day*1000).getUTCFullYear()+1,0,1)/1000;
 const first=calendarSourceCeiling(s,firstEnd),index=calendarSourceCeiling(s,end);
 assert(index>=first&&first>0n);
 return base.map(v=>(v*index+first-1n)/first);
}
// Normalize at each annual breakpoint before combining work from different years.
// Preserve fractional micro-units until after the pro-rata split.
export function weight(x,t){
 if(x<t[0])return 0n;
 for(let i=1;i<t.length;i++)if(x<t[i]){
  const part=x-t[i-1],span=t[i]-t[i-1],gain=1n<<BigInt(i-1);
  const rate=gain*unit+gain*unit*part/span;
  const norm=base[i-1]*unit+(base[i]-base[i-1])*unit*part/span;
  return norm*rate;
 }
 return (x*base[3]*unit/t[3])*8n*unit;
}
export function personal(s,id,f,n){
 const net=amount(f.depositedMicro)-amount(f.withdrawnMicro??'0');
 const backing=amount(n.stake)-amount(f.initialStakeMicro??'0')-grantBalance(s,id)-lockedSupport(s,id);
 return backing>0n&&net>0n?min(net,backing):0n;
}
const pack=ids=>Buffer.from(ids.join(''),'hex').toString('base64url');
function unpack(text){
 const ids=Buffer.from(text,'base64url').toString('hex').match(/.{64}/g)??[];
 assert(ids.length<=maximum&&pack([...new Set(ids)].sort())===text);
 return ids;
}
export function opening(s,get,active,day,locked){
 const required=full(s)?BigInt(s.authority.bondedAdmission.minimumMicro):levels(s,day)[0],members=new Set(active);
 if(full(s)){
  for(const v of s.authority.posSlashing.admissions?.entries??[]){
   if(v.readyUntil<s.money.time||members.has(v.node))continue;
   const address=consensusAddress(v.key),r=get(signingKey(address));
   if(r?.node===v.node&&r.signing.key===v.key&&Number.isSafeInteger(r.signing.removedHeight)&&
      r.signing.removedHeight>0&&locked(s,get,v.node,address,true)>=required)members.add(v.node);
  }
  assert(members.size<=maximum&&active.length<=256);
  return {turns:active.slice(),roster:pack([...members].sort())};
 }
 for(const v of electorate(s,get,s.authority.posSlashing.voting.validators)){
  const address=consensusAddress(v.key),r=get(signingKey(address));
  if(!r||r.signing.key!==v.key||members.has(r.node)||s.rewards.nodes[r.node]?.kind!=='worker')continue;
  if(v.standby&&r.node!==v.standby)continue;
  if(locked(s,get,r.node,address,true)>=required)members.add(hex(r.node));
 }
 assert(members.size<=maximum&&active.length<=trialConfig.seats);
 const turns=active.slice();
 if(get('rotation/head')?.draw)turnOrder(get,turns);
 else if(members.size>trialConfig.seats&&members.size<2*trialConfig.seats)turns.reverse();
 return {turns,roster:pack([...members].sort())};
}
function work(r,t,progressive){
 assert([2,3,4].includes(r.factor)&&amount(r.exposure)>=t[0]);
 let previous=-1,raw=0n,w=0n;
 for(const [hour,value] of r.intervals){
  const x=amount(value);
  assert(integer(hour)>previous&&hour<24&&x>=t[0]&&x<=amount(r.exposure));
  previous=hour;raw+=x*3600n;w+=(progressive?x*factor(x,t):weight(x,t))*3600n*BigInt(r.factor);
 }
 assert.equal(String(raw),r.base);return w;
}
const basisPage=i=>prefix+'basis/'+i;
function pages(state){
 const out=new Map();
 for(const [index,entries] of [[page,state],[basisPage,state.basis]]){
 const rows=[...entries].sort(([a],[b])=>a<b?-1:1);
 assert(rows.length<=maximum);
 for(let i=0;i<rows.length;i+=width)out.set(index(i/width),rows.slice(i,i+width));
 }
 return out;
}
function readPage(get,index){
 const state=new Map();
 for(let i=0;i<maximum/width;i++){
  const p=get(index(i));if(!p)break;
  for(const [id,entry] of p){assert(!state.has(hex(id)));state.set(id,entry);}
 }
 return state;
}
function read(get){
 const state=readPage(get,page);
 state.basis=readPage(get,basisPage);
 return state;
}
function posting(previous,at,credit){
 if(credit.daily)assert.equal(previous?.day,at);
 const prior=credit.daily?amount(previous.totalMicro):0n;
 return {day:at,totalMicro:String(prior+amount(credit.value))};
}
// A null entry still awaits a turn. A zero weight consumes a turn but earns nothing.
function divide(state,pool,day,post){
 const rows=[];
 for(const [id,e] of state)if(e)rows.push({id,day:e[0],w:BigInt(e[1])});
 const total=rows.reduce((n,r)=>n+r.w,0n),mint=total?pool:0n;
 let rest=mint;
 for(const a of rows){
  a.v=total?mint*a.w/total:0n;rest-=a.v;
  a.r=total?mint*a.w%total:0n;
 }
 rows.sort((a,b)=>a.r===b.r?(a.id<b.id?-1:1):a.r>b.r?-1:1);
 assert(rest>=0n&&rest<=BigInt(rows.length));
 for(let i=0;i<Number(rest);i++)rows[i].v++;
 const journal=rows.map(a=>{
  const credit={adjusted:String(a.w),value:String(a.v),closed:day};
  post(a.id,a.day,credit);return [a.id,a.day,credit];
 });
 state.clear();
 return {issued:String(mint),weight:String(total),count:rows.length,digest:hash(journal)};
}
function check(d,t,get,progressive=false){
 assert(d.nodes.length<=(progressive?256:trialConfig.seats));
 if(progressive&&d.height!==null)assert(Number.isSafeInteger(d.indexAt));
 assert.deepEqual(d.nodes,[...new Set(d.turns)].sort());
 const roster=new Set(unpack(d.roster));
 const inputs=d.nodes.map(id=>{
  const r=get(row(d.day,id));assert(roster.has(id)&&r);hex(r.evidence);
  return [id,work(r,t,progressive),hash({...r,credit:null,last:null})];
 });
 return {roster,inputs};
}
function fold(s,state,d,get,prior,post){
 const day=d.day,ceiling=calendarSourceCeiling(s,day+DAY);
 const start=calendarSourceCeiling(s,day),fresh=ceiling-start;
 assert(prior<=start&&fresh>=0n);
 const {roster,inputs}=check(d,levels(s,day,d.indexAt),get,full(s));
 const weights=new Map(inputs.map(([id,w])=>[id,w]));
 // Only a final, authenticated equivocation or light-client attack invalidates
 // unsettled work. Match the signer at work time, even after bond release.
 // Use the historical close height so later evidence cannot rewrite a payout.
 const barred=(id,at)=>{
  const address=get(row(at,id)).address;
  const signing=get(signingKey(address))?.signing;
  if(!signing?.tombstoned)return false;
  const event=get('pos/events/'+address+'/'+signing.sequence);
  assert(event&&event.node===id&&['DOUBLE_SIGN','LIGHT_CLIENT_ATTACK'].includes(event.reason));
  return event.height<=(d.close?.height??s.height);
 };
 for(const [id,e] of state)if(e&&barred(id,e[0]))state.set(id,[e[0],'0']);
 for(const [id,e] of state.basis)if(barred(id,e[0]))state.basis.delete(id);
 for(const id of weights.keys())if(barred(id,day))weights.set(id,0n);

 const rounds=[];let mint=0n;
 function settle(through){
  // Only a completed rotation establishes shares. Never extend a stale
  // snapshot beyond one more normal rotation, even if the queue stalls.
  state.basis.clear();
  const until=day+DAY*Math.ceil(roster.size/(full(s)?Math.max(1,d.nodes.length):trialConfig.seats));
  for(const [id,e] of state)if(e&&BigInt(e[1])>0n&&roster.has(id))
   state.basis.set(id,[e[0],e[1],until]);
  const item=divide(state,through-prior-mint,day,post);
  rounds.push(item);mint+=BigInt(item.issued);
 }
 // A missing calendar day has no evidence about the roster.
 if(d.height!==null){
  for(const [id,e] of state)if(!e&&!roster.has(id))state.delete(id);
  let waiting=[...state.values()].filter(x=>!x).length;
  if(state.size&&!waiting)settle(start);
  for(const [i,id] of d.turns.entries()){
   if(!state.size){
    for(const member of roster)state.set(member,null);
    waiting=state.size;
   }
   if(state.get(id)!==null){
    post(id,day,{adjusted:'0',value:'0',closed:day,skipped:true});continue;
   }
   state.set(id,[day,String(weights.get(id))]);
   if(!--waiting)settle(day+DAY===END?start+fresh*BigInt(i+1)/BigInt(d.turns.length):ceiling);
  }
  for(const [id,e] of state.basis){
   if(!roster.has(id)||day>=e[2]||weights.get(id)===0n)state.basis.delete(id);
  }
  // Use new issuance only once. A gap or a day without service carries
  // forward. The final partial rotation still has its own terminal close.
  if(day+DAY<END&&state.basis.size&&mint<ceiling-prior&&inputs.some(([,w])=>w>0n)){
   const extra=divide(new Map(state.basis),ceiling-prior-mint,day,
    (id,at,credit)=>post(id,at,{...credit,daily:true}));
   rounds.push({...extra,daily:true});mint+=BigInt(extra.issued);
  }
 }
 if(day+DAY===END&&state.size)settle(ceiling);
 const next=prior+mint,delta=award(next)-award(prior);
 assert(next<=ceiling&&next<=ordinary&&delta>=0n);
 const output=delta?hash(['FOUNDER_WORK_V3',s.configHash,terms(s).authorization,day]):null;
 return {available:String(ceiling-prior),issued:String(mint),carried:String(ceiling-next),
  cumulative:String(next),remaining:String(ordinary-next),founder:String(delta),founderTotal:String(award(next)),
  founderLeft:String(100000000000000n-award(next)),output,rounds,rows:hash(inputs.map(([id,,digest])=>[id,digest]))};
}
export function closeRoundDay(s,tx){
 assert(trial(s)||rounds(s,s.rewards.calendarService.nextMintDay));
 const c=s.rewards.calendarService,t=terms(s),day=c.nextMintDay;
 if(day>=END||day+DAY>s.money.time)return;
 const d=tx.get(key(day))??{day,nodes:[],turns:[],roster:'',height:null,close:null};
 assert(!d.close&&d.day===day);
 const state=read(tx.get),before=pages(state),prior=amount(c.mintedMicro);
 assert.equal(credited(s),award(prior));
 for(const id of d.nodes){
  const k=row(day,id),r=tx.get(k);assert(r.credit===null);r.last=null;tx.set(k,r);
 }
 const result=fold(s,state,d,tx.get,prior,(id,at,credit)=>{
  if(!credit.daily){
   const k=row(at,id),r=tx.get(k);assert(r.credit===null);r.credit=credit;tx.set(k,r);
  }
  if(BigInt(credit.adjusted)>0n){
   const k=latest(id);tx.set(k,posting(credit.daily?tx.get(k):null,at,credit));
  }
  const value=amount(credit.value);
  if(value){
   const n=s.rewards.nodes[id];assert(n?.kind==='worker');
   n.earned=String(amount(n.earned)+value);
  }
 });
 for(const [k,p] of pages(state)){
  if(!before.has(k)||hash(before.get(k))!==hash(p))tx.set(k,p);
  before.delete(k);
 }
 for(const k of before.keys())tx.delete(k);
 const mint=amount(result.issued),delta=amount(result.founder),total=amount(s.money.supply)+mint+delta;
 assert(total<=cap);
 if(result.output){
  assert(!s.money.outputs[result.output]);
  s.money.outputs[result.output]={owner:s.centuryFunds.manifest.founder.recipient,value:String(delta),unlock:0};
 }
 s.money.fees=String(amount(s.money.fees)+mint);s.money.supply=String(total);
 s.rewards.minted=c.creditedMicro=c.mintedMicro=result.cumulative;
 t.founderMicro=result.founderTotal;c.nextMintDay+=DAY;
 d.close={height:s.height,block:s.blockHash,...result};
 t.history=hash([t.history,d]);tx.set(key(day),d);
}
export function auditRounds(records,s,legacyDivide){
 assert(trial(s)||full(s));
 const t=terms(s),c=s.rewards?.calendarService,remaining=new Set([...records.keys()].filter(k=>k.startsWith(prefix)));
 const state=read(()=>null),last=new Map();
 let history=t&&hash(['PREPARE_ADOPTED_ISSUANCE_V3',t.authorization]),total=0n;
 if(t&&s.centuryFunds.mainProgramme.activation){
  const today=Math.floor(s.money.time/DAY)*DAY;
  assert(c.nextMintDay>=START&&c.nextMintDay<=Math.max(START,Math.min(today,END))&&c.nextMintDay%DAY===0);
  for(let day=START;day<Math.min(END,today+DAY);day+=DAY){
   const k=key(day),d=records.get(k);
   if(!d){assert(day>=c.nextMintDay&&day<today);continue;}
   assert(remaining.delete(k)&&d.day===day);
   if(full(s)&&!rounds(s,day)){
    assert.deepEqual(d.nodes,[...new Set(d.nodes)].sort());
    const rows=d.nodes.map(id=>{assert(remaining.delete(row(day,id)));return [id,records.get(row(day,id))];});
    if(day>=c.nextMintDay){assert(!d.close);legacyDivide(rows,0n);continue;}
    const pool=calendarSourceCeiling(s,day+DAY)-total;
    const {mint,weight,byId}=legacyDivide(rows,pool),prev=award(total);total+=mint;
    for(const [id,r] of rows)assert.deepEqual(r.credit,byId.get(id));
    const x=d.close;assert(integer(x.height,1)<=s.height);hex(x.block);
    assert.deepEqual(x,{height:x.height,block:x.block,available:String(pool),weight:String(weight),issued:String(mint),
     carried:String(pool-mint),cumulative:String(total),founder:String(award(total)-prev),founderTotal:String(award(total)),
     founderLeft:String(100000000000000n-award(total)),remaining:String(ordinary-total),
     output:award(total)>prev?hash(['FOUNDER_WORK_V3',s.configHash,t.authorization,day]):null,rows:hash(rows.map(([id,r])=>[id,hash(r)]))});
    history=hash([history,d]);continue;
   }
   if(d.height===null)assert(!d.nodes.length&&!d.roster);
   else assert(integer(d.height,1)<=s.height);
   for(const id of d.nodes){
    const r=records.get(row(day,id));assert(remaining.delete(row(day,id)));
    if(day>=c.nextMintDay)assert.equal(r.credit,null);else assert.equal(r.last,null);
   }
   if(day>=c.nextMintDay){assert(!d.close);check(d,levels(s,day,d.indexAt),k=>records.get(k),full(s));continue;}
   const {height,block,...result}=d.close;hex(block);assert(integer(height,1)<=s.height);
   const expected=fold(s,state,d,k=>records.get(k),total,(id,at,credit)=>{
    if(!credit.daily)assert.deepEqual(records.get(row(at,id)).credit,credit);
    if(BigInt(credit.adjusted)>0n)last.set(latest(id),posting(last.get(latest(id)),at,credit));
   });
   assert.deepEqual(result,expected);total=amount(result.cumulative);history=hash([history,d]);
  }
 }
 for(const [id,item] of state)if(item)assert.equal(records.get(row(item[0],id)).credit,null);
 for(const [k,v] of [...pages(state),...last]){assert(remaining.delete(k));assert.deepEqual(records.get(k),v);}
 assert.equal(remaining.size,0);
 if(t){assert.equal(total,amount(c.mintedMicro));assert.equal(credited(s),award(total));assert.equal(t.history,history);}
}
