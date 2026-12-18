// MoneyGram-shaped cash-out observations. A callback only requests a status read.
// The local signature models authenticated transport, never a customer authorisation.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
const problem='Conflicting status evidence';
const names={
 pending_commit:'Commit pending',awaiting_funds:'Awaiting confirmation',funds_received:'USDC received',
 pending_anchor:'Under review',completed:'Cash ready',paid_out:'Cash collected',failed:'Failed',
 quote_expired:'Quote expired',refund_pending:'Refund pending',refund_requested:'Refund requested',
 refund_mgi_pending:'Refund processing',refund_mgi_success:'Awaiting return',refunded:'Refund reported',refund_failed:'Refund needs attention'
};
export function initRamps(l){
 l.provider.exec('CREATE TABLE IF NOT EXISTS ramp_current(id TEXT PRIMARY KEY,body TEXT,sig TEXT); CREATE TABLE IF NOT EXISTS ramp_hints(digest TEXT PRIMARY KEY,id TEXT)');
 l.db.exec('CREATE TABLE IF NOT EXISTS ramp_seen(id TEXT PRIMARY KEY,stamp INTEGER,body TEXT,sig TEXT)');
}
export function queueHint(db,hint,digest){
 const tx=hint.transaction;
 assert(tx?.kind==='withdrawal'&&!Object.hasOwn(tx,'network')&&typeof tx.status==='string'&&tx.status.length>0&&tx.status.length<80,problem);
 const link=db.prepare('SELECT * FROM relay_sessions WHERE mgi=?').get(tx.id);
 assert(link&&JSON.parse(link.widget).request.order===link.orderId,problem);
 db.prepare('INSERT OR IGNORE INTO ramp_hints VALUES(?,?)').run(digest,link.orderId);
 return link.orderId;
}
export function publishStatus(l,o,e){
 if(o.q.route!=='cash'||!o.q.snapshot)return;
 const payload={status:e.state==='submitted'?'awaiting_funds':e.state,depositSubmitted:true};
 const body=JSON.stringify({source:'SIMULATED_SYNC',session:o.q.providerId,partner:o.q.operator,
  wallet:o.q.stellar.address,binding:hash(l.binding(o)),mgi:o.q.mgiTransactionId,stamp:e.version,payload});
 l.provider.prepare('INSERT OR REPLACE INTO ramp_current VALUES(?,?,?)').run(o.id,body,Buffer.from(l.keys.provider.sign(Buffer.from(body))).toString('base64'));
}
function verify(l,o,row){
 const {body,sig}=row;
 assert(l.keys.provider.verify(Buffer.from(body),Buffer.from(sig,'base64')),problem);
 const r=JSON.parse(body);
 assert(o.q.route==='cash'&&r.source==='SIMULATED_SYNC'&&r.session===o.q.providerId&&r.partner===o.q.operator&&
  r.mgi===o.q.mgiTransactionId&&r.wallet===o.q.stellar.address&&r.binding===hash(l.binding(o))&&Number.isSafeInteger(r.stamp)&&
  r.stamp>0&&Object.hasOwn(names,r.payload.status),problem);
 return r;
}
export function observe(l,o,row){
 const r=verify(l,o,row);
 const old=l.db.prepare('SELECT * FROM ramp_seen WHERE id=?').get(o.id);
 if(old){
  const last=verify(l,o,old);
  assert(last.stamp===old.stamp&&(r.stamp!==last.stamp||row.body===old.body),problem);
  if(r.stamp<last.stamp)return false;
  if(['paid_out','refunded'].includes(last.payload.status))assert.equal(r.payload.status,last.payload.status,problem);
 }
 assert(r.stamp>=o.version,problem);
 l.db.prepare('INSERT OR REPLACE INTO ramp_seen VALUES(?,?,?,?)').run(o.id,r.stamp,row.body,row.sig);
 return true;
}
export function providerView(l,o){
 const row=l.db.prepare('SELECT * FROM ramp_seen WHERE id=?').get(o.id);
 if(!row)return null;
 try{
  const r=verify(l,o,row);
  if(r.stamp<=o.version)return null;
  const title=['completed','paid_out','refunded'].includes(r.payload.status)?'Reported '+r.payload.status.replace('_',' '):names[r.payload.status];
  return title+' · Local verification pending. Do not send again.';
 }catch{return 'Status needs review.'}
}
