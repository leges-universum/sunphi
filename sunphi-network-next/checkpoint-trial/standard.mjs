import assert from 'node:assert/strict';
import {AbiCoder,keccak256} from './ethers-v6.mjs';
import {hash} from './crypto.mjs';
import {preview,units} from './routes.mjs';
import {checkPackage} from './role-exchange.mjs';
import {stagePolicy,standardPolicy,bindingPolicy,protectedPolicy} from './stage-policy.mjs';
import {inspect} from './escrow-terms.mjs';
import {proofTypes,schedulePlan} from './schedule-plan.mjs';
const abi=AbiCoder.defaultAbiCoder();
export const termType='tuple(bytes32 commitment,address payer,address recipient,address reviewer,uint128 principal,uint128 fee,uint128 exitAward,uint64 fundBy,uint64 due,uint64 reviewBy,uint64 window)';
export const bindingType=termType.replace('address reviewer,','address reviewer,address appeal,address delivery,');
export function settlementPlan(packet,ctx,file,now=Date.now()){
 const {proposal:p,events}=packet;
 const v7=p.stages?.[0]?.exitPolicy===protectedPolicy;
 const v6=v7||p.stages?.[0]?.exitPolicy===bindingPolicy;
 if(!v6&&p.stages?.[0]?.exitPolicy!==standardPolicy)return schedulePlan(packet,ctx,file,now);
 const view=checkPackage(packet,ctx,file,now,true);
 assert(view.open&&file.env.version===(v7?7:v6?6:5));
 const {contract,token,chainId,payer,reviewer}=file.env;
 const v=inspect(packet,ctx,now),st=stagePolicy(p,v.fee,file.env);
 const {due,exitAward}=st.rows[0],fundBy=Math.floor(p.expires/1000),reviewBy=Math.floor(v.mandate.dates.review/1000);
 assert(due<=reviewBy&&due>fundBy);
 if(v6)assert(reviewBy>=due+86400&&reviewBy<=fundBy+730*86400,'Allow review time after delivery within the signed term.');
 const terms={...(v6?{appeal:file.env.appeal,delivery:file.env.delivery}:{}),commitment:'0x'+hash(['DueByte/standard/v'+file.env.version,p,events,file.env]),payer,recipient:p.draft.route.recipient,reviewer,
  principal:st.principal,fee:st.fee,exitAward,fundBy,due,reviewBy,window:p.schedule.dispute*86400};
 const id=keccak256(abi.encode(['uint256','address','address',v6?bindingType:termType],[chainId,contract,token,terms]));
 const domain={name:'DueByte Escrow',version:String(file.env.version),chainId,verifyingContract:contract};
 const proofs=view.actors.map((account,i)=>({domain,types:proofTypes,message:{agreement:id,round:1,account,role:i+50,mandate:terms.commitment,expires:fundBy}}));
 return {id,token,domain,proofs,schedule:{terms},summary:preview(p.draft),appointment:hash([p,events]),stages:[{...st.rows[0],id}],paymentsEnabled:false};
}
export function replacementProofs(plan,{next,mandate,previous,round,deadline,until}){
 assert(['5','6','7'].includes(plan.domain.version)&&Number.isSafeInteger(round)&&round>=2&&round<=81);
 if(plan.domain.version==='7')assert(until>=plan.schedule.terms.reviewBy);
 const {payer,recipient,appeal,delivery}=plan.schedule.terms;
 if(['6','7'].includes(plan.domain.version))assert(round===2&&next!==appeal&&next!==delivery&&until>=plan.schedule.terms.due+86400);
 assert(![payer,recipient,previous,plan.token,plan.domain.verifyingContract].includes(next));
 const bound=keccak256(abi.encode(['bytes32','address','address','uint64'],[mandate,next,previous,deadline]));
 return [payer,recipient,next].map((account,i)=>({domain:plan.domain,types:proofTypes,message:{
  agreement:plan.id,round,account,role:i+53,mandate:bound,expires:until}}));
}
export function replacementRequest(plan,packet,ctx,state,now=Date.now()){
 const m=inspect(packet,ctx,now).mandate;
 assert(plan.appointment===hash([packet.proposal,packet.events])&&m.stage==='Terms agreed'&&!m.candidate);
 assert(state.phase===3n&&state.missed&&state.terms.commitment===plan.schedule.terms.commitment&&Number(state.round)+1===m.round);
 const event=m.timeline.findLast(x=>x.action==='Accept replacement');
 assert(event.actor===m.agent&&units(m.fee.total,packet.proposal.draft.route)===BigInt(plan.schedule.terms.fee));
 const next=event.value.ethereum,previous=state.terms.reviewer.toLowerCase(),deadline=Number(state.deadline),until=Math.floor(m.dates.review/1000);
 assert(now<deadline*1000&&now<until*1000&&until*1000<=(plan.domain.version==='7'?Math.max(now,plan.schedule.terms.reviewBy*1000):now)+30*86400000);
 if(['6','7'].includes(plan.domain.version))assert(until*1000>=now+86400000);
 const mandate='0x'+hash(['DueByte/replacement/v'+plan.domain.version,plan.id,m.round,m.head,next]);
 return {next,mandate,until,proofs:replacementProofs(plan,{next,previous,deadline,round:m.round,until,mandate})};
}
export function standardReport(plan,packet,ctx,now=Date.now()){
 assert(['5','6','7'].includes(plan.domain.version)&&plan.appointment===hash([packet.proposal,packet.events]));
 const v=inspect(packet,ctx,now),view=v.stageViews[0],m=v.mandate;
 const entry=packet.stageRecords.find(e=>e.body.action==='Report'&&hash(e)===view.head);
 assert(entry&&entry.body.actor===m.agent&&view.decision.actor===m.agent);
 const award=BigInt(plan.stages[0].cap)-units(view.refund,packet.proposal.draft.route);
 assert(award>=0n&&award<=BigInt(plan.stages[0].cap));
 const late=entry.body.value.grounds.includes('Performance deadline missed');
 assert(!late||entry.body.at>plan.schedule.terms.due*1000);
 return {id:plan.id,round:m.round,report:'0x'+hash(['DueByte/report/v'+plan.domain.version,plan.id,m.round,entry]),award:String(award),late,status:view.status};
}
