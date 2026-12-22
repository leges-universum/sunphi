// Signed private availability. No operator can choose an award or move funds.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hash,verify,integer,hex,exact} from './crypto.mjs';
import {seal,open,check,wrap,decode,exchange} from './request-wire.mjs';
import {directory} from './escrow-terms.mjs';
import {settlementPlan} from './standard.mjs';
import {deliveryCopies,delivered} from './execution.runtime.mjs';
import {retain} from './monitor.runtime.mjs';
const digest=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n;
const qualified=new WeakMap();
export function requireService(plan,policy,now){
 const record=qualified.get(policy);
 assert(record&&record.id===plan.id&&record.hash===policy.configHash&&now>=record.at&&now<record.expires,'Refresh validator, appeal and delivery approvals');
 retain(record.folder,record.catalogScope,record.catalogRevision,record.catalogDigest);
 retain(record.folder,record.scope,record.revision,record.hash);
}
function authentic(x,key){
 assert(x&&key&&verify(x.body,x.signature,key),'Invalid case authorization');
 return x.body;
}
export function qualify(packet,ctx,roles,catalog,approval,consents,now=Date.now()){
 const plan=settlementPlan(packet,ctx,roles,now);
 const t=plan.schedule.terms,p=packet.proposal,d=p.draft;
 assert(plan.domain.version==='7'&&plan.paymentsEnabled===false);
 // For a private appointment all five parties attest the same case terms.
 // The management company does not approve individual private appointments.
 const grant=authentic(approval,d.registration===null?d.agent:ctx.issuer);
 let expires=Math.min(now+120000,t.fundBy*1000);
 assert(grant.scope==='DueByte/escrow/service/7'&&grant.schedule===plan.id&&grant.network===ctx.network);
 assert(grant.jurisdiction===d.jurisdiction&&grant.service===d.service&&grant.agent===d.agent&&grant.noConflict===true);
 assert(integer(grant.from)<=now&&integer(grant.until)>now&&grant.until>=t.reviewBy*1000);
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
 assert(grant.boxes.length===2&&grant.boxes[0]!==grant.boxes[1]);
 for(const box of grant.boxes)seal(box,[plan.id,'key-check'],{});
 const policy={configHash:hash(grant),relay:grant.relay,actors,boxes:grant.boxes,schedule:plan.id,until:grant.until};
 const scope=['case-access',plan.id];
 retain(ctx.folder,scope,integer(grant.revision,1),policy.configHash);
 qualified.set(policy,{id:plan.id,at:now,expires,folder:ctx.folder,scope,revision:grant.revision,hash:policy.configHash,
  catalogScope:['legal-directory',ctx.network,ctx.issuer],catalogRevision:doc.revision,catalogDigest:hash(doc)});
 policy.boxes=Object.freeze([...policy.boxes]);
 Object.freeze(actors);
 return Object.freeze(policy);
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
export function relayCase(folder,policy,key,msg,now=Date.now()){
 assert(key.publicKey===policy.relay&&now<policy.until);
 const req=check(policy,msg),{header,boxes}=msg.data;
 validate(policy,header);
 assert(req.id===hash(header));
 const db=new DatabaseSync(join(folder,'private-case-mail.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000;BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS mail(id TEXT PRIMARY KEY,box TEXT,owner TEXT)');
  const result=[];
  if(req.op==='deposit'){
   exact(msg.data,['header','boxes']);
   author(policy,header.kind,req.key);
   assert(boxes.length===2&&boxes[0]!==boxes[1]);
  }else assert(req.op==='collect'&&policy.actors.slice(0,2).includes(req.key));
  for(let i=0;i<2;i++){
   const owner=policy.actors[i],id=hash([policy.configHash,header,i]);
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
 assert(Date.now()<policy.until&&['collect','deposit'].includes(op));
 return exchange(policy,key,op,hash(data.header),data,valid,true);
}
export function receive(policy,reply,owner,boxKey){
 const b=check(policy,reply),{header,result}=reply.data;
 validate(policy,header);
 const i=policy.actors.slice(0,2).indexOf(owner);
 assert(b.key===policy.relay&&b.op==='receipt'&&result.length===1&&i>=0&&boxKey.publicKey===policy.boxes[i]);
 const doc=open(boxKey,[policy.configHash,header,i],result[0]);
 assert('0x'+hash(doc)===header.digest);
 return doc;
}
export function availability(plan,policy,reply,deadline){
 const b=check(policy,reply),{header,result,storedAt}=reply.data;
 validate(policy,header);
 assert(b.key===policy.relay&&b.op==='receipt'&&header.kind==='Assessment'&&plan.id===policy.schedule);
 assert(result.length===2&&integer(storedAt)<deadline*1000&&storedAt<policy.until);
 const t=plan.schedule.terms;
 const copies=deliveryCopies(plan,header.round,header.digest,result.map((envelope,i)=>({
  envelope,report:header.digest,accepted:true,account:[t.payer,t.recipient][i]
 })));
 const values={report:header.digest,award:header.award,late:header.late,copies};
 return {values,challenge:delivered(plan,header.round,deadline,values)};
}
