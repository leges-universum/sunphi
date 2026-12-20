// Local registry rehearsal. No consensus writes, identities or professional credentials.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {exact,hash,verify} from '../crypto.mjs';
const scope='duebyte/test-agent-application/v1';
const kinds=['Notary','Financial institution','Independent reviewer'];
const address=key=>'TEST-REG-'+hash({scope,key}).slice(0,16).toUpperCase();
export function application(keys,kind){
 assert(kinds.includes(kind));
 const signer=keys.customer.publicKey;
 const body={scope,signer,agent:address(signer),kind,simulation:true};
 return {body,signature:keys.customer.sign(body)};
}
export function inspect(doc){
 exact(doc,['body','signature']);const {body,signature}=doc;
 exact(body,['scope','signer','agent','kind','simulation']);
 assert(body.simulation===true&&body.scope===scope&&kinds.includes(body.kind));
 assert(body.agent===address(body.signer)&&verify(body,signature,body.signer));
 return {agent:body.agent,kind:body.kind,applicationId:hash(body)};
}
const path=home=>join(home,'test-escrow-directory-225.sqlite');
const time=()=>Math.floor(Date.now()/1000);
function rows(db,now){
 return db.prepare('SELECT agent,kind,status,revision,until,decision FROM candidates ORDER BY rowid DESC').all()
   .map(row=>({...row,status:row.status==='Active'&&now>=row.until?'Expired':row.status}));
}
export function directory(home,now=time()){
 if(!existsSync(path(home)))return [];
 const db=new DatabaseSync(path(home),{readOnly:true});
 try{return rows(db,now).filter(i=>['Active','Suspended','Revoked','Expired'].includes(i.status))}
 finally{db.close()}
}
export function manage(home,authorized,request,now=time()){
 assert(authorized===true,'Management wallet required');
 const db=new DatabaseSync(path(home));
 try{
   db.exec('CREATE TABLE IF NOT EXISTS candidates(agent TEXT PRIMARY KEY,kind TEXT,applicationId TEXT UNIQUE,status TEXT,revision INTEGER,until INTEGER,decision TEXT); CREATE TABLE IF NOT EXISTS changes(agent TEXT,revision INTEGER,at INTEGER,action TEXT,review TEXT,nonce TEXT,PRIMARY KEY(agent,revision))');
   db.exec('BEGIN IMMEDIATE');
   const {action}=request;
   if(action==='list')exact(request,['action']);
   else if(action==='submit'){
     exact(request,['action','file']);
     const {agent,kind,applicationId}=inspect(request.file);
     assert(db.prepare('SELECT count(*) AS n FROM candidates').get().n<100);
     db.prepare("INSERT INTO candidates VALUES(?,?,?,'Pending',1,0,NULL)").run(agent,kind,applicationId);
     db.prepare("INSERT INTO changes VALUES(?,1,?,'submit',NULL,NULL)").run(agent,now);
   }else{
     const {agent,revision,review,confirmed}=request;
     const assessment=['clear','reject'].includes(action);
     exact(request,['action','agent','revision',...(assessment?['review','confirmed']:[])]);
     const old=rows(db,now).find(i=>i.agent===agent);
     assert(old&&old.revision===revision);
     const next={clear:'Cleared',reject:'Rejected',admit:'Active',suspend:'Suspended',revoke:'Revoked'};
     assert(Object.hasOwn(next,action));
     if(assessment){
       assert(confirmed===true&&typeof review==='string'&&/^TEST-LAW-[A-Z0-9]{8,24}$/.test(review));
       assert(!db.prepare('SELECT 1 FROM changes WHERE review=?').get(review));
       assert(['Pending','Suspended','Expired','Cleared'].includes(old.status));
     }else if(action==='admit'){
       assert(old.status==='Cleared');
       const prior=db.prepare('SELECT at,action FROM changes WHERE agent=? AND revision=?').get(agent,revision);
       assert(prior.action==='clear'&&prior.at<=now&&now-prior.at<7*86400);
     }else if(action==='suspend')assert(old.status==='Active');
     else assert(['Active','Suspended','Expired','Cleared'].includes(old.status));
     const nonce=assessment?randomBytes(32).toString('hex'):null;
     const decision=assessment?hash({scope:'duebyte/test-review/v1',agent,revision,action,review,nonce,at:now}):old.decision;
     db.prepare('UPDATE candidates SET status=?,revision=?,until=?,decision=? WHERE agent=?').run(next[action],revision+1,action==='admit'?now+90*86400:0,decision,agent);
     db.prepare('INSERT INTO changes VALUES(?,?,?,?,?,?)').run(agent,revision+1,now,action,review??null,nonce);
   }
   const results=rows(db,now);db.exec('COMMIT');return results;
 }finally{db.close()}
}
