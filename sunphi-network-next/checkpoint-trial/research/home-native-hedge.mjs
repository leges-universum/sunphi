import assert from 'node:assert/strict';
import {createPublicKey} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {exact,hash,hex,integer} from '../crypto.mjs';
import {paymentEnvelope} from '../indexed-wallet-payment.mjs';
import {boundedHttpQuery} from './bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './bounded-query.mjs';

export async function readHedge(wallet,view,id){
 const root=view.certificate.appHash,request={type:'native-hedge',id};
 assert(hash(view.certificate)===wallet.client.verifiedServiceCertificate,'Refresh the verified wallet view.');
 return boundedHttpQuery(wallet.client.bounded.url).withLease(root,async query=>{
  const response=verifyBoundedQuery(await query(request,root),request,root,hash(wallet.client.config));
  assert(response.height===view.certificate.appHeight&&!response.isolatedIssuance);
  if(id.receipt&&response.data)assert(integer(response.data.height,1)<=response.height,'Hedge receipt exceeds the verified height.');
  return response.data;
 });
}

function openOutbox(db){
 db.exec(`PRAGMA busy_timeout=3000;
  CREATE TABLE IF NOT EXISTS hedge_outbox(reference TEXT PRIMARY KEY,wire TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS hedge_receipts(owner TEXT NOT NULL,reference TEXT NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(owner,reference));
  BEGIN IMMEDIATE`);
}

function requirePending(db,owner,reference){
 const saved=db.prepare('SELECT 1 FROM hedge_receipts WHERE owner=? AND reference=?').get(owner,reference);
 assert(!saved,'The current view is missing a confirmed hedge receipt. Wait for the node to synchronise.');
}

function matchExercise(receipt,action){
 for(const field of ['lot','destination','quantity'])assert.equal(receipt[field],action[field],'Hedge receipt differs from the reviewed exercise.');
 assert.equal(receipt.cents,action.minCents,'Hedge payout differs from the reviewed exercise.');
}

// Receipt polling, Activity and the confirmation dialog share one durable observation.
export async function hedgeReceipt(file,owner,reference,read,review=null){
 hex(reference);
 const receipt=await read({owner,receipt:reference});
 if(!receipt&&!existsSync(file))return null;
 const db=new DatabaseSync(file);
 try{
  openOutbox(db);
  if(!receipt){
   requirePending(db,owner,reference);
  }else{
   assert.equal(receipt.owner,owner);
   assert.equal(receipt.mode,'EXERCISE');
   assert.equal(receipt.output,hash(['DISPOSE_NATIVE_HEDGE_LOT_V1',hash([owner,reference]),'delivery']));
   integer(receipt.height,1);integer(receipt.cents,1);integer(receipt.availableCents);
   assert(/^(0|[1-9][0-9]{0,19})$/.test(receipt.remaining));
   if(review)matchExercise(receipt,review);
   const row=db.prepare('SELECT wire FROM hedge_outbox WHERE reference=?').get(reference);
   if(row){
    const {body}=JSON.parse(row.wire);
    assert.equal(body.author,owner);assert.equal(body.action.reference,reference);
    matchExercise(receipt,body.action);
   }
   const saved=db.prepare('SELECT receipt FROM hedge_receipts WHERE owner=? AND reference=?').get(owner,reference);
   if(saved)assert.equal(hash(JSON.parse(saved.receipt)),hash(receipt),'Conflicting hedge receipts. Refresh the verified view.');
   else db.prepare('INSERT INTO hedge_receipts VALUES(?,?,?)').run(owner,reference,JSON.stringify(receipt));
  }
  db.exec('COMMIT');
  return receipt;
 }finally{db.close();}
}

export async function latestHedge(file,owner,read){
 if(!existsSync(file))return {reference:null};
 const db=new DatabaseSync(file,{readOnly:true});
 let row;
 try{row=db.prepare('SELECT reference,wire FROM hedge_outbox ORDER BY rowid DESC LIMIT 1').get();}finally{db.close();}
 if(!row||JSON.parse(row.wire).body.author!==owner)return {reference:null};
 return {reference:row.reference,receipt:await hedgeReceipt(file,owner,row.reference,read)};
}

export async function hedgeExercise({wallet,session,unlock,read,file},q){
 exact(q,['offset','lot','previousUsed','quantity','minCents','policy','destination','password']);
 const owner=wallet.key.publicKey,config=wallet.client.config;
 const {offset,lot,quantity,previousUsed,minCents,policy,destination}=q;
 integer(offset);hex(lot);hex(policy);integer(minCents,1);
 assert(/^[1-9][0-9]{0,19}$/.test(quantity)&&/^(0|[1-9][0-9]{0,19})$/.test(previousUsed));
 const reference=hash(['DueByte/native-hedge-exercise/v1',config.chainId,owner,policy,lot,previousUsed,quantity,minCents,destination]);
 const prior=await hedgeReceipt(file,owner,reference,async id=>{
  const receipt=await read(id);session();return receipt;
 },{lot,destination,quantity,minCents});
 session();
 if(prior)return {reference,receipt:prior};
 const page=await read({owner,offset});session();
 const row=page.lots.find(r=>r.id===lot);
 assert(page.active&&page.policy===policy&&page.returnInventory===destination&&row?.used===previousUsed,'Purchase lot changed. Review the updated balance.');
 const n=BigInt(quantity),used=BigInt(previousUsed),opened=BigInt(row.rateNumeratorCents),total=BigInt(row.purchasedMicro);
 assert(n<=BigInt(row.remainingMicro)&&BigInt(minCents)===(used+n)*opened/total-used*opened/total,'Review the quantity and payout.');
 const db=new DatabaseSync(file);
 let wire;
 try{
  openOutbox(db);
  // Another process may have confirmed this request during the lot read.
  requirePending(db,owner,reference);
  const signing=unlock(q.password);
  assert(signing.publicKey===owner&&signing.signer?.asymmetricKeyType==='ml-dsa-44');session();
  const existing=db.prepare('SELECT wire FROM hedge_outbox WHERE reference=?').get(reference);
  if(existing){
   wire=JSON.parse(existing.wire);
   assert.equal(wire.body.author,owner);assert.equal(wire.body.configHash,hash(config));
   const terms={type:'DISPOSE_NATIVE_HEDGE_LOT_V1',policy,lot,mode:'EXERCISE',destination,quantity,previousUsed,minCents,reference};
   for(const [key,value] of Object.entries(terms))assert.equal(wire.body.action[key],value,'Saved hedge request differs from the review.');
  }
  else{
   const signingKey=createPublicKey(signing.signer).export({format:'der',type:'spki'}).toString('base64');
   wire=paymentEnvelope(config,{type:'DISPOSE_NATIVE_HEDGE_LOT_V1',policy,lot,mode:'EXERCISE',destination,quantity,previousUsed,minCents,reference,signingKey},signing);
   db.prepare('INSERT INTO hedge_outbox VALUES(?,?)').run(reference,JSON.stringify(wire));
  }
  db.exec('COMMIT');
 }finally{db.close();}
 session();
 try{await wallet.broadcast(wire);}
 catch{return {reference,status:'check-receipt'};}
 return {reference,status:'submitted'};
}
