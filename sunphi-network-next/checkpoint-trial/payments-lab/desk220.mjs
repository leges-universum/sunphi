import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash} from '../crypto.mjs';
import {business,compare,destinations,recipients,methods} from '../international/routes.mjs';
import {identity,scope,inspect,seal,nextActions,actions,lineFor} from '../international/evidence.mjs';

const nonce=()=>randomBytes(16).toString('hex');
const menus={destinations,recipients,methods};
export function preview(input){
 return {menus,routes:compare(input)};
}
export function international(lab,msg,pending){
 const {db,keys}=lab,pin=hash(identity(keys)),now=lab.now();
 db.exec('CREATE TABLE IF NOT EXISTS demo_international (n INTEGER PRIMARY KEY, id TEXT UNIQUE, obligation TEXT UNIQUE, proof TEXT NOT NULL)');
 const record=id=>JSON.parse(db.prepare('SELECT proof FROM demo_international WHERE id=?').get(id).proof);
 function details(proof){
  const status=inspect(proof,pin,now),{state,events,request:{order}}=proof.body;
  return {status,order,state,events,actions:nextActions(state).map(k=>[k,actions[k]]),
   sample:lineFor(order,state,'match')};
 }
 function history(before=Number.MAX_SAFE_INTEGER){
  assert(Number.isSafeInteger(before)&&before>0);
  const rows=db.prepare('SELECT n,proof FROM demo_international WHERE n<? ORDER BY n DESC LIMIT 11').all(before);
  const items=rows.slice(0,10).map(row=>{
   const {order,status}=details(JSON.parse(row.proof));
   return {id:order.id,sent:order.sent,invoice:order.input.invoice,stage:order.input.stage,quote:order.quote,phase:status.status};
  });
  return {items,more:rows.length>10?rows[9].n:null};
 }
 if(msg.task==='list')return {pin,...history(msg.before)};
 if(msg.task==='compare'){
  const report=preview(msg.input);
  for(const [id,offer] of pending)if(now>=offer.quoted+120)pending.delete(id);
  if(pending.size>=32)pending.delete(pending.keys().next().value);
  const token=nonce();
  pending.set(token,{input:msg.input,routes:report.routes,quoted:now});
  return {...report,token,expires:now+120};
 }
 if(msg.task==='open')return details(record(msg.id));
 if(msg.task==='export'){
  const proof=record(msg.id);
  inspect(proof,pin,now);
  return {proof};
 }
 if(msg.task==='check'){
  const proof=record(msg.id);
  assert.deepEqual(inspect(proof,pin,now),msg.report);
  return {matched:true};
 }
 db.exec('BEGIN IMMEDIATE');
 try{
  let proof;
  if(msg.task==='submit'){
   const saved=db.prepare('SELECT proof FROM demo_international WHERE id=?').get(msg.token);
   if(saved){
    proof=JSON.parse(saved.proof);
    assert.equal(proof.body.request.order.quote.id,msg.route);
   }else{
    const {input,routes,quoted}=pending.get(msg.token)??{};
    assert(input&&now>=quoted&&now<quoted+120,'Refresh quotes');
    const quote=routes.find(r=>r.id===msg.route);
    assert(quote);
    const obligation=business(input.kind)?input.invoice+':'+input.stage:null;
    if(obligation){
     const existing=db.prepare('SELECT proof FROM demo_international WHERE obligation=? OR (?=0 AND obligation LIKE ?) OR obligation=?').get(obligation,input.stage,input.invoice+':%',input.invoice+':0');
     if(existing){
      const original=JSON.parse(existing.proof);
      const view=details(original);
      db.exec('COMMIT');
      return {...view,duplicate:true};
     }
    }
    const order={scope,input,quote,id:msg.token,quoted,sent:now,reference:quote.id.toUpperCase()+'-'+msg.token};
    proof=seal(keys,order,[]);
    db.prepare('INSERT INTO demo_international(id,obligation,proof) VALUES(?,?,?)').run(order.id,obligation,JSON.stringify(proof));
   }
  }else{
   assert(msg.task==='event');
   proof=record(msg.id);
   const {order,state,events}=details(proof);
   if(msg.version!==state.seq){
    assert(Number.isInteger(msg.version)&&msg.version>=0&&msg.version<state.seq);
    db.exec('COMMIT');
    return {...details(proof),stale:true};
   }
   let kind=msg.kind,line=lineFor(order,state,kind);
   if(kind==='statement'){
    assert(['Awaiting statement','Review'].includes(state.phase));
    line=msg.line;
    const expected=lineFor(order,state,'match');
    kind=hash(line)===hash(expected)?'match':'mismatch';
   }
   const next={kind,line,seq:state.seq+1,at:now};
   proof=seal(keys,order,[...events,next],proof.body.consent);
   db.prepare('UPDATE demo_international SET proof=? WHERE id=?').run(JSON.stringify(proof),order.id);
  }
  const result=details(proof);
  db.exec('COMMIT');
  if(msg.task==='submit')pending.delete(msg.token);
  return result;
 }catch(error){db.exec('ROLLBACK');throw error}
}
