// Local external signing and authenticated read receipts. No transaction RPC.
import assert from 'node:assert/strict';
import {verify,hash,exact} from './crypto.mjs';
import {schedulePlan,verifyApproval} from './schedule-plan.mjs';
import {inspect} from './escrow-terms.mjs';
const natural=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,71})$/.test(v);
const digest=v=>typeof v==='string'&&/^0x[a-f0-9]{64}$/.test(v);
const roleNames=['Payer','Validator','Appeal','Substitute','Panel 1','Panel 2','Panel 3','Final reviewer'];
export function signRequest(plan,index){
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
 const file=files??(importEvidence?data.roles:old?.roles);
 assert(file);
 const original={proposal:packet.proposal,events:packet.events};
 const plan=schedulePlan(original,ctx,file,Math.min(now,packet.proposal.expires-1));
 const book=old??{schedule:plan.id,roles:file,approvals:{}};
 assert(book.schedule===plan.id);
 if(importEvidence){
  const {body,signature}=data.envelope;
  assert(ctx.escrowReader&&verify(body,signature,ctx.escrowReader),'Untrusted settlement reader');
  assert(body.appointment===plan.appointment&&body.schedule===plan.id&&natural(body.height)&&digest(body.block));
  if(body.scope==='DueByte/stage-balances/v1'){
   checkProgress(body,book.balances?.body,plan);
   book.balances=data.envelope;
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
  assert(book.balances);return {id,roles:book.roles,envelope:book.balances};
 }
 assert(!packet.history?.length&&!packet.stageRecords?.length&&now<packet.proposal.expires&&!book.balances);
 if(op==='stageChallenge')return signRequest(plan,data.index);
 if(op==='stageProofs')return {id,schedule:plan.id,approvals:book.approvals};
 assert(op==='stageApproval'&&data.schedule===plan.id);
 exact(data,['id','schedule','approvals']);
 const list=Object.entries(data.approvals);assert(list.length&&list.length<=plan.proofs.length);
 for(const [key,sig] of list){
  const i=Number(key);assert(natural(key)&&plan.proofs[i]);
  verifyApproval(plan.proofs[i],sig);
  assert(!book.approvals[key]||book.approvals[key]===sig);
  book.approvals[key]=sig;
 }
 books[id]=book;return null;
}
export function settlementView(packet,state,ctx,now){
 const id=packet.proposal.id,book=state.settlements?.[id],file=state.roleFiles?.[id]??book?.roles;
 if(!packet.proposal.stages||!packet.proposal.stages.every(s=>s.exitAward!==undefined))return null;
 const output={canRead:Boolean(ctx.escrowReader)};
 if(!file||!file.proofs.every(Boolean))return output;
 const plan=schedulePlan({proposal:packet.proposal,events:packet.events},ctx,file,Math.min(now,packet.proposal.expires-1));
 output.schedule=plan.id;output.chain=plan.domain.chainId;output.contract=plan.domain.verifyingContract;
 if(book)assert(book.schedule===plan.id);
 for(const k of ['quote','balances']){
  const e=book?.[k];
  if(e&&ctx.escrowReader&&verify(e.body,e.signature,ctx.escrowReader)&&e.body.schedule===plan.id&&(k!=='quote'||now<e.body.expires))output[k]=e.body;
 }
 if(!book?.balances&&!packet.stageRecords?.length&&!packet.history?.length&&now<packet.proposal.expires)
  output.roles=plan.proofs.map(({message},i)=>({address:message.account,name:roleNames[i]??'Payee '+(i-7),approved:Boolean(book?.approvals[i])}));
 return output;
}
