// Isolated V4 only. The high-level agreement signs all stages in one immutable schedule.
import {preview,units} from './routes.mjs';
import assert from 'node:assert/strict';
import {AbiCoder,keccak256,verifyTypedData} from './ethers-v6.mjs';
import {checkPackage} from './role-exchange.mjs';
import {stagePolicy} from './stage-policy.mjs';
import {inspect} from './escrow-terms.mjs';
import {hash} from './crypto.mjs';
import {tuple} from './route-plan.mjs';
const abi=AbiCoder.defaultAbiCoder();
export const structure='tuple('+tuple+' terms,tuple(address[3] members,bytes32 policy) group,address lastResort,tuple(bytes32 condition,uint64 due,uint128 exitAward,tuple(address account,uint128 amount)[] priority)[] stages,address[] payees)';
export const proofTypes={Appointment:['bytes32 agreement','uint32 round','address account','uint8 role','bytes32 mandate','uint64 expires'].map(x=>{const [type,name]=x.split(' ');return {type,name}})};

// Compare two full estimates against the lower of the configured transaction
// ceiling and the observed block budget. Never assume a universal network limit.
export function costReview(estimates,policy){
 assert(Array.isArray(estimates)&&estimates.length===2);
 const {transactionCap,blockCap,marginBps}=policy;
 const amounts=[transactionCap,blockCap,...estimates];
 if(amounts.some(n=>typeof n!=='bigint'||n<=0n))return {status:'Estimate unavailable',withinBudget:false,paymentsEnabled:false};
 assert(Number.isSafeInteger(marginBps)&&marginBps>=0&&marginBps<=10000);
 const upper=estimates[0]>estimates[1]?estimates[0]:estimates[1];
 const budget=transactionCap<blockCap?transactionCap:blockCap;
 const required=(upper*BigInt(10000+marginBps)+9999n)/10000n;
 return {status:required<=budget?'Within supplied limits':'Exceeds supplied limits',withinBudget:required<=budget,
  required:String(required),budget:String(budget),paymentsEnabled:false};
}
export function schedulePlan(packet,ctx,file,now=Date.now()){
 const view=checkPackage(packet,ctx,file,now,true);assert(view.open&&![5,6,7].includes(file.env.version));
 const {proposal:p}=packet,d=p.draft,env=file.env;
 const {chainId,contract,token,payer,reviewer,appeal,substitute,members,policy,lastResort}=env;
 const v=inspect(packet,ctx,now),st=stagePolicy(p,v.fee,env);
 const terms={commitment:'0x'+hash(['DueByte/stages/v4',p,packet.events,env]),payer,recipient:d.route.recipient,reviewer,appeal,substitute,
  principal:st.principal,fee:st.fee,fundBy:Math.floor(p.expires/1000),reviewBy:Math.floor(v.mandate.dates.review/1000),window:p.schedule.dispute*86400};
 assert(st.rows.every(s=>s.exitAward!==null),'Agree a final allocation for every stage before funding');
 const schedule={terms,group:{members,policy},lastResort,stages:st.rows.map(({condition,due,exitAward,priority})=>({condition,due,exitAward,priority})),payees:st.accounts};
 const id=keccak256(abi.encode(['uint256','address','address',structure],[chainId,contract,token,schedule]));
 const domain={name:'DueByte Escrow',version:'4',chainId,verifyingContract:contract};
 const proofs=[payer,reviewer,appeal,substitute,...members,lastResort,...st.accounts].map((account,i)=>({
  domain,types:proofTypes,message:{agreement:id,round:1,account,role:i+40,mandate:terms.commitment,expires:terms.fundBy}
 }));
 const stages=st.rows.map(row=>({...row,id:keccak256(abi.encode(['bytes32','uint8'],[id,row.index]))}));
 return {id,token,domain,summary:preview(d),schedule,stages,proofs,appointment:hash([p,packet.events]),paymentsEnabled:false};
}

