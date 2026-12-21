// Prospective execution only. Historical certificates and pre-boundary replay stay intact.
import assert from 'node:assert/strict';
import {hash,hex,exact,integer,verify} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {validatorQuorum} from '../validator-authority.mjs';
import {grantTerms} from './warmup-collateral-consent.mjs';
import {START,END,DAY} from './calendar-node-emission-policy.mjs';
import {decisions} from './mandates.mjs';
import {implementation} from './implementation.mjs';

export const prepare='PREPARE_ADOPTED_ISSUANCE_V3',pledge='POST_RESTRICTED_BALANCE_V3',retire='CLOSE_PILOT_SERIES_V3';
export const controls=[prepare,pledge,retire];
export const cap=10000000000000000n,limit=100000000000000n,ordinary=9879999900000000n;
export const award=n=>n/20n>limit?limit:n/20n;
export const terms=s=>s.centuryFunds?.mainProgramme?.revision3;
export const effective=s=>!!terms(s)&&!!s.centuryFunds.mainProgramme.activation;
export const extra=s=>amount(terms(s)?.collateral?.amount??'0');
export const credited=s=>amount(terms(s)?.founderMicro??'0');
export function authorized(s,a,tx){
 const p=s.centuryFunds.mainProgramme,b=a.body,access=s.networkReserves.development.access;
 assert(controls.includes(a.type)&&s.configHash===grantTerms.configHash);
 exact(b,['domain','network','configHash','generation','managementEpoch','programme','implementation','decisions','notBefore','expires','height','terms']);
 assert.equal(b.domain,a.type);assert.equal(b.network,grantTerms.network);assert.equal(b.configHash,s.configHash);
 assert.equal(b.generation,s.authority.generation);assert(!s.authority.pending&&!access.pending);
 assert.equal(b.managementEpoch,access.epoch);assert.equal(b.programme,p.certificateHash);
 assert.equal(b.implementation,implementation);assert.equal(b.decisions,hash(decisions));
 integer(b.notBefore,1);integer(b.expires,b.notBefore+1);integer(b.height,decisions[5].closed+1);
 assert(b.height<=s.height&&s.height-b.height<=60&&b.expires-b.notBefore<=600&&s.money.time>=b.notBefore&&s.money.time<b.expires);
 for(const d of decisions){
  const q=tx.get('operator-ballots/'+d.id);
  assert(q?.id===d.id&&q.status==='adopted'&&q.earlyClosure?.height===d.closed);
  assert.equal(q.proposal.implementationHash,d.digest);assert.equal(hash([q.proposal.title,q.proposal.text]),d.digest);
 }
 validatorQuorum(b,a.approvals,s.authority.validators);
 assert(verify(b,a.consent,access.manager),'current admission authority consent required');
 return hash(b);
}
export function prepareRules(s,a,tx){
 exact(a,['type','body','approvals','consent']);assert.equal(a.type,prepare);
 const authorization=authorized(s,a,tx),b=a.body,t=b.terms;
 exact(t,['start','claimsReview','subscriptions','deposits','privatePromises','otherClaims']);
 assert.equal(t.start,START);hex(t.claimsReview);assert(!/^0+$/.test(t.claimsReview));
 for(const field of ['subscriptions','deposits','privatePromises','otherClaims'])assert.equal(t[field],'CLEAR','resolve prior rights before cancellation');
 const f=s.centuryFunds,p=f.mainProgramme,c=s.rewards.calendarService;
 assert(!terms(s)&&!p.activation&&s.money.time<START&&p.body.start===START);
 assert(p.earlyFundDecision&&p.developmentPayout&&p.periodClose&&p.warmupGrant&&!p.firstInvestorCredit);
 assert.equal(p.warmupGrant.amount,'5500000000000');assert.equal(s.centuryWarmup.fundedMicro,'9000000000');
 assert(!f.execution.pending&&!s.economicPreparation.memorial.issued&&!s.economicPreparation.memorial.pending);
 assert.equal(f.execution.developmentSpentMicro,'0');assert.equal(f.execution.founderReleasedMicro,'900000000');
 assert.equal(f.manifest.founder.totalMicro,'10000000000000');
 assert.equal(f.manifest.warmup.totalMicro,'10000000000000');
 assert.equal(f.manifest.development.totalMicro,String(limit));assert.equal(f.manifest.memorial.totalMicro,'10000000000000');
 assert.equal(s.economicPreparation.plan.annualRegularMicro.reduce((v,x)=>v+amount(x),0n),ordinary+100000000n);
 assert.equal(c.advanceMicro,'100000000');assert.equal(c.nextMintDay,START);
 assert.equal(s.money.supply,'5510000000000');assert.equal(c.mintedMicro,'0');
 assert.equal(p.periodClose.ordinaryReleased,'0');assert.equal(c.closedFund.committedMicro,'0');
 p.revision3={authorization,implementation,decisions:b.decisions,claimsReview:t.claimsReview,height:s.height,
  supplyCap:String(cap),founderMicro:'0',collateral:null,history:hash([prepare,authorization]),prune:START};
 return s;
}
export function checkRules(s){
 const t=terms(s);if(!t)return;
 exact(t,['authorization','implementation','decisions','claimsReview','height','supplyCap','founderMicro','collateral','history','prune']);
 hex(t.authorization);hex(t.claimsReview);hex(t.history);integer(t.height,decisions[5].closed+1);assert(t.height<=s.height);
 assert.equal(t.implementation,implementation);assert.equal(t.decisions,hash(decisions));assert.equal(t.supplyCap,String(cap));
 const c=s.rewards.calendarService,x=s.centuryFunds.execution,p=s.centuryFunds.mainProgramme;
 assert(c.nextMintDay<=END&&c.nextMintDay%DAY===0&&t.prune>=START&&t.prune<=c.nextMintDay&&t.prune%60===0);
 assert(!p.firstInvestorCredit&&!s.economicPreparation.memorial.issued&&!x.pending);
 assert.equal(x.developmentSpentMicro,'0');assert.equal(p.periodClose.ordinaryReleased,'0');
 assert.equal(p.periodClose.nextDay,START);assert.equal(c.heldMicro,'0');assert.equal(c.creditedMicro,c.mintedMicro);
 assert(amount(c.mintedMicro)<=ordinary);assert.equal(credited(s),award(amount(c.mintedMicro)));
 assert(amount(s.money.supply)<=cap&&amount(x.founderReleasedMicro)<=10000000000000n);
 if(t.collateral){assert.equal(extra(s),4491000000000n);hex(t.collateral.receipt);hex(t.collateral.authorization);}
}
export function guardTerms(s,a){
 if(!terms(s))return;
 if(a.type==='FINANCIAL_PARTNER_OPERATION_V1')assert(!['order','issue'].includes(a.operation),'new protected sales are closed');
 assert(!['QUEUE_CENTURY_DEVELOPMENT_V1','EXECUTE_CENTURY_DEVELOPMENT_V1','SCHEDULE_ANNUAL_DEVELOPMENT_PAYOUT_V1',
  'ISSUE_CENTURY_FUNDS_V1','REGISTER_FUNDED_RESERVE_ORDER_V1','SETTLE_STABILIZATION_SALE_V1','ISSUE_SETTLED_RESERVE_USDB_V1',
  'OPEN_COLLATERAL_SUPPORT_V1'].includes(a.type),'route retired under the adopted rules');
}
