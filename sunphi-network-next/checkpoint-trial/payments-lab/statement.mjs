import {fitsPayout} from './amounts.mjs';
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
 if(!fitsPayout(q.target,r.payout,q.policy??{})||r.payout!==q.output)return 'Payout mismatch';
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

// A closing file needs one position for each payout known at the selected
// local journal boundary. Older revisions remain available for event review.
export function coverage(lab,cutoff=null){
 const db=lab.db;
 const last=db.prepare('SELECT COALESCE(MAX(rowid),0) n FROM history').get().n;
 if(cutoff===null)cutoff=last;
 assert(Number.isSafeInteger(cutoff)&&cutoff>=0&&cutoff<=last,'Invalid statement cutoff');
 const issues=[],totals=new Map(),expected=new Map(),reported=new Map();
 const sum=(key,side,n)=>{
  if(!totals.has(key))totals.set(key,[0n,0n]);
  totals.get(key)[side]+=BigInt(n);
 };
 function amounts(r,side){
  sum('Quoted payout '+r.currency,side,r.payout);
  sum('Quoted fees '+r.asset,side,r.fee);
  sum('Returned '+r.asset,side,r.returned);
  sum('Retained '+r.asset,side,r.retained);
 }
 for(const h of db.prepare('SELECT id,max(version) v FROM history WHERE rowid<=? GROUP BY id').all(cutoff)){
  const o=lab.order(h.id),q=o.q;
  if(!q.policy)continue;
  const external=q.providerId;
  let returned=0n,retained=0n,state;
  const rows=db.prepare('SELECT version,body,sig FROM history WHERE id=? AND rowid<=? ORDER BY version').all(o.id,cutoff);
  assert(rows.length===h.v&&o.version>=h.v,bad);
  for(const [i,e] of rows.entries()){
   const msg=JSON.parse(e.body);
   assert(e.version===i+1&&msg.version===i+1&&msg.providerId===external&&msg.orderId===o.id&&
    lab.keys.provider.verify(Buffer.from(e.body),Buffer.from(e.sig,'base64')),bad);
   if(msg.credit){returned+=BigInt(msg.credit.amount);retained=BigInt(msg.credit.retained??0)}
   state=msg.state;
  }
  const r={external,version:String(h.v),currency:q.target,payout:q.output,fee:q.fee,
   asset:q.source==='USDB'?'USDRM':q.source,returned:String(returned),retained:String(retained),state};
  expected.set(external,r);amounts(r,0);
 }
 let later=0;
 for(const row of db.prepare('SELECT * FROM imported_test_lines').all()){
  const r=JSON.parse(row.line),e=expected.get(row.external),label=row.external.slice(0,12);
  if(hash(r)!==row.digest||r.external!==row.external||Number(r.version)!==row.ver){issues.push(label+' · Invalid row');continue}
  if(!e||row.ver>Number(e.version)){
   if(db.prepare('SELECT 1 FROM funds f JOIN history h ON h.id=f.id WHERE f.external=? AND h.version=? AND h.rowid>?').get(row.external,row.ver,cutoff))later++;
   else issues.push(label+' · Unknown or ahead of history');
   continue;
  }
  if(row.ver<Number(e.version))continue;
  if(reported.has(row.external)){issues.push(label+' · Conflicting closing rows');continue}
  reported.set(row.external,r);amounts(r,1);
  if(columns.some(k=>e[k]!==r[k]))issues.push(label+' · Closing values differ');
 }
 for(const [ref,e] of expected)if(!reported.has(ref))issues.push(ref.slice(0,12)+' · Missing closing v'+e.version);
 const summary=[...totals].map(([key,[a,b]])=>key+' · '+a+' / '+b);
 return {cutoff,last,later,summary,issues,expected:expected.size,received:reported.size,
  complete:expected.size>0&&!issues.length&&[...totals.values()].every(([a,b])=>a===b)};
}
