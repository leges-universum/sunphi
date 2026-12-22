import {verifyTypedData} from './ethers-v6.mjs';
import {statusView,evidenceView,appointmentPlan} from './case-status.runtime.mjs';
import {capacity,requireCapacity} from './capacity.runtime.mjs';
import {open,seal,observer} from './statement-recovery.mjs';
import {receipts,ownership,authorize} from './receipt-book.mjs';
import {offer} from './payout.mjs';
// Local external signing and authenticated read receipts. No transaction RPC.
import assert from 'node:assert/strict';
import {verify,hash,exact} from './crypto.mjs';
import {settlementPlan as schedulePlan,standardReport} from './standard.mjs';
import {verifyApproval} from './schedule-plan.mjs';
import {inspect} from './escrow-terms.mjs';
const natural=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,71})$/.test(v);
const digest=v=>typeof v==='string'&&/^0x[a-f0-9]{64}$/.test(v);
const roleNames=['Payer','Validator','Appeal','Substitute','Panel 1','Panel 2','Panel 3','Final reviewer'];
export function signRequest(plan,index){
 requireCapacity(plan);
 const q=plan.proofs[index];assert(q&&Number.isInteger(index)&&plan.paymentsEnabled===false);
 return {domain:q.domain,primaryType:'Appointment',types:{...q.types,EIP712Domain:[
  {name:'name',type:'string'},{name:'version',type:'string'},{name:'chainId',type:'uint256'},{name:'verifyingContract',type:'address'}
 ]},message:q.message};
}
export async function signExternal(plan,index,wallet,now=Date.now()){
 const request=signRequest(plan,index),who=request.message.account;
 const check=async()=>{
  const chain=BigInt(await wallet.request({method:'eth_chainId'}));
  const accounts=await wallet.request({method:'eth_accounts'});
  assert(chain===BigInt(plan.domain.chainId)&&chain>=31338n&&chain<=31344n&&accounts[0]?.toLowerCase()===who);
  assert(Math.max(now,Date.now())<request.message.expires*1000);
 };
 await check();
 const sig=await wallet.request({method:'eth_signTypedData_v4',params:[who,JSON.stringify(request)]});
 await check();
 return verifyApproval(plan.proofs[index],sig);
}
function checkProgress(body,last,plan){
 assert(digest(body.funding)&&body.rows.length===plan.stages.length);
 if(last){
  assert(body.funding===last.funding&&BigInt(body.height)>BigInt(last.height));
 }
 const seen=new Set();
 for(const [i,row] of body.rows.entries()){
  assert(row.index===i&&typeof row.disputed==='boolean'&&digest(row.report)&&Number.isSafeInteger(row.round)&&row.round>=1);
  const amounts=['held','available','paid','returned','unknown'].map(k=>row[k]);
  assert(amounts.every(natural)&&amounts.reduce((s,n)=>s+BigInt(n),0n)===BigInt(plan.stages[i].cap));
  assert(!row.disputed||row.held===plan.stages[i].cap);
  for(const r of row.receipts){
   const id=r.tx+'/'+r.log;
   assert(digest(r.tx)&&natural(r.log)&&natural(r.amount)&&!seen.has(id));seen.add(id);
  }
  if(['6','7'].includes(plan.domain.version)){
   assert([1,2,3,4].includes(row.phase)&&Number.isSafeInteger(row.deadline)&&row.deadline>0&&typeof row.missed==='boolean');
   assert(natural(row.award)&&BigInt(row.award)<=BigInt(plan.schedule.terms.principal)&&row.disputed===(row.phase===3));
   assert(/^0x[a-f0-9]{40}$/.test(row.reviewer)&&[1,2].includes(row.round));
   const s=row.service;
   const t=plan.schedule.terms,paid=BigInt(row.paid),returned=BigInt(row.returned),award=BigInt(row.award);
   assert(row.round===1?row.reviewer===t.reviewer:![t.payer,t.recipient,t.reviewer,t.appeal,t.delivery].includes(row.reviewer));
   assert(row.phase===4?row.held==='0':row.held===t.principal);
   assert(row.phase===1?!row.missed&&BigInt(row.report)===0n:row.missed=== (BigInt(row.report)===0n));
   assert(row.phase!==2||!row.missed);
   if(row.phase===4){
    assert(paid<=award&&returned<=BigInt(t.principal)-award);
    if(row.missed)assert(award===BigInt(t.exitAward));
   }
   assert(['entitled','collected','due','unknown'].every(k=>natural(s[k])));
   assert(row.phase!==4||row.missed?s.entitled==='0':[BigInt(t.fee),BigInt(t.fee)/2n].includes(BigInt(s.entitled)));
   assert(BigInt(s.collected)+BigInt(s.due)+BigInt(s.unknown)===BigInt(s.entitled)&&BigInt(s.entitled)<=BigInt(plan.schedule.terms.fee));
   if(last){
    const prev=last.rows[i];
    assert(prev.round===row.round?row.phase>=prev.phase:prev.phase!==4&&row.round===2);
    if(prev.round===row.round){
     assert(prev.reviewer===row.reviewer);
     if(prev.phase>=2)assert(prev.report===row.report&&prev.missed===row.missed);
    }else assert(prev.phase===1||prev.missed);
    if(prev.phase===4)assert(row.award===prev.award&&row.service.entitled===prev.service.entitled&&BigInt(row.service.collected)>=BigInt(prev.service.collected));
   }
  }
  if(last){
   const prev=last.rows[i];
   assert(row.round>=prev.round&&BigInt(row.paid)>=BigInt(prev.paid)&&BigInt(row.returned)>=BigInt(prev.returned));
   assert(prev.receipts.every(a=>row.receipts.some(b=>hash(a)===hash(b))));
  }
 }
}
export function settlementDesk(packet,ctx,op,data,state,now){
 const id=packet.proposal.id;
 const v=inspect(packet,ctx,now);
 assert(v.mandate&&packet.proposal.stages&&[packet.proposal.payer,packet.proposal.draft.recipient,v.mandate.agent].includes(ctx.key.publicKey));
 const files=state.roleFiles?.[id],books=state.settlements??={},old=books[id];
 const importEvidence=op==='stageEvidence';
 if(importEvidence&&data.archive){
  const decoded=open(data.archive,data.passphrase);
  assert(decoded.id===id);data=decoded;
 }
 const reader=observer(ctx,now);
 const incoming=importEvidence&&data.envelope?.body?.scope==='DueByte/approved-appointment/1'?data.roles:null;
 if(incoming&&files){
  assert(files.digest===incoming.digest&&files.id===incoming.id&&hash(files.env)===hash(incoming.env));
  assert(files.proofs.every((prior,i)=>!prior||hash(prior)===hash(incoming.proofs[i])),'Existing role proof differs');
 }
 const file=incoming??files??(importEvidence?data.roles:old?.roles);
 assert(file);
 const original={proposal:packet.proposal,events:packet.events};
 const plan=schedulePlan(original,ctx,file,Math.min(now,packet.proposal.expires-1));
 const book=old??{schedule:plan.id,roles:file,approvals:{}};
 assert(book.schedule===plan.id);
 if(['stageChallenge','stageApproval'].includes(op))requireCapacity(plan);
 if(importEvidence&&data.envelope?.body?.scope==='DueByte/approved-appointment/1'){
  assert(!book.balances&&!book.qualification&&!book.status&&!book.cost&&!book.quote);
  assert(book.session||!Object.keys(book.approvals).length);
  const next=appointmentPlan(plan,data.envelope,reader,ctx,now,true);
  if(book.session)assert(book.session.body.schedule===next.id&&book.session.body.at<data.envelope.body.at);
  if(incoming){
   (state.roleFiles??={})[id]=file;
   book.roles=file;
  }
  book.session=data.envelope;
  books[id]=book;return null;
 }
 if(book.session){
  const test=appointmentPlan(plan,book.session,reader,ctx,now,!importEvidence&&op!=='stageEvidenceExport'&&op!=='stageProofs');
  if(importEvidence)assert((data.envelope?.body?.schedule??data.envelope?.statement?.body?.schedule)===test.id);
  if(op==='stageChallenge'||op==='stageApproval'||op==='stageProofs'){
   assert(!book.status&&!book.qualification);
   if(op==='stageChallenge')assert([packet.proposal.payer,packet.proposal.draft.recipient,v.mandate.agent][data.index]===ctx.key.publicKey,'Sign only your appointed role');
   Object.assign(plan,{proofs:test.proofs,id:test.id,domain:test.domain,token:test.token});
  }
 }
 if(importEvidence&&data.envelope?.body?.scope==='DueByte/case-status/1'){
  const current=statusView(plan,data.envelope,reader,ctx.issuer,now,book.status);
  assert(!current.stale);
  if(book.qualification)assert(data.envelope.body.schedule===book.qualification.statement.body.schedule);
  if(book.lastState&&current.phase!=='Paused')statusView(plan,data.envelope,reader,ctx.issuer,now,book.lastState);
  book.status=data.envelope;
  if(current.phase!=='Paused')book.lastState=book.status;
  books[id]=book;return null;
 }
 if(importEvidence&&data.envelope?.statement?.body?.scope==='DueByte/sepolia-evidence/1'){
  assert(reader&&!book.balances&&plan.domain.version==='7');
  const view=evidenceView(plan,data.envelope,reader,ctx.issuer,book.qualification);
  assert(!book.status||book.status.body.schedule===view.schedule);
  checkProgress(view.balances,book.qualification?.statement.body,plan);
  const row=view.balances.rows[0];
  if(BigInt(row.report)!==0n&&v.stageViews[0].decision&&row.round===v.mandate.round){
   const local=standardReport(plan,packet,ctx,now);
   assert(row.report===local.report);
   if(row.phase!==4)assert(row.award===local.award);
  }
  book.qualification=data.envelope;
  delete book.quote;delete book.offer;delete book.cost;
  books[id]=book;return null;
 }
 if((book.session||book.status?.body.record)&&importEvidence)throw Error('Separate evidence required');
 if(book.status)assert(!['stageChallenge','stageApproval'].includes(op),'Case already under observation');
 if(book.qualification){
  assert(op==='stageEvidenceExport');
  evidenceView(plan,book.qualification,reader,ctx.issuer);
  return seal({id,roles:book.roles,envelope:book.qualification},data.passphrase);
 }

 if(['payoutOffer','payoutConsent','payoutProof'].includes(op)){
  assert(plan.domain.version!=='7'&&ctx.payoutSandboxKey&&ctx.key.publicKey===packet.proposal.draft.recipient&&book.balances);
  const {config,quote}=op==='payoutOffer'?data:book.offer;
  const {receipt,q}=offer(plan,book.balances,{reader,partner:ctx.payoutSandboxKey},config,quote,now);
  assert(receipt.beneficiary===packet.proposal.draft.route.recipient);
  if(op==='payoutOffer'){book.offer={config,quote};return null}
  assert(hash(q)===data.digest);
  if(op==='payoutConsent')return ownership(receipt,q);
  authorize(receipt,q,data.signature);
  return {id,quote,config,signature:data.signature};
 }
 if(importEvidence){
  const {body,signature}=data.envelope;
  assert(reader&&verify(body,signature,reader),'Untrusted settlement reader');
  assert(body.appointment===plan.appointment&&body.schedule===plan.id&&natural(body.height)&&digest(body.block));
  if(body.scope==='DueByte/stage-balances/v1'){
   checkProgress(body,book.balances?.body,plan);
   receipts(plan,data.envelope,reader);
   if(['6','7'].includes(plan.domain.version)){
    const row=body.rows[0];
    if(BigInt(row.report)!==0n&&v.stageViews[0].decision&&row.round===v.mandate.round){
     const filed=standardReport(plan,packet,ctx,now);
     assert(row.report===filed.report,'The filed decision differs from the signed assessment');
     if(row.phase!==4)assert(row.award===filed.award);
    }
    delete book.cost;delete book.quote;delete book.offer;
   }
   book.balances=data.envelope;
  }else if(body.scope==='DueByte/cost-plan/1'){
   if(['6','7'].includes(plan.domain.version)){
    assert(!book.balances&&Object.values(body.totals).every(t=>natural(t.native)&&BigInt(t.native)>=BigInt(t.regular)));
    assert(body.calls.every(c=>natural(c.cost)&&Object.hasOwn(body.totals,c.who)));
   }
   assert(body.paymentsEnabled===false&&body.currency===plan.summary.feeCurrency);
   assert(body.issued<=now&&now<body.expires&&body.expires===body.issued+120000&&(!book.cost||book.cost.body.issued<body.issued));
   assert(body.calls.length&&Object.values(body.totals).every(x=>natural(x.regular)&&natural(x.contingent)));
   book.cost=data.envelope;
  }else{
   assert(body.scope==='DueByte/operation-cost/v1'&&body.currency===plan.summary.feeCurrency);
   assert([plan.token,plan.domain.verifyingContract].includes(body.to)&&[body.gas,body.price,body.publication,body.estimate].every(natural));
   assert(BigInt(body.gas)*BigInt(body.price)+BigInt(body.publication)===BigInt(body.estimate));
   assert(body.issued<=now&&now<body.expires&&body.expires===body.issued+120000&&(!book.quote||body.issued>book.quote.body.issued));
   book.quote=data.envelope;
  }
  books[id]=book;return null;
 }
 if(op==='stageEvidenceExport'){
  assert(book.balances&&verify(book.balances.body,book.balances.signature,reader));
  return seal({id,roles:book.roles,envelope:book.balances},data.passphrase);
 }
 assert(!packet.history?.length&&!packet.stageRecords?.length&&now<packet.proposal.expires&&!book.balances);
 if(op==='stageChallenge')return signRequest(plan,data.index);
 if(op==='stageProofs')return {id,schedule:plan.id,approvals:book.approvals};
 assert(op==='stageApproval'&&data.schedule===plan.id);
 exact(data,['id','schedule','approvals']);
 const list=Object.entries(data.approvals);assert(list.length&&list.length<=plan.proofs.length);
 for(const [key,sig] of list){
  const i=Number(key);assert(natural(key)&&plan.proofs[i]);
  if(book.session){
   const {domain,types,message}=plan.proofs[i];
   assert(domain.chainId===11155111&&domain.version==='7'&&domain.name==='DueByte Escrow'&&message.role===50+i&&i<3);
   assert(/^0x[0-9a-fA-F]{130}$/.test(sig)&&verifyTypedData(domain,types,message,sig).toLowerCase()===message.account);
  }else verifyApproval(plan.proofs[i],sig);
  assert(!book.approvals[key]||book.approvals[key]===sig);
  book.approvals[key]=sig;
 }
 books[id]=book;return null;
}
export function settlementView(packet,state,ctx,now){
 const id=packet.proposal.id,book=state.settlements?.[id],file=state.roleFiles?.[id]??book?.roles;
 if(!packet.proposal.stages||!packet.proposal.stages.every(s=>s.exitAward!==undefined))return null;
 let reader;
 try{reader=observer(ctx,now)}catch{return {canRead:false,blocked:true}}
 const output={canRead:Boolean(reader)};
 if(book?.balances&&(!reader||!verify(book.balances.body,book.balances.signature,reader)))return {...output,blocked:true};
 if(!file||!file.proofs.every(Boolean))return output;
 const plan=schedulePlan({proposal:packet.proposal,events:packet.events},ctx,file,Math.min(now,packet.proposal.expires-1));
 if(plan.domain.version==='7'){
   output.reviewFloor=plan.schedule.terms.reviewBy;
   output.addresses=plan.schedule.terms;output.token=plan.token;
  }
 output.principal=plan.schedule.terms.principal;
 output.schedule=plan.id;output.chain=plan.domain.chainId;output.contract=plan.domain.verifyingContract;
 if(book)assert(book.schedule===plan.id);
 if(book?.session){
  try{
   const test=appointmentPlan(plan,book.session,reader,ctx,now);
   Object.assign(output,{chain:test.domain.chainId,contract:test.domain.verifyingContract,schedule:test.id,token:test.token,
    qualification:true,canQuote:false,appointmentUntil:book.session.body.until,
    signingRole:[packet.proposal.payer,packet.proposal.draft.recipient,inspect(packet,ctx,now).mandate.agent].indexOf(ctx.key.publicKey)});
   if(!book.qualification&&!book.status){
    if(now<Math.min(packet.proposal.expires,book.session.body.until)&&!packet.history?.length&&!packet.stageRecords?.length)
     output.roles=test.proofs.map(({message},i)=>({address:message.account,name:['Payer','Beneficiary','Validator'][i],approved:Boolean(book.approvals[i])}));
    return output;
   }
  }catch{return {canRead:Boolean(reader),blocked:true}}
 }
 if(book?.status||book?.qualification){
  try{
   assert(reader);
   if(book.status)output.caseStatus=statusView(plan,book.status,reader,ctx.issuer,now);
   if(book.session&&!book.qualification)return output;
   if(book.qualification){
    const view=evidenceView(plan,book.qualification,reader,ctx.issuer);
    const transfers=view.receipt&&ctx.key.publicKey===packet.proposal.draft.recipient?[{...view.receipt,index:0}]:[];
    return {...output,qualification:true,chain:view.record.chain,contract:view.record.contract,schedule:view.schedule,token:view.record.token,balances:view.balances,transfers,canQuote:false};
   }
  }catch{return {canRead:Boolean(reader),blocked:true}}
 }

 for(const k of ['quote','balances']){
  const e=book?.[k];
  if(e&&reader&&verify(e.body,e.signature,reader)&&e.body.schedule===plan.id&&(k!=='quote'||now<e.body.expires))output[k]=e.body;
 }
 if(book?.cost&&reader&&verify(book.cost.body,book.cost.signature,reader)&&book.cost.body.expires>now)output.cost=book.cost.body;
 if(output.balances&&ctx.key.publicKey===packet.proposal.draft.recipient){
  output.canQuote=plan.domain.version!=='7'&&Boolean(ctx.payoutSandboxKey);
  if(book.offer&&ctx.payoutSandboxKey){
   try{
    const {receipt,q,route}=offer(plan,book.balances,{reader,partner:ctx.payoutSandboxKey},book.offer.config,book.offer.quote,now);
    if(receipt.beneficiary===packet.proposal.draft.route.recipient)output.offer={digest:hash(q),q,route};
   }catch{output.offer=null}
  }
  output.transfers=receipts(plan,book.balances,reader).filter(r=>r.beneficiary===packet.proposal.draft.route.recipient);
 }
 output.capacity=capacity(plan);
 if(output.capacity.eligible&&!book?.status&&!book?.balances&&!packet.stageRecords?.length&&!packet.history?.length&&now<packet.proposal.expires)
  output.roles=plan.proofs.map(({message},i)=>({address:message.account,name:(['5','6','7'].includes(plan.domain.version)?['Payer','Beneficiary','Validator']:roleNames)[i]??'Payee '+(i-7),approved:Boolean(book?.approvals[i])}));
 return output;
}
