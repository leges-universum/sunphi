import assert from 'node:assert/strict';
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
 const server=pilot({db,op,accounts,reviews:s.reviews,directory:s.directory,eligibility:{Recipient:{card:true,cash:true}},connector:op.publicKey});
 if(!session)return server.tick();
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
 if(action==='simulate'){
   // The harness can only generate preset scenarios for an existing synthetic request.
   assert(role==='Recipient');
   const current=send(c,c.prepare()).cases.find(d=>d.ref===ref);
   const attempt=current.attempts.find(a=>a.id===input.id);
   const mock=client(db,op,'Connector',op.publicKey);
   send(mock,mock.prepare('event',ref,simulateNotice(attempt,input.kind)));
   action='sync';ref='';input={};invite=null;
 }
 const data=send(c,c.prepare(action,ref,input,invite));
 return {...data,reviewers,pin:op.publicKey};
}
