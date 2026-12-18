import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
const error='Conflicting status evidence';
export function initSnapshots(l){
 l.provider.exec('CREATE TABLE IF NOT EXISTS current_status(id TEXT PRIMARY KEY,body TEXT,sig TEXT);CREATE TABLE IF NOT EXISTS status_proofs(id TEXT,version INTEGER,body TEXT,sig TEXT,PRIMARY KEY(id,version))');
 l.db.exec("CREATE TABLE IF NOT EXISTS watch_returns(id TEXT PRIMARY KEY,closed INTEGER);CREATE TABLE IF NOT EXISTS followup(slot INTEGER PRIMARY KEY,days INTEGER);INSERT OR IGNORE INTO followup VALUES(1,30)");
 l.db.exec("INSERT OR IGNORE INTO watch_returns SELECT o.id,MAX(s.received) FROM orders o JOIN signed_events s ON o.id=s.order_id WHERE o.state='resolved' GROUP BY o.id");
}
export function capture(l,o,e,body,sig){
 if(!o.q.snapshot)return;
 const p=l.provider;
 p.prepare('INSERT INTO status_proofs VALUES(?,?,?,?)').run(o.id,e.version,body,sig);
 const snapshot={type:'LOCAL_STATUS_V1',...l.binding(o),revision:e.version,status:e.state,digest:hash(e)};
 const raw=JSON.stringify(snapshot);
 p.prepare('INSERT OR REPLACE INTO current_status VALUES(?,?,?)').run(o.id,raw,Buffer.from(l.keys.provider.sign(Buffer.from(raw))).toString('base64'));
}
export function latest(db,id){
 const snapshot=db.prepare('SELECT body,sig FROM current_status WHERE id=?').get(id);
 if(!snapshot)return {};
 const proofs=db.prepare('SELECT version,body,sig FROM status_proofs WHERE id=? ORDER BY version').all(id);
 return {snapshot,proofs};
}
export function reconcileSnapshot(l,o,result,verify){
 const {snapshot,proofs,rows}=result;
 if(!o.q.snapshot)return rows;
 assert(snapshot&&verify(snapshot),error);
 const s=JSON.parse(snapshot.body);
 assert(Number.isSafeInteger(s.revision)&&s.revision>=o.version&&s.revision>=1&&s.revision<=10000,error);
 const map=new Map();
 for(const r of [...rows,...proofs]){
  assert(Number.isSafeInteger(r.version)&&r.version>0&&r.version<=s.revision,error);
  if(map.has(r.version))assert.deepEqual(map.get(r.version),r,error);
  map.set(r.version,r);
 }
 assert(map.size===s.revision,'Missing earlier payment evidence');
 const last=JSON.parse(map.get(s.revision).body);
 assert.deepEqual(s,{type:'LOCAL_STATUS_V1',...l.binding(o),revision:last.version,status:last.state,digest:hash(last)},error);
 return [...map.values()].sort((a,b)=>a.version-b.version);
}
// A verified callback references a revision. Check the separately signed current
// response before applying its event, even if the callback arrives out of order.
export function checkNotice(l,event,sig){
 const o=l.order(event.orderId);
 if(!o.q.snapshot||!o.q.policy)return;
 const db=l.provider,rows=db.prepare('SELECT version,body,sig FROM events WHERE id=? ORDER BY version').all(o.id);
 const history=reconcileSnapshot(l,o,{rows,...latest(db,o.id)},r=>l.keys.provider.verify(Buffer.from(r.body),Buffer.from(r.sig,'base64')));
 const match=history[event.version-1];
 assert(match&&match.sig===sig&&match.body===JSON.stringify(event),error);
}
export function watchDays(l,days){
 if(days!==undefined){
  assert(Number.isInteger(days)&&days>=1&&days<=180);
  l.db.prepare('UPDATE followup SET days=? WHERE slot=1').run(days);
 }
 return l.db.prepare('SELECT days FROM followup WHERE slot=1').get().days;
}
