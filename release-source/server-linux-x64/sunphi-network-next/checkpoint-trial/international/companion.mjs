// Private simulation only. Run in an isolated directory outside any validator data.
import assert from 'node:assert/strict';
import {generateKeyPairSync,createPrivateKey,createPublicKey} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,statSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {canonical,hash} from '../crypto.mjs';
import {pqOwnerAddress,signPQConsent} from '../pq-owner-address.mjs';
import {scope,inspect,compareHistory} from './evidence.mjs';
import {reserve,obligationId} from './policy221.mjs';
import {providerState,reconcile} from './reconcile.mjs';
process.umask(0o077);
function load(file,max=262144){
 const s=lstatSync(file);assert(s.isFile()&&s.size>0&&s.size<=max);
 return JSON.parse(readFileSync(file,'utf8'));
}
const pub=k=>pqOwnerAddress(createPublicKey(k).export({format:'der',type:'spki'}));
const receipt=p=>({order:p.body.request.order,state:p.body.state});
function main([cmd,dir,file,pin,eventFile,...extra]){
 assert(!extra.length);
 if(cmd==='init'){
  assert(['operator','reviewer'].includes(file)&&!pin&&!eventFile);
  mkdirSync(dir,{mode:0o700});
  const key=generateKeyPairSync('ml-dsa-44').privateKey;
  writeFileSync(join(dir,'simulation.key'),key.export({format:'der',type:'pkcs8'}),{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'role'),file,{flag:'wx'});
  return {role:file,fingerprint:hash(pub(key))};
 }
 assert(['review','event','statement'].includes(cmd));
 assert(lstatSync(dir).isDirectory());
 if(process.platform!=='win32')assert((statSync(dir).mode&0o077)===0);
 const role=readFileSync(join(dir,'role'),'utf8');
 const key=createPrivateKey({key:readFileSync(join(dir,'simulation.key')),format:'der',type:'pkcs8'});
 const signer=pub(key);
 assert(['reviewer','operator'].includes(role)&&/^[a-f0-9]{64}$/.test(pin));
 const db=new DatabaseSync(join(dir,'reviews.db'));
 try{
  db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS accepted(owner TEXT,id TEXT,proof TEXT,issue INTEGER DEFAULT 0,PRIMARY KEY(owner,id)); CREATE TABLE IF NOT EXISTS events(owner TEXT,id TEXT,eid TEXT,payload TEXT,PRIMARY KEY(owner,id,eid)); CREATE TABLE IF NOT EXISTS journal_identity(id INTEGER PRIMARY KEY,who TEXT)');
  const who=hash([role,signer]);
  db.prepare('INSERT OR IGNORE INTO journal_identity VALUES(1,?)').run(who);
  assert.equal(db.prepare('SELECT who FROM journal_identity WHERE id=1').get().who,who);
  function history(){
   const list=db.prepare('SELECT proof FROM accepted WHERE owner=? LIMIT 1001').all(pin);
   assert(list.length<=1000);
   return list.map(r=>{const p=JSON.parse(r.proof);inspect(p,pin);return receipt(p)});
  }
  if(cmd==='statement'){
   assert(!eventFile);
   const report=reconcile(history(),load(file,500000));
   db.exec('COMMIT');return report;
  }
  const proof=load(file),status=inspect(proof,pin),{order}=receipt(proof);
  assert(!Object.values(proof.body.request.profile).includes(signer));
  const old=db.prepare('SELECT proof,issue FROM accepted WHERE owner=? AND id=?').get(pin,status.id);
  let freshness='Unknown';
  if(old){
   const previous=JSON.parse(old.proof);
   compareHistory(previous,proof,pin);
   freshness=status.version===previous.body.state.seq?'Unchanged':'Advanced';
  }else if(status.scope===scope&&order.input.invoice){
   const rows=history();
   const check=reserve(order.input,rows,order.previous);
   assert(!check.blocked&&!check.existing&&check.attempt===order.attempt&&check.previous===order.previous);
   assert(rows.every(r=>!r.order.input.contract||obligationId(r.order.input)!==obligationId(order.input)||r.order.attempt!==order.attempt));
  }
  db.prepare('INSERT INTO accepted(owner,id,proof) VALUES(?,?,?) ON CONFLICT(owner,id) DO UPDATE SET proof=excluded.proof').run(pin,status.id,JSON.stringify(proof));
  let finding='Receipt verified locally';
  if(role==='operator'){
   let conflict=!!old?.issue;
   if(cmd==='event'){
    const event=load(eventFile,4096);
    providerState(order,[event],false);
    const raw=canonical(event);
    const stored=db.prepare('SELECT payload FROM events WHERE owner=? AND id=? AND eid=?').get(pin,status.id,event.id);
    if(!stored)db.prepare('INSERT INTO events VALUES(?,?,?,?)').run(pin,status.id,event.id,raw);
    else if(stored.payload!==raw){
     conflict=true;
     db.prepare('UPDATE accepted SET issue=1 WHERE owner=? AND id=?').run(pin,status.id);
    }
   }else assert(!eventFile);
   const events=db.prepare('SELECT payload FROM events WHERE owner=? AND id=? LIMIT 257').all(pin,status.id).map(r=>JSON.parse(r.payload));
   finding=providerState(order,events,conflict);
   if((finding==='Reports matched'&&['Rejected','Returned','Partly returned'].includes(status.status))||
      (finding==='Rejection reported'&&proof.body.state.confirmed)||
      (finding.includes('return matched')||finding==='Return matched')&&
      !events.some(e=>e.source==='statement'&&e.row.returned===proof.body.state.returned&&e.row.returned>0))finding='Review';
  }else assert(cmd==='review'&&!eventFile);
  const body={scope:'duebyte/test-independent-review/v1',role,signer,at:Math.floor(Date.now()/1000),status,freshness,finding,reference:order.reference};
  const signature=signPQConsent(Buffer.from(canonical(body)),key);
  db.exec('COMMIT');
  return {body,signature};
 }finally{db.close()}
}
try{console.log(JSON.stringify(main(process.argv.slice(2))))}
catch{console.error('Offline test review failed. Check the role, fingerprint, history, contract and input files.');process.exitCode=1}
