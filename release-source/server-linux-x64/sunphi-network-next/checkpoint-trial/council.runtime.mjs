// Deterministic evaluator for a reviewed rule change. No production action or authority.
import assert from 'node:assert/strict';
import {hash,hex} from './crypto.mjs';
const grantBalance=(s,id)=>BigInt(s.centuryFunds?.mainProgramme?.warmupGrant?.positions?.[id]?.remaining??'0');
import {lockedSupport} from './support-accounting.mjs';
import {preparedVotingMinimum} from './worker-collateral.mjs';
export const councilActivation=null;
const amount=x=>{assert(typeof x==='string'&&/^(0|[1-9][0-9]{0,24})$/.test(x));return BigInt(x)};
export function threshold(supply){
 assert(typeof supply==='bigint'&&supply>0n);
 return (supply+49n)/50n;
}
// One certified wallet view and bond proofs under the same application root.
export function collateral(s,owner,proofs){
 assert(owner&&Number.isSafeInteger(s.height)&&proofs.height===s.height&&proofs.owner===owner);
 const unit=amount(s.money.unitScale??'1');
 assert(unit===1000000n||unit===1n);
 const factor=1000000n/unit,supply=amount(s.money.supply)*factor,min=threshold(supply);
 const accounts=s.workerFunding?.accounts??{};
 const ids=Object.keys(accounts).filter(id=>accounts[id].owner===owner).sort();
 assert.deepEqual(Object.keys(proofs.bonds).sort(),ids,'Incomplete owner set');
 let gross=0n,weight=0n,known=true;
 const nodes=ids.map(id=>{
  hex(id);
  const a=accounts[id],node=s.money.nodes[id],bond=proofs.bonds[id];
  assert(node&&[null,owner].includes(bond),'Missing node or mismatched proof');
  const posted=amount(node.stake)*factor;
  gross+=posted;
  let w=0n;
  if(bond){
   const net=amount(a.depositedMicro)-amount(a.withdrawnMicro??'0');
   const backing=posted-grantBalance(s,id)-lockedSupport(s,id)-amount(a.initialStakeMicro??'0');
   // The existing operator calculation may add escrowed order principal.
   // If the net cap is not already reached, do not guess a missing value.
   if(net>0n&&backing<net){known=false;w=null}
   else if(net>0n){weight+=net;w=net}
  }
  return {id,posted:String(posted),operator:w===null?null:String(w)};
 });
 const admission=preparedVotingMinimum(s);
 return {height:s.height,owner,supply:String(supply),minimum:String(min),gross:String(gross),
  gap:String(min>gross?min-gross:0n),qualified:gross>=min,operator:known?String(weight):null,
  admission:admission===null?null:String(amount(admission)),nodes,authority:'existing'};
}
// Reducer inputs must come from the verified ledger adapter. It is deliberately
// not registered as a transaction handler. Caller cannot enact a ballot here.
export const initial=()=>({formed:null,seats:[],open:null,results:[],height:0});
const majority=(yes,no,n)=>yes*2>n?'yes':no*2>n?'no':'pending';
export function step(before,event,frame){
 const s=structuredClone(before),{height,network,supply,positions}=frame;
 assert(Number.isSafeInteger(height)&&(height>s.height||height===s.height&&Number.isSafeInteger(frame.index)&&frame.index>(s.index??-1))&&hex(network)&&(!s.network||network===s.network));
 s.height=height;s.index=frame.index??0;s.network=network;
 const min=threshold(amount(supply)),byWallet=new Map(),seen=new Set();
 for(const {id,owner,posted} of positions){
  assert(!seen.has(hex(id))&&typeof owner==='string'&&owner);seen.add(id);
  byWallet.set(owner,(byWallet.get(owner)??0n)+amount(posted));
 }
 const gross=id=>byWallet.get(id)??0n;
 const valid=id=>gross(id)>=min;
 const seat=id=>({id,status:'serving',misses:0});
 const {kind,subject}=event;
 const clock=frame.seconds?frame.now:height;
 if(frame.seconds)assert(Number.isSafeInteger(clock)&&clock>0);
 if(!s.formed){
  if(kind==='existing')return s;
  assert(kind==='found'&&frame.adopted===true&&frame.electionFinal===true);
  const slate=frame.elected;
  assert(slate.length===5&&new Set(slate).size===5&&slate.every(id=>valid(id)&&frame.consents.includes(id)));
  s.seats=slate.map(seat);s.formed=height;return s;
 }
 assert(height>s.formed);const member=s.seats.find(x=>x.id===subject);
 if(kind==='deputise'){
  assert(!s.open&&frame.adopted===true&&frame.electionFinal===true&&frame.continuity===true);
  const current=s.seats.filter(m=>m.status==='serving'&&valid(m.id));
  const prior=s.acting??[],slate=frame.elected;
  assert(Number.isSafeInteger(frame.now)&&slate.length>0&&slate.length+current.length+prior.length===3);
  assert(new Set(slate).size===slate.length&&slate.every(id=>valid(id)&&frame.consents.includes(id)&&
   ![...s.seats,...prior].some(m=>m.id===id)));
  const gaps=s.seats.filter(m=>!current.includes(m)&&!prior.some(a=>a.forSeat===m.id));
  s.acting=[...prior,...slate.map((id,i)=>({...seat(id),forSeat:gaps[i].id,until:frame.now+14*86400}))];
  return s;
 }
 if(kind==='reelect'){
  const slate=frame.elected;
  assert(!s.open&&frame.adopted===true&&frame.electionFinal===true&&frame.continuity===true);
  const keep=s.seats.filter(m=>m.status==='serving'&&valid(m.id));
  assert(keep.length<3&&keep.every(m=>slate.includes(m.id)));
  s.barred??=[];
  for(const m of s.seats)if(m.status==='suspended')s.barred.push(m.id);
  assert(slate.every(id=>!s.barred.includes(id)&&!s.seats.some(m=>m.id===id&&m.status==='vacant')));
  (s.priorTerms??=[]).push({height,seats:structuredClone(s.seats)});
  assert(slate.length===5&&new Set(slate).size===5&&slate.every(id=>valid(id)&&frame.consents.includes(id)));
  s.seats=slate.map(id=>s.seats.find(m=>m.id===id)??seat(id));
  s.renewed=height;return s;
 }
 if(kind==='restoreCapacity'){
  assert(!s.open&&member?.status==='suspended'&&frame.electionFinal===true&&valid(subject));
  assert(frame.consents.includes(subject)&&s.seats.filter(m=>m.status==='serving'&&valid(m.id)).length<3);
  Object.assign(member,seat(subject));return s;
 }
 if(kind==='replace'){
  assert(!s.open&&member?.status==='vacant'&&frame.electionFinal===true&&frame.elected.length===1);
  const id=frame.elected[0];
  assert(!s.barred?.includes(id)&&valid(id)&&!s.seats.some(x=>x.id===id)&&frame.consents.includes(id));
  s.seats[s.seats.indexOf(member)]=seat(id);return s;
 }
 if(kind==='open'){
  assert(height>(s.renewed??0));
  const {purpose,textHash,end,recused=[]}=event;
  assert(!s.open&&['admission','nomination','ordinary','restore'].includes(purpose));
  assert(Number.isSafeInteger(end)&&end>clock&&hex(textHash));
  if(purpose==='restore')assert((member?.status==='suspended'||s.barred?.includes(subject))&&valid(subject)&&frame.requester===subject);
  else assert(subject===undefined);
  const voters=[...s.seats,...(s.acting??[]).filter(x=>x.until>frame.now&&x.forSeat!==subject)].filter(x=>x.status==='serving'&&valid(x.id)&&!recused.includes(x.id))
   .map(x=>({id:x.id,bond:String(gross(x.id))}));
  assert(voters.length>=3,'Operator procedure needed to restore capacity');
  const body={network,height,index:s.index,purpose,textHash,end,supply,subject:subject??null,recused,voters};
  s.open={...body,id:hash(body),votes:[]};return s;
 }
 const b=s.open;
 assert(b&&event.ballot===b.id);
 if(kind==='vote'){
  assert(clock<b.end&&frame.signer&&b.voters.some(x=>x.id===frame.signer));
  assert(!b.votes.some(x=>x.id===frame.signer)&&['yes','no','abstain'].includes(event.choice));
  b.votes.push({id:frame.signer,choice:event.choice});return s;
 }
 if(kind==='cancel'){
  assert(frame.cancellationApproved===true&&clock<b.end);s.results.push({...b,result:'cancelled'});s.open=null;return s;
 }
 assert(kind==='close'&&clock>=b.end);
 for(const voter of b.voters){
  const m=s.seats.find(x=>x.id===voter.id);
  if(!m)continue; // Acting ballots stay frozen even after the limited mandate ends.
  m.misses=b.votes.some(x=>x.id===voter.id)?0:m.misses+1;
  if(m.misses===3)m.status='suspended';
 }
 const count=v=>b.votes.filter(x=>x.choice===v).length;
 const y=count('yes'),n=count('no');
 let result=majority(y,n,b.voters.length);
 if(['admission','nomination'].includes(b.purpose)&&y<3&&result==='yes')result='pending';
 if(b.purpose==='restore'){
  if(b.voters.length===4&&y===2&&n===2){
   const sum=v=>b.votes.filter(x=>x.choice===v).reduce((a,x)=>a+amount(b.voters.find(w=>w.id===x.id).bond),0n);
   const yes=sum('yes'),no=sum('no');
   b.tie={yes:String(yes),no:String(no)};
   result=yes>no?'yes':no>yes?'no':'pending';
  }
  const target=s.seats.find(x=>x.id===b.subject);
  if(!target){
   if(result==='yes')s.barred=s.barred.filter(id=>id!==b.subject);
  }else if(result==='yes'&&frame.seconds&&!valid(target.id))result='pending';
  else if(result==='yes')Object.assign(target,seat(target.id));
  else if(result==='no')target.status='vacant';
 }
 s.results.push({...b,result});s.open=null;return s;
}
