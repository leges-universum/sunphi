// Paysend Enterprise 3.0 offline boundary. No network transport or partner keys in Home.
import assert from 'node:assert/strict';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {verify,hash} from './crypto.mjs';
import {record} from './sandbox-book.mjs';
const ref=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(s);
const sha=(text,key)=>{
 assert(typeof key==='string'&&key.length>=16);
 return createHash('sha256').update(text).update(key).digest('hex');
};
function signed(request,key){
 const body=JSON.stringify(request);
 return {method:'POST',path:'/processing',body,headers:{'Content-Type':'application/json','X-OPP-Signature':sha(body,key)}};
}
function payload(identifier,id,type,data,now){
 assert(ref(identifier)&&ref(id));
 return {header:{request:{id,date:new Date(now).toISOString()},service:{sync:false}},
  payload:{partner:{identifier},tasks:[{type,payload:data}]}};
}
const schema='CREATE TABLE IF NOT EXISTS paysend(oid TEXT PRIMARY KEY, invoice TEXT UNIQUE, evidence TEXT UNIQUE, funding TEXT UNIQUE, globalId TEXT, created INTEGER)';
function journal(file,fn){
 assert(file.endsWith('.sandbox.sqlite'));
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA busy_timeout=3000; '+schema+'; BEGIN IMMEDIATE');
  const result=fn(db);
  db.exec('COMMIT');return result;
 }finally{db.close()}
}
// The authenticated partner adapter attests identity, destination, and test prefunding.
// Partner-specific optional fields must be mapped against the onboarded schema.
export function reserve(file,receipt,recipient,issuer,order,evidence,partner,key,now=Date.now()){
 const q=order.quote.body,b=evidence.body;
 assert(verify(b,evidence.signature,issuer)&&b.scope==='DueByte/paysend/test-funding/v1'&&b.partner===partner);
 const route=order.matrix.body.routes.find(r=>r.id===q.route);
 assert(route.provider==='paysend'&&route.funding==='prefunded'&&route.host==='paysend.invalid');
 assert(b.customer===q.customer&&b.verified===route.verification&&b.destinationOwner===recipient&&b.account===receipt.receiver);
 assert(b.quote===hash(q)&&b.route===hash(route)&&b.order===order.consent.body.order&&b.currency===q.currency&&b.fiatMinor===q.fiatMinor);
 assert(ref(b.destination)&&ref(b.funding)&&b.confirmed===true&&b.environment==='sandbox'&&b.network===receipt.network);
 const type=route.method==='own-card'?'pay.toCard':'pay.toAccount';
 assert(type!=='pay.toCard'||q.customer==='personal');
 assert(file.endsWith('.sandbox.sqlite'));
 // Commit the authorization and partner reference in the same transaction.
 return record(file,receipt,recipient,issuer,order,now,(db,status)=>{
  assert(status.hosted&&b.issued<=now&&now<b.expires&&b.expires<=q.expires);
  db.exec(schema);
  const invoice=randomUUID();
  const request=signed(payload(partner,invoice,type,{invoiceId:invoice,destinationToken:b.destination,
   amount:q.fiatMinor,currency:q.currency},now),key);
  db.prepare('INSERT INTO paysend VALUES(?,?,?,?,NULL,?)').run(status.order,invoice,hash(b),b.funding,now);
  return {order:status.order,invoice,request,action:'Review sandbox request',paymentsEnabled:false};
 });
}
export function notice(file,raw,signature,outbound){
 assert(typeof raw==='string'&&raw.length<=65536&&/^[a-f0-9]{64}$/.test(signature));
 assert(timingSafeEqual(Buffer.from(sha(raw,outbound),'hex'),Buffer.from(signature,'hex')));
 const {header}=JSON.parse(raw),id=header.request.id,g=header.response.globalId;
 assert(ref(id)&&ref(g));
 return journal(file,db=>{
  const row=db.prepare('SELECT * FROM paysend WHERE invoice=?').get(id);
  assert(row&&(!row.globalId||row.globalId===g));
  db.prepare('UPDATE paysend SET globalId=? WHERE invoice=?').run(g,id);
  // A notification can only trigger a lookup. Never infer settlement from it.
  return {order:row.oid,action:'Check status'};
 });
}
export function lookup(file,order,partner,key,now=Date.now()){
 return journal(file,db=>{
  const row=db.prepare('SELECT * FROM paysend WHERE oid=?').get(order);
  assert(row);
  if(row.globalId&&now-row.created<7200000)
   return {method:'GET',path:'/processing/status/'+row.globalId,headers:{'X-OPP-Signature':sha(row.globalId,key)}};
  return signed(payload(partner,randomUUID(),'task.statusGet',{invoiceId:row.invoice},now),key);
 });
}
