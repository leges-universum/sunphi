import {observation} from './card-transport.mjs';
// Evidence in the offline simulator only. Neither observation writes a ledger entry.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {processors,selectProcessor} from './processors.mjs';

function sign(l,data){
 const body=JSON.stringify(data);
 return {body,sig:Buffer.from(l.keys.provider.sign(Buffer.from(body))).toString('base64')};
}
function read(l,{body,sig}){
 assert(l.keys.provider.verify(Buffer.from(body),Buffer.from(sig,'base64')),'Invalid processor evidence');
 return JSON.parse(body);
}
export const issuerModes=['foreign','domestic-only','unknown','stale'];
export function checkIssuer(reg,token,check,country,currency){
 const {adapter,revision}=selectProcessor(reg);
 const {mode,expires}=reg.db.prepare('SELECT mode,expires FROM enrollments JOIN card_windows USING(id) WHERE id=?').get(token);
 const scope=hash([reg.keys.customer.publicKey,reg.operator,adapter,revision,token,check.methodRef,country,currency]);
 const foreign=['foreign','domestic-only'].includes(mode);
 const response=sign(reg,{scope,issuer:foreign?'US':country,billing:foreign?'USD':currency,kind:'Debit',
  domestic:mode==='unknown'?null:true,international:mode==='unknown'?null:mode!=='domestic-only',
  expires:mode==='stale'?reg.now()-1:expires,speed:'Timing unconfirmed'});
 const facts=read(reg,response),p=processors[adapter];
 const cross=facts.issuer!==p.country||country!==p.country;
 if(facts.scope!==scope||facts.expires<=reg.now())return {status:'unsupported',reason:'Verify your test card again'};
 if((cross?facts.international:facts.domestic)!==true||cross&&p.domestic)
  return {status:'unsupported',reason:'Card payout eligibility not confirmed for this route'};
 return {...check,issuerFacts:facts};
}

