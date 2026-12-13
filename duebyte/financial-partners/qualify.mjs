// SPDX-License-Identifier: AGPL-3.0-only
// No external credentials, network calls, production votes or financial transfers.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {resolve} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const base=pathToFileURL(resolve(process.argv[2],'checkpoint-trial')+'/');
const load=name=>import(new URL(name,base));
const {keys,hash,sign}=await load('crypto.mjs');
const {oid}=await load('payment-model.mjs');
const {createWorkerIndex}=await load('research/bounded-worker-index.mjs');
const {BoundedNetworkInterpreter}=await load('research/bounded-network-interpreter.mjs');
const {ballotHead,archiveKey}=await load('research/operator-ballots.mjs');
const {paymentEnvelope,decodeIndexedPayment,credentialRecord,trialNetwork}=await load('indexed-wallet-payment.mjs');
const {framework,roles,mandateAction,mandateTerms,partnerQuery}=await load('research/financial-partner-mandates.mjs');
const {partnerAction,financialRecord,auditFinancialBook}=await load('research/financial-partner-service.mjs');
const {createBoundedApi}=await load('research/bounded-api.mjs');
const {AuthenticatedRecordStore}=await load('research/authenticated-record-store.mjs');
const {verifyBoundedQuery}=await load('research/bounded-query.mjs');
const {BOUNDED_DOMAIN}=await load('research/bounded-schema.mjs');
const interimTest=process.argv.includes('--interim');
const config={chainId:trialNetwork,...(interimTest?{control:true}:{})},configHash=hash(config),now=1800000000,day=now-now%86400;
const node=hash('working node'),payee=keys().publicKey,treasury=keys().publicKey,inventory=keys().publicKey;
const source=hash('fund payment'),output=hash('fund output'),delivery=hash('buyer delivery');
const buyer=keys().publicKey,pq=generateKeyPairSync('ml-dsa-44');
const signingKey=pq.publicKey.export({format:'der',type:'spki'}).toString('base64');
const credential={configHash,algorithm:'ml-dsa-44',generation:0,key:signingKey};
const parties=Object.fromEntries(roles.map(role=>[role,keys()]));
const stopTest=process.argv.includes('--fund-stop');
const council=stopTest?Array.from({length:3},()=>keys()):[];
const terms={network:trialNetwork,seriesReference:'qualification only',predecessor:null,servicePredecessor:null,
  mode:'open',height:10,scope:'Synthetic test only',inventory,issueLimitCents:10000,
  parties:Object.fromEntries(roles.map(r=>[r,{entity:'Example '+r,registration:'test-'+r,key:parties[r].publicKey,mandate:hash(r)}])),
  evidence:Object.fromEntries(['terms','reserveAgreement','redemptionTerms','continuityPlan','legalOpinion','acceptanceTests','implementationDigest'].map(k=>[k,hash(k)]))};
