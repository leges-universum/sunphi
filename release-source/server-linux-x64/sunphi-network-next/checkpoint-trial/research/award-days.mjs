import {full,rounds,stake,effectiveLevels} from '../full-stake.mjs';
import {trial} from './rotation.mjs';
import {personal,levels,opening,closeRoundDay,auditRounds} from './round-rewards.mjs';
// One immutable exposure per bonded signer at the first block of a UTC day.
// Existing baseline proofs identify non-overlapping one-hour work intervals.
import assert from 'node:assert/strict';
import {hash,hex,integer} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {consensusAddress} from '../consensus-context.mjs';
import {signingKey} from './bounded-pos-records.mjs';
import {operatorFactor} from './operator-reward-policy.mjs';
import {START,END,DAY} from './calendar-node-emission-policy.mjs';
import {calendarSourceCeiling} from './calendar-service-custody.mjs';
import {award,cap,ordinary,terms,credited} from './issuance-v3.mjs';

export const dayKey=d=>'issuance-v3/day/'+integer(d,START);
export const rowKey=(d,id)=>'issuance-v3/node/'+integer(d,START)+'/'+hex(id);
const hour=3600,min=(a,b)=>a<b?a:b;
const dayOf=t=>Math.floor(t/DAY)*DAY;
function locked(s,get,id,address,standby=false){
 const member=get(signingKey(address)),n=s.money.nodes[id],f=s.workerFunding.accounts[id];
 if(!member||member.node!==id||!n||!f||f.release||member.signing.jailed||member.signing.tombstoned||
    (!standby&&member.signing.removedHeight!==null)||get('pos/bonds/'+id)?.address!==address||
    s.money.liability?.discipline?.[id]?.suspended||s.centuryFunds.mainProgramme.warmupGrant.positions[id]?.retirement)return 0n;
 const bond=amount(member.signing.bond);
 if(rounds(s,Math.floor(s.money.time/DAY)*DAY)){
  if(member.owner!==f.owner||f.votingBond?.validator!==member.signing.key)return 0n;
  const value=stake(s,id);
  return value>=BigInt(s.authority.bondedAdmission.minimumMicro)?value:0n;
 }
 if(bond<amount(s.authority.bondedAdmission?.minimumMicro??'100000000'))return 0n;
 // Only actual consensus holds qualify. Task holds and restricted grants cannot expand this exposure.
 if(trial(s)){
  if(member.owner!==f.owner)return 0n;
  return min(bond,min(amount(n.consensusHeld),personal(s,id,f,n)));
 }
 return min(bond,min(amount(n.consensusHeld),amount(f.depositedMicro)-amount(f.withdrawnMicro??'0')));
}
export function openDay(s,tx,day){
 assert(day===dayOf(s.money.time)&&day>=START&&day<END);
 const key=dayKey(day);if(tx.get(key))return;
 const ids=new Set(),bonded=s.authority.posSlashing;
 for(const v of bonded?.voting?.validators??[]){
  const address=consensusAddress(v.key),r=tx.get(signingKey(address));
  if(!r||r.signing.key!==v.key||ids.has(r.node)||s.rewards.nodes[r.node]?.kind!=='worker')continue;
  const id=hex(r.node),value=locked(s,tx.get,id,address);
  if(value<=0n||trial(s)&&value<levels(s,day)[0])continue;
  ids.add(id);assert(ids.size<=256);
  tx.set(rowKey(day,id),{address,exposure:String(value),factor:operatorFactor(tx.get,id,day),
   intervals:[],base:'0',last:null,evidence:hash([s.configHash,day,id]),credit:null});
 }
 tx.set(key,{...(trial(s)||rounds(s,day)?opening(s,tx.get,[...ids],day,locked):{}),
  ...(rounds(s,day)?{indexAt:s.authority.bondedAdmission.fullStake.indexAt}:{}),day,nodes:[...ids].sort(),height:s.height,close:null});
}
export function acceptWork(s,tx,receipt){
 const {node,day,intervalStart}=receipt;
 assert(day===dayOf(s.money.time)&&day===dayOf(intervalStart)&&intervalStart%hour===0&&intervalStart===Math.floor(s.money.time/hour)*hour);
 const key=rowKey(day,node),row=tx.get(key);
 assert(row&&!row.credit&&!tx.get(dayKey(day)).close,'not assigned');
 const index=(intervalStart-day)/hour;
 assert((row.intervals.at(-1)?.[0]??-1)<index,'overlapping or repeated proof');
 const value=min(amount(row.exposure),locked(s,tx.get,node,row.address));
 assert(value>0n&&(!trial(s)||value>=levels(s,day)[0])&&s.authority.posSlashing.voting.validators.some(v=>consensusAddress(v.key)===row.address),'inactive bond');
 row.intervals.push([index,String(value)]);
 row.base=String(BigInt(row.base)+value*BigInt(hour));
 row.last=receipt;row.evidence=hash([row.evidence,receipt,String(value)]);
 tx.set(key,row);
}
export function divide(rows,pool){
 assert(pool>=0n&&pool<=ordinary&&rows.length<=256);
 const entries=rows.map(([id,r])=>{
  assert([2,3,4].includes(r.factor));hex(id);
  let index=-1,total=0n;
  for(const [i,value] of r.intervals){
   assert(integer(i)>index&&i<24&&amount(value)>0n&&amount(value)<=amount(r.exposure));
   index=i;total+=amount(value)*BigInt(hour);
  }
  assert.equal(String(total),r.base);
  return {id,weight:total*BigInt(r.factor)};
 });
 assert.equal(new Set(entries.map(e=>e.id)).size,entries.length);
 const weight=entries.reduce((v,e)=>v+e.weight,0n);
 let rest=weight?pool:0n;
 for(const e of entries){
  e.value=weight?pool*e.weight/weight:0n;rest-=e.value;
  e.remainder=weight?pool*e.weight%weight:0n;
 }
 entries.sort((a,b)=>a.remainder===b.remainder?(a.id<b.id?-1:1):a.remainder>b.remainder?-1:1);
 for(let i=0;i<Number(rest);i++)entries[i].value++;
 return {mint:weight?pool:0n,weight,byId:new Map(entries.map(e=>[e.id,{adjusted:String(e.weight),value:String(e.value)}]))};
}
export function closeDay(s,tx){
 if(trial(s)||rounds(s,s.rewards.calendarService.nextMintDay))return closeRoundDay(s,tx);
 const c=s.rewards.calendarService,t=terms(s),day=c.nextMintDay;
 if(day>=END||day+DAY>s.money.time)return;
 const k=dayKey(day),d=tx.get(k)??{day,nodes:[],height:null,close:null};
 assert(!d.close&&day>=START);
 const rows=d.nodes.map(id=>[id,tx.get(rowKey(day,id))]);
 const ceiling=calendarSourceCeiling(s,day+DAY),pool=ceiling-amount(c.mintedMicro);
 const {mint,weight,byId}=divide(rows,pool),next=amount(c.mintedMicro)+mint;
 const target=award(next),delta=target-credited(s);
 const total=amount(s.money.supply)+mint+delta;
 assert(next<=ordinary&&delta>=0n&&total<=cap);
 const output=delta?hash(['FOUNDER_WORK_V3',s.configHash,t.authorization,day]):null;
 if(output)assert(!s.money.outputs[output]);
 const journal=[];
 for(const [id,row] of rows){
  assert(row.credit===null);
  const n=s.rewards.nodes[id],credit=byId.get(id);
  if(amount(credit.value))n.earned=String(amount(n.earned)+amount(credit.value));
  row.credit=credit;row.last=null;
  tx.set(rowKey(day,id),row);journal.push([id,hash(row)]);
 }
 // Earned balances are irrevocable. Existing payout processing draws only their backing.
 s.money.fees=String(amount(s.money.fees)+mint);
 s.money.supply=String(total);s.rewards.minted=c.creditedMicro=c.mintedMicro=String(next);
 t.founderMicro=String(target);c.nextMintDay+=DAY;
 if(output)s.money.outputs[output]={owner:s.centuryFunds.manifest.founder.recipient,value:String(delta),unlock:0};
 d.close={height:s.height,block:s.blockHash,available:String(pool),weight:String(weight),issued:String(mint),
  carried:String(pool-mint),cumulative:String(next),founder:String(delta),founderTotal:t.founderMicro,
  founderLeft:String(100000000000000n-target),remaining:String(ordinary-next),output,rows:hash(journal)};
 t.history=hash([t.history,d]);tx.set(k,d);
}
export function advanceDays(s,tx,h){
 assert.equal(h.profile.intervalSeconds,hour);
 const today=dayOf(s.money.time);
 if(today<END&&(!(trial(s)||full(s))||today>=START))openDay(s,tx,today);
 // Earlier prepaid claims retain their ordering, custody and deadlines.
 if(h.nextDay>=START)closeDay(s,tx);
 const t=terms(s);
 for(let i=0;i<32&&t.prune+3*DAY<=today&&t.prune<s.rewards.calendarService.nextMintDay;i++,t.prune+=60){
  const key='service-rewards/anchors/'+t.prune;if(tx.get(key))tx.delete(key);
 }
}
export function auditDays(records,s){
 if(trial(s)||full(s))return auditRounds(records,s,divide);
 const t=terms(s),c=s.rewards?.calendarService;
 let history=t&&hash(['PREPARE_ADOPTED_ISSUANCE_V3',t.authorization]),total=0n;
 const remaining=new Set([...records.keys()].filter(k=>k.startsWith('issuance-v3/')));
 if(t&&s.centuryFunds.mainProgramme.activation){
  for(let day=START;day<Math.min(END,dayOf(s.money.time)+DAY);day+=DAY){
   const k=dayKey(day),d=records.get(k);
   if(!d){assert(day>=c.nextMintDay&&day<dayOf(s.money.time));continue;}
   assert(remaining.delete(k)&&d.day===day);
   assert.deepEqual(d.nodes,[...new Set(d.nodes)].sort());
   const rows=d.nodes.map(id=>{const key=rowKey(day,id);assert(remaining.delete(key));return [id,records.get(key)];});
   if(day>=c.nextMintDay){assert(!d.close);divide(rows,0n);continue;}
   const pool=calendarSourceCeiling(s,day+DAY)-total;
   const {mint,weight,byId}=divide(rows,pool);
   const prev=award(total);total+=mint;
   for(const [id,r] of rows)assert.deepEqual(r.credit,byId.get(id));
   const x=d.close;
   integer(x.height,1);assert(x.height<=s.height);hex(x.block);
   assert.deepEqual(x,{height:x.height,block:x.block,available:String(pool),weight:String(weight),issued:String(mint),
    carried:String(pool-mint),cumulative:String(total),founder:String(award(total)-prev),founderTotal:String(award(total)),
    founderLeft:String(100000000000000n-award(total)),remaining:String(ordinary-total),
    output:award(total)>prev?hash(['FOUNDER_WORK_V3',s.configHash,t.authorization,day]):null,rows:hash(rows.map(([id,r])=>[id,hash(r)]))});
   history=hash([history,d]);
  }
 }
 assert.equal(remaining.size,0);
 if(t){assert.equal(total,amount(c.mintedMicro));assert.equal(t.history,history);}
}
