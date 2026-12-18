// Local test subaccounts. All positions are cumulative per transfer, in minor units.
// Each provider page must be complete and consistent with independently posted wallet rows.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {shared,opening,funds,poolCurrency,poolAmount} from './funding.mjs';
import {decimal} from './vault.mjs';
const problem='Operator statement needs review';
export function initBooks(l){
 l.provider.exec('CREATE TABLE IF NOT EXISTS positions(id TEXT PRIMARY KEY,body TEXT,sig TEXT);CREATE TABLE IF NOT EXISTS movements(ref TEXT,revision INTEGER,body TEXT,PRIMARY KEY(ref,revision))');
}
const account=q=>q.processor?.name??q.policy.operator;
const book=q=>q.funding?'@'+q.funding.id:account(q);
const initial=(l,name,currency)=>name.startsWith('@')?opening(l,currency,name.slice(1)):100000000;
function verifyPosition(l,p){
 assert(l.keys.provider.verify(Buffer.from(p.body),Buffer.from(p.sig,'base64')),problem);
 const x=JSON.parse(p.body);
 assert(p.id===JSON.stringify([x.name,x.currency,x.fees]),problem);
 return x;
}
function advance(l,name,currency,fees,deltas){
 const id=JSON.stringify([name,currency,fees]);
 const p=l.provider.prepare('SELECT * FROM positions WHERE id=?').get(id);
 const x=p?verifyPosition(l,p):{name,currency,fees,opening:fees?0:initial(l,name,currency),pending:0,paid:0,returned:0,fee:0};
 for(const k of Object.keys(deltas)){
  x[k]+=deltas[k];assert(Number.isSafeInteger(x[k])&&x[k]>=0,problem);
 }
 x.closing=x.opening-x.pending-x.paid+x.returned+x.fee;
 assert(Number.isSafeInteger(x.closing)&&x.closing>=0,problem);
 const body=JSON.stringify(x);
 l.provider.prepare('INSERT OR REPLACE INTO positions VALUES(?,?,?)').run(id,body,Buffer.from(l.keys.provider.sign(Buffer.from(body))).toString('base64'));
}
export function move(l,q,e,line){
 if(q.fundingFX)line=line.operatorTotals;
 const prior=l.provider.prepare('SELECT body FROM movements WHERE ref=? AND revision=?').get(q.providerId,e.version-1);
 const last=prior?JSON.parse(prior.body):null;
 const fee=['returned','refunded'].includes(e.state)?Number(e.credit.retained):
  (line.paid?Number(q.fee):0);
 const row={account:account(q),currency:poolCurrency(q),asset:q.source==='USDB'?'USDRM':q.source,ref:q.providerId,revision:e.version,
  pending:line.held-(last?.held??0),paid:line.paid-(last?.paidTotal??0),returned:line.returned-(last?.returnedTotal??0),
  fee:fee-(last?.feeTotal??0),feeTotal:fee,held:line.held,paidTotal:line.paid,returnedTotal:line.returned};
 advance(l,book(q),row.currency,false,{pending:row.pending,paid:row.paid,returned:row.returned});
 advance(l,row.account,row.asset,true,{fee:row.fee});
 l.provider.prepare('INSERT INTO movements VALUES(?,?,?)').run(row.ref,e.version,JSON.stringify(row));
}
export function pages(l,size=25){
 assert(Number.isSafeInteger(size)&&size>=1&&size<=500);
 const rows=l.provider.prepare('SELECT body FROM movements ORDER BY rowid').all().map(r=>JSON.parse(r.body));
 return Array.from({length:Math.ceil(rows.length/size)},(_,i)=>rows.slice(i*size,(i+1)*size));
}
export function books(l,batches){
 const pools=new Map();
 let suspect;
 function group(currency,pool){
  const key=JSON.stringify([currency,pool]);
  if(!pools.has(key))pools.set(key,{pool,currency,names:new Set(),opening:BigInt(opening(l,currency,pool)),pending:0n,paid:0n,returned:0n,fee:0n});
  return pools.get(key);
 }
 try{
  batches??=pages(l);
  const seen=new Map(),rows=new Map(),totals=new Map();
  const bucket=(name,currency,fees=false)=>{
   const key=JSON.stringify([name,currency,fees]);
   if(!totals.has(key))totals.set(key,{name,currency,fees,opening:fees?0n:BigInt(initial(l,name,currency)),pending:0n,paid:0n,returned:0n,fee:0n});
   return totals.get(key);
  };
  for(const page of batches)for(const r of page){
   const id=r.ref+'/'+r.revision;
   if(seen.has(id)){assert.equal(seen.get(id),hash(r));continue}
   seen.set(id,hash(r));
   if(!rows.has(r.ref))rows.set(r.ref,[]);
   rows.get(r.ref).push(r);
  }
  for(const item of l.db.prepare("SELECT * FROM orders WHERE json_extract(offer,'$.q.snapshot')=1 AND json_extract(offer,'$.q.policy') IS NOT NULL AND state<>'cancelled'").all()){
   const {q,id,version,state}=l.order(item.id);
   const pool=q.funding?.id??shared;
   suspect={currency:poolCurrency(q),pool};
   const g=group(poolCurrency(q),pool);
   g.names.add(account(q));
   const f=l.db.prepare('SELECT * FROM funds WHERE id=?').get(id);
   assert(f&&f.pool===pool&&f.external===q.providerId&&f.currency===poolCurrency(q));
   const history=l.db.prepare('SELECT body,sig FROM history WHERE id=? ORDER BY version').all(id);
   const list=rows.get(q.providerId)??[];
   if(!version&&state==='reserved'&&!list.length){
    assert(!history.length&&BigInt(f.held)===poolAmount(q)&&!f.paid&&!f.returned);
    g.pending+=BigInt(f.held);
    continue;
   }
   assert(version===list.length&&version===history.length&&version>0);
   const asset=q.source==='USDB'?'USDRM':q.source;
   const cash=bucket(book(q),poolCurrency(q)),fees=bucket(account(q),asset,true);
   let held=0,paid=0,returned=0,fee=0;
   for(const [i,r] of list.sort((a,b)=>a.revision-b.revision).entries()){
    const h=history[i],e=JSON.parse(h.body);
    assert(l.keys.provider.verify(Buffer.from(h.body),Buffer.from(h.sig,'base64'))&&e.orderId===id&&e.version===i+1);
    const entry=l.desk.line(q,e);
    if(q.fundingFX)assert.deepEqual(l.desk.evidence(l.order(id),i+1),entry);
    const s=entry.operatorTotals??entry;
    const netFee=['returned','refunded'].includes(e.state)?Number(e.credit.retained):s.paid?Number(q.fee):0;
    assert.deepEqual(r,{account:account(q),currency:poolCurrency(q),asset,ref:q.providerId,revision:i+1,
     pending:s.held-held,paid:s.paid-paid,returned:s.returned-returned,fee:netFee-fee,
     feeTotal:netFee,held:s.held,paidTotal:s.paid,returnedTotal:s.returned});
    held=s.held;paid=s.paid;returned=s.returned;fee=netFee;
   }
   assert(f.held===held&&f.paid===paid&&f.returned===returned&&JSON.parse(history.at(-1).body).state===state);
   cash.pending+=BigInt(held);cash.paid+=BigInt(paid);cash.returned+=BigInt(returned);fees.fee+=BigInt(fee);
   g.pending+=BigInt(held);g.paid+=BigInt(paid);g.returned+=BigInt(returned);
   rows.delete(q.providerId);
  }
  suspect=null;
  assert(!rows.size);
  // Older statements predate movement pages. Verify the original ledger, never rewrite it.
  for(const f of l.db.prepare("SELECT f.* FROM funds f LEFT JOIN orders o ON f.id=o.id WHERE json_extract(o.offer,'$.q.snapshot') IS NULL").all()){
   suspect={currency:f.currency,pool:f.pool};
   const o=l.order(f.id);
   assert(f.pool===shared&&o.q.target===f.currency&&o.q.providerId===f.external);
   l.desk.auditHistory(o);
   const g=group(f.currency,f.pool);
   g.names.add('Earlier orders');
   const s=o.version?l.desk.evidence(o,o.version):{held:Number(o.q.output),paid:0,returned:0};
   for(const key of ['paid','returned','held']){
    assert.equal(s[key],f[key]);g[key==='held'?'pending':key]+=BigInt(f[key]);
   }
  }
  suspect=null;
  const positions=l.provider.prepare('SELECT * FROM positions').all();
  assert.equal(positions.length,totals.size);
  for(const p of positions){
   const x=totals.get(p.id);
   suspect=x&&!x.fees?{currency:x.currency,pool:x.name.startsWith('@')?x.name.slice(1):shared}:null;
   const reported=verifyPosition(l,p);
   assert(x);
   for(const k of ['opening','pending','paid','returned','fee'])assert.equal(BigInt(reported[k]),x[k]);
   assert.equal(BigInt(reported.closing),x.opening-x.pending-x.paid+x.returned+x.fee);
  }
  for(const g of pools.values()){
   suspect=g;
   assert.equal(funds(l,g.currency,g.pool),g.opening-g.pending-g.paid+g.returned);
   g.name=[...g.names].join(' + ');
  }
  const summary=[...pools.values(),...[...totals.values()].filter(x=>x.fees)].map(x=>{
   const closing=x.opening-x.pending-x.paid+x.returned+x.fee;
   assert(closing>=0n);
   const d=v=>decimal(v,x.currency==='USDC'?7:2);
   return (x.pool?x.pool+' · ':'')+x.name+' · '+x.currency+' · Opening '+d(x.opening)+' · Pending '+d(x.pending)+' · Paid '+d(x.paid)+' · Returned '+d(x.returned)+' · Fees '+d(x.fee)+' · Available '+d(closing);
  });
  for(const x of pools.values())l.db.prepare('DELETE FROM settlement_blocks WHERE currency=? AND pool=?').run(x.currency,x.pool);
  return {ok:true,count:seen.size,summary};
 }catch{
  for(const x of suspect?[suspect]:pools.values())l.db.prepare('INSERT OR IGNORE INTO settlement_blocks VALUES(?,?)').run(x.currency,x.pool);
  return {ok:false,count:0,summary:[problem+'. Check missing or conflicting movements.']}}
}
