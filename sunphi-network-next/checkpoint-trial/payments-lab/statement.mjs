// Import only test references and integer amounts. Statements never authorise a posting.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {atomic} from '../research/financial-operator-register.mjs';
const bad='Use the test statement format';
const columns=['external','version','currency','payout','fee','asset','returned','retained','state'];
function parse(line){
 const parts=line.split(',');
 assert(parts.length===columns.length,bad);
 const r=Object.fromEntries(columns.map((k,i)=>[k,parts[i]]));
 assert(['submitted','processing','credited','disputed','resolved','returned','partial_return','funds_received','completed','paid_out','refunded','refund_requested','refund_failed','refund_pending','refund_mgi_pending','refund_mgi_success','quote_expired','pending_anchor','failed'].includes(r.state),bad);
 assert(/^[a-f0-9]{64}$/.test(r.external)&&/^[1-9]\d{0,5}$/.test(r.version)&&/^[A-Z]{3}$/.test(r.currency)&&
  /^(USDRM|USDC)$/.test(r.asset)&&/^[a-z_]{3,25}$/.test(r.state),bad);
 for(const k of ['payout','fee','returned','retained'])assert(/^(0|[1-9]\d{0,12})$/.test(r[k]),bad);
 return r;
}
function compare(lab,r){
 const db=lab.db;
 const row=db.prepare('SELECT id FROM funds WHERE external=?').get(r.external);
 if(!row)return 'Unknown reference';
 const o=lab.order(row.id),q=o.q,ver=Number(r.version);
 if(o.version<ver)return 'Awaiting transaction history';
 const entries=db.prepare('SELECT version,body,sig FROM history WHERE id=? AND version<=? ORDER BY version').all(o.id,ver);
 let paid=0n,held=0n,state;
 assert(entries.length===ver);
 for(const [i,e] of entries.entries()){
  const msg=JSON.parse(e.body);
  assert(e.version===i+1&&msg.version===i+1&&msg.orderId===o.id&&msg.providerId===r.external&&lab.keys.provider.verify(Buffer.from(e.body),Buffer.from(e.sig,'base64')));
  state=msg.state;
  if(msg.credit){paid+=BigInt(msg.credit.amount);held=BigInt(msg.credit.retained??0)}
 }
 if(r.currency!==q.target||r.asset!==(q.source==='USDB'?'USDRM':q.source))return 'Currency mismatch';
 if(r.payout!==q.output)return 'Payout mismatch';
 if(r.fee!==q.fee||r.retained!==String(held))return 'Fee mismatch';
 if(r.returned!==String(paid))return 'Return mismatch';
 if(state!==r.state)return 'Status mismatch';
 return 'Matched';
}
export function initStatements(db){
 db.exec('CREATE TABLE IF NOT EXISTS imported_test_lines(digest TEXT PRIMARY KEY,external TEXT,ver INTEGER,line TEXT)');
}
export function importLines(lab,text){
 assert(typeof text==='string'&&text.length<=32000,bad);
 const lines=text.trim().split(/\r?\n/);
 assert(lines.length<=100,bad);
 const parsed=lines.map(parse);
 return atomic(lab.db,()=>{
  let added=0;
  const insert=lab.db.prepare('INSERT OR IGNORE INTO imported_test_lines VALUES(?,?,?,?)');
  for(const r of parsed)added+=insert.run(hash(r),r.external,Number(r.version),JSON.stringify(r)).changes;
  return {added,duplicates:parsed.length-added};
 });
}
export function statementReport(lab){
 const records=lab.db.prepare('SELECT *,count(*) OVER (PARTITION BY external,ver) AS copies FROM imported_test_lines ORDER BY rowid DESC').all();
 return records.map(x=>{
  let reason;
  try{
   const r=JSON.parse(x.line);
   assert(hash(r)===x.digest&&r.external===x.external&&Number(r.version)===x.ver);
   reason=compare(lab,r);
   if(x.copies>1)reason+=' · Conflicting lines';
  }catch{reason='History needs review'}
  return x.external.slice(0,12)+' · v'+x.ver+' · '+reason;
 });
}
