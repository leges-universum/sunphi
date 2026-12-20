import assert from 'node:assert/strict';
import {keys,sign} from '../crypto.mjs';
import {cursor,verifyWithdrawal,recoverDue} from './settlement232.mjs';
import {pilot} from './service229.mjs';
import {client} from './client229.mjs';
import {identity} from './rules229.mjs';
import {fixture} from './routes229.mjs';
import {notification,partner} from './paysend230.mjs';
import {createHash,randomBytes} from 'node:crypto';
function simulateNotice(attempt,kind){
 const event=fixture(attempt,kind,attempt.paid);
 if(attempt.quote.route!=='card')return event;
 const secret=randomBytes(32);
 const raw=Buffer.from(JSON.stringify({scope:'TEST/notification',account:partner,event}));
 const signature=createHash('md5').update(raw).update(secret).digest('hex');
 return notification(raw,signature,secret).event;
}
export function contract(lab,s,session,q){
 const db=lab.db,op=lab.keys.operator;
 const accounts=Object.fromEntries(Object.entries(s.profiles).map(([r,key])=>[r,{role:r,key}]));
 // Dedicated, ephemeral statement authority for the offline fixture only.
 const test=keys(),authority={publicKey:test.publicKey,sign:b=>sign(b,test.privateKey)};
 const server=pilot({db,op,statementKey:authority.publicKey,accounts,reviews:s.reviews,directory:s.directory,eligibility:{Recipient:{card:true,cash:true}},connector:op.publicKey});
 db.exec('CREATE TABLE IF NOT EXISTS offline232(id TEXT PRIMARY KEY, record TEXT)');
 if(!session){
   server.tick();
   const delayed=db.prepare('SELECT id,record FROM offline232').all();
   if(!delayed.length)return;
   const mock=client(db,op,'Connector',op.publicKey);
   const sync=mock.prepare(),jobs=mock.accept(sync,server.run(sync)).requests;
   const records=new Map(delayed.map(r=>[r.id,JSON.parse(r.record)]));
   recoverDue(jobs,records,(role,action,ref,event)=>{
     assert(role==='Connector'&&action==='event');
     const p=mock.prepare(action,ref,event);mock.accept(p,server.run(p));
     db.prepare('DELETE FROM offline232 WHERE id=?').run(event.header.request.id);
   });
   return;
 }
 const {key,role}=session,c=client(db,key,role,op.publicKey);
 const send=(c,p)=>c.accept(p,server.run(p));
 const reviewers=Object.fromEntries(['Agent','Standby','Arbiter','Alternate'].map(r=>[r,identity({...s,time:Math.floor(Date.now()/1000)},r)]));
 let {action='sync',ref='',input={},invite=null}=q;
 if(action==='create'||action==='renew'){
   const panel=input.panel?['Arbiter','Alternate']:[];
   const ids=Object.fromEntries(['Payer','Recipient','Agent','Standby',...panel].map(r=>[r,r]));
   const order={...input,procedure:'Recipient controls withdrawal',panel:panel.map(r=>reviewers[r].id)};
   input=action==='create'?{order,ids}:order;
 }
 if(action==='verifyWithdrawal'){
   assert(role==='Recipient');
   const row=send(c,c.prepare()).cases.find(d=>d.ref===ref);
   const verified=verifyWithdrawal(input,op.publicKey,row.withdrawalLink);
   return {matches:row.attempts.some(a=>a.receipt.body.snapshot===verified.snapshot&&a.receipt.body.attempt===verified.attempt)};
 }
 if(action==='simulate'){
   // The harness can only generate preset scenarios for an existing synthetic request.
   assert(role==='Recipient');
   const current=send(c,c.prepare()).cases.find(d=>d.ref===ref);
   const attempt=current.attempts.find(a=>a.id===input.id);
   const mock=client(db,op,'Connector',op.publicKey);
   if(input.kind==='Gap'){
     assert(attempt.held&&attempt.quote.route==='card'&&!attempt.sequence&&!attempt.watch?.missing);
     const event=simulateNotice(attempt,'Accepted');
     const credit=simulateNotice(attempt,'Credit');credit.sequence++;
     db.prepare('INSERT INTO offline232 VALUES(?,?)').run(attempt.id,JSON.stringify({ref,type:'task.statusGet',event}));
     send(mock,mock.prepare('event',ref,credit));
   }else if(input.kind==='Statement'){
     const audit=client(db,authority,'Statement',op.publicKey);
     const outcome=attempt.status==='Checking rejection'?'Failed':'Credit';
     const latest=attempt.watch?.query;
     assert(latest&&!latest.missing);
     send(audit,audit.prepare('settle',ref,{attempt:attempt.id,cursor:cursor(attempt),outcome,statement:fixture(attempt,outcome).statement}));
   }else send(mock,mock.prepare('event',ref,simulateNotice(attempt,input.kind)));
   action='sync';ref='';input={};invite=null;
 }
 const data=send(c,c.prepare(action,ref,input,invite));
 return {...data,reviewers,pin:op.publicKey};
}
