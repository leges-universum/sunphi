// Local test profiles only. All writes are serialized by the lab and an immediate transaction.
import {randomBytes} from 'node:crypto';
import {statfsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {hash,exact,verify} from '../crypto.mjs';
import {createBackup,openBackup} from './vault.mjs';
import {application} from './directory.mjs';
import {roles,initial,context,apply,verifyHistory,checkpoint,segmentSize,identity,address,reportFor} from './agreement.mjs';
import {routes,eligible} from './delivery.mjs';
const active=new WeakMap(),cache=new WeakMap();
function archive(db,operator){
  const segments=db.prepare('SELECT part FROM escrow226_segments ORDER BY i').all().map(r=>JSON.parse(r.part));
  return {scope:'duebyte/test-archive/v2',operator,segments};
}
function capacity(db){
  const file=db.prepare('PRAGMA database_list').get().file;
  if(!file)return true;
  const disk=statfsSync(file);
  return disk.bavail*disk.bsize>32*1024*1024;
}
function transact(lab,q,directory){
  const {db}=lab,op=lab.keys.operator,operator=op.publicKey,pin=hash({operator});
  db.exec('CREATE TABLE IF NOT EXISTS escrow226_state(id INTEGER PRIMARY KEY,head TEXT);'+
    'CREATE TABLE IF NOT EXISTS escrow226_segments(i INTEGER PRIMARY KEY,part TEXT);'+
    'CREATE TABLE IF NOT EXISTS escrow226_profiles(role TEXT PRIMARY KEY,backup TEXT);'+
    'CREATE TABLE IF NOT EXISTS escrow226_reports(id TEXT PRIMARY KEY,detail TEXT)');
  const head=db.prepare('SELECT head FROM escrow226_state WHERE id=1').get()?.head??null;
  const stamp=[db.prepare('PRAGMA data_version').get().data_version,db.prepare('SELECT total_changes() AS n').get().n].join('/');
  const cached=cache.get(lab);
  const s=cached?.stamp===stamp&&cached.s.head===head?structuredClone(cached.s):verifyHistory(archive(db,operator),pin,head);
  const now=Math.floor(Date.now()/1000);
  function remember(){
    cache.set(lab,{s,stamp:[db.prepare('PRAGMA data_version').get().data_version,
      db.prepare('SELECT total_changes() AS n').get().n].join('/')});
  }
  const open=()=>Object.values(s.orders).filter(d=>!['Released','Refunded','Cancelled'].includes(d.stage)).length;
  const space=()=>capacity(db)&&open()<50;
  function append(key,role,action,input,ref=''){
    const body={scope:'duebyte/test-escrow/v2',signer:key.publicKey,role,ref,action,input,sequence:s.n+1,
      previous:s.head,binding:context(s,ref),time:now};
    const event={body,signature:key.sign(body)};
    assert(verify(body,event.signature,body.signer));
    const index=Math.floor(s.n/segmentSize);
    const prior=db.prepare('SELECT part FROM escrow226_segments WHERE i=?').get(index);
    const events=prior?JSON.parse(prior.part).events:[];
    assert(events.length===s.n%segmentSize);
    apply(s,body);events.push(event);
    const seal={index,state:checkpoint(s),head:s.head};
    const part={events,seal,signature:op.sign(seal)};
    db.prepare('INSERT OR REPLACE INTO escrow226_segments VALUES(?,?)').run(index,JSON.stringify(part));
    db.prepare('INSERT OR REPLACE INTO escrow226_state VALUES(1,?)').run(s.head);
  }
  const incoming=Object.fromEntries(directory.map(r=>[r.agent,r]));
  if(hash(incoming)!==hash(s.directory))append(op,'Registry','directory',directory);
  let session=active.get(lab);
  if(q.task==='login'){
    const {role,password}=q;assert(roles.includes(role));
    const row=db.prepare('SELECT backup FROM escrow226_profiles WHERE role=?').get(role);
    assert(!!row===!!s.profiles[role]&&q.create===!row);
    const backup=row?JSON.parse(row.backup):createBackup(password);
    const key=openBackup(backup,password).customer;
    if(!row){
      append(key,role,'enrol',{});
      db.prepare('INSERT INTO escrow226_profiles VALUES(?,?)').run(role,JSON.stringify(backup));
    }
    assert(s.profiles[role]===key.publicKey);
    session={role,key,ticket:randomBytes(32).toString('hex')};
  }else if(q.task==='logout'||q.task==='profiles'){
    if(q.task==='logout'&&session?.ticket===q.ticket)active.delete(lab);
    return {roles,existing:Object.keys(s.profiles),legacy:!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='escrow225'").get()};
  }else assert(session&&q.ticket===session.ticket&&session.key.publicKey===s.profiles[session.role]);
  const {role,key,ticket}=session;
  if(q.task==='application'){
    assert(['Agent','Standby'].includes(role));
    return {file:application({customer:key},q.kind)};
  }
  if(q.task==='archive'){
    assert(role==='Payer');
    const doc=archive(db,operator);verifyHistory(doc,pin,s.head);
    return {doc,pin,head:s.head};
  }
  const stale=q.task==='act'&&q.head!==s.head;
  if(q.task==='act'&&!stale){
    const {action,ref}=q;
    assert(!['directory','enrol'].includes(action)&&typeof ref==='string');
    if(action==='create')assert(space());
    let input=q.input;
    if(['release','refund'].includes(action)){
      const detail=reportFor(s,s.orders[ref],role,action,input);
      const digest=hash(detail);
      db.prepare('INSERT INTO escrow226_reports VALUES(?,?)').run(digest,JSON.stringify(detail));
      input={codes:input.codes,digest};
    }
    append(key,role,action,input,ref);
  }
  const agents=['Agent','Standby'].map(r=>({role:r,id:s.profiles[r]?address(s.profiles[r]):'',authority:identity(s,r)}));
  const orders=Object.values(s.orders).filter(d=>role!=='Counsel'&&
    (!['Agent','Standby'].includes(role)||d.stage!=='Nomination')).reverse().map(order=>{
      const d=structuredClone(order);
      if(d.report&&(['Payer','Recipient'].includes(role)||d.report.by===role)){
        const row=db.prepare('SELECT detail FROM escrow226_reports WHERE id=?').get(d.report.digest);
        assert(row);d.detail=JSON.parse(row.detail);assert(hash(d.detail)===d.report.digest);
      }
      if(role!=='Recipient')delete d.attempts;
      if(!['Payer','Recipient',d.report?.by].includes(role))delete d.report;
      d.canFund=d.route==='wallet'||eligible(d.route,d.amount);
      d.options=Object.entries(routes).filter(([k])=>eligible(k,d.available)).map(([k,v])=>({key:k,terms:hash(v)}));
      return d;
    });
  remember();
  if(q.task==='login')active.set(lab,session);
  return {ticket,role,pin,head:s.head,day:s.day,orders,agents,roles,stale,space:space(),routes,existing:Object.keys(s.profiles),
    balance:s.funds[role]??0,cleared:role==='Counsel'?Object.values(s.directory).filter(r=>r.status==='Cleared'&&s.reviews[r.agent]?.before!==r.revision):[]};
}
export function local(lab,q,directory){
  const db=lab.db;
  db.exec('BEGIN IMMEDIATE');
  try{
    const result=transact(lab,q,directory);
    db.exec('COMMIT');
    return result;
  }catch(e){db.exec('ROLLBACK');cache.delete(lab);if(q.task==='login')active.delete(lab);throw e}
}
