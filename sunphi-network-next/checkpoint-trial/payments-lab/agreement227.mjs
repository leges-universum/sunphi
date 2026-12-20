// Deterministic offline agreement and evidence replay. All numbers are TEST cents.
import assert from 'node:assert/strict';
import {hash,exact,verify,hex} from '../crypto.mjs';
import {decisionReport,charge,units} from './escrow.mjs';
import {delivery} from './delivery227.mjs';
export const roles=['Payer','Recipient','Agent','Standby','Counsel','Arbiter','Alternate'];
const parties=roles.slice(0,2),agents=roles.slice(2,4);
export const rules={version:3,asset:'TEST',places:2,start:2,review:14,fallback:3,escalate:7,policy:'Standby then external review',share:50};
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
  const id=address(key),r=s.directory[id];
  if(!r)return {id,generation:0,kind:'Direct · unregistered'};
  const proof=s.reviews[id];
  if(r.status!=='Active'||r.until<=s.time||!proof||proof.kind!==r.kind||proof.before+1!==r.revision||
     proof.expires<r.until-90*86400||!r.decision)return null;
  return {id,generation:r.revision,kind:r.kind,decision:r.decision,until:r.until,attestation:proof.digest};
}
function snapshot(s,rows,time){
  assert(Number.isSafeInteger(time)&&time>=s.time&&Array.isArray(rows)&&rows.length<=100);
  s.time=time;
  const seen=new Set();
  for(const r of rows){
    exact(r,['agent','revision','status','decision','kind','until']);
    assert(/^TEST-REG-[A-F0-9]{16}$/.test(r.agent)&&!seen.has(r.agent));
    assert(['Notary','Independent reviewer','Financial institution'].includes(r.kind));
    assert(['Pending','Cleared','Rejected','Active','Revoked','Expired','Suspended'].includes(r.status));
    seen.add(r.agent);
    const prev=s.directory[r.agent];
    assert(Number.isSafeInteger(r.revision)&&r.revision>=1&&Number.isSafeInteger(r.until));
    if(r.status==='Active'){hex(r.decision);assert(r.until>time&&r.until<=time+90*86400)}
    if(prev){
      assert(r.kind===prev.kind&&r.revision>=prev.revision);
      if(prev.status==='Revoked')assert(r.status==='Revoked');
      if(r.revision===prev.revision)assert(hash(prev)===hash(r)||
        (prev.status==='Active'&&r.status==='Expired'&&time>=prev.until&&hash({...prev,status:'Expired'})===hash(r)));
    }
    s.directory[r.agent]=r;
  }
  assert(Object.keys(s.directory).every(id=>seen.has(id)));
}
export const valid=(s,d,r)=>!!d.appointed[r]&&hash(d.appointed[r])===hash(identity(s,r));
const panel=['Arbiter','Alternate'];
function refer(s,d){
  const next=panel.find(r=>d.panel?.includes(r)&&!d.used.includes(r)&&valid(s,d,r));
  if(!next){d.active=null;d.stage='Resolution required';d.deadline=null;return}
  d.used.push(next);d.active=next;d.stage='Final review';d.started=null;d.deadline=s.day+7;
}
const closed=d=>['Released','Refunded','Cancelled'].includes(d.stage);
function unbond(s,d,r){
  s.funds[r]+=d.bonds[r];d.bonds[r]=0;
}
function bond(s,d,r){
  const n=Math.floor(d.fee/2);
  assert(!d.bonds[r]&&s.funds[r]>=n);
  s.funds[r]-=n;d.bonds[r]=n;
}
function cancel(s,d){
  assert(!d.held);agents.forEach(r=>unbond(s,d,r));d.stage='Cancelled';
}
function lock(s,d,r){
  d.active=r;d.stage='Locked';d.startBy=s.day+rules.start;d.deadline=s.day+rules.review;d.started=null;
}
function log(s,d,role,event){
  d.revision++;d.log.push({day:s.day,role,event});
}
function escalate(s,d){
  agents.forEach(r=>unbond(s,d,r));
  d.stage='External review';d.active=null;d.deadline=s.day+rules.escalate;
  d.caseId='CASE-'+hash([d.ref,d.terms,d.revision]).slice(0,12).toUpperCase();
}
function replace(s,d,cause){
  const r=d.active;
  if(d.advance&&d.earnedBy===r&&cause!=='Authority changed'){
    assert(d.bonds[r]===d.advance);
    d.held+=d.advance;d.recovered+=d.advance;d.bonds[r]=0;d.advance=0;d.earnedBy=null;
  }
  unbond(s,d,r);
  d.active=null;d.started=null;d.cause=cause;
  if(r==='Agent'&&valid(s,d,'Standby')){
    d.stage='Standby review';d.deadline=s.day+rules.fallback;
  }else escalate(s,d);
}
function due(s,d){
  if(closed(d))return;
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
  return hash({rules,ref:d.ref,amount:d.amount,fee:d.fee,quote:d.quote,appointed:d.appointed,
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
function change(s,role,ref,action,x){
  const party=parties.includes(role);
  if(action==='advance'){
    assert(role==='Payer'&&ref==='');exact(x,[]);s.day++;
    for(const d of Object.values(s.orders))due(s,d);
    return;
  }
  if(action==='attest'){
    assert(role==='Counsel'&&ref==='');exact(x,['agent','confirmed','commitment']);
    const r=s.directory[x.agent];
    assert(r?.status==='Cleared'&&x.confirmed===true&&r.decision===x.commitment);
    hex(x.commitment);
    s.reviews[r.agent]={kind:r.kind,before:r.revision,expires:s.time+604800,digest:hash([r,s.time,s.profiles.Counsel])};
    return;
  }
  assert(typeof ref==='string'&&/^DEMO-[A-Z0-9]{1,16}$/.test(ref));
  let d=s.orders[ref];
  if(action==='create'||action==='renew'){
    assert(role==='Payer'&&roles.slice(0,4).every(r=>s.profiles[r]));
    exact(x,['amount','primary','standby','panel','procedure']);
    assert(x.procedure==='Recipient controls withdrawal'&&Array.isArray(x.panel)&&[0,2].includes(x.panel.length));
    const amount=money(x.amount);
    assert(amount<=s.funds.Payer);
    if(action==='create'){
      assert(!d);
      d=s.orders[ref]={ref,revision:0,log:[],held:0,recovered:0,advance:0,earnedBy:null,bonds:{Agent:0,Standby:0},attempts:[],available:0};
    }else assert(d?.stage==='Reappoint');
    const appointed={Agent:identity(s,'Agent'),Standby:identity(s,'Standby')};
    if(x.panel.length){
      for(const [i,r] of panel.entries()){
        const candidate=identity(s,r);
        assert(candidate&&x.panel[i]===candidate.id);
        appointed[r]=candidate;
      }
    }
    assert(appointed.Agent&&appointed.Standby&&x.primary===appointed.Agent.id&&x.standby===appointed.Standby.id);
    Object.assign(d,{appointed,amount,panel:x.panel.length?[...panel]:[],cap:0,used:[],accepted:[],procedure:x.procedure,stage:'Nomination',deadline:s.day+7,
      approvals:[],votes:{},fee:0,quote:null,terms:null});
    return log(s,d,role,action);
  }
  assert(d);
  if(!['quote','release','refund','request','statement','acceptPanel'].includes(action))exact(x,[]);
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
    assert(d.stage==='Final review'&&role===d.active);refer(s,d);
  }else if(action==='review'){
    assert(d.stage==='Final review'&&role===d.active&&valid(s,d,role)&&d.started===null);
    d.started=s.day;
  }else if(action==='approve'){
    assert(party&&d.stage==='Review terms'&&!d.approvals.includes(role)&&d.terms===terms(s,d));
    d.approvals.push(role);if(d.approvals.length===2)d.stage='Ready';
  }else if(action==='fund'){
    assert(role==='Payer'&&d.stage==='Ready'&&d.terms===terms(s,d));
    assert(Object.keys(d.appointed).every(r=>valid(s,d,r)));
    d.held=d.amount+d.fee;assert(d.held<=s.funds.Payer);s.funds.Payer-=d.held;lock(s,d,'Agent');
  }else if(action==='take'){
    assert(role==='Standby'&&d.stage==='Standby review'&&valid(s,d,role));lock(s,d,role);
  }else if(action==='withdraw'){
    assert(role===d.active&&d.stage==='Locked');replace(s,d,'Withdrawal');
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
    exact(x,['digest','codes']);hex(x.digest);
    reportFor(s,d,role,action,{codes:x.codes,confirmed:true,note:'Private explanation'});
    d.report={...x,day:s.day,by:role,outcome:action};finish(s,d,action,role);
  }else if(['jointRelease','jointRefund'].includes(action)){
    assert(party&&['External review','Resolution required'].includes(d.stage));
    d.votes[role]=action;
    if(parties.every(p=>d.votes[p]===action))finish(s,d,action==='jointRelease'?'release':'refund',null);
  }else if(action==='saveBalance'){
    assert(role==='Recipient'&&d.stage==='Released'&&d.available>0);
    d.saved=(d.saved||0)+d.available;s.funds.Recipient+=d.available;d.available=0;
  }else{
    assert(role==='Recipient'&&['request','statement'].includes(action));delivery(d,action,x,s.day);
  }
  log(s,d,role,action);
}
export function context(s,ref){
  const d=s.orders[ref];
  return hash({rules,day:s.day,ref,revision:d?.revision??0,order:d??null,directory:s.directory});
}
export function apply(s,body){
  const {role,ref,action,input,signer,time,sequence,previous,scope,binding}=body;
  assert(typeof ref==='string'&&typeof action==='string'&&typeof signer==='string');
  exact(body,['role','ref','action','input','signer','time','sequence','previous','scope','binding']);
  assert(sequence===s.n+1&&previous===s.head&&binding===context(s,ref)&&scope==='duebyte/test-escrow/v3');
  assert(Number.isSafeInteger(time)&&time>=s.time);
  if(action==='directory'){
    assert(role==='Registry'&&ref==='');snapshot(s,input,time);
    for(const d of Object.values(s.orders))due(s,d);
  }else{
    assert(roles.includes(role));
    assert(Object.values(s.directory).every(r=>r.status!=='Active'||r.until>time));
    s.time=time;
    if(action==='enrol'){
      assert(!s.profiles[role]&&!Object.values(s.profiles).includes(signer)&&ref==='');
      exact(input,[]);s.profiles[role]=signer;
    }else{
      assert(s.profiles[role]===signer);
      change(s,role,ref,action,input);
    }
  }
  s.n++;s.head=hash(body);
}
export const segmentSize=128;
export const checkpoint=s=>hash(s);
export function verifyHistory(doc,pin,expected,onOrder){
  exact(doc,['scope','operator','segments']);
  assert(doc.scope==='duebyte/test-archive/v3'&&hash({operator:doc.operator})===pin);
  const s=initial();
  for(const [i,part] of doc.segments.entries()){
    exact(part,['events','seal','signature']);
    const {events,seal,signature}=part;
    assert(events.length>0&&events.length<=segmentSize&&(i===doc.segments.length-1||events.length===segmentSize));
    for(const e of events){
      exact(e,['body','signature']);
      const {body}=e;
      assert((body.role==='Registry')===(body.signer===doc.operator));
      assert(verify(body,e.signature,body.signer));apply(s,body);
      if(onOrder)for(const d of Object.values(s.orders))onOrder(d);
    }
    assert(hash(seal)===hash({index:i,state:checkpoint(s),head:s.head})&&verify(seal,signature,doc.operator));
  }
  assert(s.head===expected);
  return s;
}
