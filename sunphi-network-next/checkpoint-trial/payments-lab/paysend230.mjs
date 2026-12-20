// Offline contract simulator. No endpoints, real credentials or payment instruments.
// Request/task vocabulary follows developer.paysend.com/statuses/. Statement fields are synthetic.
import assert from 'node:assert/strict';
import {createHash,timingSafeEqual} from 'node:crypto';
import {hash} from '../crypto.mjs';

export const partner='TEST-PAYSEND';
export const funding=(opening=10000000)=>({opening,available:opening,orders:{},journal:[]});
export function authorize(book,a){
 const id=a.header.request.id;
 const key=hash([partner,id,a.quote]);
 const seen=book.orders[id];
 if(seen){assert.equal(seen.key,key);return seen}
 const gross=a.quote.amount;
 assert(Number.isSafeInteger(gross)&&gross>0&&gross<=book.available,'Insufficient TEST prefunding');
 book.available-=gross;
 book.journal.push({id,type:'reserve',gross,remaining:book.available});
 return book.orders[id]={key,gross,held:gross,paid:0,fee:0,returns:0,accepted:null};
}
export function record(book,a,event,now){
 const order=book.orders[a.id];
 assert(order&&order.key===hash([partner,a.id,a.quote]));
 if(event.request==='Accepted')order.accepted??=now;
 if(event.kind==='Credit'){
   assert.equal(order.held,a.paid+a.charged);
   order.held=0;order.paid=a.paid;order.fee=a.charged;
   book.journal.push({id:a.id,type:'fee',amount:a.charged},
     {id:a.id,type:'conversion',amount:a.paid,rate:a.quote.rate,currency:a.quote.currency},
     {id:a.id,type:'credit',local:event.statement.local,reference:event.statement.reference});
 }else if(event.kind==='Failed'){
   assert.equal(order.held,order.gross);book.available+=order.held;order.held=0;
   book.journal.push({id:a.id,type:'released reserve',amount:order.gross});
 }else if(event.kind==='Return'){
   const {amount,returnId,reference}=event.statement;
   order.returns+=amount;book.available+=amount;
   book.journal.push({id:a.id,type:'return',amount,returnId,reference});
 }
 const used=Object.values(book.orders).reduce((s,r)=>s+r.held+r.paid+r.fee-r.returns,0);
 assert(book.available>=0&&book.available+used===book.opening);
}
export function statusQuery(order,now,reason){
 // Only timeout or follow-up after information was provided. Never poll.
 if(!['timeout','information supplied'].includes(reason)||order.accepted===null||
    now<order.accepted+180||!order.held)return null;
 return {type:'task.statusGet',key:order.key};
}
export function disposition(request,task,code,matched){
 if(code===3006||code===5||request!=='Finished'||!matched)return 'Waiting';
 if(task==='Success'&&code===2)return 'Credit';
 if(task==='Error'&&code===3)return 'Failed';
 return 'Waiting';
}
// Reproduce the documented raw notification check with ephemeral test data only.
// A signed connector packet is still required by the case service.
export function notification(raw,signature,testSecret){
 assert(Buffer.isBuffer(raw)&&raw.length<=32768&&Buffer.isBuffer(testSecret)&&testSecret.length===32);
 assert(typeof signature==='string'&&/^[0-9a-f]{32}$/i.test(signature));
 const expected=createHash('md5').update(raw).update(testSecret).digest();
 assert(timingSafeEqual(expected,Buffer.from(signature,'hex')));
 const body=JSON.parse(raw.toString('utf8'));
 assert(body.scope==='TEST/notification'&&body.account===partner);
 return body;
}
