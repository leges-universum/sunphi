// Deterministic offline agreement and evidence replay. All numbers are TEST cents.
import assert from 'node:assert/strict';
import {hash,exact,verify,hex} from '../crypto.mjs';
import {decisionReport,charge,units} from './escrow.mjs';
import {validatePlan,split,stepDown,barred} from './schedule232.mjs';
export const roles=['Payer','Recipient','Agent','Standby','Counsel','Arbiter','Alternate'];
const parties=roles.slice(0,2),agents=roles.slice(2,4);
export const rules={version:4,clock:"UTC seconds",asset:'TEST',places:2,start:2,review:14,fallback:3,escalate:7,policy:'Standby then external review',share:50};
export const address=key=>'TEST-REG-'+hash({scope:'duebyte/test-agent-application/v1',key}).slice(0,16).toUpperCase();
export const initial=()=>({n:0,day:0,time:0,head:null,profiles:{},reviews:{},directory:{},orders:{},funds:{Payer:10000000,Recipient:0,Agent:1000000,Standby:1000000,Arbiter:0,Alternate:0}});
export function money(value){
  const n=Number(units(value,2));
  assert(n>0&&Number.isSafeInteger(n));
  return n;
}
export function identity(s,role){
  const key=s.profiles[role];
  if(!key)return null;
  const suspended=s.suspended?.[s.people?.[role]?.person];
  const id=address(key),r=s.directory[id];
  if(!r)return suspended!==undefined?null:{id,generation:0,kind:'Direct · unregistered'};
  const proof=s.reviews[id];
  if(r.revision<=suspended||r.status!=='Active'||r.until<=s.time||!proof||proof.kind!==r.kind||proof.before+1!==r.revision||
     proof.expires<r.until-90*86400||!r.decision)return null;
  return {id,generation:r.revision,kind:r.kind,decision:r.decision,until:r.until,attestation:proof.digest};
}
export const valid=(s,d,r)=>!barred(s,d,r)&&!!d.appointed[r]&&hash(d.appointed[r])===hash(identity(s,r));
const panel=['Arbiter','Alternate'];
export function newRound(d){
 d.round=(d.round||0)+1;d.votes={};d.proposal=null;
}
export function expireVotes(s,d){
 if(!closed(d)&&((d.proposal&&d.proposal.until<=s.day)||(!d.proposal&&Object.keys(d.votes).length))){
   newRound(d);log(s,d,'Clock','Renew joint consent');
 }
}
function refer(s,d){
  newRound(d);
  if(d.substitute){d.substitute=null;d.active=null;d.stage='Resolution required';d.deadline=null;return}
  const next=panel.find(r=>d.panel?.includes(r)&&!d.used.includes(r)&&valid(s,d,r));
  if(!next){d.active=null;d.stage='Resolution required';d.deadline=null;return}
  d.used.push(next);d.active=next;d.stage='Final review';d.started=null;d.deadline=(d.contract.reviewDays?Math.max(s.day,d.contract.evidenceBy):s.day)+7*86400;
}
const closed=d=>['Released','Refunded','Cancelled'].includes(d.stage);
function unbond(s,d,r){
  s.funds[r]+=d.bonds[r];d.bonds[r]=0;
}
function bond(s,d,r){
  const n=d.contract.schedule?split(d,money).reduce((v,row)=>v+row.bond,0):Math.floor(d.fee/2);
  assert(!d.bonds[r]&&s.funds[r]>=n);
  s.funds[r]-=n;d.bonds[r]=n;
}
function cancel(s,d){
  assert(!d.held);agents.forEach(r=>unbond(s,d,r));d.stage='Cancelled';d.deadline=null;
}
function lock(s,d,r){
  d.active=r;d.stage='Locked';d.startBy=s.day+86400*rules.start;d.deadline=d.contract.reviewDays
    ? Math.max(s.day,d.contract.evidenceBy)+86400*d.contract.reviewDays
    : s.day+86400*rules.review;d.started=null;
}
function log(s,d,role,event){
  d.revision++;d.log.push({day:s.day,role,event});
}
function escalate(s,d){
  newRound(d);
  agents.forEach(r=>unbond(s,d,r));
  d.stage='External review';d.active=null;d.deadline=s.day+86400*rules.escalate;
  d.caseId='CASE-'+hash([d.ref,d.terms,d.revision]).slice(0,12).toUpperCase();
}
function replace(s,d,cause){
  const r=d.active;
  d.departed??={};
  d.departed[r]={time:s.day,cause,advance:d.earnedBy===r?d.advance:0,
    restored:d.earnedBy===r&&cause!=='Authority changed'?d.advance:0};
  if(d.advance&&d.earnedBy===r&&cause!=='Authority changed'){
    assert(d.bonds[r]===d.advance);
    d.held+=d.advance;d.recovered+=d.advance;d.bonds[r]=0;d.advance=0;d.earnedBy=null;
  }
  unbond(s,d,r);
  d.active=null;d.started=null;d.cause=cause;
  if(r==='Agent'&&valid(s,d,'Standby')){
    d.stage='Standby review';d.deadline=s.day+86400*rules.fallback;
  }else escalate(s,d);
}
export function due(s,d){
  if(closed(d))return;
  expireVotes(s,d);
  let event;
  if(!d.held){
    if(s.day>=d.deadline){cancel(s,d);event='Offer expired'}
    else if(Object.keys(d.appointed).some(r=>!valid(s,d,r))&&d.stage!=='Reappoint'){
      agents.forEach(r=>unbond(s,d,r));d.stage='Reappoint';d.approvals=[];event='Authority changed';
    }
  }else if(d.stage==='Locked'){
    if(!valid(s,d,d.active))event='Authority changed';
    else if(s.day>=(d.started===null?d.startBy:d.deadline))event='Service deadline missed';
    if(event)replace(s,d,event);
  }else if(d.stage==='Standby review'&&(!valid(s,d,'Standby')||s.day>=d.deadline)){
    escalate(s,d);event='Standby unavailable';
  }else if(d.stage==='External review'&&s.day>=d.deadline){
    refer(s,d);event='External review overdue';
  }else if(d.stage==='Final review'&&(s.day>=d.deadline||!valid(s,d,d.active))){
    refer(s,d);event='Final authority unavailable';
  }
  if(event)log(s,d,'Clock',event);
}
export function terms(s,d){
  return hash({rules,contract:d.contract,ref:d.ref,amount:d.amount,fee:d.fee,quote:d.quote,appointed:d.appointed,
    parties:parties.map(r=>s.profiles[r]),procedure:d.procedure,panel:d.panel,cap:d.cap});
}
export function reportFor(s,d,role,action,input){
  const x=decisionReport({id:d.ref,ref:d.ref,stage:'Locked',agent:d.active,started:d.started,revision:d.revision,
    principal:d.amount*10000,fee:d.fee*10000,paid:d.advance*10000,recovered:d.recovered*10000},role,action,input,s.day);
  return {...x,completion:String((panel.includes(role)?Math.min(d.cap,d.fee-d.advance):d.fee-d.advance)*10000),beneficiary:action==='release'?'Recipient':'Payer',advanceRecipient:d.earnedBy,terms:d.terms};
}
function finish(s,d,result,agent){
  assert(d.held===d.amount+d.fee-d.advance);
  const balance=d.fee-d.advance;
  d.completion=!agent?0:panel.includes(agent)?Math.min(d.cap,balance):balance;
  if(agent)s.funds[agent]+=d.completion;
  s.funds.Payer+=balance-d.completion;
  if(result==='release'){d.available=d.amount;d.stage='Released'}
  else{s.funds.Payer+=d.amount;d.stage='Refunded'}
  d.held=0;d.deadline=null;
  agents.forEach(r=>unbond(s,d,r));
}
export function change(s,role,ref,action,x){
  const party=parties.includes(role);assert(roles.includes(role));
  assert(typeof ref==='string'&&/^DEMO-[A-Z0-9]{1,16}$/.test(ref));
  let d=s.orders[ref];
  if(action==='create'||action==='renew'){
    validatePlan(x.contract,money(x.amount),s.day,obligation,money);
    assert(x.contract.fallback===(x.panel.length?'Independent review':'Joint decision'));
    assert(role==='Payer'&&roles.slice(0,4).every(r=>s.profiles[r]));
    exact(x,['amount','primary','standby','panel','procedure','contract']);
    assert(x.procedure==='Recipient controls withdrawal'&&Array.isArray(x.panel)&&[0,2].includes(x.panel.length));
    const amount=money(x.amount);
    assert(amount<=s.funds.Payer);
    if(action==='create'){
      assert(!d);
      d=s.orders[ref]={ref,revision:0,log:[],held:0,recovered:0,advance:0,earnedBy:null,bonds:{Agent:0,Standby:0},attempts:[],available:0};
    }else {assert(d&&!d.held&&!closed(d));agents.forEach(r=>unbond(s,d,r))}
    const appointed={Agent:identity(s,'Agent'),Standby:identity(s,'Standby')};
    if(x.panel.length){
      for(const [i,r] of panel.entries()){
        const candidate=identity(s,r);
        assert(candidate&&x.panel[i]===candidate.id);
        appointed[r]=candidate;
      }
    }
    assert(appointed.Agent&&appointed.Standby&&x.primary===appointed.Agent.id&&x.standby===appointed.Standby.id);
    Object.assign(d,{contract:x.contract,appointed,amount,panel:x.panel.length?[...panel]:[],cap:0,used:[],accepted:[],procedure:x.procedure,stage:'Nomination',deadline:Math.min(s.day+7*86400,x.contract.evidenceBy),
      approvals:[],votes:{},fee:0,quote:null,terms:null});
    return log(s,d,role,action);
  }
  assert(d);
  if(!['quote','release','refund','request','statement','acceptPanel','review','recuse','withdraw'].includes(action))exact(x,[]);
  if(action==='cancel'){
    assert(party&&!closed(d));cancel(s,d);
  }else if(action==='nominate'){
    assert(role==='Recipient'&&d.stage==='Nomination');d.stage='Agent invited';
  }else if(action==='quote'){
    assert(role==='Agent'&&['Agent invited','Standby consent','Panel consent','Review terms','Ready'].includes(d.stage));
    exact(x,['mode','value']);
    const micros=charge(BigInt(d.amount)*10000n,x.mode,x.value);
    const fee=Number((micros+5000n)/10000n);
    assert(fee>=2&&fee<=d.amount);
    agents.forEach(r=>unbond(s,d,r));d.fee=fee;d.quote=x;d.approvals=[];bond(s,d,role);
    d.cap=d.panel.length?Math.ceil(fee/2):0;d.accepted=[];d.terms=terms(s,d);d.stage='Standby consent';
  }else if(action==='consent'){
    assert(role==='Standby'&&d.stage==='Standby consent');bond(s,d,role);d.stage=d.panel.length?'Panel consent':'Review terms';
  }else if(action==='acceptPanel'){
    exact(x,['independent','terms']);
    assert(d.stage==='Panel consent'&&d.panel.includes(role)&&!d.accepted.includes(role)&&valid(s,d,role));
    assert(x.independent===true&&x.terms===d.terms);
    d.accepted.push(role);
    if(d.accepted.length===2)d.stage='Review terms';
  }else if(action==='declinePanel'){
    assert(d.stage==='Panel consent'&&d.panel.includes(role));cancel(s,d);
  }else if(action==='recuse'){
    assert(d.stage==='Final review'&&role===d.active);stepDown(s,d,role,x);refer(s,d);
  }else if(action==='review'){
    assert(d.stage==='Final review'&&role===d.active&&valid(s,d,role)&&d.started===null);
    if(d.substitute){exact(x,['independent']);assert(x.independent===true);d.accepted.push(role)}
    else exact(x,[]);
    d.started=s.day;
  }else if(action==='approve'){
    assert(party&&d.stage==='Review terms'&&!d.approvals.includes(role)&&d.terms===terms(s,d));
    d.approvals.push(role);if(d.approvals.length===2)d.stage='Ready';
  }else if(action==='fund'){
    assert(s.day<d.contract.evidenceBy&&role==='Payer'&&d.stage==='Ready'&&d.terms===terms(s,d));
    assert(Object.keys(d.appointed).every(r=>valid(s,d,r)));
    if(d.contract.reviewDays)assert(d.contract.fallback===(d.panel.length?'Independent review':'Joint decision'));
    d.held=d.amount+d.fee;assert(d.held<=s.funds.Payer);s.funds.Payer-=d.held;lock(s,d,'Agent');
  }else if(action==='take'){
    assert(role==='Standby'&&d.stage==='Standby review'&&valid(s,d,role));lock(s,d,role);
  }else if(action==='withdraw'){
    assert(role===d.active&&d.stage==='Locked');if(Object.hasOwn(x,'reason'))stepDown(s,d,role,x);else exact(x,[]);replace(s,d,'Withdrawal');
  }else if(action==='start'){
    assert(role===d.active&&d.stage==='Locked'&&d.started===null);
    d.started=s.day;
    if(!d.advance){
      d.advance=Math.floor(d.fee/2);d.earnedBy=role;
      s.funds[role]+=d.advance;d.held-=d.advance;
    }
  }else if(['release','refund'].includes(action)){
    assert(['Locked','Final review'].includes(d.stage)&&role===d.active&&d.started!==null&&valid(s,d,role));
    if(d.stage==='Final review')assert(d.accepted.includes(role)&&s.day<d.deadline);
    exact(x,['codes','note','confirmed','document','evidence']);
    assert(x.document===d.contract.commitment&&['Consistent','Conflicting','Missing'].includes(x.evidence));
    assert(Array.isArray(x.codes));
    assert(x.codes.includes('F06')===(x.evidence==='Missing'));
    assert(x.codes.includes('F07')===(x.evidence==='Conflicting'));
    if(action==='release')assert(x.evidence==='Consistent');
    if(x.codes.some(c=>['F05','F06'].includes(c)))assert(s.day>=d.contract.evidenceBy);
    if(x.codes.some(c=>c.endsWith('99')))assert(typeof x.note==='string'&&x.note.trim().length>=12);
    const detail=reportFor(s,d,role,action,x);
    d.report={detail,evidence:x.evidence,document:x.document,day:s.day,by:role,outcome:action};finish(s,d,action,role);
  }else if(action==='withdrawVote'){
    assert(party&&d.proposal&&d.votes[role]&&!closed(d));
    newRound(d);
  }else if(['jointRelease','jointRefund','inviteArbiter','inviteAlternate'].includes(action)){
    assert(party&&['External review','Resolution required'].includes(d.stage));
    const target=action.startsWith('invite')?action.slice(6):null;
    if(target)assert(d.stage==='Resolution required'&&d.options?.[target]);
    if(!d.proposal){
      const until=Math.min(d.deadline??Infinity,s.day+7*86400);
      assert(until>s.day);
      const mandate=target?d.options[target]:null;
      const round=d.round||1;
      d.proposal={action,round,until,mandate,id:hash([ref,d.terms,round,action,mandate,until])};
    }
    const p=d.proposal;
    assert(p.action===action&&s.day<p.until&&!d.votes[role]);
    assert(p.id===hash([ref,d.terms,d.round||1,action,p.mandate,p.until]));
    d.votes[role]=action;
    if(parties.every(r=>d.votes[r]===action)){
      if(!target)finish(s,d,action==='jointRelease'?'release':'refund',null);
      else{
        assert(hash(p.mandate)===hash(d.options[target]));
        d.replacements??=[];d.replacements.push({...p,day:s.day,votes:{...d.votes}});
        d.appointed[target]=p.mandate;
        d.accepted=d.accepted.filter(r=>r!==target);
        d.active=target;d.started=null;d.substitute=target;
        d.cap=Math.ceil(d.fee/2);
        d.stage='Final review';d.deadline=Math.max(s.day,d.contract.evidenceBy)+7*86400;
        newRound(d);
      }
    }
  }else if(action==='saveBalance'){
    assert(role==='Recipient'&&d.stage==='Released'&&d.available>0);
    d.saved=(d.saved||0)+d.available;s.funds.Recipient+=d.available;d.available=0;
  }else{
    assert.fail('Unknown action');
  }
  log(s,d,role,action);
}

function obligation(x,now){
  exact(x,['kind','reference','version','milestone','criterion','evidenceBy','dispute','commitment','reviewDays','fallback']);
  assert(['Goods','Contract work','Services'].includes(x.kind));
  for(const k of ['reference','version','milestone','criterion','dispute'])
    assert(typeof x[k]==='string'&&x[k].trim()===x[k]&&/^[\p{L}\p{N}][^\p{C}]{0,159}$/u.test(x[k]));
  assert(x.criterion.length>=8&&x.dispute.length>=8);
  assert(Number.isSafeInteger(x.evidenceBy)&&x.evidenceBy>now&&x.evidenceBy<=now+365*86400);
  assert([2,7,14].includes(x.reviewDays));
  hex(x.commitment);
}
