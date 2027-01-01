// Revision 3. All calculations use integer micro-ΦX and certified network time.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {formatToken,unitScale} from './token-units.mjs';
import {anniversary} from './economic-policy-v2.mjs';
import {centuryVested} from './century-issuance.mjs';
import {protectionSummary} from './protection-reserve.mjs';
import {boundedHttpQuery,assertBoundedWalletView} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';

const LIMIT=100000000000000n,ORDINARY=9879999900000000n;
const fmt=n=>formatToken(String(n),'1000000');
function amount(n){
 assert(typeof n==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(n));
 return BigInt(n);
}
const award=n=>n/20n>LIMIT?LIMIT:n/20n;
export function recipient(state,owner){
 return !!owner&&owner===state?.centuryFunds?.manifest?.founder?.recipient;
}
function releaseAction(state,target){
 return {type:'RELEASE_CENTURY_FOUNDER_V1',manifestHash:state.centuryFunds.manifestHash,cumulativeMicro:String(target)};
}
export function allocation(state,owner){
 if(!recipient(state,owner))return null;
 const {mainProgramme:p,manifest:{founder:f},execution:x}=state.centuryFunds;
 const c=state.rewards?.calendarService;
 if(!p?.activation||!p.revision3||!c)return null;
 try{
  assert(unitScale(state)===1000000n&&p.body.start===1798761600);
  const paid=amount(p.revision3.founderMicro),issued=amount(c.creditedMicro);
  assert(issued<=ORDINARY&&paid===award(issued));
  const total=amount(f.totalMicro),released=amount(x.founderReleasedMicro),annual=amount(f.annualUnlockMicro);
  assert(f.firstUnlockAnniversary===1&&f.vestingYears===10&&annual*10n===total&&released<=total);
  const advance=x.founderAdvance?900000000n:0n;
  assert(advance<=released&&advance<annual);
  assert(Number.isSafeInteger(state.money.time)&&state.money.time>=p.body.start);
  assert(total===10000000000000n&&!x.partialWarmupMicro);
  const target=centuryVested(state,'founder');
  assert(target>=released&&target<=total);
  const schedule=[];
  for(let year=1;year<=f.vestingYears;year++){
   const at=anniversary(p.body.start,year),target=annual*BigInt(year);
   const planned=annual-(year===1?advance:0n);
   const left=target>released?target-released:0n;
   schedule.push({at,amount:fmt(planned),due:fmt(left<planned?left:planned),eligible:state.money.time>=at});
  }
  const due=target-released;
  const action=releaseAction(state,target);
  assert([state.configHash,action.manifestHash].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)));
  const claim=due>0n?{digest:hash([state.configHash,owner,String(released),action]),target:fmt(target)}:null;
  return {paid:fmt(paid),limit:fmt(LIMIT),left:fmt(LIMIT-paid),combined:fmt(paid+released),
   total:fmt(total),released:fmt(released),locked:fmt(total-target),available:fmt(due),claim,advance:fmt(advance),schedule};
 }catch{return {unavailable:true}}
}

export function reviewedRelease(state,config,owner,digest){
 assert(config.chainId==='duebyte-trial-fresh-20261109-v45'&&!config.directLab&&state.configHash===hash(config));
 const plan=allocation(state,owner)?.claim;
 assert(plan&&plan.digest===digest,'No matching unlocked tranche. Review the latest schedule.');
 return releaseAction(state,centuryVested(state,'founder'));
}

// Read the network-wide settlement once per day, regardless of the number of linked servers.
export function dayAward(close){
 if(close===null)return null;
 const issued=amount(close.issued),sum=amount(close.cumulative),increment=amount(close.founder);
 assert(issued<=sum&&sum<=ORDINARY&&increment===award(sum)-award(sum-issued));
 assert(amount(close.founderTotal)===award(sum)&&amount(close.founderLeft)===LIMIT-award(sum));
 assert(increment===0n?close.output===null:/^[0-9a-f]{64}$/.test(close.output));
 return fmt(increment);
}
export function fundFigures(state,owner,e){
 assert(recipient(state,owner)&&recipient({centuryFunds:e.funds},owner));
 assert(unitScale(state)===1000000n&&String(e.unitScale)==='1000000'&&e.supply===state.money.supply);
 const {manifest:m,mainProgramme:p}=e.funds;
 assert(p.activation&&p.revision3&&p.body.start===1798761600);
 const held=account=>fmt(amount(e.custody[account]?.heldMicro));
 const warm=amount(m.warmup.totalMicro),service=amount(e.warmup.fundedMicro);
 const pledged=amount(p.warmupGrant.amount)+amount(p.revision3.collateral.amount);
 assert(pledged+service===warm&&m.warmup.accounts.length===2&&new Set(m.warmup.accounts).size===2);
 const cash=m.warmup.accounts.reduce((n,k)=>n+amount(e.custody[k]?.heldMicro),0n);
 const usage=amount(state.rewards.calendarService.creditedMicro);
 assert(usage<=ORDINARY&&amount(p.revision3.founderMicro)===award(usage));
 assert(!p.firstInvestorCredit&&amount(p.revision3.supplyCap)===10000000000000000n);
 const {manager,delaySeconds}=protectionSummary(state);
 return {height:state.height,supply:fmt(amount(e.supply)),cap:fmt(p.revision3.supplyCap),
  separateManager:!!manager&&manager!==owner,delayHours:delaySeconds/3600,
  remaining:fmt(ORDINARY-usage),warm:fmt(warm),pledged:fmt(pledged),service:fmt(service),cash:fmt(cash),
  protection:fmt(amount(state.money.liability.pool)),development:held(m.development.account),
  memorial:held(m.memorial.account),memorialIssued:e.preparation.memorial.issued};
}
export async function verifiedFunds(view,client,config,owner,valid){
 const {state,certificate}=view;
 valid();
 assertBoundedWalletView(state,certificate,config,owner);
 assert(recipient(state,owner)&&client.bounded,'Unavailable');
 const root=certificate.appHash,req={type:'economy',id:null};
 return boundedHttpQuery(client.bounded.url).withLease(root,async q=>{
  valid();
  const proof=verifyBoundedQuery(await q(req,root),req,root,hash(config));
  valid();
  assert(proof.height===certificate.appHeight&&!proof.isolatedIssuance);
  return fundFigures(state,owner,proof.data);
 });
}
