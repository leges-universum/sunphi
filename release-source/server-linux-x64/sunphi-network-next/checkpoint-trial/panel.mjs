import assert from 'node:assert/strict';
import {AbiCoder,keccak256} from './ethers-v6.mjs';
import {addr,roles} from './agreement-v2.mjs';
import {hash,verify} from './crypto.mjs';
const abi=AbiCoder.defaultAbiCoder();
const commitment=(types,args)=>keccak256(abi.encode(['string',...types],args));
function request(plan,account,role,mandate,expires,round=1){
 const template=plan.appointments[0].challenges[0];
 return {...template,message:{...template.message,account,role,mandate,expires,round}};
}
export function panelRequests(plan,group){
 const seats=roles.map(r=>plan.terms[r]).concat(group.members);
 assert(seats.length===8&&seats.every(addr)&&new Set(seats).size===8);
 assert(BigInt(group.policy)>0n);
 const binding=commitment(['tuple(address[3] members,bytes32 policy)'],['DueByte panel v1',group]);
 return seats.map((account,i)=>request(plan,account,i+10,binding,plan.terms.fundBy));
}
// The trusted verifier is provisioned independently of the application packet.
export function reviewedPanel(plan,document,issuer,now=Date.now()){
 const {body,signature}=document;
 assert(verify(body,signature,issuer)&&body.scope==='DueByte/panel/v1'&&body.deal===plan.id);
 assert(body.fee===plan.terms.fee&&body.feePolicy==='fixed-report-earned-missing-refunded'&&body.approved===true);
 assert(body.issued<=now&&now<body.expires&&/^[A-Z]{2}$/.test(body.jurisdiction)&&body.jurisdiction===plan.jurisdiction);
 assert(body.entries.length===6&&new Set(body.entries.map(x=>x.organization)).size===6);
 const accounts=[plan.terms.reviewer,plan.terms.appeal,plan.terms.substitute];
 for(const [i,row] of body.entries.entries()){
  assert(row.organization&&row.authorized===true&&row.conflict===false&&row.accepted===true);
  assert(row.expires>plan.terms.reviewBy*1000+(21*86400+plan.terms.window)*1000&&row.expires>now);
  assert(row.role===['reviewer','appeal','substitute','panel','panel','panel'][i]);
  assert(row.jurisdiction===body.jurisdiction&&row.deal===plan.id&&addr(row.address));
  if(i<3)assert(row.address===accounts[i]);
 }
 const group={members:body.entries.slice(3).map(x=>x.address),policy:'0x'+hash(body)};
 return {group,requests:panelRequests(plan,group)};
}
export function ruling(plan,group,details,now){
 const {round,appealBy,until,award,ground,evidence,explanation,delivery}=details;
 assert(round===plan.appointments.length&&now>=appealBy+604800&&until>now&&until<=now+604800);
 assert(['Performance','Non-performance','Partial performance','Other'].includes(ground));
 assert(typeof explanation==='string'&&explanation.length<=500&&(ground!=='Other'||explanation.trim()));
 assert(/^0x[0-9a-f]{64}$/.test(evidence)&&BigInt(evidence)>0n);
 assert(delivery.length===2&&delivery.every(x=>/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n)&&delivery[0]!==delivery[1]);
 assert(/^(0|[1-9][0-9]*)$/.test(award)&&BigInt(award)<=BigInt(plan.terms.principal));
 const reason='0x'+hash(['DueByte/private-decision/v1',plan.id,details]);
 const binding=commitment(['bytes32','bytes32','uint128','uint64'],['DueByte ruling v1',group.policy,reason,award,appealBy]);
 return {reason,requests:group.members.map((a,i)=>request(plan,a,20+i,binding,until,round))};
}
