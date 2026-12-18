// The order, reservation and recovery marker commit in one SQLite transaction.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
export const fundingRef=id=>hash(['DUEBYTE_FIAT_FUNDING_V1',id]);
export function initIntents(db){
 db.exec(`CREATE TABLE IF NOT EXISTS delivery_guard(id TEXT PRIMARY KEY,reference TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS copy_queue(id TEXT PRIMARY KEY);
 CREATE TRIGGER IF NOT EXISTS queue_new AFTER INSERT ON orders BEGIN
 INSERT OR IGNORE INTO copy_queue VALUES(NEW.id); END;
 CREATE TRIGGER IF NOT EXISTS queue_changed AFTER UPDATE OF state,version ON orders BEGIN
 INSERT OR IGNORE INTO copy_queue VALUES(NEW.id); END;`);
}
export function mark(l,id,q,proof){
 if(l.protectDelivery){
  assert(!blocked(l),'Check the original instruction first');
  const ref=q.route==='cash'?proof.txHash:fundingRef(id);
  l.db.prepare('INSERT INTO delivery_guard VALUES(?,?)').run(id,ref);
 }
}
export function blocked(l){
 return l.db.prepare('SELECT id,reference FROM delivery_guard LIMIT 1').get()??null;
}
export async function checkOriginal(l,id){
 const item=blocked(l);
 assert(item&&item.id===id,'Review the latest test status');
 let o=l.order(id);
 assert.equal(item.reference,o.q.route==='cash'?o.proof.txHash:fundingRef(id));
 if(o.q.route!=='cash')assert.equal(o.proof.reference,hash(l.funding(o.q)));
 // Never resubmit a missing receipt from the acknowledgement control.
 if(o.state==='reserved'&&!l.db.prepare('SELECT 1 FROM card_pause WHERE id=?').get(id)&&
    !l.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(id))throw Error('Check the original instruction first');
 if(o.state!=='cancelled')o=await l.reconcile(id);
 const paused=o.state==='reserved'&&l.db.prepare('SELECT 1 FROM card_pause WHERE id=?').get(id);
 assert(o.state==='cancelled'||paused||o.version>0,'Check the original instruction first');
 l.db.prepare('DELETE FROM delivery_guard WHERE id=? AND reference=?').run(id,item.reference);
 return o;
}