// Numeric partner statuses are observations only. Ledger changes still require
// the original signed event, statement and funding reconciliation.
const additions={
 '30210':['Invalid beneficiary details','failed'],
 '30305':['Transaction limit exceeded','failed'],
 '40000':['Transfer cancelled','failed'],
 '90202':['Recipient unsupported','failed'],
 '90331':['Daily receiving limit reached','failed'],
 '60000':['Cash status on a card payout',null],
 '10000':['Created',null],'20000':['Confirmed',null],'50000':['Submitted',null],
 '30500':['Operator funding unavailable','failed'],
 '90380':['Possible duplicate. Check the original payout',null],
 '90400':['Payout partner temporarily unavailable','failed']
};
const codes={
 ...additions,
 '20110':['Under review',null], '30000':['Rejected by operator','failed'],
 '30400':['Payer temporarily unavailable','failed'],
 '70000':['Completion reported','credited'], '80000':['Reversal reported','returned'],
 '90000':['Declined by payout partner','failed'], '99999':['Unrecognized status',null]
};
const guidance={
 '30210':'Verify recipient details with the provider.',
 '30305':'Check the allowed amount before proceeding.',
 '40000':'Check the original transfer for a return.',
 '90202':'Confirm eligible cards with the provider.',
 '90331':'Ask when the receiving limit resets.',
 '60000':'Check the original card payout with support.'
};
const stages={...Object.fromEntries(Object.entries(codes).map(([k,[label]])=>[k,label])),booked:'Booked',accepted:'Accepted for processing',unknown:'Outcome unknown'};
function identity(o){
 return {id:o.id,request:o.q.providerId,statusRef:hash(['status',o.q.providerId,o.proof.reference]),version:o.version};
}
const infoStates={'10000':'Information requested','20000':'Information under review','30000':'Information request expired','40000':'Information request cancelled','50000':'Information request closed'};
const transitions={'10000':['20000','30000','40000'],'20000':['30000','40000','50000']};
const issue='Review the latest test status';
function normalize(code){
 assert((typeof code==='string'||Number.isSafeInteger(code))&&/^[1-9][0-9]{4}$/.test(String(code)),issue);
 return String(code);
}
// A signed test information request is independent of the transaction journal.
// This table never contains documents, free text, a card identifier or a URL.
function requests(l,o){
 l.provider.exec('CREATE TABLE IF NOT EXISTS card_information(id TEXT PRIMARY KEY,body TEXT,sig TEXT); CREATE TABLE IF NOT EXISTS rfi218(parent TEXT,id TEXT,body TEXT,sig TEXT,PRIMARY KEY(parent,id))');
 const legacy=l.provider.prepare('SELECT body,sig FROM card_information WHERE id=?').get(o.id);
 const list=l.provider.prepare('SELECT id,body,sig FROM rfi218 WHERE parent=?').all(o.id);
 const first=hash(['test-rfi',o.id,o.q.providerId]);
 if(legacy&&!list.some(x=>x.id===first))list.push({...legacy,id:first});
 return list.map(row=>{
  const item=read(l,row);
  assert(item.namespace==='rfi'&&item.order===o.id&&item.request===o.q.providerId&&item.id===row.id&&
   (!item.provider||item.provider===o.q.operator)&&Object.hasOwn(infoStates,item.code),issue);
  const open=!!transitions[item.code],overdue=open&&l.now()>=item.due;
  return {...item,open,overdue,label:overdue?'Deadline reached. Check the request with the provider':infoStates[item.code]};
 }).sort((a,b)=>Number(b.open)-Number(a.open)||a.due-b.due||a.id.localeCompare(b.id));
}
export function information(l,o){return requests(l,o)[0]??null}
export function infoNotice(l,o,request,version,value,deadline){
 const code=normalize(value),all=requests(l,o);
 const id=request??hash(['test-rfi',o.id,o.q.providerId]);
 const previous=all.find(x=>x.id===id);
 assert(o.q.route==='card'&&o.state==='processing'&&l.order(o.id).version===o.version&&Object.hasOwn(infoStates,code),issue);
 if(previous?.code===code){
  assert(deadline===undefined||deadline===previous.due,issue);
  return previous;
 }
 if(!previous)assert(!l.provider.prepare('SELECT 1 FROM rfi218 WHERE id=? AND parent<>?').get(id,o.id),issue);
 const now=l.now(),due=previous?.due??deadline??now+86400;
 assert(Number.isSafeInteger(due)&&due>0&&due<8640000000000&&(deadline===undefined||deadline===due),issue);
 assert(version===(previous?.version??0)&&
  (previous?transitions[previous.code]?.includes(code)&&(!previous.overdue||code!=='20000'):
   code==='10000'&&all.length<32&&(request===null||deadline!==undefined&&/^[a-f0-9]{64}$/.test(request))),issue);
 if(previous?.overdue&&code==='50000')assert(previous.code==='20000',issue);
 const item={namespace:'rfi',id,provider:o.q.operator,order:o.id,request:o.q.providerId,version:version+1,
  code,at:now,due,barrier:tracking(l,o).revision};
 const row=sign(l,item);
 l.provider.prepare('INSERT OR REPLACE INTO rfi218 VALUES(?,?,?,?)').run(o.id,id,row.body,row.sig);
 return requests(l,o).find(x=>x.id===id);
}
export function tracking(l,o){
 l.provider.exec('CREATE TABLE IF NOT EXISTS card_tracking(id TEXT, seq INTEGER, body TEXT, sig TEXT, PRIMARY KEY(id,seq))');
 const events=[];
 for(const row of l.provider.prepare('SELECT * FROM card_tracking WHERE id=? ORDER BY seq').all(o.id)){
  const event=read(l,row),ref=identity(o);
  assert(event.id===o.id&&event.request===ref.request&&event.statusRef===ref.statusRef&&event.version<=o.version&&
   event.seq===row.seq&&row.seq===events.length+1&&Object.hasOwn(stages,event.stage),'Conflicting status evidence');
  if(event.raw!==undefined)assert(event.namespace==='transaction'&&normalize(event.raw)===event.raw&&
   ((Object.hasOwn(codes,event.raw)?event.raw:'99999')===event.stage||
     event.stage==='99999'&&Object.hasOwn(additions,event.raw)),issue);
  events.push({...(event.lookup?{lookup:true}:{}),...(event.raw?{raw:event.raw,namespace:'transaction'}:{}),stage:event.stage,label:stages[event.stage],at:event.at,version:event.version});
 }
 const last=events.at(-1),open=o.state==='processing';
 const confirmed=events.findLast(e=>['booked','accepted'].includes(e.stage));
 // Arrival order does not establish precedence. Only a signed lookup can lift a hold.
 let outcome=null,conflict=false,duplicate=false,checked=false,highest=null,lookupSeq=0;
 const rank={'10000':1,'20000':2,'20110':2,'50000':3};
 for(const [index,e] of events.entries()){
  if(e.version!==o.version)continue;
  const result=codes[e.stage]?.[1];
  if(e.lookup){
   assert(result,issue);
   highest=e;lookupSeq=index+1;
   outcome=result;conflict=duplicate=false;checked=true;
  }else if(e.stage==='90380')duplicate=true;
  else if(e.stage==='60000')conflict=true;
  else if(rank[e.stage]){
   if(outcome||rank[e.stage]<rank[highest?.stage])conflict=true;
   else highest=e;
  }
  else if(result){
   if(outcome&&outcome!==result)conflict=true;
   else highest=e;
   outcome=result;
  }
 }
 const items=requests(l,o),info=items[0]??null;
 const needsLookup=open&&items.some(x=>lookupSeq<=(x.barrier??0));
 const blocked=conflict||duplicate||needsLookup||info?.open;
 const milestone=highest&&stages[highest.stage];
 const signal=last&&codes[last.stage];
 const pending=!!signal&&last.version===o.version;
 const failed=signal?.[1]==='failed'&&o.state==='failed'&&last.version+1===o.version;
 const actions=open&&!pending?['booked','accepted','unknown'].filter(k=>k!==last?.stage&&
  (k==='unknown'||k==='accepted'||!events.some(e=>e.stage==='accepted'))):[];
 
 const report=signal?{namespace:'transaction',code:last.raw??last.stage,reference:o.q.providerId,at:last.at}:null;
 return {events,info,reference:o.q.providerId,guidance:guidance[last?.stage]??null,informationCount:items.filter(x=>x.open).length,requests:items,needsLookup,milestone,report,actions,conflict,duplicate,checked,revision:events.length,label:conflict&&last?.stage==='60000'?stages['60000']:conflict&&milestone?milestone+' · Conflicting reports':conflict?'Conflicting reports. Check the original payout':duplicate?codes['90380'][0]:pending||open||failed?last?.label:null,code:report?.code??null,reported:pending,confirm:pending&&!blocked&&!info?.open?signal[1]:null,
  stale:pending||open&&last?.stage==='unknown',lastKnown:confirmed?.label??null,checkedAt:confirmed?.at??null};
}
export function observe(l,id,version,revision,stage,raw,lookup=false){
 const o=l.order(id);
 const code=Object.hasOwn(codes,stage);
 assert(typeof stage==='string'&&o.q.route==='card'&&(o.state==='processing'||
   o.state==='credited'&&code)&&version===o.version&&
  !l.provider.prepare('SELECT 1 FROM events WHERE id=? AND version>?').get(id,version),'Review the latest test status');
 const current=tracking(l,o);
 if(lookup)assert(!current.info?.open&&(current.conflict||current.duplicate||current.needsLookup)&&['70000','30000','40000'].includes(stage)&&raw===stage,issue);
 if(!lookup&&current.events.at(-1)?.stage===stage&&current.events.at(-1)?.raw===raw&&Object.hasOwn(stages,stage))return current;
 if(raw!==undefined)assert(normalize(raw)===raw&&(Object.hasOwn(codes,raw)?raw:'99999')===stage,issue);
 assert(current.revision===revision&&(code?
   (stage==='99999'||(o.state==='credited'?stage==='80000':stage!=='80000')):
   current.actions.includes(stage)),'Review the latest test status');
 observation(l.provider,o,stage,code||stage==='unknown');
 const seq=revision+1;
 const {body,sig}=sign(l,{...identity(o),seq,stage,...(lookup?{lookup:true}:{}),...(raw?{raw,namespace:'transaction'}:{}),at:l.now()});
 l.provider.prepare('INSERT INTO card_tracking VALUES(?,?,?,?)').run(id,seq,body,sig);
 return tracking(l,o);
}

export function providerNotice(l,o,revision,value){
 const raw=normalize(value);
 return observe(l,o.id,o.version,revision,Object.hasOwn(codes,raw)?raw:'99999',raw);
}
export function freshCardStatus(l,o,revision,reference,value){
 assert(reference===o.q.providerId&&o.version===l.order(o.id).version&&o.state==='processing',issue);
 const raw=normalize(value);
 return observe(l,o.id,o.version,revision,raw,raw,true);
}
export function statementFixture(l,o,revision,result){
 const t=tracking(l,o);
 assert(t.revision===revision&&t.confirm&&(!t.checked&&result===undefined||result===t.confirm)&&o.version===l.order(o.id).version&&
  !l.provider.prepare('SELECT 1 FROM events WHERE id=? AND version>?').get(o.id,o.version),'Review the latest test status');
 return l.simulate(o.id,t.confirm,false,{checkedRevision:revision});
}
