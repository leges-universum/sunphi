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
export function information(l,o){
 l.provider.exec('CREATE TABLE IF NOT EXISTS card_information(id TEXT PRIMARY KEY,body TEXT,sig TEXT)');
 const row=l.provider.prepare('SELECT body,sig FROM card_information WHERE id=?').get(o.id);
 if(!row)return null;
 const item=read(l,row);
 assert(item.namespace==='rfi'&&item.order===o.id&&item.request===o.q.providerId&&
  item.id===hash(['test-rfi',o.id,o.q.providerId])&&Object.hasOwn(infoStates,item.code),issue);
 const code=transitions[item.code]&&l.now()>=item.due?'30000':item.code;
 return {...item,code,label:infoStates[code],open:!!transitions[code]};
}
export function infoNotice(l,o,request,version,value){
 const code=normalize(value),previous=information(l,o);
 const id=hash(['test-rfi',o.id,o.q.providerId]);
 assert(o.q.route==='card'&&o.state==='processing'&&l.order(o.id).version===o.version&&
  (previous?request===id:request===null)&&Object.hasOwn(infoStates,code),issue);
 if(previous?.code===code)return previous;
 assert(version===(previous?.version??0)&&
  (previous?transitions[previous.code]?.includes(code):code==='10000'),issue);
 const now=l.now();
 const item={namespace:'rfi',id,order:o.id,request:o.q.providerId,version:version+1,
  code,at:now,due:previous?.due??now+86400};
 const row=sign(l,item);
 l.provider.prepare('INSERT OR REPLACE INTO card_information VALUES(?,?,?)').run(o.id,row.body,row.sig);
 return information(l,o);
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
 let outcome=null,conflict=false,duplicate=false,checked=false;
 for(const e of events){
  if(e.version!==o.version)continue;
  const result=codes[e.stage]?.[1];
  if(e.lookup){
   assert(result&&(conflict||duplicate),issue);
   outcome=result;conflict=duplicate=false;checked=true;
  }else if(e.stage==='90380')duplicate=true;
  else if(result){
   if(outcome&&outcome!==result)conflict=true;
   outcome=result;
  }
 }
 const blocked=conflict||duplicate;
 const signal=last&&codes[last.stage];
 const pending=!!signal&&last.version===o.version;
 const failed=signal?.[1]==='failed'&&o.state==='failed'&&last.version+1===o.version;
 const actions=open&&!pending?['booked','accepted','unknown'].filter(k=>k!==last?.stage&&
  (k==='unknown'||k==='accepted'||!events.some(e=>e.stage==='accepted'))):[];
 const info=information(l,o);
 const report=signal?{namespace:'transaction',code:last.raw??last.stage,reference:o.q.providerId,at:last.at}:null;
 return {events,info,report,actions,conflict,duplicate,checked,revision:events.length,label:conflict?'Conflicting reports. Check the original payout':duplicate?codes['90380'][0]:pending||open||failed?last?.label:null,code:report?.code??null,reported:pending,confirm:pending&&!blocked&&!info?.open?signal[1]:null,
  stale:pending||open&&last?.stage==='unknown',lastKnown:confirmed?.label??null,checkedAt:confirmed?.at??null};
}
export function observe(l,id,version,revision,stage,raw,lookup=false){
 const o=l.order(id);
 const code=Object.hasOwn(codes,stage);
 assert(typeof stage==='string'&&o.q.route==='card'&&(o.state==='processing'||
   o.state==='credited'&&code)&&version===o.version&&
  !l.provider.prepare('SELECT 1 FROM events WHERE id=? AND version>?').get(id,version),'Review the latest test status');
 const current=tracking(l,o);
 if(lookup)assert((current.conflict||current.duplicate)&&['70000','30000'].includes(stage)&&raw===stage,issue);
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
