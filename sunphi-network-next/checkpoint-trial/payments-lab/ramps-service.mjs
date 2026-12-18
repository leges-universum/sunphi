// In-process partner emulator for the offline test service. No HTTP transport.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash} from '../crypto.mjs';
import {Keypair} from './stellar-base.mjs';
const origin='https://cash.duebyte.invalid',host='events.duebyte.invalid';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const ok='Check the original cash request';
export function boundary(db,signer,now){
 Keypair.fromPublicKey(signer);
 const scope=hash(['simulated-ramps',signer]);
 db.exec(`CREATE TABLE IF NOT EXISTS links(scope TEXT,id TEXT,wallet TEXT,mgi TEXT,phase TEXT,PRIMARY KEY(scope,id),UNIQUE(scope,mgi));
 CREATE TABLE IF NOT EXISTS deliveries210(scope TEXT,digest TEXT,mgi TEXT,seen INTEGER,PRIMARY KEY(scope,digest));`);
 const grants=new Map();
 function get(id){return db.prepare('SELECT * FROM links WHERE scope=? AND id=?').get(scope,id)}
 function session(wallet,frame,id=null){
  Keypair.fromPublicKey(wallet);assert(frame&&(!id||get(id)?.wallet===wallet),ok);
  const token=randomBytes(32).toString('hex');
  for(const [k,v] of grants)if(v.expires<=now())grants.delete(k);
  assert(grants.size<64);
  grants.set(token,{frame,wallet,id,view:id!==null,expires:now()+3600});
  return {token,mode:id?'view':'off-ramp',transactionId:id};
 }
 function message(token,e){
  const grant=grants.get(token);
  assert(grant&&grant.expires>now()&&e.origin===origin&&e.source===grant.frame,ok);
  const {type,payload:p}=e.data;
  if(type==='RAMPS_TRANSACTION_COMPLETE'){
   assert(grant.id&&p.id===grant.id);return {id:grant.id,checkStatus:true};
  }
  assert(type==='RAMPS_TRANSACTION_CREATED'&&!grant.view&&p.type==='cash-out'&&p.chain==='stellar'&&p.asset==='USDC'&&
   p.walletType==='non-custodial'&&p.walletAddress===grant.wallet&&validId(p.id)&&(!grant.id||grant.id===p.id),ok);
  const old=get(p.id),mgi=p.mgiTransactionId??old?.mgi??null;
  assert(!old||old.wallet===grant.wallet);
  assert((mgi===null||validId(mgi))&&(!old?.mgi||old.mgi===mgi),ok);
  db.prepare("INSERT INTO links VALUES(?,?,?,?,'created') ON CONFLICT(scope,id) DO UPDATE SET mgi=excluded.mgi").run(scope,p.id,grant.wallet,mgi);
  grant.id=p.id;
  return {id:p.id,waiting:!mgi};
 }
 function receive(header,raw){
  const m=/^t=(\d{10}),\s*s=([A-Za-z0-9+/]{86}==)$/.exec(header);
  assert(m&&Buffer.isBuffer(raw)&&raw.length<=16384&&Number(m[1])<=now()+300&&now()-Number(m[1])<=3900);
  assert(Keypair.fromPublicKey(signer).verify(Buffer.concat([Buffer.from(m[1]+'.'+host+'.'),raw]),Buffer.from(m[2],'base64')));
  const {transaction:t}=JSON.parse(raw.toString());
  assert(t?.kind==='withdrawal'&&validId(t.id)&&!Object.hasOwn(t,'network'));
  return db.prepare('INSERT OR IGNORE INTO deliveries210 VALUES(?,?,?,0)').run(scope,hash([header,raw.toString('base64')]),t.id).changes===1;
 }
 // The trusted status lookup is independent of any widget or webhook content.
 async function sync(id,lookup){
  const row=get(id);assert(row?.mgi,ok);
  const end=db.prepare('SELECT max(rowid) AS n FROM deliveries210 WHERE scope=? AND mgi=?').get(scope,row.mgi).n??0;
  const response=await lookup(id,{sync:true});
  assert(response.id===id&&response.mgiTransactionId===row.mgi&&response.walletAddress===row.wallet&&response.type==='cash-out',ok);
  const next=response.status;
  const allowed={created:['funds_received','completed','paid_out','failed','quote_expired','refunded'],funds_received:['completed','paid_out','failed','refunded'],completed:['paid_out','refunded'],failed:['refunded'],quote_expired:['refunded'],paid_out:[],refunded:[]};
  assert(row.phase===next||allowed[row.phase].includes(next),ok);
  assert(db.prepare('UPDATE links SET phase=? WHERE scope=? AND id=? AND phase=?').run(next,scope,id,row.phase).changes===1);
  db.prepare('UPDATE deliveries210 SET seen=1 WHERE scope=? AND mgi=? AND rowid<=?').run(scope,row.mgi,end);
  return {status:next,ready:next==='completed',collected:next==='paid_out'};
 }
 function waiting(){return db.prepare('SELECT DISTINCT id FROM links JOIN deliveries210 USING(scope,mgi) WHERE scope=? AND seen=0').all(scope).map(r=>r.id)}
 return {session,message,receive,sync,waiting};
}
