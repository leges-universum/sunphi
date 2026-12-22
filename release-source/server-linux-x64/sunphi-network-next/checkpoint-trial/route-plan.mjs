// Offline only. A DueByte nomination alone never authorizes a token transfer.
import assert from 'node:assert/strict';
import {AbiCoder,keccak256} from './ethers-v6.mjs';
import {hash} from './crypto.mjs';
import {inspect,validateFee} from './escrow-terms.mjs';
import {checkRoute,units,preview} from './routes.mjs';
import {checkPackage} from './role-exchange.mjs';
import {requireBindings} from './role-binding.mjs';
const abi=AbiCoder.defaultAbiCoder();
const tuple='tuple(bytes32 commitment,address payer,address recipient,address reviewer,address appeal,address substitute,uint128 principal,uint128 fee,uint64 fundBy,uint64 reviewBy,uint32 window)';
export {tuple};
const types={Appointment:['bytes32 agreement','uint32 round','address account','uint8 role','bytes32 mandate','uint64 expires'].map(v=>{const [type,name]=v.split(' ');return {type,name}})};
export function plan(packet,ctx,env,proofFile,now=Date.now()){
 assert(!packet.proposal.stages,'Staged agreements require the schedule contract.');
 assert(Number.isSafeInteger(now)&&ctx.network);
 const {mandate:m}=inspect(packet,ctx,now);
 const {proposal:p,events}=packet,d=p.draft,r=checkRoute(d);
 assert(r&&m&&p.rules>=2&&events.length===5&&d.type==='Escrow'&&m.round===1&&m.agent===d.agent&&!m.candidate);
 checkPackage(packet,ctx,proofFile,now,true);
 assert.deepEqual(proofFile.env,env);
 const approvals=proofFile.proofs.map(v=>v.wallet);
 const actors=requireBindings(packet,ctx,env,approvals,now);
 const {chainId,contract,token,payer,reviewer,appeal,substitute,members,policy}=env;
 const recipient=d.route.recipient;
 const group={members,policy};
 const commitment='0x'+hash(['DueByte/isolated/escrow/v3',p.network,p.id,d.route,env,hash(events[4])]);
 const quote=validateFee(d,events[2].body.fee), summary=preview(d);
 const t={commitment,payer,recipient,reviewer,appeal,substitute,principal:summary.principal,
  fee:String(units(quote.total,r)),fundBy:Math.floor(p.expires/1000),
  reviewBy:Math.floor((p.expires+(p.schedule.performance+p.schedule.evidence+p.schedule.review)*86400000)/1000),
  window:p.schedule.dispute*86400};
 assert(Number.isSafeInteger(t.window)&&t.window>=86400&&t.window<=2592000);
 const id=keccak256(abi.encode(['uint256','address','address',tuple],[chainId,contract,token,t]));
 const domain={name:'DueByte Escrow',version:'3',chainId,verifyingContract:contract};
 const binding=keccak256(abi.encode(['string','tuple(address[3] members,bytes32 policy)'],['DueByte panel v1',group]));
 const proof=(role,account,mandate)=>({types,domain,message:{agreement:id,role,round:1,account,mandate,expires:t.fundBy}});
 const canPrepare=m.stage==='Terms agreed'&&!packet.history?.length&&now<t.fundBy*1000;
 const award=m.report?.finding==='Release'?t.principal:m.report?.finding==='Split'?String(units(m.report.award,r)):'0';
 const decision=m.reportHead&&m.report?{report:'0x'+m.reportHead,award,refund:String(BigInt(t.principal)-BigInt(award))}:null;
 return {summary,domain,id,token,group,terms:t,canPrepare,decision,paymentsEnabled:false,
  appointments:canPrepare?actors.slice(0,5).map((a,i)=>proof(i,a,commitment)):[],
  consents:canPrepare?actors.map((a,i)=>proof(i+10,a,binding)):[]};
}
