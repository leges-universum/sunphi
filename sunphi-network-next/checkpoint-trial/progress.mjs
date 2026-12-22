// Signed test observations convey no spending authority.
import assert from 'node:assert/strict';
import {verify,hash} from './crypto.mjs';
import {roles,addr} from './agreement-v2.mjs';
export function snapshot(plan,row,at){
 assert(row.paymentsEnabled===false&&row.id===plan.id);
 const round=plan.appointments.length;
 const accounts=roles.map((r,i)=>i===2?plan.appointments.at(-1).reviewer:plan.terms[r]);
 const base={scope:'DueByte/execution-status/v1',id:plan.id,round,at,status:row.status,
  contract:plan.domain.verifyingContract,token:plan.token,chain:plan.domain.chainId,accounts};
 if(!row.checkpoint){
  assert(['pending','included','reverted','syncing','reorganized','replaced'].includes(row.status));
  return base;
 }
 assert(row.round===round||!row.round&&row.status==='unfunded');
 assert(row.contract===base.contract&&row.network===base.chain&&row.token===base.token);
 const events=row.journal.slice(-40).map(({key,round,kind})=>({key,round,kind}));
 return {...base,checkpoint:row.checkpoint,receipts:row.receipts,responses:row.responses,deadlines:row.deadlines,
  award:row.award,remaining:row.remaining,fees:row.charges.at(-1)??null,panel:row.panel,events};
}
export function accept(plan,envelope,issuer,previous,now){
 const {body:b,signature}=envelope;
 assert(issuer&&verify(b,signature,issuer)&&b.scope==='DueByte/execution-status/v1');
 assert(b.id===plan.id&&b.chain===plan.domain.chainId&&b.token===plan.token&&b.contract===plan.domain.verifyingContract);
 assert(b.round===plan.appointments.length&&Number.isSafeInteger(b.at)&&b.at<=now&&now-b.at<900000);
 assert(!previous||previous.at<b.at);
 const anchor=previous?.anchor;
 if(b.checkpoint){
  assert(b.checkpoint.id===plan.id&&/^0x[0-9a-f]{64}$/.test(b.checkpoint.hash));
  assert(!anchor||BigInt(b.checkpoint.number)>BigInt(anchor.number)||
   (anchor.number===b.checkpoint.number&&anchor.hash===b.checkpoint.hash));
  assert(['unfunded','held','reported','challenged','allocated','finalized'].includes(b.status));
  assert(b.events.length<=40&&b.accounts.length===5);
  assert(b.accounts.every((a,i)=>a===(i===2?plan.appointments.at(-1).reviewer:plan.terms[roles[i]])));
  for(const [address,r] of Object.entries(b.receipts)){
   assert(addr(address)&&b.accounts.slice(0,3).includes(address)&&address===r.beneficiary&&b.id===r.id&&b.round===r.round);
   assert(r.token===b.token&&r.contract===b.contract&&r.network===b.chain&&r.finalizedAt===b.checkpoint.hash);
   assert(BigInt(r.amount)>0n&&r.height<=Number(b.checkpoint.number)&&/^0x[0-9a-f]{64}$/.test(r.tx));
  }
 }else assert(!b.receipts&&['pending','included','reverted','syncing','reorganized','replaced'].includes(b.status));
 return {anchor:b.checkpoint??anchor??null,at:b.at,envelope,digest:hash(b)};
}
