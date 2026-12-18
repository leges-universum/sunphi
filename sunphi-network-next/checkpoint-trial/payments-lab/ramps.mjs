// MoneyGram-shaped test data only. No HTTP client, production keys or functional pickup references.
import assert from 'node:assert/strict';
import {hash,verify} from '../crypto.mjs';
import {creationFixture,receiveCreation,requireCreation} from './ramps-adapter.mjs';
import {consult,cashReview} from './cash-companion.mjs';
import {wireEvent} from './cash-status.mjs';
const phases={submitted:'pending_user_transfer_start',funds_received:'pending_anchor',completed:'pending_user_transfer_complete',paid_out:'completed',refunded:'refunded'};
const notifications={completed:'AVAILABLE',pending_anchor:'PROCESSING',paid_out:'RECEIVED',refunded:'REFUNDED'};
export function stellarNotice(event,format='sep24'){
 const status=format==='partner'?notifications[event.state]:phases[event.state]??'pending_anchor';
 assert(status);
 const tx={id:event.mgiTransactionId,kind:'withdrawal',status};
 if(format==='partner'){
  if(status==='PROCESSING')tx.sub_statuses=['REVIEW'];
  const hash=status==='REFUNDED'?event.operation?.tx:event.transfer;
  if(hash)tx.transaction_id=hash;
 }
 return {transaction:tx};
}
export function matchNotice(hint,event){
 if(!hint?.transaction)return assert.deepEqual(hint,wireEvent('cash',event));
 const t=hint.transaction;
 assert(t.kind==='withdrawal'&&!Object.hasOwn(t,'network')&&t.id===event.mgiTransactionId&&(t.status===stellarNotice(event).transaction.status||!!t.status&&t.status===notifications[event.state]),'Different Stellar notification');
 if(Object.hasOwn(t,'transaction_id')){
  const expected=event.state==='refunded'?event.operation?.tx:event.transfer;
  assert(typeof expected==='string'&&/^[a-f0-9]{64}$/.test(expected)&&expected===t.transaction_id,'Different transfer reference');
  if(event.state==='refunded')assert(expected!==event.transfer,'Conflicting refund reference');
 }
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
    if(!record){
     const retry=state.status==='awaiting_funds'&&!state.awaitingConfirmation&&!state.pending;
     return {id,expires,waiting:true,retry,needsReview:!retry&&(state.needsReview||state.status!=='created')};
    }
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

// The fixture provider, not the creation callback, attests to an unsubmitted order.
// Pending notifications require independently confirmed evidence from the original order.
export async function recheckDraft(lab,id,timeout=false){
 const row=lab.db.prepare('SELECT offer FROM cash_draft WHERE id=? AND owner=? AND expires>?').get(id,lab.keys.customer.publicKey,lab.now());
 assert(row,'Quote expired');
 const {q,signature}=JSON.parse(row.offer);
 assert(q.companion&&q.route==='cash'&&hash(q)===id&&verify(q,signature,lab.keys.operator.publicKey));
 const before=consult(lab,q).state;
 assert(before.status==='awaiting_funds'&&!before.awaitingConfirmation&&!before.pending,'Check the original cash request');
 return lab.companion.sync(q.providerId,async key=>{
  if(timeout)throw Error('Status unavailable. Check again.');
  const record=lab.provider.prepare('SELECT configuration FROM ramps_sessions WHERE id=? AND mgi=? AND review=?').get(key,q.mgiTransactionId,id);
  assert(record&&key===q.providerId,'Check the original cash request');
  assert.deepEqual(JSON.parse(record.configuration),lab.partner.config(q));
  lab.partner.verify(q,lab.now());
  assert(!lab.db.prepare('SELECT 1 FROM deposits WHERE orderId=?').get(id)&&
   !lab.db.prepare('SELECT 1 FROM orders WHERE id=?').get(id)&&
   !lab.provider.prepare('SELECT 1 FROM events WHERE id=?').get(id),'Check the original cash request');
  return {id:key,mgiTransactionId:q.mgiTransactionId,walletAddress:q.stellar.address,type:'cash-out',
   chain:'stellar',asset:'USDC',environment:'simulation',status:'awaiting_funds',depositSubmitted:false};
 });
}
