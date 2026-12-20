// Shared verifier for local test orders. There is no connection to a payment service.
import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {rehearsal,payer,seller} from './escrow.mjs';
const schema='duebyte/escrow-simulation/v1';
const cap=1024;
export const profile=signer=>hash({schema,signer});
export function apply(lab,cmd){
 const {actor,action,input}=cmd;
 assert(typeof actor==='string'&&typeof action==='string');
 if(action==='advance'){exact(cmd,['action','actor']);assert.equal(actor,'Test clock');return lab.advance()}
 if(action==='create'){
   exact(cmd,['action','actor','input']);exact(input,['amount','ref']);
   return lab.create(actor,input.amount,input.ref);
 }
 exact(cmd,['action','actor','input','id','revision']);
 const fields=action==='choose'?['address']:action==='quote'?['mode','value']:
   ['release','refund'].includes(action)&&![payer,seller].includes(actor)?['codes','note','confirmed']:[];
 exact(input,fields);
 if(action==='quote')assert(typeof input.mode==='string'&&typeof input.value==='string');
 return lab.act(actor,cmd.id,cmd.revision,action,input);
}
export function replay(doc,pin,head){
 exact(doc,['body','signature']);
 const {body,signature}=doc;
 exact(body,['schema','signer','simulation','commands']);
 assert(body.schema===schema&&body.simulation===true&&profile(body.signer)===pin);
 assert(Array.isArray(body.commands)&&body.commands.length<=cap);
 assert(verify(body,signature,body.signer),'Invalid simulation signature');
 const digest=hash(body);
 if(head!==undefined)assert.equal(digest,head,'Different journal revision');
 const model=rehearsal();
 for(const cmd of body.commands)apply(model,cmd);
 return {model,digest};
}
export function handle({db,keys},request,directory=[]){
 const key=keys.customer,pin=profile(key.publicKey);
 db.exec('CREATE TABLE IF NOT EXISTS escrow225 (id INTEGER PRIMARY KEY CHECK(id=1), bundle TEXT NOT NULL)');
 db.exec('BEGIN IMMEDIATE');
 try{
   const row=db.prepare('SELECT bundle FROM escrow225 WHERE id=1').get();
   let doc=row?JSON.parse(row.bundle):null;
   const {model,digest}=doc?replay(doc,pin):{model:rehearsal(),digest:null};
   if(request.command){
     exact(request,['op','command','head']);
     assert(request.head===digest,'Escrow snapshot changed');
     const commands=doc?.body.commands??[];
     assert(commands.length<cap,'Test journal full');
     const c=request.command;
     if(['choose','quote','approve','fund','start','release','refund'].includes(c.action)){
       const target=c.action==='choose'?c.input.address:model.view(payer).deals.find(d=>d.id===c.id)?.agent;
       if(target?.startsWith('TEST-REG-'))assert(directory.some(r=>r.agent===target&&r.status==='Active'),'Inactive agent');
     }
     apply(model,request.command);commands.push(request.command);
     const body={schema,signer:key.publicKey,simulation:true,commands};
     doc={body,signature:key.sign(body)};
     assert(verify(body,doc.signature,body.signer));
     db.prepare('INSERT OR REPLACE INTO escrow225(id,bundle) VALUES(1,?)').run(JSON.stringify(doc));
   }else exact(request,['op']);
   db.exec('COMMIT');
   return {pin,head:doc?hash(doc.body):null,doc,directory:directory.filter(r=>r.status==='Active')};
 }catch(e){db.exec('ROLLBACK');throw e}
}
