// Independent synthetic Stellar receipts. The desk event alone cannot credit USDC.
import assert from 'node:assert/strict';
import {hash,verify} from '../crypto.mjs';
const error='Check incoming Stellar evidence';
export function setupInbound(lab){
 lab.rail.chain.exec('CREATE TABLE IF NOT EXISTS incoming(tx TEXT,op INTEGER,body TEXT,sig TEXT,PRIMARY KEY(tx,op))');
 lab.db.exec('CREATE TABLE IF NOT EXISTS incoming_used(tx TEXT,op INTEGER,orderId TEXT,amount TEXT,PRIMARY KEY(tx,op))');
}
function expected(o,e){
 const {q}=o;
 const refund=q.route==='cash';
 assert(q.environment==='simulation'&&(refund?e.state==='refunded':q.route==='exchange'&&e.state==='delivered'),error);
 const amount=refund?e.credit.amount:q.output;
 assert(/^[1-9]\d*$/.test(amount)&&(!refund||BigInt(amount)+BigInt(e.credit.retained)===BigInt(q.input)),error);
 return {order:o.id,reference:refund?e.credit.reference:e.operation.tx,network:q.stellar.network,asset:'USDC',
  issuer:q.stellar.issuer,recipient:q.stellar.address,amount,role:refund?'refund':'conversion',success:true};
}
export function stageIncoming(lab,o,e,mode='complete'){
 const spec=expected(o,e);
 const tx=e.operation.tx;
 const amount=BigInt(spec.amount);
 assert(['complete','partial','delay'].includes(mode)&&e.operation.op===0,error);
 if(mode==='delay')return;
 const split=amount/2n;
 for(const [op,part] of (amount>1n?[split,amount-split]:[amount]).entries()){
  if(op&&mode==='partial')break;
  const body={...spec,tx,op,amount:String(part)};
  lab.rail.chain.prepare('INSERT OR IGNORE INTO incoming VALUES(?,?,?,?)').run(tx,op,JSON.stringify(body),lab.keys.company.sign(body));
 }
}
export function pendingCredit(lab,id){
 const row=lab.provider.prepare('SELECT body,sig FROM events WHERE id=? AND version>? ORDER BY version LIMIT 1').get(id,lab.order(id).version);
 if(!row)return null;
 const e=JSON.parse(row.body);
 if(!lab.order(id).q.capacity||!(e.state==='delivered'||e.state==='refunded'&&lab.order(id).q.route==='cash'))return null;
 assert(e.orderId===id&&lab.keys.provider.verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')),error);
 return e;
}
export function verifyIncoming(lab,o,e){
 const spec=expected(o,e),{tx,op}=e.operation;
 assert(/^[a-f0-9]{64}$/.test(tx)&&op===0&&tx!==o.proof.txHash,error);
 const rows=lab.rail.chain.prepare('SELECT * FROM incoming WHERE tx=? ORDER BY op').all(tx);
 let total=0n;
 for(const [index,r] of rows.entries()){
  const b=JSON.parse(r.body);
  assert(verify(b,r.sig,lab.keys.company.publicKey)&&r.op===index&&/^[1-9]\d*$/.test(b.amount),error);
  assert.deepEqual(b,{...spec,amount:b.amount,tx,op:index},error);
  total+=BigInt(b.amount);
 }
 assert(total<=BigInt(spec.amount),error);
 if(total!==BigInt(spec.amount))return false;
 for(const r of rows)lab.db.prepare('INSERT INTO incoming_used VALUES(?,?,?,?)').run(tx,r.op,o.id,JSON.parse(r.body).amount);
 return true;
}
export function releaseIncoming(lab,id){
 const o=lab.order(id),e=pendingCredit(lab,id);
 assert(e&&e.version===o.version+1&&hash(o.q)===id,error);
 lab.allowed(o.q.route,o.state,e.state);
 stageIncoming(lab,o,e);
}