function series(t){return hash(['DueByte financial series v1',t.network,t.parties.issuer.registration,t.seriesReference]);}
terms.series=series(terms);
if(stopTest)terms.fundControl={fund:treasury,members:council.map(k=>k.publicKey),quorum:2,trigger:'market-liquidity',from:10,until:1000};
const id=hash(terms),reference=hash('personal order'),order=hash([id,buyer,reference]);
function evidence(t,type,body,which,keyset=parties){
  return Object.fromEntries(which.map(role=>[role,sign({domain:'DueByte financial evidence v1',network:t.network,
    series:t.series,mandate:hash(t),kind:type,role,body},keyset[role].privateKey)]));
}
const rotatedKeys={...parties,usdPayout:keys()};
const replacement=structuredClone(terms);
replacement.predecessor=id;replacement.servicePredecessor=id;replacement.height=14;
replacement.parties.usdPayout.key=rotatedKeys.usdPayout.publicKey;
const successor=structuredClone(replacement);
successor.predecessor=hash(replacement);successor.servicePredecessor=null;successor.height=18;
successor.parties.issuer.registration='test-successor';successor.parties.issuer.key=keys().publicKey;
successor.series=series(successor);
async function run(asset,database){
  let rows=new Map(),state={configHash,height:7,money:{time:now,requests:{},outputs:{}}};
  const store=map=>({get:k=>map.get(k),set:(k,v)=>map.set(k,v),delete:k=>map.delete(k)});
  const read=k=>rows.get(k);
  const q=k=>financialRecord(read,k),mand=()=>partnerQuery(read,'current',state.height);
  // These archive fixtures stand in for completed ballots. The candidate leaves ballot execution in the release.
  function archive(text,height){
    const proposal={...text,implementationHash:hash([text.title,text.text])},id=hash(proposal);
    rows.set('operator-ballots/'+id,{id,status:'adopted',proposal});
    rows.set(archiveKey(0),[...(rows.get(archiveKey(0))??[]),{id,result:'adopted',height}]);return {id,page:0};
  }
  const foundation=archive(framework,2),vote=archive(mandateTerms(terms),5);
  rows.set(ballotHead,{});rows.set(credentialRecord(buyer),credential);
  rows.set('meta/anchor',{configHash,issuance:false,domain:BOUNDED_DOMAIN});
  createWorkerIndex(store(rows),{[node]:{stake:'100'}});
  rows.set('nodes/'+node,{stake:'100'});
  rows.set('rewards/accounts/'+node,{kind:'worker',payouts:[{wallet:payee,weight:1}]});
  rows.set('service-rewards/days/'+day,{payroll:{nodes:[node]}});
  rows.set('service-rewards/work/'+day+'/'+node,{units:'1'});
  rows.set('fund-period/'+day,{closed:1,destination:treasury,output});
  state.money.requests[source]={status:'SETTLED',intent:{pid:source,sender:treasury,recipient:inventory,inputs:[output],value:'100000000'}};
  state.money.requests[delivery]={status:'SETTLED',intent:{pid:delivery,sender:inventory,recipient:buyer,value:'100000000'}};
  state.money.outputs[oid(delivery,'recipient')]={owner:buyer,value:'100000000',unlock:0};
  function submit(action,tamper=false){
    rows.set('meta/blockHead',{height:state.height-1});
    const tx=paymentEnvelope(config,{...action,signingKey},{publicKey:buyer,signer:pq.privateKey},null);
    if(tamper)tx.body.action.signingKey='invalid';
    const wire=decodeIndexedPayment(Buffer.from(JSON.stringify(tx)),config,()=>assert.fail());
    const nextRows=structuredClone(rows),next=structuredClone(state);
    const parent={get:read,anchor:{root:hash('parent fixture'),height:state.height-1,at:now,configHash}};
    BoundedNetworkInterpreter.prototype._action.call({config,configHash},next,wire,{},store(nextRows),parent);
    auditFinancialBook(nextRows);rows=nextRows;state=next;
  }
  const appoint=(mandate,ref)=>submit({type:mandateAction,framework:foundation,vote:ref,mandate});
  const op=(operation,payload,mandate=id)=>submit({type:partnerAction,operation,payload,mandate});
  assert.throws(()=>appoint(terms,{...vote,id:hash('absent')}));
  assert.throws(()=>appoint({...terms,issueLimitCents:99999},vote));
  appoint(terms,vote);assert.equal(mand(),null);state.height=10;assert.equal(mand().id,id);
  const debit=asset==='USD'?'5000':'50000000';
  const purchase={reference,asset,quantityMicro:'100000000',grossCents:5000,maxDebitUnits:debit,quoteTime:now};
  assert.throws(()=>op('order',{...purchase,quoteTime:now-300}));
  assert.throws(()=>submit({type:partnerAction,operation:'order',payload:purchase,mandate:id},true));
  op('order',purchase);
  const body={order,sourceDebit:debit,fundDay:day,fundPayment:source,delivery,settlement:hash('cash posting'),
    eligibleCents:5000,cashCents:5000,reserveCents:5000,priorOutstanding:0,paidAt:now,asOf:now,evidence:hash('external reconciliation'),
    clearance:{currency:'USD',final:true,unencumbered:true,segregated:true,sourceAsset:asset,beneficiary:buyer,netNewFundsCents:5000,
      reference:hash('external final credit'),facility:terms.evidence.reserveAgreement}};
  const issue=b=>({body:b,signatures:evidence(terms,'issue',b,['issuer','safeguarding','seller','protection'])});
  assert.throws(()=>op('issue',issue({...body,reserveCents:4999})));
  assert.throws(()=>op('issue',issue({...body,clearance:{...body.clearance,final:false}})));
  const wrong=issue(body);delete wrong.signatures.safeguarding;assert.throws(()=>op('issue',wrong));
  op('issue',issue(body));assert.throws(()=>op('issue',issue(body)));
  const lot=hash(order),balance=()=>q('balance:'+terms.series+':'+buyer).availableCents;
  assert.equal(q('lot:'+id+':'+lot).locked,4750);assert.equal(q('balance:'+terms.series+':'+payee).availableCents,250);
  const exercise={lot,destination:inventory,quantity:'40000000',previousUsed:'0',minCents:1900,reference:hash('first exercise')};
  op('exercise',exercise);assert.throws(()=>op('exercise',exercise));
  assert.equal(balance(),1900);assert.deepEqual(q('lots:'+id+':'+buyer+':0').lots[0],
    {lot,remainingMicro:'60000000',availableCents:2850,rateCents:4750,perMicro:'100000000'});
  const request={reference:hash('claim ref'),cents:1900,payoutInstruction:hash('private payout details')};
  if(interimTest){
    const {testInterim}=await import('./qualify-interim.mjs');
    return testInterim({config,configHash,terms,id,rows,state,request,buyer,pq,signingKey,database,load,evidence});
  }
  if(stopTest){
    const {testFundStop}=await import('./fund-stop-qualification.mjs');
    return testFundStop({tree:process.argv[2],config,terms,id,council,rows,state,request,purchase,body,issue,
      buyer,pq,treasury,inventory,parties,evidence,signingKey,database,load});
  }
  op('claim',request);assert.equal(balance(),0);assert.throws(()=>op('claim',request));
  const claim=hash([terms.series,buyer,request.reference]),paid={claim,cents:1900,payment:hash('final bank credit'),
    payoutInstruction:request.payoutInstruction,asOf:now,reserveCents:3100,cashCents:3100,evidence:hash('dedicated bank reconciliation')};
  state.height=12;appoint(replacement,archive(mandateTerms(replacement),11));
  assert.equal(mand().id,id);state.height=14;assert.equal(mand().id,hash(replacement));
  const paidRoles=['issuer','usdPayout','safeguarding'];
  assert.throws(()=>op('paid',{body:paid,signatures:evidence(terms,'final-usd-payout',paid,paidRoles)}));
  assert.throws(()=>op('paid',{body:paid,signatures:evidence(replacement,'final-usd-payout',paid,paidRoles)},hash(replacement)));
  const ack={body:paid,signatures:evidence(replacement,'final-usd-payout',paid,paidRoles,rotatedKeys)};
  op('paid',ack,hash(replacement));assert.throws(()=>op('paid',ack,hash(replacement)));
  assert.deepEqual(q('supply:'+terms.series),{issued:5000,paid:1900});assert.equal(q('claim:'+claim).status,'paid');
  state.height=16;appoint(successor,archive(mandateTerms(successor),15));state.height=18;
  assert.equal(mand().mandate.series,successor.series);assert.equal(q('supply:'+successor.series),null);
  assert.throws(()=>op('order',{...purchase,reference:hash('closed old order')}));
  const legacy={...replacement,mode:'service',height:22,predecessor:hash(successor),servicePredecessor:hash(replacement)};
  state.height=20;appoint(legacy,archive(mandateTerms(legacy),19));state.height=22;
  assert.equal(partnerQuery(read,'service-'+terms.series,state.height).id,hash(legacy));
  assert.equal(mand().id,hash(successor));
  const paused={...successor,mode:'suspend',height:26,predecessor:hash(successor),servicePredecessor:hash(successor)};
  state.height=24;appoint(paused,archive(mandateTerms(paused),23));state.height=26;
  assert.throws(()=>op('order',{...purchase,reference:hash('suspended')},hash(paused)));
  // Explore ordinary disposal from an isolated branch of the same funded position.
  const savedRows=structuredClone(rows),savedState=structuredClone(state);
  op('dispose',{...exercise,previousUsed:'40000000',quantity:'10000000',minCents:0,destination:payee,reference:hash('sale')});
  assert.equal(q('lots:'+id+':'+buyer+':0').lots[0].availableCents,2375);
  assert.equal(balance(),0);
  rows=savedRows;state=savedState;
  op('exercise',{...exercise,quantity:'60000000',previousUsed:'40000000',minCents:2850,reference:hash('final exercise')});
  assert.equal(balance(),2850);assert.deepEqual(q('lots:'+id+':'+buyer+':0').lots,[]);
  const savedBalances=structuredClone(rows);
  const transfer={cents:100,reference:hash('transfer'),recipient:payee};
  op('transfer',transfer);assert.equal(balance(),2750);assert.throws(()=>op('transfer',transfer));
  assert.throws(()=>op('transfer',transfer,hash(successor)));rows=savedBalances;
  rows.set('meta/blockHead',{height:state.height});
  const db=AuthenticatedRecordStore.create(database,[...rows].sort(([a],[b])=>a<b?-1:1));
  const root=db.root,server=createBoundedApi({store:db,root,networkHeader:()=>({})});
  try{
    await new Promise((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
    for(const [type,key,expected] of [['financial-record','supply:'+terms.series,{issued:5000,paid:1900}],
      ['financial-record','reserve:'+terms.series,q('reserve:'+terms.series)],
      ['financial-mandate','current',mand()],['financial-record','balance:'+terms.series+':'+buyer,q('balance:'+terms.series+':'+buyer)]]){
      const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/'+type+'/'+key+'?root='+root);
      assert.equal(response.status,200);const proof=await response.json();
      assert.deepEqual(verifyBoundedQuery(proof,{type,id:key},root,configHash).data,expected);
    }
  }finally{await new Promise(done=>server.close(done));db.close();}
  return {asset,fixtureRoot:root,purchaseCents:5000,protectedCents:4750,nodeCents:250,firstExerciseCents:1900,
    remainingAfterFirstMicro:'60000000',remainingAfterFirstCents:2850,payoutCents:1900,outstandingCents:3100,
    finalExerciseAfterIssuerSuccessionCents:2850,doublePayout:'rejected'};
}
const folder=mkdtempSync(resolve(tmpdir(),'duebyte-financial-qualification-'));
try{
  if(interimTest)await run('USD',resolve(folder,'interim.sqlite'));
  else if(stopTest)await run('USD',resolve(folder,'fund-stop.sqlite'));
  else for(const asset of ['USD','USDC','USDT']){
    const first=await run(asset,resolve(folder,asset+'-a.sqlite'));
    const second=await run(asset,resolve(folder,asset+'-b.sqlite'));
    assert.deepEqual(first,second);console.log(JSON.stringify({...first,matchingReplicas:2}));
  }
}finally{rmSync(folder,{recursive:true,force:true});}