// A replacement requires the signed DueByte mandate and the external
// appointment event. The receipt reader checks the event before crediting it.
export function replacementPlan(plan,packet,ctx,index,now=Date.now()){
 const m=inspect(packet,ctx,now).mandate,stage=plan.stages[index];
 assert(plan.appointment===hash([packet.proposal,packet.events])&&stage&&m.round>1&&m.round<=81);
 assert(m.stage==='Terms agreed'&&!m.candidate&&!m.frozen?.some(v=>v.stage===index&&v.status==='Assessment agreed'));
 const acceptance=m.timeline.findLast(x=>x.action==='Accept replacement');
 const reviewer=acceptance.value.ethereum,t=plan.schedule.terms;
 assert(acceptance.actor===m.agent&&/^0x[a-f0-9]{40}$/.test(reviewer));
 assert(![plan.token,plan.domain.verifyingContract,t.payer,t.reviewer,t.appeal,t.substitute,plan.schedule.lastResort,...plan.schedule.group.members,...plan.schedule.payees].includes(reviewer));
 const mandate='0x'+hash(['DueByte/replacement/v4',plan.id,stage.id,m.round,m.head,reviewer]);
 const reviewBy=Math.floor(m.dates.review/1000);
 const change=keccak256(abi.encode(['address','bytes32'],[reviewer,mandate]));
 const proofs=[t.payer,t.recipient,reviewer].map((account,role)=>({domain:plan.domain,types:proofTypes,
  message:{agreement:stage.id,round:m.round,account,role,mandate:change,expires:reviewBy}}));
 return {round:m.round,reviewBy,reviewer,mandate,proofs};
}
export function signedAssessment(plan,packet,ctx,index,now=Date.now()){
 assert(plan.domain.version==='4'&&plan.paymentsEnabled===false);
 assert.equal(plan.appointment,hash([packet.proposal,packet.events]));
 assert(Number.isSafeInteger(index));
 const v=inspect(packet,ctx,now),view=v.stageViews[index],stage=plan.stages[index];
 assert(stage&&view?.decision&&view.stage===stage.index&&view.decision.actor===v.mandate.agent);
 const who=v.mandate.round===1?{round:1,reviewer:plan.schedule.terms.reviewer,reviewBy:plan.schedule.terms.reviewBy}:replacementPlan(plan,packet,ctx,index,now);
 const event=packet.stageRecords.find(e=>e.body.stage===index&&e.body.action==='Report');
 assert(event&&hash(event)===view.head);
 const award=BigInt(stage.cap)-units(view.refund,packet.proposal.draft.route);
 assert(award>=0n&&award<=BigInt(stage.cap));
 const report='0x'+hash(['DueByte/signed-stage-assessment/v1',plan.id,stage.id,event]);
 const {proofs,...appointment}=who;
 return {...appointment,report,missed:false,award:String(award),status:view.status};
}

export function approvedAssessment(plan,packet,ctx,index,now=Date.now()){
 const {status,...path}=signedAssessment(plan,packet,ctx,index,now);
 assert.equal(status,'Assessment agreed','Two signed approvals required');
 return path;
}
export function appealPlan(plan,index,base,appealBy,authority,reason,now,until){
 const stage=plan.stages[index],t=plan.schedule.terms;
 assert(stage&&Number.isSafeInteger(appealBy)&&Number.isSafeInteger(now)&&Number.isSafeInteger(until));
 const day=86400;
 const expected=now<appealBy?t.appeal:now<appealBy+7*day?t.substitute:
  now<appealBy+14*day?null:now<appealBy+21*day?plan.schedule.lastResort:null;
 assert(authority&&expected===authority&&now>=appealBy-7*day&&now<until&&until<=now+7*day);
 assert(['Performance confirmed','Partial performance','Nonperformance','Evidence insufficient','Other'].includes(reason.ground));
 assert(typeof reason.evidence==='string'&&reason.evidence.trim()&&reason.evidence.length<=180);
 assert(typeof reason.note==='string'&&reason.note.length<=1000);
 const award=BigInt(reason.award),cap=BigInt(stage.cap);
 assert(award>=0n&&award<=cap&&String(award)===reason.award);
 if(reason.ground==='Other'||(award>0n&&award<cap))assert(reason.note.trim());
 if(reason.ground==='Performance confirmed')assert(award===cap);
 if(reason.ground==='Nonperformance')assert(award===0n);
 if(reason.ground==='Partial performance')assert(award>0n&&award<cap);
 const report='0x'+hash(['DueByte/appeal/v4',plan.id,stage.id,base,appealBy,authority,reason]);
 const mandate=keccak256(abi.encode(['string','bytes32','uint128','uint64'],['DueByte appeal v4',report,award,appealBy]));
 const role=authority===t.appeal?80:authority===t.substitute?81:82;
 const challenge={domain:plan.domain,types:proofTypes,message:{agreement:stage.id,round:base.round,account:authority,role,mandate,expires:until}};
 return {authority,report,award:String(award),challenge};
}
export function verifyApproval(challenge,signature){
 const {domain,types,message}=challenge;
 assert(domain.name==='DueByte Escrow'&&(domain.version==='4'||(['5','6','7'].includes(domain.version)&&message.role>=50&&message.role<=55))&&domain.chainId>=31338&&domain.chainId<=31344);
 assert(/^0x[0-9a-fA-F]{130}$/.test(signature)&&verifyTypedData(domain,types,message,signature).toLowerCase()===message.account);
 return signature;
}
