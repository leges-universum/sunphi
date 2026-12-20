import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash} from '../crypto.mjs';
import {business,destinations,recipients,methods} from '../international/routes.mjs';
import {identity,destination,scope,inspect,seal,nextActions,actions,lineFor} from '../international/evidence.mjs';

import {quotes,obligationId,reserve} from '../international/policy221.mjs';
import {journal,decision,trail,observe} from '../international/review222.mjs';
import {batch,samplePages,sampleRow} from '../international/batch223.mjs';
import {routeRecord} from '../international/eligibility224.mjs';
import {pricing} from '../international/pricing223.mjs';
import {checkCase} from '../international/case223.mjs';
import {attention,reconcile} from '../international/reconcile.mjs';

const nonce=()=>randomBytes(16).toString('hex');
const menus={destinations,recipients,methods};
export function preview(input){
 const routes=quotes(input);
 return {menus,routes,availability:Object.fromEntries(routes.map(q=>[q.id,routeRecord(input,q)]))};
}
export function international(lab,msg,pending){
 const {db,keys}=lab,pin=hash(identity(keys)),now=lab.now();
 db.exec('CREATE TABLE IF NOT EXISTS demo_international (n INTEGER PRIMARY KEY, id TEXT UNIQUE, obligation TEXT UNIQUE, proof TEXT NOT NULL)');
 journal(db);
 db.exec("CREATE INDEX IF NOT EXISTS ix_contract ON demo_international(json_extract(proof,'$.body.request.order.input.contract'))");
 const record=id=>JSON.parse(db.prepare('SELECT proof FROM demo_international WHERE id=?').get(id).proof);
 function details(proof){
  const status=inspect(proof,pin,now),{state,events,request:{order}}=proof.body;
  const flags=decision(db,order.id);
  const draft=!!order.destination?.operator&&!flags.reserved;
  const phase=flags.pause|| (flags.review?'Review':draft?'Awaiting reservation':state.phase);
  const permitted=nextActions(state).filter(k=>!flags.review||['reverse','partial','mismatch'].includes(k));
  return {status,order,state,events,...flags,draft,phase,reports:trail(db,order.id),actions:draft?[]:permitted.map(k=>[k,actions[k]]),
   sample:lineFor(order,state,'match')};
 }
 function history(before=Number.MAX_SAFE_INTEGER){
  assert(Number.isSafeInteger(before)&&before>0);
  const filter=msg.attention?`AND (json_extract(proof,'$.body.state.phase') NOT IN ('Submitted','Credited')
    OR EXISTS(SELECT 1 FROM ix_paused p WHERE p.id=demo_international.id)
    OR EXISTS(SELECT 1 FROM ix_reviews r WHERE r.id=demo_international.id AND r.role='operator'
      AND r.revision=(SELECT max(t.revision) FROM ix_reviews t WHERE t.id=r.id AND t.role=r.role AND t.who=r.who)
      AND json_extract(r.report,'$.body.finding')='Look up original reference')
    OR EXISTS(SELECT 1 FROM ix_cases c WHERE c.id=demo_international.id AND c.issue=1)
    OR (json_extract(proof,'$.body.request.order.destination.operator') IS NOT NULL AND
      NOT EXISTS(SELECT 1 FROM ix_cases c WHERE c.id=demo_international.id AND c.reserved=1)))`:'';
  const rows=db.prepare('SELECT n,proof FROM demo_international WHERE n<? '+filter+' ORDER BY n DESC LIMIT 11').all(before);
  const items=rows.slice(0,10).map(row=>{
   const {order,phase}=details(JSON.parse(row.proof));
   return {id:order.id,sent:order.sent,invoice:order.input.invoice,supplier:order.input.supplier,attempt:order.attempt,attention:['Verification pending','On hold','Recheck after hold','Incomplete journal'].includes(phase)||attention(phase)||phase==='Awaiting reservation',stage:order.input.stage,quote:order.quote,phase};
  });
  const count=db.prepare('SELECT COUNT(*) AS n FROM demo_international').get().n;
  return {items,more:rows.length>10?rows[9].n:null,statementPages:Math.max(1,Math.ceil(count/1000))};
 }
 function records(input,page=msg.page){
  const key="json_extract(proof,'$.body.request.order.input.contract')";
  const query=input?'WHERE '+key+'=? OR ('+key+" IS NULL AND json_extract(proof,'$.body.request.order.input.invoice')=?)":
   'ORDER BY n DESC LIMIT 1001';

  if(page!=null)assert(Number.isSafeInteger(page)&&page>0&&page<=1000000);
  const list=!input&&page!=null?
    db.prepare('SELECT proof FROM demo_international ORDER BY n LIMIT 1000 OFFSET ?').all((page-1)*1000):
    db.prepare('SELECT proof FROM demo_international '+query).all(...input?[input.contract,input.invoice]:[]);
  if(!input&&page>1)assert(list.length);
  assert(input||list.length<=1000,'Statement limit exceeded');
  return list.map(r=>{
   const p=JSON.parse(r.proof);
   inspect(p,pin,now);
   const {state,request:{order}}=p.body;
   const flags=decision(db,order.id);
   const review=flags.review||!!order.destination?.operator&&!flags.reserved;
   return {order,state:input&&review?{...state,phase:'Review'}:state,review};
  });
 }
 if(msg.task==='case')return checkCase(msg.doc,msg.pin);
 function* all(){
  const count=db.prepare('SELECT count(*) n FROM demo_international').get().n;
  for(let i=0;i<count;i+=1000)yield* records(null,1+i/1000);
 }
 if(msg.task==='exceptions'||msg.task==='batch'||msg.task==='sampleBatch'){
  db.exec('BEGIN IMMEDIATE');
  try{
   let result;
   if(msg.task==='exceptions'){
    assert(typeof msg.snapshot==='string');
    result=batch(db,pin,msg.file,all,1,msg.snapshot);
   }else if(msg.task==='batch')result=batch(db,pin,msg.file,all,msg.index);
   else{
    const {order}=details(record(msg.id));
    const from=order.sent-order.sent%86400,to=from+86400;
    const rows=[];
    for(const item of all())if(item.order.quote.provider===order.quote.provider&&item.order.sent>=from&&item.order.sent<to){
     assert(rows.length<20000);rows.push(sampleRow(item));
    }
    const parts=samplePages(pin,order.quote.provider,from,to,rows.reverse(),msg.revision);
    assert(Number.isInteger(msg.index)&&parts[msg.index-1]);
    result=parts[msg.index-1];
   }
   db.exec('COMMIT');return result;
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 if(msg.task==='statement'){
  const multi=db.prepare('SELECT count(*) n FROM demo_international').get().n>1000;
  if(multi){
   const refs=new Set(msg.rows.map(r=>r.reference));
   const selected=[];
   for(const item of all())if(refs.has(item.order.reference))selected.push(item);
   return {...reconcile(selected,msg.rows),partial:true,page:msg.page??1};
  }
  return {...reconcile(records(),msg.rows),page:msg.page??1};
 }
 if(msg.task==='template')return records().map(({order,state})=>lineFor(order,state,'match'));
 if(msg.task==='trail')return trail(db,msg.id,msg.before);
 if(msg.task==='list')return {pin,...history(msg.before)};
 if(msg.task==='compare'){
  const report=preview(msg.input);
  for(const [id,offer] of pending)if(now>=offer.quoted+120)pending.delete(id);
  if(pending.size>=32)pending.delete(pending.keys().next().value);
  const token=nonce();
  pending.set(token,{input:msg.input,routes:report.routes,quoted:now});
  return {...report,token,expires:now+120,terms:Object.fromEntries(report.routes.map(q=>[q.id,pricing(token,now,q)]))};
 }
 if(msg.task==='open')return details(record(msg.id));
 if(msg.task==='export'){
  const proof=record(msg.id);
  inspect(proof,pin,now);
  return {proof};
 }
 if(msg.task==='check'){
  const proof=record(msg.id);
  const status=inspect(proof,pin,now);
  if(msg.report?.body){
   assert.equal(msg.report.body.reference,proof.body.request.order.reference);
   return observe(db,msg.report,status,msg.reviewer,now,proof);
  }
  assert.deepEqual(status,msg.report);
  return {matched:true};
 }
 db.exec('BEGIN IMMEDIATE');
 try{
  let proof;
  if(msg.task==='submit'){
   const saved=db.prepare('SELECT proof FROM demo_international WHERE id=?').get(msg.token);
   const target=q=>{
    if(msg.schema!==undefined)assert.equal(msg.schema,q.method);
    return destination(q,msg.slot,msg.operator??null);
   };
   if(saved){
    proof=JSON.parse(saved.proof);
    const {order}=proof.body.request;
    assert.equal(order.quote.id,msg.route);
    if(order.destination)assert.deepEqual(order.destination,target(order.quote));
   }else{
    const offer=pending.get(msg.token);
    const {input,routes,quoted}=offer??{};
    assert(input&&now>=quoted&&now<quoted+120,'Refresh quotes');
    const quote=routes.find(r=>r.id===msg.route);
    assert(quote&&now<quoted+quote.ttl);
    assert.deepEqual(quote,quotes(input).find(q=>q.id===msg.route));
    const price=pricing(msg.token,quoted,quote);
    if(msg.quoteId!==undefined)assert.equal(msg.quoteId,price.quoteId);
    const dest=target(quote);
    assert(!dest.operator||business(input.kind));
    assert(!business(input.kind)||input.accepted);
    const consent=offer.retry?.route===msg.route&&offer.retry.id===msg.retry&&offer.retry.destination===hash(dest)?msg.retry:null;
    const plan=reserve(input,business(input.kind)?records(input):[],consent);
    if(plan.blocked||plan.existing){
     const existing=plan.existing?details(record(plan.existing)):null;
     db.exec('COMMIT');
     if(plan.blocked==='retry')offer.retry={id:plan.previous,route:msg.route,destination:hash(dest)};
     else pending.delete(msg.token);
     if(existing&&hash(existing.order.destination??destination(existing.order.quote))!==hash(dest))return {blocked:'changed'};
     return existing?{...existing,duplicate:true}:plan;
    }
    const {attempt,previous}=plan;
    const obligation=business(input.kind)?obligationId(input)+':'+attempt:null;
    const order={scope,pricing:price,destination:dest,input,quote,attempt,previous,id:msg.token,quoted,sent:now,reference:quote.id.toUpperCase()+'-'+msg.token};
    proof=seal(keys,order,[]);
    db.prepare('INSERT INTO demo_international(id,obligation,proof) VALUES(?,?,?)').run(order.id,obligation,JSON.stringify(proof));
   }
  }else{
   assert(msg.task==='event');
   proof=record(msg.id);
   const {order,state,events,draft}=details(proof);
   assert(!draft,'Awaiting reservation');
   assert(!decision(db,order.id).review||['reverse','partial','mismatch'].includes(msg.kind),'Review required');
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
