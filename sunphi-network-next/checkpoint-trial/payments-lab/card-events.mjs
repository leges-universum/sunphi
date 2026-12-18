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
const codes={
 '20110':['Under review',null], '30000':['Rejected by operator','failed'],
 '70000':['Completion reported','credited'], '80000':['Reversal reported','returned'],
 '90000':['Declined by payout partner','failed'], '99999':['Unrecognized status',null]
};
const stages={...Object.fromEntries(Object.entries(codes).map(([k,[label]])=>[k,label])),booked:'Booked',accepted:'Accepted for processing',unknown:'Outcome unknown'};
function identity(o){
 return {id:o.id,request:o.q.providerId,statusRef:hash(['status',o.q.providerId,o.proof.reference]),version:o.version};
}
export function tracking(l,o){
 l.provider.exec('CREATE TABLE IF NOT EXISTS card_tracking(id TEXT, seq INTEGER, body TEXT, sig TEXT, PRIMARY KEY(id,seq))');
 const events=[];
 for(const row of l.provider.prepare('SELECT * FROM card_tracking WHERE id=? ORDER BY seq').all(o.id)){
  const event=read(l,row),ref=identity(o);
  assert(event.id===o.id&&event.request===ref.request&&event.statusRef===ref.statusRef&&event.version<=o.version&&
   event.seq===row.seq&&row.seq===events.length+1&&Object.hasOwn(stages,event.stage),'Conflicting status evidence');
  events.push({stage:event.stage,label:stages[event.stage],at:event.at,version:event.version});
 }
 const last=events.at(-1),open=o.state==='processing';
 const confirmed=events.findLast(e=>['booked','accepted'].includes(e.stage));
 const signal=last&&codes[last.stage];
 const pending=!!signal&&last.version===o.version;
 const failed=signal?.[1]==='failed'&&o.state==='failed'&&last.version+1===o.version;
 const actions=open&&!pending?['booked','accepted','unknown'].filter(k=>k!==last?.stage&&
  (k==='unknown'||k==='accepted'||!events.some(e=>e.stage==='accepted'))):[];
 return {events,actions,revision:events.length,label:pending||open||failed?last?.label:null,code:signal?last.stage:null,reported:pending,confirm:pending?signal[1]:null,
  stale:pending||open&&last?.stage==='unknown',lastKnown:confirmed?.label??null,checkedAt:confirmed?.at??null};
}
export function observe(l,id,version,revision,stage){
 const o=l.order(id);
 const code=Object.hasOwn(codes,stage);
 assert(typeof stage==='string'&&o.q.route==='card'&&(o.state==='processing'||
   o.state==='credited'&&code)&&version===o.version&&
  !l.provider.prepare('SELECT 1 FROM events WHERE id=? AND version>?').get(id,version),'Review the latest test status');
 const current=tracking(l,o);
 if(current.events.at(-1)?.stage===stage&&Object.hasOwn(stages,stage))return current;
 assert(current.revision===revision&&(code?
   (stage==='99999'||(o.state==='credited'?stage==='80000':stage!=='80000')):
   current.actions.includes(stage)),'Review the latest test status');
 observation(l.provider,o,stage,code||stage==='unknown');
 const seq=revision+1;
 const {body,sig}=sign(l,{...identity(o),seq,stage,at:l.now()});
 l.provider.prepare('INSERT INTO card_tracking VALUES(?,?,?,?)').run(id,seq,body,sig);
 return tracking(l,o);
}

export function providerNotice(l,o,revision,value){
 assert(Number.isInteger(value)&&value>=10000&&value<=99999,'Review the latest test status');
 return observe(l,o.id,o.version,revision,Object.hasOwn(codes,value)?String(value):'99999');
}
export function statementFixture(l,o,revision){
 const t=tracking(l,o);
 assert(t.revision===revision&&t.confirm&&o.version===l.order(o.id).version&&
  !l.provider.prepare('SELECT 1 FROM events WHERE id=? AND version>?').get(o.id,o.version),'Review the latest test status');
 return l.simulate(o.id,t.confirm);
}
