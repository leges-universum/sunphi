// Local TEST reconciliation. No network client or payment submission.
import assert from 'node:assert/strict';
import {hash,verify,exact} from '../crypto.mjs';
import {fixture,reconcile,check,spendable} from './routes229.mjs';
import {record,authorize} from './paysend230.mjs';

const open=(a,reason)=>a.exceptions.find(x=>x.reason===reason&&!x.resolved);
const key=e=>hash({...e,sequence:0});
const expected=(a,e)=>fixture(a,e.kind,e.statement?.amount,e.statement?.returnId);
const conflict='Conflicting return';
const failure='Verify nonpayment';
const late='Conflicting outcome';
const missing='Missing delivery';
const pending='Status overdue';
// Older signed 231 snapshots may already contain both notices without a review flag.
export function restoreChecks(a){
 if(a.reviewVersion===232)return;
 a.reviewVersion=232;
 a.exceptions??=[];
 a.arrivals??={};a.queue??={};a.returns??=[];
 a.postings??=a.events.filter(e=>['Credit','Failed','Return'].includes(e.kind)).length;
 const returns=new Map();
 for(const e of Object.values(a.arrivals||{})){
   if(e.sequence>a.sequence)continue;
   if(e.kind==='Return'&&e.statement?.returnId){
     const k=e.statement.returnId;
     if(returns.has(k)&&key(e)!==returns.get(k)&&!a.exceptions.some(x=>x.sequence===e.sequence&&x.reason===conflict))
       issue(a,e,conflict);
     returns.set(k,key(e));
   }
   if((e.kind==='Credit'&&a.status==='Rejected'||e.kind==='Failed'&&a.charged)&&!open(a,late))issue(a,e,late);
 }
}
function issue(a,e,reason){
 a.exceptions.push({sequence:e.sequence,digest:hash(e),reason});
}
export function exposure(a){
 const disputed=new Set(a.exceptions?.filter(x=>!x.resolved&&x.reason===conflict)
   .map(x=>a.arrivals[x.sequence].statement.returnId));
 const reversed=(a.returns||[]).reduce((s,r)=>s+(disputed.has(r.returnId)?r.amount:0),0);
 return open(a,late)&&!a.held?Math.max(0,a.quote.amount-a.paid-a.charged):reversed;
}
export const frozen=d=>d.attempts.reduce((s,a)=>s+exposure(a),0);
export const available=d=>Math.max(0,spendable(d)-frozen(d));
export function cursor(a){
 return hash([a.header,a.quote,a.sequence,a.arrivals??{},a.exceptions??[],a.status,a.postings??0]);
}
function resolve(a,reason,note){
 for(const row of a.exceptions)if(row.reason===reason&&!row.resolved)row.resolved=note;
}
function post(state,d,e,now){
 const a=reconcile(d,e);
 if(!a)return;
 if(a.quote.route==='card'&&state.funding.orders[a.id])record(state.funding,a,e,now);
 if(e.kind==='Credit')a.paidAt=now;
 if(['Credit','Return','Failed'].includes(e.kind))a.postings++;
 check(d);
}
// A status request belongs to an existing attempt. It can never create a second transfer.
export function monitor(a,now,delays={}){
 const wait=delays[a.quote.route]??180;
 assert(Number.isSafeInteger(wait)&&wait>=1&&wait<=86400);
 const gap=Object.keys(a.queue||{}).length>0;
 const reason=gap?missing:a.held?pending:null;
 const urgent=[failure,late,conflict,'Reconcile with credit'].some(r=>open(a,r));
 const id=reason+'-'+a.sequence+'-'+urgent;
 if(!reason&&!urgent){delete a.watch;return}
 if(a.watch?.id!==id){
   const since=gap?now:(a.lastNotice??a.time);
   a.watch={id,since,next:urgent?now:since+wait,count:0,missing:gap?a.sequence+1:null};
 }
 const w=a.watch;
 if(w.next===null||now<w.next)return;
 if(reason&&!urgent&&!open(a,reason))issue(a,{sequence:a.sequence+1,attempt:a.id},reason);
 w.count++;
 w.query={type:a.quote.route==='card'?'task.statusGet':'TEST pickup status',original:a.id,
   missing:w.missing,asOf:now,cursor:cursor(a),try:w.count};
 (a.lookups??=[]).push(w.query);
 w.next=w.count>=3?null:now+wait*2**(w.count-1);
}
function process(state,d,a,e,now){
 const skip=reason=>{if(reason)issue(a,e,reason);a.sequence++};
 let want;
 try{want=expected(a,e)}catch{return skip('Unsupported notification')}
 if(hash(want)!==hash(e))return skip('Statement mismatch');
 if(['Credit','Failed','Return'].includes(e.kind)){
   const earlier=Object.values(a.arrivals).filter(old=>old.sequence<e.sequence);
   if(earlier.some(old=>key(old)===key(e))||a.events.some(old=>key(old)===key(e)))return skip();
   if(e.kind==='Return'&&e.statement&&earlier.some(old=>old.kind==='Return'&&old.statement?.returnId===e.statement.returnId)){
     return skip(conflict);
   }
 }
 if(e.kind==='Failed'||e.kind==='Credit'){
   if(!a.held||open(a,failure)||open(a,late)){
     if(e.kind==='Failed'&&a.status==='Rejected'||e.kind==='Credit'&&a.charged)return skip();
     return skip(late);
   }
   if(e.kind==='Failed'){a.status='Checking rejection';return skip(failure)}
 }
 if(!a.held&&e.kind!=='Return'||e.kind==='Lost'&&a.phase)return skip('Unexpected transition');
 post(state,d,e,now);
}
export function receive(state,d,input,now){
 const a=d.attempts.find(t=>t.id===input.header?.request?.id);
 assert(a&&hash(a.header)===hash(input.header));
 const seq=input.sequence;
 assert(Number.isSafeInteger(seq)&&seq>0&&seq<=a.sequence+128);
 a.queue??={};a.arrivals??={};a.postings??=a.events.filter(e=>['Credit','Failed','Return'].includes(e.kind)).length;
 a.exceptions??=[];
 if(seq<=a.sequence||a.queue[seq]){
    const seen=a.arrivals[seq]??a.events.find(e=>e.sequence===seq);
    assert(seen&&hash(seen)===hash(input),'Conflicting delivery number');
    return;
 }
 a.queue[seq]=input;a.arrivals[seq]=input;
 while(a.queue[a.sequence+1]){
   const e=a.queue[a.sequence+1];delete a.queue[e.sequence];
   if(a.watch?.missing===e.sequence)resolve(a,missing,'Delivery recovered');
   resolve(a,pending,'New delivery');
   process(state,d,a,e,now);a.lastNotice=now;
 }
}
function replay(state,d,a,event,now){
 const prior=a.sequence,postings=a.postings;
 post(state,d,{...event,sequence:prior+1},now);
 assert.equal(a.postings,postings+1);
 a.sequence=prior;
 a.events.at(-1).sequence=event.sequence;
}
function match(state,d,a,event,now){
 assert(a.status==='Credited'&&event?.kind==='Return'&&event.statement);
 assert.equal(hash(expected({...a,sequence:event.sequence-1},event)),hash(event));
 replay(state,d,a,event,now);
}
export function confirmReturn(state,d,input,now){
 exact(input,['attempt','sequence','statement']);
 const a=d.attempts.find(t=>t.id===input.attempt);
 const event=a?.arrivals?.[input.sequence];
 const problem=a?.exceptions.find(x=>x.sequence===input.sequence&&x.reason==='Reconcile with credit');
 assert(problem&&!problem.resolved&&event?.kind==='Return');
 assert(hash(event.statement)===hash(input.statement));
 assert(!a.exceptions.some(x=>!x.resolved&&x.reason===conflict&&a.arrivals[x.sequence].statement.returnId===event.statement.returnId));
 match(state,d,a,event,now);problem.resolved=true;
}
// The independent statement signer binds its decision to the entire observed delivery set.
export function settle(state,d,input,now){
 exact(input,['attempt','cursor','outcome','statement']);
 const a=d.attempts.find(x=>x.id===input.attempt);
 assert(a&&cursor(a)===input.cursor&&!Object.keys(a.queue||{}).length);
 const {outcome,statement}=input;
 assert(['Return','Failed','Credit'].includes(outcome)&&statement);
 const want=fixture(a,outcome,statement.amount,statement.returnId);
 assert.deepEqual(want.statement,statement);
 if(outcome==='Return'){
   const rows=a.exceptions.filter(x=>!x.resolved&&[conflict,'Reconcile with credit'].includes(x.reason)&&
     a.arrivals[x.sequence].statement?.returnId===statement.returnId);
   assert(rows.some(x=>x.reason===conflict));
   const e=Object.values(a.arrivals).find(x=>x.kind==='Return'&&hash(x.statement)===hash(statement));
   assert(e);
   const prior=a.returns.find(x=>x.returnId===statement.returnId);
   if(prior)assert.deepEqual(prior,statement,'Posted return differs. Keep blocked for investigation.');
   else match(state,d,a,e,now);
   for(const x of rows)x.resolved='Reconciled return '+statement.amount+' TEST cents';
 }else{
   assert(open(a,failure)||open(a,late)||open(a,pending));
   if(a.charged)assert(outcome==='Credit','Existing credit requires a separate return');
   else if(a.held||outcome==='Credit'){
     if(!a.held){
       assert(a.status==='Rejected'&&spendable(d)>=a.quote.amount,'Insufficient coverage');
       a.fromSaved=Math.max(0,a.quote.amount-d.available);
       d.saved=(d.saved||0)-a.fromSaved;d.available-=a.quote.amount-a.fromSaved;
       a.held=a.quote.amount;
       if(a.quote.route==='card'){
         const book=state.funding;
         if(book.orders[a.id]){
           const order=book.orders[a.id];
           assert(!order.held&&!order.paid&&book.available>=a.held);
           order.held=a.held;book.available-=a.held;
           book.journal.push({id:a.id,type:'restore disputed reserve',gross:a.held,remaining:book.available});
         }else authorize(book,a);
       }
     }
     replay(state,d,a,{...want,sequence:a.sequence},now);
   }
   for(const reason of [late,failure,pending])resolve(a,reason,'Verified '+outcome);
 }
 (a.matches??=[]).push({at:now,source:input.cursor,outcome,statement});
 check(d);
}
export function withdrawal(a,lock,op){
 const body={scope:'TEST/withdrawal/1',issuer:'DueByte TEST service',lock,attempt:hash([lock,a.id]),
   asset:'TEST',requested:a.quote.amount,method:a.quote.route,status:a.status,
   held:a.held,net:a.paid,grossCredit:a.paid+a.returned,fee:a.charged,returned:a.returned,
   disputed:exposure(a),review:!!a.exceptions?.some(x=>!x.resolved)||!!Object.keys(a.queue||{}).length,
   snapshot:cursor(a),requestedAt:a.time,paidAt:a.paidAt??null,
   reversals:(a.returns||[]).map(r=>({amount:r.amount,reference:hash([lock,r.reference])}))};
 return {body,signature:op.sign(body)};
}
export function verifyWithdrawal(receipt,pin,lock){
 exact(receipt,['body','signature']);
 const b=receipt.body;
 assert(b.scope==='TEST/withdrawal/1'&&b.asset==='TEST'&&typeof lock==='string'&&b.lock===lock);
 assert(verify(b,receipt.signature,pin));
 return b;
}

// Only pre-existing TEST records are accepted. No new instruction is ever submitted.
export function recoverDue(requests,records,deliver){
 for(const q of requests){
   const entry=records.get(q.original);
   if(!entry||entry.ref!==q.ref||entry.type!==q.type)continue;
   const event=entry.event;
   if(event.header.request.id!==q.original)continue;
   if(q.missing){
     if(event.sequence===q.missing)deliver('Connector','event',q.ref,event);
   }else if(['Credit','Failed'].includes(event.kind)&&entry.statement&&
      hash(event.statement)===hash(entry.statement)){
     deliver('Statement','settle',q.ref,{attempt:q.original,cursor:q.cursor,outcome:event.kind,statement:entry.statement});
   }
 }
}
