// Qualification-only order book. Customer sale proceeds purchase existing USDRM
// inventory. Inventory transfers conserve issued USDRM and never consume a mint receipt.
import assert from 'node:assert/strict';
import {hash,integer,exact} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {attested,fresh,contracts,limits} from './stabilization-reserve-assets.mjs';

export const routeOrder='ROUTE_RESERVE_CUSTOMER_ORDER_V1';
export function initClientOrders(db){
 db.exec(`CREATE TABLE client_orders(id TEXT PRIMARY KEY, wallet TEXT NOT NULL,kind TEXT NOT NULL,requested TEXT NOT NULL,
 satisfied TEXT NOT NULL DEFAULT '0',locked INTEGER NOT NULL DEFAULT 0,supplier TEXT,status TEXT NOT NULL,deadline INTEGER NOT NULL,opened INTEGER NOT NULL);
 CREATE TABLE client_events(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,posting TEXT UNIQUE,fill TEXT UNIQUE,digest TEXT NOT NULL);`);
}
export function clientOrderState(db){
 const read=table=>db.prepare('SELECT * FROM '+table+' ORDER BY id').all().map(row=>({...row}));
 return {orders:read('client_orders'),events:read('client_events')};
}

export function applyClientOrder(db,b,p,now,verifyOwner){
 exact(b,['action','network','owner','ref','policy','intent','consent','publicKey','evidence','proof']);
 const i=b.intent;
 exact(i,['domain','network','policy','ref','step','order','wallet','quantity','deadline','deliveryCents','asset','receivedUnits']);
 assert(i.domain===routeOrder&&i.network===p.network&&i.policy===hash(p)&&i.ref===b.ref&&i.network===b.network);
 assert(typeof i.order==='string'&&/^[a-zA-Z0-9.-]{1,96}$/.test(i.order));
 verifyOwner(i,b.consent,b.publicKey);
 const quantity=amount(i.quantity);assert(quantity>0n);integer(i.deadline,1);
 if(i.step!=='FILL')assert(i.deliveryCents===null&&i.asset===null&&i.receivedUnits===null);
 const old=db.prepare('SELECT * FROM client_orders WHERE id=?').get(i.order);
 const scopedEvidence=(domain,key)=>{
  const event=attested(b.evidence,key,domain,p),proof=attested(b.proof,p.proofKey,'verified-client-event',p);
  fresh(proof,now);assert(proof.event===hash(event)&&event.intent===hash(i)&&event.final===true);return event;
 };
 const credit=(owner,n)=>db.prepare('INSERT INTO reserve_wallet VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET cents=cents+excluded.cents').run(owner,n);
 let posting=null,fill=null;
 if(i.step==='PREORDER'||i.step==='SELL'){
  assert(!old&&i.deadline>now&&i.deadline-now<=7*86400);
  if(i.step==='SELL'){
   const event=scopedEvidence('segregated-client-sale',p.custodyKey);
   assert(event.wallet===i.wallet&&event.quantityMicro===i.quantity&&typeof event.transfer==='string'&&event.transfer.length>0);
   posting='native/'+event.transfer;
  }else{assert(b.evidence===null&&b.proof===null);integer(Number(quantity),1);}
  db.prepare('INSERT INTO client_orders(id,wallet,kind,requested,status,deadline,opened) VALUES(?,?,?,?,?,?,?)')
   .run(i.order,i.wallet,i.step,i.quantity,'awaiting_inventory',i.deadline,now);
 }else{
  assert(old&&old.deadline===i.deadline&&!['filled','cancelled'].includes(old.status));
  if(i.step==='PLEDGE'){
   assert(now<i.deadline&&b.evidence===null&&b.proof===null&&i.wallet!==p.company&&i.wallet!==p.feeWallet&&(!old.supplier||old.supplier===i.wallet));
   const n=integer(Number(quantity),1);
   if(old.kind==='PREORDER')assert(quantity+BigInt(old.locked)+amount(old.satisfied)<=amount(old.requested));
   const change=db.prepare('UPDATE reserve_wallet SET cents=cents-? WHERE owner=? AND cents>=?').run(n,i.wallet,n);
   assert(change.changes===1,'Insufficient transferable USDRM inventory.');
   db.prepare('UPDATE client_orders SET supplier=?,locked=?,status=? WHERE id=?').run(i.wallet,integer(old.locked+n),'reserved',i.order);
  }else if(i.step==='CANCEL'){
   assert(i.wallet===old.wallet&&quantity===amount(old.requested)-amount(old.satisfied));
   const event=scopedEvidence('confirmed-order-cancellation',p.exchangeKey);
   assert(event.order===i.order&&event.remaining===String(quantity)&&event.noOutstandingFills===true);
   if(old.kind==='SELL')assert(event.returnedMicro===String(quantity)&&event.destination===old.wallet);
   if(old.locked)credit(old.supplier,old.locked);
   db.prepare("UPDATE client_orders SET status='cancelled',locked=0 WHERE id=?").run(i.order);
  }else{
   assert(i.step==='FILL'&&i.wallet===old.wallet);
   const event=scopedEvidence('settled-client-order',p.exchangeKey);
   assert(event.order===i.order&&event.source===old.kind&&event.wallet===old.wallet&&event.supplier===old.supplier&&event.deliveredToSupplier===true);
   integer(event.executedAt,old.opened);assert(event.executedAt<=Math.min(now,i.deadline)&&event.quantity===i.quantity);
   assert(['USD','USDC','USDT'].includes(event.asset)&&typeof event.fill==='string'&&/^[a-zA-Z0-9.-]{1,96}$/.test(event.fill));
   const validBank=event.asset==='USD'&&/^bank\/[a-zA-Z0-9.-]{1,96}$/.test(event.posting);
   const validToken=event.asset!=='USD'&&/^eip155:1\/[a-f0-9]{64}\/(0|[1-9][0-9]{0,15})$/.test(event.posting)&&event.contract===contracts[event.asset]&&integer(event.confirmations)>=limits.minFinalizedConfirmations;
   assert(validBank||validToken);posting=event.posting;fill=event.fill;
   assert(!db.prepare('SELECT 1 FROM reserve_lots WHERE posting=? OR fill=?').get(posting,fill),'Already allocated to issuance.');
   const n=integer(event.deliveryCents,1),done=amount(old.satisfied)+quantity;
   assert(n===i.deliveryCents&&i.asset===event.asset&&i.receivedUnits===event.receivedUnits&&event.netUsdCents===n);
   assert(done<=amount(old.requested)&&n<=old.locked&&amount(event.receivedUnits)>=BigInt(n)*(event.asset==='USD'?1n:10000n));
   if(old.kind==='PREORDER')assert(quantity===BigInt(n));
   credit(old.wallet,n);
   const complete=done===amount(old.requested),left=old.locked-n;
   if(complete&&left)credit(old.supplier,left);
   db.prepare('UPDATE client_orders SET locked=?,satisfied=?,status=? WHERE id=?')
    .run(complete?0:left,String(done),complete?'filled':'partial',i.order);
  }
 }
 db.prepare('INSERT INTO client_events VALUES(?,?,?,?,?)').run(b.ref,i.order,posting,fill,hash(b));
}
