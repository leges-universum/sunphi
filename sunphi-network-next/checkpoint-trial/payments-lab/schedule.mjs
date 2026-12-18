// Durable local retry calendar. Queue entries never authorise a payment.
import {watchDays} from './snapshots.mjs';
const final=new Set(['paid_out','returned','refunded','cancelled','delivered','refund_failed','failed','quote_expired']);
export function initSchedule(l){
 l.db.exec(`CREATE TABLE IF NOT EXISTS followups(id TEXT PRIMARY KEY, due INTEGER, failures INTEGER, reason TEXT);
  CREATE INDEX IF NOT EXISTS due_checks ON followups(due);
  CREATE INDEX IF NOT EXISTS order_state ON orders(state);
  CREATE TRIGGER IF NOT EXISTS changed_check AFTER UPDATE OF state,version ON orders BEGIN
   DELETE FROM followups WHERE id=NEW.id;
  END;`);
 l.db.exec("INSERT OR IGNORE INTO watch_returns SELECT o.id,MAX(s.received) FROM orders o JOIN signed_events s ON o.id=s.order_id WHERE o.state='credited' GROUP BY o.id");
}
export function pendingChecks(l,full,scheduled){
 const pending=new Set(),now=l.now(),window=watchDays(l)*86400;
 // Rotate through bounded batches even if older hints remain quarantined.
 const batch=(table,columns)=>{
  const after=l[table+'Cursor']??0;
  const rows=l.provider.prepare('SELECT rowid AS pos,'+columns+' FROM '+table+' WHERE rowid>? ORDER BY rowid LIMIT 96').all(after);
  l[table+'Cursor']=rows.length===96?rows.at(-1).pos:0;
  return rows;
 };
 const inbox=new Map(batch('inbox','id,version').map(r=>[r.id,r.version]));
 const hints=new Map();
 for(const row of batch('ramp_hints','id,digest')){
  if(!hints.has(row.id))hints.set(row.id,[]);
  hints.get(row.id).push(row.digest);
 }
 const enqueue=(row,force=false)=>{
  if(full||force||!scheduled&&row.failures||row.due==null||row.due<=now)pending.add(row.id);
 };
 for(const id of new Set([...inbox.keys(),...hints.keys()])){
  const row=l.db.prepare('SELECT state,version FROM orders WHERE id=?').get(id);
  if(!row)continue;
  if(row.version>=(inbox.get(id)??0)&&!hints.has(id)){
   l.provider.prepare('DELETE FROM inbox WHERE id=? AND version<=?').run(id,row.version);
   continue;
  }
  const retry=l.db.prepare('SELECT * FROM followups WHERE id=?').get(id);
  enqueue({id,...retry},!retry?.failures);
 }
 if(!scheduled||full){
  // A rotating manual pass includes blocked orders, independently of the timer.
  const list=l.db.prepare(`SELECT o.rowid AS pos,o.id FROM orders o LEFT JOIN followups f ON f.id=o.id
    LEFT JOIN watch_returns w ON w.id=o.id
    WHERE o.rowid>? AND (f.failures>0 OR (o.state IN ('credited','resolved') AND w.closed>=?) OR o.state NOT IN ('paid_out','returned','refunded','cancelled','delivered','credited','resolved'))
    ORDER BY o.rowid LIMIT 32`).all(l.manualCursor??0,now-window);
  l.manualCursor=list.length===32?list.at(-1).pos:0;
  const priority=list.map(x=>x.id);
  return {ids:[...new Set([...priority,...pending])].slice(0,32),hints};
 }
 const items=l.db.prepare(`SELECT o.id,o.state,w.closed,f.due FROM orders o LEFT JOIN watch_returns w ON w.id=o.id
  LEFT JOIN followups f ON f.id=o.id WHERE (f.due IS NULL OR f.due<=?) AND o.state NOT IN
  ('paid_out','returned','refunded','cancelled','delivered','refund_failed','failed','quote_expired')
  AND (o.state NOT IN ('credited','resolved') OR w.closed>=?) ORDER BY COALESCE(f.due,0),o.rowid LIMIT 32`).all(now,now-window);
 for(const row of items)enqueue(row);
 return {ids:[...pending].slice(0,32),hints};
}
export function finishCheck(l,id,order,work){
 const p=l.provider;
 p.prepare('DELETE FROM inbox WHERE id=? AND version<=?').run(id,order.version);
 for(const digest of work.hints.get(id)??[])p.prepare('DELETE FROM ramp_hints WHERE digest=?').run(digest);
 const idle=['credited','resolved'].includes(order.state);
 const next=idle?86400:order.state==='completed'?300:order.state==='reserved'?5:30;
 if(final.has(order.state))l.db.prepare('DELETE FROM followups WHERE id=?').run(id);
 else l.db.prepare('INSERT OR REPLACE INTO followups VALUES(?,?,0,NULL)').run(id,l.now()+next);
}
export function retryCheck(l,id,error,reason){
 const failures=(l.db.prepare('SELECT failures FROM followups WHERE id=?').get(id)?.failures??0)+1;
 const retry=Number.isSafeInteger(error.retryAfter)?Math.max(0,Math.min(86400,error.retryAfter)):0;
 const jitter=parseInt(id.slice(0,4),16)%7;
 const delay=Math.max(retry,Math.min(3600,5*2**Math.min(10,failures-1)))+jitter;
 const due=failures>=6?Number.MAX_SAFE_INTEGER:l.now()+delay;
 l.db.prepare('INSERT OR REPLACE INTO followups VALUES(?,?,?,?)').run(id,due,failures,failures>=6?'Manual review required':reason);
}
