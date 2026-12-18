// MoneyGram-shaped test data only. No HTTP client, production keys or functional pickup references.
import assert from 'node:assert/strict';
import {hash,verify} from '../crypto.mjs';
import {creationFixture,receiveCreation,requireCreation} from './ramps-adapter.mjs';
import {consult,cashReview} from './cash-companion.mjs';
import {wireEvent} from './cash-status.mjs';
const phases={submitted:'pending_user_transfer_start',funds_received:'pending_anchor',completed:'pending_user_transfer_complete',paid_out:'completed',refunded:'refunded'};
export function stellarNotice(event){
 return {transaction:{id:event.mgiTransactionId,kind:'withdrawal',status:phases[event.state]??'pending_anchor'}};
}
export function matchNotice(hint,event){
 if(!hint?.transaction)return assert.deepEqual(hint,wireEvent('cash',event));
 const t=hint.transaction;
 assert(t.kind==='withdrawal'&&!Object.hasOwn(t,'network')&&t.id===event.mgiTransactionId&&t.status===stellarNotice(event).transaction.status,'Different Stellar notification');
}
// A webhook only locates an operation. Select the separately signed status by the two IDs.
export function syncedStatus(db,notice,sig){
 const tx=notice.transaction;
 const session=db.prepare('SELECT * FROM relay_sessions WHERE mgi=?').get(tx.id);
 assert(session,'Unconfirmed test status');
 const row=db.prepare('SELECT body FROM events WHERE id=? AND sig=?').get(session.orderId,sig);
 assert(row,'Unconfirmed test status');
 const event=JSON.parse(row.body);
 assert(event.orderId===session.orderId&&event.providerId===session.id&&event.mgiTransactionId===session.mgi);
 matchNotice(notice,event);
 return event;
}
export function remember(lab,offer,delayed=false){
 const q=offer.q;
 assert(!lab.db.prepare('SELECT 1 FROM orders WHERE id=?').get(hash(q)));
 const record=creationFixture(lab,q,delayed);
 if(q.companion)lab.companion.register(JSON.parse(record.body).event,delayed?creationFixture(lab,q):record);
 receiveCreation(lab,offer,record);
 lab.db.prepare('INSERT OR IGNORE INTO cash_draft VALUES(?,?,?,?)').run(hash(q),q.owner,q.expires,JSON.stringify(offer));
 return JSON.parse(record.body).event;
}
export function drafts(lab,before=0){
 assert(Number.isSafeInteger(before)&&before>=0);
 const rows=lab.db.prepare('SELECT rowid AS pos,id,expires,offer FROM cash_draft WHERE owner=? AND expires>? AND rowid<? ORDER BY rowid DESC LIMIT 9')
  .all(lab.keys.customer.publicKey,lab.now(),before||Number.MAX_SAFE_INTEGER);
 const next=rows.length>8?rows[7].pos:0;
 const items=rows.slice(0,8).map(({id,expires,offer})=>{
  try{
   const item=JSON.parse(offer),q=item.q;
   if(q.companion){
    const {record,state}=consult(lab,q);
    if(!record)return {id,expires,waiting:true,needsReview:state.needsReview||state.status!=='created'};
    receiveCreation(lab,item,record);
   }
   requireCreation(lab,q);return {id,expires};
  }
  catch{return {id,expires,waiting:true}}
 });
 return {items,next,before};
}
export function pending(lab){return drafts(lab).items}
export function reopen(lab,id){
 const row=lab.db.prepare('SELECT * FROM cash_draft WHERE id=? AND owner=?').get(id,lab.keys.customer.publicKey);
 assert(row&&row.expires>lab.now(),'Quote expired');
 const offer=JSON.parse(row.offer),q=offer.q;
 assert(q.route==='cash'&&hash(q)===id&&verify(q,offer.signature,lab.keys.operator.publicKey));
 assert(!lab.db.prepare('SELECT 1 FROM orders WHERE id=?').get(id));
 lab.validate(q);lab.requireClearSequence();
 if(q.calculation){
  lab.partner.verify(q,lab.now());
  if(q.companion){
   const {record}=consult(lab,q,true);
   assert(record,'Check the original cash request');
   receiveCreation(lab,offer,record);
  }else receiveCreation(lab,offer,creationFixture(lab,q)); // pre-213 draft
  requireCreation(lab,q);
  if(q.companion)offer.cashRevision=consult(lab,q).state.revision;
 }
 return offer;
}
export function view(lab,id){
 const o=lab.order(id),q=o.q;
 assert(q.route==='cash'&&q.stellar.address===lab.keys.stellar.publicKey()&&o.state!=='cancelled');
 assert(!cashReview(lab,q,o.state),'Check the original cash request');
 const record=lab.provider.prepare('SELECT configuration FROM ramps_sessions WHERE id=? AND mgi=? AND review=?').get(q.providerId,q.mgiTransactionId,id);
 assert(record,'Check your existing cash request');
 assert.deepEqual(JSON.parse(record.configuration),lab.partner.config(q));
 return {type:'TEST_VIEW_ONLY',order:id,version:o.version,state:o.state,
  reference:o.state==='completed'?'DEMO ONLY · NO CASH VALUE':null};
}
