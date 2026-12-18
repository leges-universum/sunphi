import assert from 'node:assert/strict';

const views={
 all:'1',
 attention:"(state NOT IN ('cancelled','delivered','paid_out','credited','returned','refunded','resolved') OR EXISTS(SELECT 1 FROM followups f WHERE f.id=orders.id AND f.failures>0))",
 returns:"(state LIKE 'refund%' OR state IN ('returned','partial_return','disputed','resolved','failed','quote_expired'))"
};
// Row IDs are append-only in an unlocked journal. Pin the upper boundary on older pages.
export function activity(l,query={}){
 const {filter='all',search='',before=0}=query;
 assert(Object.hasOwn(views,filter)&&typeof search==='string'&&/^[0-9a-f]{0,64}$/.test(search)&&Number.isSafeInteger(before)&&before>=0,'Use the hexadecimal order reference');
 const where=' FROM orders WHERE '+views[filter]+" AND id GLOB ?";
 const prefix=search+'*';
 const rows=l.db.prepare('SELECT rowid AS cursor,id'+where+' AND (?=0 OR rowid<?) ORDER BY rowid DESC LIMIT 41').all(prefix,before,before);
 const next=rows.length>40?rows[39].cursor:null;
 const attention=l.db.prepare('SELECT COUNT(*) AS n FROM orders WHERE '+views.attention).get().n;
 return {page:{filter,before,search,next,attention},ids:rows.slice(0,40).map(x=>x.id)};
}
export function receiptOrder(l,id){
 assert(typeof id==='string'&&/^[0-9a-f]{64}$/.test(id));
 l.order(id); // Revalidate the active owner's signed offer and consent.
 return {ids:[id]};
}
export function deliveries(l,before=0){
 assert(Number.isSafeInteger(before)&&before>=0);
 if(!l.provider.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_review'").get())return {rows:[],next:null};
 const rows=l.provider.prepare('SELECT n.rowid AS pos,r.fingerprint,r.reason,r.attempts,r.due FROM delivery_review r JOIN notices n USING(id,version) WHERE (?=0 OR n.rowid<?) ORDER BY n.rowid DESC LIMIT 21').all(before,before);
 return {rows:rows.slice(0,20).map(r=>({ref:r.fingerprint.slice(0,12),reason:r.reason,attempts:r.attempts,
  next:r.due<1e11?new Date(r.due*1000).toISOString():'Manual review'})),next:rows.length>20?rows[19].pos:null};
}
export function auditPage(l,before=0){
 assert(Number.isSafeInteger(before)&&before>=0);
 const rows=l.db.prepare("SELECT rowid AS cursor,id FROM orders WHERE (?=0 OR rowid<?) ORDER BY rowid DESC LIMIT 33").all(before,before);
 const issues=[];
 for(const {id} of rows.slice(0,32)){
  try{const o=l.order(id);if(o.version)l.desk.auditHistory(o)}
  catch{issues.push(id.slice(0,12))}
 }
 return {checked:Math.min(32,rows.length),issues,next:rows.length>32?rows[31].cursor:null};
}
