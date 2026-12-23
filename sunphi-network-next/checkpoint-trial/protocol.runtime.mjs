import {strict,checkFrame,reconcile,economicPositions,eligibility} from './scope.runtime.mjs';
// Deterministic private chain interpreter. No public activation or transaction transport.
import assert from 'node:assert/strict';
import {hash,hex,verify,exact,canonical} from './crypto.mjs';
import {initial,step,threshold} from './council.runtime.mjs';
import {initBook,applyBook,checkSupply,roll,offers,recovery} from './book.runtime.mjs';
import {checkPolicy,reviewed} from './stage-review.runtime.mjs';
import {drafts} from './decisions.runtime.mjs';
import {attest} from './evidence.runtime.mjs';
export const live=Object.freeze({activation:null,broadcast:false,exchange:false,payments:false});
const amount=n=>{assert(typeof n==='string'&&/^(0|[1-9]\d{0,21})$/.test(n));return BigInt(n)};
function census(frame){
 hex(frame.root);assert(amount(frame.supply)>0n);
 const weights={},seen=new Set();let total=0n;
 for(const {owner,id,posted,operator} of frame.positions){
  assert(!seen.has(hex(id))&&/^[a-zA-Z0-9_-]{43,96}$/.test(owner));seen.add(id);
  assert(amount(operator)<=amount(posted));total+=amount(posted);
  weights[owner]=String(BigInt(weights[owner]??0)+amount(operator));
 }
 assert(total<=amount(frame.supply));return weights;
}
export function create(policy,frame,balances,height=0,time=0){
 assert((strict(policy)||policy.mode==='isolated-254')&&policy.chain===31337&&policy.activation===null);
 assert(Number.isSafeInteger(height)&&Number.isSafeInteger(time)&&time>0);
 assert(policy.quorumBps===6700&&policy.duration>=2&&Number.isSafeInteger(policy.duration));
 assert(new Set(policy.validators).size===policy.validators.length&&policy.validators.length>=3);
 assert(policy.readers.length>=3&&new Set(policy.readers).size===policy.readers.length&&policy.readers.every(k=>!policy.validators.includes(k)));
 assert(Number.isSafeInteger(policy.epoch)&&policy.epoch>0&&amount(policy.feeCap)>0n);
 checkPolicy(policy);
 assert(['temporary','full'].includes(policy.continuityMode));
 assert.equal(policy.motions.Continuity,hash(policy.continuityMode==='temporary'?drafts.Continuity:drafts.Full));
 const network=hash(['DueByte/PrivateReplay/254',policy,frame,balances,height,time]);
 const s=structuredClone({network,policy,frame,balances,height,time,council:initial(),adopted:{},operator:null,used:{},decisions:[],tip:network});
 if(frame.spendableHash!==undefined)assert.equal(frame.spendableHash,hash(balances));
 if(strict(policy)){
  checkFrame(frame);assert.deepEqual(frame.free,balances);
  assert(amount(policy.maxGasWei)>0n);
  s.controls=structuredClone(frame.controls);
  assert(policy.motions.A===hash(drafts.A)&&policy.motions.B===hash(drafts.B));
 }
 census(frame);initBook(s);checkSupply(s);return s;
}
export function message(s,action,actor,nonce,expires){
 return {domain:'DueByte/PrivateAction/254',network:s.network,actor,nonce,expires,action};
}
function authorize(s,command){
 const {action,proofs}=command;exact(command,['action','proofs']);
 assert(Array.isArray(proofs)&&proofs.length<=6);
 const actors=[];
 for(const p of proofs){
  const {actor,nonce,expires,sig}=p;
  assert(!actors.includes(actor)&&Number.isSafeInteger(expires)&&expires>=s.time&&expires<=s.time+86400);
  const id=hash([actor,hex(nonce)]);
  assert(!s.used[id]&&verify(message(s,action,actor,nonce,expires),sig,actor),'Invalid or reused signature');
  actors.push(actor);s.used[id]=true;
 }
 return actors;
}
const gross=(s,id)=>(strict(s.policy)?economicPositions(s):s.frame.positions).reduce((v,p)=>p.owner===id?v+amount(p.posted):v,0n);
const qualifies=(s,id)=>gross(s,id)>=threshold(amount(s.frame.supply));
const active=s=>!!s.council.formed&&s.height>s.council.formed;
const serving=s=>s.council.seats.filter(m=>m.status==='serving'&&qualifies(s,m.id));
const grace=14*86400;
function shortage(s){
 return active(s)&&serving(s).length<3;
}
function acting(s){
 return (s.council.acting??[]).filter(m=>m.until>s.time&&qualifies(s,m.id));
}
function continuitySlate(s,slate){
 if(s.policy.continuityMode==='temporary'){
  return slate.length===3-serving(s).length-acting(s).length&&slate.length>0&&
   slate.every(k=>!s.council.seats.some(m=>m.id===k)&&!acting(s).some(m=>m.id===k));
 }
 return slate.length===5&&serving(s).every(m=>slate.includes(m.id))&&slate.every(k=>!s.council.barred?.includes(k)&&!s.council.seats.some(m=>m.id===k&&m.status!=='serving'));
}
function monitor(s){
 if(s.council.acting){
  const available=s.council.seats.filter(m=>m.status!=='serving'||!qualifies(s,m.id));
  s.council.acting=acting(s).filter(m=>available.some(v=>v.id===m.forSeat)).slice(0,Math.max(0,3-serving(s).length));
 }
 if(!shortage(s))s.shortSince=null;
 else s.shortSince??=s.time;
}
const due=s=>!!s.adopted.Continuity&&s.adopted.Continuity===s.policy.motions.Continuity&&shortage(s)&&s.shortSince!=null&&s.time>=s.shortSince+grace;
function council(s,event,extra={}){
 s.council=step(s.council,event,{...s.frame,...(strict(s.policy)?{positions:economicPositions(s),seconds:true}:{}),now:s.time,network:s.network,height:s.height,index:s.index,...extra});
}
function operator(s,x,actors){
 if(x.kind==='propose'){
  exact(x,['kind','motion','textHash','slate','seat']);
  const {motion,slate,seat}=x;
  assert(!s.operator&&!s.council.open&&['A','B','Continuity','found','replace','recover','reelect'].includes(motion));
  assert(Array.isArray(slate)&&new Set(slate).size===slate.length&&hex(x.textHash));
  if(!s.council.formed){
   assert(actors[0]===s.policy.founder&&seat===null);
   if(motion==='found')assert(s.adopted.A&&s.adopted.B&&s.adopted.Continuity&&slate.length===5);
   else assert(['A','B','Continuity'].includes(motion)&&!s.adopted[motion]&&slate.length===0&&s.policy.motions[motion]===x.textHash);
  }else if(motion==='reelect'){
   assert(due(s)&&continuitySlate(s,slate)&&seat===null&&x.textHash===s.policy.motions.Continuity);
  }else{
   const prior=s.council.seats.find(m=>m.id===seat);
   assert(active(s)&&slate.length===1&&(prior?.status==='vacant'||(motion==='recover'&&prior?.status==='suspended'&&slate[0]===seat)));
   if(motion==='replace'){
    assert(s.council.results.some(v=>v.purpose==='nomination'&&v.result==='yes'&&v.textHash===hash([seat,slate,x.textHash,s.decisions.length])));
   }else assert(motion==='recover'&&serving(s).length<3);
  }
  assert.deepEqual(actors,s.council.formed?slate:[s.policy.founder,...slate.filter(k=>k!==s.policy.founder)]);
  assert(slate.every(k=>!acting(s).some(m=>m.id===k)));
  assert(slate.every(k=>!s.council.barred?.includes(k)&&qualifies(s,k)&&(motion==='reelect'||motion==='recover'&&seat===k||!s.council.seats.some(m=>m.id===k))));
  const weights=census(s.frame),end=(strict(s.policy)?s.time:s.height)+s.policy.duration;
  const id=hash([s.network,x,weights,s.frame.root,s.height,s.index,end]);
  s.operator={id,shortSince:s.shortSince,weights,end,votes:[],proposal:x,opening:s.frame.root};return;
 }
 const b=s.operator;assert(b&&x.ballot===b.id);
 if(x.kind==='operatorVote'){
  assert((strict(s.policy)?s.time:s.height)<b.end&&actors.length===1&&BigInt(b.weights[actors[0]]??0)>0n);
  assert(!b.votes.some(v=>v.actor===actors[0])&&['yes','no'].includes(x.choice));
  b.votes.push({actor:actors[0],choice:x.choice});return;
 }
 assert(x.kind==='decide'&&(strict(s.policy)?s.time:s.height)>=b.end&&!actors.length);
 const sum=v=>b.votes.reduce((a,r)=>r.choice===v?a+amount(b.weights[r.actor]):a,0n);
 const possible=Object.values(b.weights).reduce((a,v)=>a+amount(v),0n);
 const yes=sum('yes'),no=sum('no'),{motion,slate,seat}=b.proposal;
 const continuity=motion!=='reelect'||(due(s)&&continuitySlate(s,slate)&&b.shortSince===s.shortSince);
 const passed=continuity&&yes>no&&(yes+no)*10000n>=possible*BigInt(s.policy.quorumBps)&&slate.every(k=>qualifies(s,k)&&!acting(s).some(m=>m.id===k))&&(motion!=='recover'||serving(s).length<3);
 if(passed){
  if(motion==='reelect'){
   council(s,{kind:s.policy.continuityMode==='temporary'?'deputise':'reelect'},{elected:slate,consents:slate,adopted:true,electionFinal:true,continuity:due(s)});
  }else if(motion==='found'||seat!==null){
   council(s,seat===null?{kind:'found'}:{kind:motion==='recover'&&slate[0]===seat?'restoreCapacity':'replace',subject:seat},{adopted:true,electionFinal:true,elected:slate,consents:slate});
  }else s.adopted[motion]=b.proposal.textHash;
 }
 s.decisions.push({...b,yes:String(yes),no:String(no),passed});s.operator=null;
}
function govern(s,x,actors){
 if(['propose','operatorVote','decide'].includes(x.kind))return operator(s,x,actors);
 assert(active(s)&&!s.operator,'Existing operator procedure applies');
 if(x.kind==='open'){
  const voters=[...serving(s),...acting(s).filter(m=>m.forSeat!==x.subject)];
  if(strict(s.policy)){
   assert(actors.length>=1&&x.durationSeconds===s.policy.duration&&x.end===undefined);
   x={...x,end:s.time+x.durationSeconds};
  }else assert(actors.length>=1&&x.end===s.height+s.policy.duration);
  if(x.purpose==='restore')assert(actors[0]===x.subject);
  else assert(voters.some(m=>m.id===actors[0]));
  const excluded=x.recused??[];
  assert(Array.isArray(excluded)&&new Set(excluded).size===excluded.length&&excluded.every(id=>voters.some(m=>m.id===id)));
  assert.deepEqual(actors.slice(1),excluded,'All recusals require the member signature');
  council(s,x,{requester:actors[0]});
 }else if(x.kind==='vote'){
  assert(actors.length===1);council(s,x,{signer:actors[0]});
 }else if(x.kind==='cancelBallot'){
  assert(actors.length>=3&&actors.every(id=>s.council.open.voters.some(m=>m.id===id)));
  council(s,{kind:'cancel',ballot:x.ballot},{cancellationApproved:true});
 }else{
  assert(x.kind==='close'&&!actors.length);council(s,x);
 }
}
export function applyBlock(before,block){
 const {header,commands,frame,signatures}=block;
 exact(header,['network','height','time','previous','transactions','state']);
 assert(header.network===before.network&&header.height===before.height+1&&header.previous===before.tip);
 assert(Number.isSafeInteger(header.time)&&header.time>=before.time&&header.state===hash(frame));
 assert(Array.isArray(commands)&&commands.length<=128&&header.transactions===hash(commands)&&Buffer.byteLength(canonical(block))<=2097152);
 attest(header,signatures,before.policy.validators);
 return execute(before,header,commands,frame);
}
// Admission returns only a projection. A signed commit independently repeats the transition.
export function admit(before,commands,frame,time){
 assert(before.policy.mode==='isolated-256'&&Number.isSafeInteger(time)&&time>=before.time);
 assert(Array.isArray(commands)&&commands.length<=128);
 const header={network:before.network,height:before.height+1,time,previous:before.tip,transactions:hash(commands),state:hash(frame)};
 assert(Buffer.byteLength(canonical({header,commands,frame}))<=2097152-4096);
 return execute(before,header,commands,frame);
}
function execute(before,header,commands,frame){
 census(frame);
 // Separate offline overlays cannot follow a base spend without a fresh reconciliation.
 const s=structuredClone(before);
 if(strict(s.policy))reconcile(s,frame);
 else assert.equal(frame.spendableHash,before.frame.spendableHash,'Unreconciled base spend');
 Object.assign(s,{height:header.height,time:header.time,frame:structuredClone(frame)});
 monitor(s);roll(s);
 for(const [index,c] of structuredClone(commands).entries()){
  s.index=index;
  const actors=authorize(s,c),x=c.action;
  if(['transfer','bond','post','cancel','reserve','confirm','observe','finish'].includes(x.kind)){
   const op=reviewed(s,x,actors);
   applyBook(s,op,actors);
  }
  else govern(s,x,actors);
  monitor(s);
 }
 checkSupply(s);s.tip=hash(header);return s;
}
export function overview(s,owner,route,quantity,offset=0,limit=5){
 const seat=s.council.seats.find(m=>m.id===owner),b=s.council.open;
 const mine=Object.entries(s.fills).filter(([,v])=>[v.terms.buyer,v.terms.seller].includes(owner));
 const last=s.council.results.at(-1);
 return {network:s.network,height:s.height,book:offers(s,route,quantity,offset,limit),
  recovery:[...mine.filter(([,v])=>!v.result).reverse(),...mine.filter(([,v])=>v.result).slice(-10).reverse()].map(([id])=>recovery(s,id)),
  council:{...(strict(s.policy)?{eligibility:eligibility(s,owner),clock:'seconds'}:{}),shortSince:s.shortSince??null,graceEnds:shortage(s)?s.shortSince+grace:null,acting:acting(s),canReelect:due(s)&&serving(s).length+acting(s).length<3&&!s.operator&&!b,authority:active(s)?'Council':'Existing procedure',qualified:qualifies(s,owner),
   status:seat?.status??'Not elected',misses:seat?.misses??0,eligible:serving(s).length,
   quorum:b?b.voters.length:0,ballot:b?.id??null,cast:b?.votes.length??0,until:b?.end??null,
   vacant:s.council.seats.filter(m=>m.status==='vacant').length,last:last?.result??null,tie:last?.tie??null,
   canResume:active(s)&&!b&&!s.operator&&(seat?.status==='suspended'||!!s.council.barred?.includes(owner))&&qualifies(s,owner)&&serving(s).length+acting(s).filter(m=>m.forSeat!==owner).length>=3}};
}
