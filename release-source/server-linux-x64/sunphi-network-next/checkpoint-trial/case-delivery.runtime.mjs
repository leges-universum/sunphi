// Signed private availability. No operator can choose an award or move funds.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {hash,verify,integer,hex,exact} from './crypto.mjs';
import {seal,open,check,wrap,decode,exchange} from './request-wire.mjs';
import {directory} from './escrow-terms.mjs';
import {settlementPlan} from './standard.mjs';
import {bindingType} from './standard.mjs';
import {keccak256,AbiCoder} from './ethers-v6.mjs';
import {testProfiles,verifyTestDeployment} from './profiles.runtime.mjs';
import {deliveryCopies,delivered} from './execution.runtime.mjs';
import {issue} from './statement-recovery.mjs';
import {retain} from './monitor.runtime.mjs';
const digest=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n;
const qualified=new WeakMap();
export function requireService(plan,policy,now){
 const record=qualified.get(policy);
 assert(record&&record.id===plan.id&&record.hash===policy.configHash&&now>=record.at&&now<record.expires,'Refresh validator, appeal and delivery approvals');
 retain(record.folder,record.catalogScope,record.catalogRevision,record.catalogDigest);
 retain(record.folder,record.scope,record.revision,record.hash);
}
const day=86400;
export function serviceDates(t){
 // Latest appointment, review, objection and independent ruling. Includes
 // a second withdrawal. File retention is separate from authority to act.
 const review=integer(t.reviewBy)+28*day+30*day;
 const through=review+integer(t.window)+28*day;
 return {review,through,retainUntil:(through+90*day)*1000};
}
function authentic(x,key){
 assert(x&&key&&verify(x.body,x.signature,key),'Invalid case authorization');
 return x.body;
}
export function qualify(packet,ctx,roles,catalog,approval,consents,now=Date.now()){
 const plan=settlementPlan(packet,ctx,roles,now);
 return qualifyPlan(plan,packet,ctx,catalog,approval,consents,now);
}
// The first qualification permits zero additional service charges only.
// All five participants sign the same disclosure as part of the service grant.
export function serviceCosts(t){
 const amount=v=>{assert(/^(0|[1-9][0-9]*)$/.test(String(v)));return BigInt(v)};
 const fee=amount(t.fee),principal=amount(t.principal),award=amount(t.exitAward);
 assert(principal>0n&&award<=principal);
 return Object.freeze({scope:'DueByte/qualification-costs/1',asset:'USDC',decimals:6,
  service:String(fee),bond:String(fee/2n),appeal:'0',delivery:'0',other:'0',gas:'Transaction submitter',
  recipientFallback:String(award),payerFallback:String(principal-award)});
}
// A test deployment changes the schedule ID. Never carry over old appointment approvals.
export async function testSchedule(packet,ctx,roles,host,now=Date.now()){
 assert(host.isolated===true&&host.paymentsEnabled===false);
 const record=structuredClone(host.deployment);
 const p=testProfiles.find(x=>x.chainId===11155111);
 const verified=await verifyTestDeployment(p,record,host.issuer,host.peers,now);
 const lab=settlementPlan(packet,ctx,roles,now);
 assert(lab.summary.asset==='USDC'&&lab.summary.chainId===1&&lab.domain.version==='7');
 const domain={...lab.domain,chainId:p.chainId,verifyingContract:verified.contract};
 const t=lab.schedule.terms;
 for(const a of [t.payer,t.recipient,t.reviewer,t.appeal,t.delivery])assert(a!==verified.contract&&a!==p.token);
 const id=keccak256(AbiCoder.defaultAbiCoder().encode(['uint256','address','address',bindingType],[p.chainId,verified.contract,p.token,t]));
 return {id,domain,token:p.token,schedule:{terms:t},costs:serviceCosts(t),deployment:hash(record),paymentsEnabled:false};
}
export async function qualifyTest(packet,ctx,roles,catalog,approval,consents,host,now=Date.now()){
 const plan=await testSchedule(packet,ctx,roles,host,now);
 assert(approval.body.deployment===plan.deployment);
 assert.deepEqual(approval.body.costs,plan.costs,'Unapproved service charges');
 return qualifyPlan(plan,packet,ctx,catalog,approval,consents,now);
}
function qualifyPlan(plan,packet,ctx,catalog,approval,consents,now){
 const t=plan.schedule.terms,p=packet.proposal,d=p.draft;
 assert(plan.domain.version==='7'&&plan.paymentsEnabled===false);
 // For a private appointment all five parties attest the same case terms.
 // The management company does not approve individual private appointments.
 const grant=authentic(approval,d.registration===null?d.agent:ctx.issuer);
 let expires=Math.min(now+120000,t.fundBy*1000);
 assert(grant.scope==='DueByte/escrow/service/7'&&grant.schedule===plan.id&&grant.network===ctx.network);
 assert(grant.jurisdiction===d.jurisdiction&&grant.service===d.service&&grant.agent===d.agent&&grant.noConflict===true);
 assert(integer(grant.from)<=now&&integer(grant.until)>now&&grant.until>=serviceDates(t).through*1000);
 assert(grant.appeal===t.appeal&&grant.delivery===t.delivery&&grant.reviewer===t.reviewer);
 const doc=directory(catalog,ctx,now);
 expires=Math.min(expires,doc.expires);
 assert(now<doc.expires&&doc.revision===grant.directoryRevision);
 const a=doc.entries.find(a=>a.agent===d.agent);
 if(d.registration!==null){
  assert(a&&a.registration===d.registration&&a.country===d.jurisdiction&&a.services.includes(d.service));
  assert(a.status==='Active'&&a.counselApproved&&a.accessPaid&&a.until>=grant.until);
 }else assert(!a&&grant.privateCase===p.id,'An existing listing requires directory review');
 retain(ctx.folder,['legal-directory',ctx.network,ctx.issuer],doc.revision,hash(doc));
 const actors=[p.payer,d.recipient,d.agent,grant.appealKey,grant.relay];
 assert(new Set(actors).size===5&&consents.length===5);
 actors.forEach((key,i)=>{
  const a=authentic(consents[i],key);
  assert(a.scope==='DueByte/escrow/accept-service/7'&&a.grant===hash(grant)&&a.role===i&&a.accepted===true);
 });
 assert(grant.boxes.length===3&&new Set(grant.boxes).size===3);
 for(const box of grant.boxes)seal(box,[plan.id,'key-check'],{});
 const policy={...(plan.deployment?{deployment:plan.deployment}:{}),configHash:hash(grant),relay:grant.relay,actors,boxes:grant.boxes,schedule:plan.id,round:1,revision:grant.revision,network:ctx.network,country:d.jurisdiction,service:d.service,until:serviceDates(t).through*1000,retainUntil:serviceDates(t).retainUntil,review:t.reviewBy*1000,window:t.window*1000,contract:plan.domain.verifyingContract,chain:plan.domain.chainId,terms:Object.freeze({...t}),asset:d.asset,decimals:d.route.decimals,reviewer:t.reviewer,issuer:ctx.issuer,appeal:t.appeal};
 const scope=['case-access',plan.id];
 retain(ctx.folder,scope,integer(grant.revision,1),policy.configHash);
 qualified.set(policy,{id:plan.id,at:now,expires,folder:ctx.folder,scope,revision:grant.revision,hash:policy.configHash,
  catalogScope:['legal-directory',ctx.network,ctx.issuer],catalogRevision:doc.revision,catalogDigest:hash(doc)});
 policy.boxes=Object.freeze([...policy.boxes]);
 Object.freeze(actors);
 return Object.freeze(policy);
}
const custodians=p=>[p.actors[0],p.actors[1],p.actors[3]];
function stateDb(folder){
 const db=new DatabaseSync(join(folder,'private-case-mail.sqlite'));
 db.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY, fingerprint TEXT); CREATE TABLE IF NOT EXISTS authority(schedule TEXT PRIMARY KEY,config TEXT,revision INTEGER,round INTEGER,phase TEXT,deadline INTEGER,report TEXT,challenge TEXT,height TEXT,event TEXT,retainUntil INTEGER); CREATE TABLE IF NOT EXISTS mail(id TEXT PRIMARY KEY,box TEXT,owner TEXT)');
 return db;
}
function stored(db,p){
 return db.prepare('SELECT * FROM authority WHERE schedule=?').get(p.schedule);
}
function pinGrant(db,p,add=false){
 const fingerprint=hash(p);
 if(add)db.prepare('INSERT OR IGNORE INTO grants VALUES(?,?)').run(p.configHash,fingerprint);
 assert(db.prepare('SELECT fingerprint FROM grants WHERE id=?').get(p.configHash)?.fingerprint===fingerprint,'Unknown or altered case mandate');
}
function configure(db,p){
 pinGrant(db,p,true);
 assert(qualified.has(p),'Unverified case grant');
 const row=stored(db,p);
 if(!row){
  assert(p.round===1);
  db.prepare("INSERT INTO authority VALUES(?,?,?,1,'Held',?,NULL,NULL,'0',NULL,?)").run(p.schedule,p.configHash,p.revision,p.review,p.retainUntil);
 }else if(row.config!==p.configHash){
  assert(row.phase==='Held'&&row.round===1&&p.round===1&&row.revision<p.revision&&row.height==='0','Superseded appointment');
  db.prepare('UPDATE authority SET config=?,revision=? WHERE schedule=?').run(p.configHash,p.revision,p.schedule);
 }else assert(row.round===p.round);
}
export function activate(folder,p,now=Date.now()){
 const entry=qualified.get(p);
 assert(entry&&now>=entry.at&&now<entry.expires);
 requireService({id:p.schedule},p,now);
 const db=stateDb(folder);
 try{db.exec('BEGIN IMMEDIATE');configure(db,p);db.exec('COMMIT')}finally{db.close()}
}
// Reader trust is supplied by Server configuration, never by the case file.
// Restoring the applied mandate cannot authorize a new appointment.
export function resumeCase(folder,p){
 const db=stateDb(folder);
 try{
  db.exec('BEGIN');
  pinGrant(db,p);
  const row=stored(db,p);
  assert(row,'Case not activated');
  if(row.config===p.configHash)return p;
  assert(row.round===2&&p.round===1&&row.revision>p.revision);
  const saved=JSON.parse(db.prepare('SELECT result FROM applied WHERE schedule=?').get(p.schedule).result);
  pinGrant(db,saved);
  assert(saved.schedule===p.schedule&&saved.network===p.network&&saved.chain===p.chain&&saved.contract===p.contract&&
   saved.deployment===p.deployment&&row.config===saved.configHash&&row.revision===saved.revision&&row.round===saved.round);
  for(const name of ['actors','boxes','terms'])Object.freeze(saved[name]);
  return Object.freeze(saved);
 }finally{db.close()}
}
function identity({at,firstAt,...body}){return hash(body)}
// Reconcile a lost queue acknowledgement against the committed event only.
// This path grants no authority and never updates the observation timestamp.
export function wasApplied(folder,p,e){
 if(e.schedule!==p.schedule||e.contract!==p.contract||e.chain!==p.chain||e.network!==p.network)return false;
 const db=stateDb(folder);
 try{
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='applied'").get())return false;
  const row=db.prepare('SELECT * FROM applied WHERE schedule=?').get(p.schedule);
  if(row?.identity!==identity(e))return false;
  pinGrant(db,p);
  const saved=JSON.parse(row.result);
  pinGrant(db,saved);
  return saved.configHash===stored(db,p)?.config&&saved.schedule===p.schedule;
 }finally{db.close()}
}
function matchesObservation(event,{firstAt,...e}){
 return event===hash(e)||firstAt!==undefined&&integer(firstAt)<=e.at&&event===hash({...e,at:firstAt});
}
export function advanceCase(folder,p,statement,reader,now=Date.now(),change){
 const e=authentic(statement,reader);
 assert(e.scope==='DueByte/observed-case/1'&&e.network===p.network&&e.schedule===p.schedule&&e.chain===p.chain&&e.contract===p.contract);
 assert(e.final===true&&digest(e.block)&&digest(e.tx)&&integer(e.log)>=0&&integer(e.at)<=now&&now-e.at<120000);
 const db=stateDb(folder);
 try{
  db.exec('BEGIN IMMEDIATE');
  pinGrant(db,p);
  const prev=stored(db,p);
  db.exec('CREATE TABLE IF NOT EXISTS applied(schedule TEXT PRIMARY KEY,identity TEXT,block TEXT,idx INTEGER,log INTEGER,result TEXT)');
  const cursor=db.prepare('SELECT * FROM applied WHERE schedule=?').get(p.schedule);
  assert(prev&&integer(e.height,1));
  if(cursor?.identity===identity(e)){
   const saved=JSON.parse(cursor.result);
   assert(prev.config===saved.configHash);
   pinGrant(db,saved);
   db.prepare('UPDATE authority SET event=? WHERE schedule=?').run(hash(e),p.schedule);
   db.exec('COMMIT');
   return Object.freeze({...saved,actors:Object.freeze(saved.actors)});
  }
  assert(prev.config===p.configHash&&prev.phase!=='Closed');
  assert(e.height>Number(prev.height)||(cursor&&e.height===Number(prev.height)&&cursor.block===e.block&&
   integer(e.index??0)>=cursor.idx&&e.log>cursor.log),'Out-of-order case observation');
  let next=p;
  if(e.phase==='Replaced'){
   assert(p.round===1&&e.round===2&&e.previous===p.reviewer&&['Held','Missed'].includes(prev.phase));
   const {grant,signatures,catalog}=change;
   const g=grant.body;
   assert(g.scope==='DueByte/successor/1'&&g.previous===p.configHash&&matchesObservation(g.event,e)&&integer(g.revision)>p.revision&&g.noConflict===true);
   assert(g.mandate===e.mandate&&g.reviewer===e.reviewer&&e.reviewer!==p.reviewer&&/^0x[a-f0-9]{40}$/.test(e.reviewer)&&digest(e.mandate));
   assert(integer(e.deadline)>now&&e.deadline>=p.review&&e.deadline<=p.review+58*day*1000);
   assert(integer(g.until)>=p.until&&integer(g.from)<=now&&g.network===p.network);
   const actors=[...p.actors];actors[2]=g.agent;
   assert(g.agent!==p.actors[2]&&new Set(actors).size===5&&signatures.length===5);
   const doc=directory(catalog,{network:p.network,issuer:p.issuer},now);
   assert(doc.expires>now&&doc.revision===g.directoryRevision);
   retain(folder,['legal-directory',p.network,p.issuer],doc.revision,hash(doc));
   const listed=doc.entries.find(a=>a.agent===g.agent);
   if(g.registration===null)assert(!listed);
   else assert(listed&&listed.status==='Active'&&listed.registration===g.registration&&listed.country===p.country&&listed.services.includes(p.service)&&listed.counselApproved&&listed.accessPaid&&listed.until>=p.until);
   authentic(grant,g.registration===null?g.agent:p.issuer);
   for(const [i,key] of actors.entries()){
    const c=authentic(signatures[i],key);
    assert(c.scope==='DueByte/escrow/accept-service/7'&&c.grant===hash(g)&&c.accepted===true&&c.role===i);
   }
   next=Object.freeze({...p,round:2,review:e.deadline,configHash:hash(g),reviewer:e.reviewer,actors:Object.freeze(actors),revision:g.revision});
  }else{
   assert(e.round===p.round||e.phase==='Closed'&&p.round===1&&e.round===2&&e.index!=null);
   if(e.phase==='Missed'){
    assert(prev.phase==='Held'&&!e.report&&!e.challenge&&integer(e.deadline)>0&&e.deadline<=p.review+28*day*1000);
   }else if(e.phase==='Disputed'){
    assert(prev.phase==='Held'&&digest(e.report)&&digest(e.challenge));
    assert(integer(e.deadline)>0&&e.deadline<=Math.min(p.until,p.review+p.window+28*day*1000));
   }else assert(e.phase==='Closed');
  }
  pinGrant(db,next,true);
  db.prepare('INSERT OR REPLACE INTO applied VALUES(?,?,?,?,?,?)').run(p.schedule,identity(e),e.block,integer(e.index??0),e.log,JSON.stringify(next));
  db.prepare('UPDATE authority SET config=?,revision=?,round=?,phase=?,deadline=?,report=?,challenge=?,height=?,event=? WHERE schedule=?')
   .run(next.configHash,next.revision,e.phase==='Closed'?e.round:next.round,e.phase==='Replaced'?'Held':e.phase,e.deadline??now,e.report??null,e.challenge??null,String(e.height),hash(e),p.schedule);
  db.exec('COMMIT');
  return next;
 }finally{db.close()}
}
function validate(policy,b){
 exact(b,['scope','schedule','round','kind','digest','award','late']);
 assert(b.scope==='DueByte/escrow/evidence/7'&&b.schedule===policy.schedule&&[1,2].includes(b.round));
 assert(digest(b.digest)&&['Assessment','Objection','Ruling'].includes(b.kind));
 assert(typeof b.late==='boolean'&&typeof b.award==='string'&&/^(0|[1-9][0-9]{0,38})$/.test(b.award));
}
function author(policy,kind,key){
 const roles={Assessment:[2],Objection:[0,1],Ruling:[3]};
 assert(roles[kind].includes(policy.actors.indexOf(key)));
}
export function pack(policy,header,doc){
 validate(policy,header);
 assert('0x'+hash(doc)===header.digest);
 const boxes=policy.boxes.map((pub,i)=>seal(pub,[policy.configHash,header,i],doc));
 return {header,boxes};
}
function checkHold(folder,p){
 const file=join(folder,'case-scan.sqlite');
 if(!existsSync(file))return;
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const key=hash([p.network,p.chain,p.contract,p.schedule]);
  assert(!db.prepare('SELECT 1 FROM holds WHERE id=?').get(key),'Case reconciliation pending');
 }finally{db.close()}
}
export function relayCase(folder,policy,key,msg,now=Date.now()){
 assert(key.publicKey===policy.relay&&now<policy.retainUntil);
 const req=check(policy,msg),{header,boxes}=msg.data;
 validate(policy,header);
 assert(req.id===hash(header));
 const db=stateDb(folder);
 try{
  db.exec('BEGIN IMMEDIATE');
  pinGrant(db,policy);
  const active=stored(db,policy);
  assert(active&&header.round===policy.round);
  const appeal=req.key===policy.actors[3];
  if(appeal||req.op==='deposit')checkHold(folder,policy);
  if(appeal){
   assert(active.phase==='Disputed'&&now<active.deadline&&active.config===policy.configHash);
   if(header.kind==='Assessment')assert(header.digest===active.report);
   if(header.kind==='Objection')assert(header.digest===active.challenge);
  }
  const result=[];
  if(req.op==='deposit'){
   exact(msg.data,['header','boxes']);
   assert(active.config===policy.configHash&&active.round===header.round&&active.phase!=='Closed'&&now<policy.until);
   if(header.kind==='Assessment')assert(active.phase==='Held'&&now<policy.review);
   if(header.kind==='Objection')assert(active.phase==='Held'&&now<policy.review+policy.window||active.phase==='Disputed'&&active.challenge===header.digest&&now<active.deadline);
   author(policy,header.kind,req.key);
   assert(boxes.length===3&&new Set(boxes).size===3);
  }else assert(req.op==='collect'&&custodians(policy).includes(req.key));
  for(let i=0;i<3;i++){
   const owner=custodians(policy)[i],id=hash([policy.configHash,header,i]);
   if(req.op==='deposit'){
    assert(decode(boxes[i]).length>1116);
    db.prepare('INSERT OR IGNORE INTO mail VALUES(?,?,?)').run(id,boxes[i],hash(owner));
   }else if(owner!==req.key)continue;
   const row=db.prepare('SELECT * FROM mail WHERE id=?').get(id);
   assert(row&&row.owner===hash(owner));
   if(req.op==='deposit')assert(row.box===boxes[i],'Conflicting encrypted copy');
   result.push(req.op==='deposit'?'0x'+hash(row.box):row.box);
  }
  db.exec('COMMIT');
  return wrap(policy,key,'receipt',req.nonce,{header,result,storedAt:now});
 }finally{db.close()}
}
export async function courier(policy,key,op,data,valid){
 // Wiring for an isolated relay. No production host enabled.
 const u=new URL(policy.endpoint);
 assert(u.hostname==='127.0.0.1'&&u.pathname==='/escrow/v7');
 assert(Date.now()<(op==='collect'?policy.retainUntil:policy.until)&&['collect','deposit'].includes(op));
 return exchange(policy,key,op,hash(data.header),data,valid,true);
}
export function receive(policy,reply,owner,boxKey){
 const b=check(policy,reply),{header,result}=reply.data;
 validate(policy,header);
 const i=custodians(policy).indexOf(owner);
 assert(b.key===policy.relay&&b.op==='receipt'&&result.length===1&&i>=0&&boxKey.publicKey===policy.boxes[i]);
 const doc=open(boxKey,[policy.configHash,header,i],result[0]);
 assert('0x'+hash(doc)===header.digest);
 return doc;
}
export function availability(plan,policy,reply,deadline){
 const b=check(policy,reply),{header,result,storedAt}=reply.data;
 validate(policy,header);
 assert(b.key===policy.relay&&b.op==='receipt'&&header.kind==='Assessment'&&plan.id===policy.schedule);
 assert(result.length===3&&integer(storedAt)<deadline*1000&&storedAt<policy.until);
 const t=plan.schedule.terms;
 const copies=deliveryCopies(plan,header.round,header.digest,result.slice(0,2).map((envelope,i)=>({
  envelope,report:header.digest,accepted:true,account:[t.payer,t.recipient][i]
 })));
 const values={report:header.digest,award:header.award,late:header.late,copies};
 return {values,challenge:delivered(plan,header.round,deadline,values)};
}
// Operator-only export, using a previously accepted final chain event. Never export a plaintext document.
export function invite(folder,p,statement,headers,signer,now=Date.now()){
 const e=authentic(statement,signer.publicKey),db=stateDb(folder);
 try{
  db.exec('BEGIN IMMEDIATE');
  pinGrant(db,p);
  const row=stored(db,p);
  checkHold(folder,p);
  assert(row?.phase==='Disputed'&&row.event===hash(e)&&row.config===p.configHash&&now<row.deadline);
  assert(headers.length===2&&e.at<=now&&now-e.at<120000);
  const copies=headers.map((header,i)=>{
   validate(p,header);
   assert(header.kind===['Assessment','Objection'][i]&&header.round===row.round&&header.digest===[row.report,row.challenge][i]);
   const box=db.prepare('SELECT * FROM mail WHERE id=?').get(hash([row.config,header,2]));
   assert(box.owner===hash(p.actors[3]));
   return {header,box:box.box};
  });
  const result=issue({scope:'DueByte/private-appeal/1',event:e,config:p.configHash,owner:p.actors[3],boxes:p.boxes,copies,
   terms:{...p.terms,reviewer:p.reviewer,reviewBy:p.review/1000},asset:p.asset,decimals:p.decimals},signer);
  db.exec('COMMIT');
  return result;
 }finally{db.close()}
}

export function projection(folder,p){
 const db=stateDb(folder);
 try{
  pinGrant(db,p);
  const r=stored(db,p);
  assert(r&&r.config===p.configHash);
  return {height:Number(r.height),phase:r.phase,round:r.round,deadline:r.deadline,report:r.report};
 }finally{db.close()}
}
