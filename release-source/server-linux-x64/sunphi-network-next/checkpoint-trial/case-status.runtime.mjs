import assert from 'node:assert/strict';
import {verify,integer,hash} from './crypto.mjs';
import {sepoliaReceipt} from './observation.mjs';
import {AbiCoder,keccak256} from './ethers-v6.mjs';
import {bindingType} from './standard.mjs';
import {testProfiles} from './profiles.runtime.mjs';
const test=testProfiles.find(v=>v.chainId===11155111);
const word=s=>/^0x[a-f0-9]{64}$/.test(s)&&BigInt(s)>0n;
export function deploymentId(plan,record,issuer){
 const d=record.body;
 assert(plan.domain.version==='7'&&plan.summary.chainId===1&&plan.summary.asset==='USDC');
 assert(verify(d,record.signature,issuer)&&d.scope==='DueByte/test-deployment/7'&&d.chain===test.chainId&&d.token===test.token&&d.asset==='USDC'&&d.decimals===6);
 assert(word(d.code)&&word(d.tokenCode)&&/^0x[a-f0-9]{40}$/.test(d.contract)&&BigInt(d.contract)>0n&&d.contract!==d.token);
 return keccak256(AbiCoder.defaultAbiCoder().encode(['uint256','address','address',bindingType],[d.chain,d.contract,d.token,plan.schedule.terms]));
}
export function statusView(plan,env,reader,issuer,now,last){
 const {body:b,signature}=env;
 assert(reader&&verify(b,signature,reader)&&b.scope==='DueByte/case-status/1'&&b.paymentsEnabled===false);
 const schedule=b.record?deploymentId(plan,b.record,issuer):plan.id;
 assert(b.schedule===schedule&&plan.domain.version==='7'&&b.commitment===plan.schedule.terms.commitment);
 assert(integer(b.at)<=now&&integer(b.until)===b.at+120000&&integer(b.deadline)>0);
 assert(['Held','Reported','Missed','Disputed','Closed','Paused'].includes(b.phase));
 assert(typeof b.reason==='string'&&b.reason.length<=120&&Boolean(b.reason)===(b.phase==='Paused'));
 if(b.phase!=='Paused')assert(integer(b.height,1)&&word(b.block)&&[1,2].includes(b.round));
 if(last){
  const a=last.body;
  assert(b.at>a.at&&b.schedule===a.schedule&&now<b.until);
  if(b.phase!=='Paused'&&a.phase!=='Paused')assert(b.height>=a.height&&(b.height!==a.height||b.block===a.block&&b.phase===a.phase)&&b.round>=a.round&&(a.phase!=='Closed'||b.phase==='Closed'));
 }
 return {phase:b.phase,round:b.round??null,reason:b.reason,deadline:b.deadline,asOf:b.at,until:b.until,stale:now>=b.until,test:Boolean(b.record)};
}
export function evidenceView(plan,env,reader,issuer,prev){
 const {record,statement}=env;
 const t=plan.schedule.terms,schedule=deploymentId(plan,record,issuer);
 const receipt=sepoliaReceipt(t,record,issuer,statement,reader);
 const b=statement.body,r=b.rows[0];
 assert(b.schedule===schedule&&/^[1-9][0-9]*$/.test(b.height)&&[1,2,3,4].includes(r.phase));
 if(prev){
  const a=prev.statement.body;
  assert(hash(prev.record)===hash(record)&&b.funding===a.funding&&BigInt(b.height)>BigInt(a.height));
  assert(BigInt(r.paid)>=BigInt(a.rows[0].paid)&&BigInt(r.returned)>=BigInt(a.rows[0].returned));
  if(a.rows[0].phase===4)assert(r.phase===4&&a.rows[0].award===r.award);
 }
 return {schedule,receipt,record:record.body,balances:b};
}

export function appointmentPlan(plan,env,reader,ctx,now,signing=false){
 const {body:b,signature}=env;
 const scope=ctx.escrowQualification;
 assert(scope?.isolated===true&&scope.paymentsEnabled===false&&scope.reader===reader&&scope.issuer===ctx.issuer);
 assert(verify(b,signature,reader)&&b.scope==='DueByte/approved-appointment/1'&&b.paymentsEnabled===false&&b.network===ctx.network);
 const id=deploymentId(plan,b.record,ctx.issuer);
 const d=b.record.body;
 assert(id===b.schedule&&scope.deployment===hash(b.record)&&plan.schedule.terms.commitment===b.commitment&&plan.id===b.local);
 assert(d.from<=b.at&&b.at<=now&&b.until===Math.min(d.until,b.at+120000)&&b.until>b.at);
 if(signing)assert(now<b.until&&now<plan.schedule.terms.fundBy*1000,'Revalidate the deployment before signing');
 const domain={...plan.domain,chainId:d.chain,verifyingContract:d.contract};
 const proofs=plan.proofs.map(p=>({...p,domain,message:{...p.message,agreement:id}}));
 return {...plan,domain,id,proofs,token:d.token};
}
