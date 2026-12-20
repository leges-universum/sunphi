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
import {recordReport} from './review222.mjs';
import {init,bind,reservation} from './reserve222.mjs';
import {decode} from './messages223.mjs';
import {diagnose,enroll,approve,register,validateContract} from './authority223.mjs';
import {simulate} from './requests224.mjs';
import {routeRecord} from './eligibility224.mjs';
import {batch} from './batch223.mjs';
import {remember} from './milestone222.mjs';
process.umask(0o077);
function load(file,max=262144){
 const s=lstatSync(file);assert(s.isFile()&&s.size>0&&s.size<=max);
 return JSON.parse(readFileSync(file,'utf8'));
}
const pub=k=>pqOwnerAddress(createPublicKey(k).export({format:'der',type:'spki'}));
const receipt=p=>({order:p.body.request.order,state:p.body.state});
function main([cmd,dir,file,pin,eventFile,...extra]){
 assert(!extra.length);
 if(cmd==='diagnose'){
  assert(!pin&&!eventFile);
  return diagnose(dir,file);
 }
 if(cmd==='init'){
  assert(['operator','reviewer','authority'].includes(file)&&!pin&&!eventFile);
  mkdirSync(dir,{mode:0o700});
  const key=generateKeyPairSync('ml-dsa-44').privateKey;
  writeFileSync(join(dir,'simulation.key'),key.export({format:'der',type:'pkcs8'}),{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'role'),file,{flag:'wx'});
  return {role:file,fingerprint:hash(pub(key))};
 }
 assert(['review','event','statement','reserve','lookup','bind','message','fixture','milestone','authority','contract','issue','batch','simulate','eligibility'].includes(cmd));
 assert(lstatSync(dir).isDirectory());
 if(process.platform!=='win32')assert((statSync(dir).mode&0o077)===0);
 const role=readFileSync(join(dir,'role'),'utf8');
 const key=createPrivateKey({key:readFileSync(join(dir,'simulation.key')),format:'der',type:'pkcs8'});
 const signer=pub(key);
 if(cmd==='issue'){
  assert(role==='authority'&&!pin&&!eventFile);
  const body=load(file);validateContract(body);
  return {body,signer,signature:signPQConsent(Buffer.from(canonical(body)),key)};
 }
 assert(['reviewer','operator'].includes(role)&&/^[a-f0-9]{64}$/.test(pin));
 const db=new DatabaseSync(join(dir,'reviews.db'));
 try{
  db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS accepted(owner TEXT,id TEXT,proof TEXT,issue INTEGER DEFAULT 0,PRIMARY KEY(owner,id)); CREATE TABLE IF NOT EXISTS events(owner TEXT,id TEXT,eid TEXT,payload TEXT,PRIMARY KEY(owner,id,eid)); CREATE TABLE IF NOT EXISTS journal_identity(id INTEGER PRIMARY KEY,who TEXT)');
  const who=hash([role,signer]);
  db.prepare('INSERT OR IGNORE INTO journal_identity VALUES(1,?)').run(who);
  assert.equal(db.prepare('SELECT who FROM journal_identity WHERE id=1').get().who,who);
  init(db);
  db.exec('CREATE TABLE IF NOT EXISTS ix_wait(owner TEXT,id TEXT,PRIMARY KEY(owner,id))');
  if(cmd==='authority'||cmd==='contract'){
   assert(role==='operator'&&!eventFile);
   if(cmd==='authority')enroll(db,dir,file,pin,hash(signer));
   else{
    const doc=load(file);assert(hash(doc.signer)===pin);
    register(db,dir,hash(signer),doc);
   }
   db.exec('COMMIT');return {simulation:true,accepted:true};
  }
  if(cmd==='milestone'){
   assert(role==='reviewer');
   const parties=load(eventFile,16384);
   assert(parties.profile===pin&&!Object.values(parties).includes(signer));
   const result=remember(db,load(file,500000),parties);
   db.exec('COMMIT');return result;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS ix_source(singleton INTEGER PRIMARY KEY,pin TEXT);
   CREATE TABLE IF NOT EXISTS ix_inputs(owner TEXT,id TEXT,eid TEXT,digest TEXT,doc TEXT,PRIMARY KEY(owner,id,digest));
   CREATE INDEX IF NOT EXISTS ix_contract ON accepted(owner,json_extract(proof,'$.body.request.order.input.contract'))`);
  if(cmd==='bind'||cmd==='fixture'){
   assert(role==='operator'&&!eventFile&&pin!==hash(signer));
   if(cmd==='fixture'){
    assert(file==='synthetic');
    db.prepare('INSERT OR IGNORE INTO ix_source VALUES(1,?)').run(pin);
    assert.equal(db.prepare('SELECT pin FROM ix_source').get().pin,pin);
   }else bind(db,pin,file);
   db.exec('COMMIT');return {simulation:true,bound:true};
  }
  function history(input,offset){
   // Earlier operator journals did not cache pending lookups in ix_wait.
   const latest=role==='operator'&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ix_signed'").get()
    ?db.prepare("SELECT json_extract(doc,'$.body.finding') finding FROM ix_signed WHERE owner=? AND id=? ORDER BY rev DESC LIMIT 1"):null;
   const path="json_extract(proof,'$.body.request.order.input.contract')";
   const query=input?' AND ('+path+'=? OR ('+path+" IS NULL AND json_extract(proof,'$.body.request.order.input.invoice')=?))":'';
   const list=offset!==undefined?
    db.prepare('SELECT proof,issue FROM accepted WHERE owner=? ORDER BY rowid LIMIT 1000 OFFSET ?').all(pin,offset):
    !input&&eventFile?
    db.prepare('SELECT proof,issue FROM accepted WHERE owner=? ORDER BY rowid LIMIT 1000 OFFSET ?').all(pin,(Number(eventFile)-1)*1000):
    db.prepare('SELECT proof,issue FROM accepted WHERE owner=?'+query+(input?'':' ORDER BY rowid LIMIT 1001')).all(pin,...input?[input.contract,input.invoice]:[]);
   if(offset===undefined&&!input&&Number(eventFile)>1)assert(list.length);
   assert(input||list.length<=1000,'Statement limit exceeded');
   return list.map(r=>{
    const p=JSON.parse(r.proof);inspect(p,pin);
    const item=receipt(p);
    if(db.prepare('SELECT 1 FROM ix_wait WHERE owner=? AND id=?').get(pin,item.order.id)||
       latest?.get(pin,item.order.id)?.finding==='Look up original reference')r.issue=1;
    if(input&&r.issue)item.state={...item.state,phase:'Review'};
    return {...item,review:!!r.issue};
   });
  }
  if(cmd==='batch'){
   function* records(){
    for(let i=0;;i+=1000){
     const part=history(null,i);yield* part;
     if(part.length<1000)break;
    }
   }
   const report=batch(db,pin,load(file,900000),records,Number(eventFile||1));
   db.exec('COMMIT');return report;
  }
  if(cmd==='statement'){
   assert(!eventFile||/^[1-9][0-9]{0,5}$/.test(eventFile));
   const report=reconcile(history(),load(file,500000));
   report.page=Number(eventFile||1);
   db.exec('COMMIT');return report;
  }
  const proof=load(file),status=inspect(proof,pin),{order}=receipt(proof);
  assert(!Object.values(proof.body.request.profile).includes(signer));
  if(cmd==='eligibility'){
   return routeRecord(order.input,order.quote,eventFile??null);
  }
  if(cmd==='simulate'){
   assert(role==='operator'&&order.destination?.operator===hash(signer));
   const row=db.prepare('SELECT * FROM ix_reserved WHERE obligation=?').get(obligationId(order.input));
   assert(row&&row.owner===pin&&row.digest===status.orderDigest);
   const result=simulate(db,row,order,load(eventFile,4096),dir,hash(signer));
   db.exec('COMMIT');return result;
  }
  const old=db.prepare('SELECT proof,issue FROM accepted WHERE owner=? AND id=?').get(pin,status.id);
  let freshness='Unknown';
  if(old){
   const previous=JSON.parse(old.proof);
   compareHistory(previous,proof,pin);
   freshness=status.version===previous.body.state.seq?'Unchanged':'Advanced';
  }else if(status.scope===scope&&order.input.invoice){
   const rows=history(order.input);
   const check=reserve(order.input,rows,order.previous);
   assert(!check.blocked&&!check.existing&&check.attempt===order.attempt&&check.previous===order.previous);
   assert(rows.every(r=>!r.order.input.contract||obligationId(r.order.input)!==obligationId(order.input)||r.order.attempt!==order.attempt));
  }
  db.prepare('INSERT INTO accepted(owner,id,proof) VALUES(?,?,?) ON CONFLICT(owner,id) DO UPDATE SET proof=excluded.proof').run(pin,status.id,JSON.stringify(proof));
  let reserved=null,issue=!!old?.issue,inputs=[];
  let finding='Receipt verified locally';
  if(role==='operator'){
   const now=Math.floor(Date.now()/1000);
   const obligation=order.destination?.operator?obligationId(order.input):null;
   const isNew=obligation&&!db.prepare('SELECT 1 FROM ix_reserved WHERE obligation=?').get(obligation);
   const commit=isNew&&cmd==='reserve'?approve(db,dir,hash(signer),proof,now):null;
   reserved=reservation(db,cmd,pin,hash(signer),proof,status,now);
   if(commit)commit(obligation);
   if(cmd==='event'||cmd==='message'){
    let rawInput=load(eventFile,32768);
    const source=db.prepare('SELECT pin FROM ix_source').get()?.pin;
    let event=rawInput;
    if(cmd==='message'){
     assert(source&&source!==pin&&!Object.values(proof.body.request.profile).some(k=>hash(k)===source));
     ({event,input:rawInput}=decode(rawInput,order,source,now));
    }else if(source&&['paysend-card','dlocal-bank'].includes(order.quote.id))assert(event.source==='statement');
    const prior=db.prepare('SELECT doc FROM ix_inputs WHERE owner=? AND id=?').all(pin,status.id);
    for(const {doc} of prior){
     const prev=JSON.parse(doc);
     if(prev.body&&rawInput.body&&prev.body.accepted!==rawInput.body.accepted)throw Error('Acceptance changed');
     if((prev.body??prev).id===event.id&&hash(prev.body??prev)!==hash(rawInput.body??rawInput))issue=true;
    }
    db.prepare('INSERT OR IGNORE INTO ix_inputs VALUES(?,?,?,?,?)').run(pin,status.id,event.id,hash(rawInput.body??rawInput),JSON.stringify(rawInput));
    providerState(order,[event],false);
    const raw=canonical(event);
    const stored=db.prepare('SELECT payload FROM events WHERE owner=? AND id=? AND eid=?').get(pin,status.id,event.id);
    if(!stored)db.prepare('INSERT INTO events VALUES(?,?,?,?)').run(pin,status.id,event.id,raw);
    else if(stored.payload!==raw){
     issue=true;
    }
   }else assert(!eventFile);
   const events=db.prepare('SELECT payload FROM events WHERE owner=? AND id=? LIMIT 257').all(pin,status.id).map(r=>JSON.parse(r.payload));
   inputs=db.prepare('SELECT digest FROM ix_inputs WHERE owner=? AND id=? ORDER BY digest').all(pin,status.id).map(r=>r.digest);
   assert(inputs.length<=512);
   const overflow=events.length>256;
   finding=overflow?'Incomplete journal':providerState(order,events,issue);
   if(['Look up original reference','Incomplete journal','On hold','Recheck after hold'].includes(finding))
    db.prepare('INSERT OR IGNORE INTO ix_wait VALUES(?,?)').run(pin,status.id);
   else db.prepare('DELETE FROM ix_wait WHERE owner=? AND id=?').run(pin,status.id);
   const latest=events.filter(e=>e.source==='statement').sort((a,b)=>b.sequence-a.sequence)[0]?.row;
   const state=proof.body.state;
   if(!overflow&&latest&&(latest.currency!==order.quote.currency||latest.credited!==order.quote.net||
     latest.returned!==state.returned||state.confirmed&&latest.credited-latest.returned!==state.retained||
     state.phase==='Rejected'))issue=true;
   if(finding==='Review'||finding==='Rejection reported'&&(state.confirmed||state.reported)||
      state.phase==='Rejected'&&events.some(e=>e.status==='PAID'))issue=true;
   if(issue){
    finding='Review';
    db.prepare('UPDATE accepted SET issue=1 WHERE owner=? AND id=?').run(pin,status.id);
   }
   inputs.push(...events.map(e=>hash(e)).sort());
   if(reserved&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='ix_grants'").get()){
    const grant=db.prepare('SELECT contractProof FROM ix_grants WHERE obligation=?').get(obligation);
    if(grant)inputs.push(grant.contractProof);
   }
  }else assert(cmd==='review'&&!eventFile);
  const body={scope:'duebyte/test-independent-review/v2',role,signer,at:Math.floor(Date.now()/1000),
    status,freshness,finding,reference:order.reference,review:issue,reservation:reserved};
  const signed=recordReport(db,pin,body,{receipt:status.digest,inputs},info=>signPQConsent(Buffer.from(canonical(info)),key));
  db.exec('COMMIT');
  return signed;
 }finally{db.close()}
}
try{console.log(JSON.stringify(main(process.argv.slice(2))))}
catch{console.error('Offline test review failed. Check the role, fingerprint, history, contract and input files.');process.exitCode=1}
