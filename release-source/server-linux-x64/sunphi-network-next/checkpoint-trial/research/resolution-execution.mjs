// Separate signed operations. No implicit grants or retirements on upgrade.
import assert from 'node:assert/strict';
import {hash,digest,exact,integer,hex} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {credentialRecord,verifyCollateralConsent} from '../indexed-wallet-payment.mjs';
import {pilotHead,pilotHolder,pilotSeries} from './company-own-usd.mjs';
import {holderKey,seriesKey} from './working-native-exchange.mjs';
import {grantTerms} from './warmup-collateral-consent.mjs';
import {START,DAY} from './calendar-node-emission-policy.mjs';
import {authorized,terms,pledge,retire,prepareRules,prepare,extra,cap} from './issuance-v3.mjs';
import {decisions} from './mandates.mjs';

export const supplementalKey='resolution-v3/collateral',retirementKey='resolution-v3/retirement';
export const allocation=i=>String(4491000000000n/11n+(i<8?1n:0n));
export function collateralRows(s,get,proofs){
 const p=s.centuryFunds.mainProgramme,w=s.centuryWarmup,g=p.warmupGrant;
 assert(!p.activation&&s.money.time<START&&terms(s)&&!extra(s)&&!get(supplementalKey));
 assert.equal(g.amount,'5500000000000');assert.equal(w.fundedMicro,'9000000000');
 assert.equal(s.money.supply,'5510000000000');
 const committed=[w.controller.spentMicro,w.controller.reservedMicro,w.serviceFunding.spentMicro,w.serviceFunding.reservedMicro,w.periodReleased??'0'].reduce((n,x)=>n+amount(x),0n);
 assert(committed<=amount(w.fundedMicro));
 const ids=Object.keys(s.workerFunding.accounts).sort();
 assert.equal(ids.length,11);assert.equal(digest(ids.join('\n')+'\n'),grantTerms.roster);
 assert.deepEqual(ids,Object.keys(g.positions).sort());
 assert(Array.isArray(proofs)&&proofs.length===11);
 return ids.map((node,i)=>{
  const pos=g.positions[node],n=s.money.nodes[node],proof=proofs[i];
  assert(n&&pos&&!pos.retirement&&!s.workerFunding.accounts[node].release&&!s.money.liability?.discipline?.[node]?.suspended);
  const bond=get('pos/bonds/'+node),record=bond&&get('pos/signing/'+bond.address);
  if(bond)assert(record?.node===node&&!record.signing.jailed&&!record.signing.tombstoned);
  if(proof===null){
   assert(record&&record.signing.observations>record.signing.missed&&record.signing.lastHeight>=s.height-100,'recent consensus participation required');
   assert(s.authority.posSlashing.voting.validators.some(v=>v.key===record.signing.key));
  }else{
   integer(proof,s.money.time-3*DAY);assert(proof<=s.money.time);
   const r=get('service-rewards/receipts/'+proof+'/'+node);
   assert(r?.node===node&&r.intervalStart===proof&&r.kind==='worker'&&r.acceptedAt<=s.money.time,'accepted service proof required');
  }
  const added=allocation(i),after=String(amount(n.stake)+amount(added));amount(after);
  return {node,before:n.stake,added,after,proof};
 });
}
export function applySupplement(s,tx,authorization,proofs){
 const rows=collateralRows(s,tx.get,proofs);
 const receipt={height:s.height,block:s.blockHash,decision:decisions[4].id,authorization,rows};
 const newSupply=amount(s.money.supply)+4491000000000n;assert(newSupply<=cap);
 for(const r of rows){
  const pos=s.centuryFunds.mainProgramme.warmupGrant.positions[r.node];
  pos.supplement=r.added;pos.remaining=String(amount(pos.remaining)+amount(r.added));
  s.money.nodes[r.node].stake=r.after;
 }
 terms(s).collateral={amount:'4491000000000',authorization,receipt:hash(receipt)};
 s.money.supply=String(newSupply);tx.set(supplementalKey,receipt);
 return s;
}
export const closeText='Authorize one atomic retirement of the original DueByte pilot series under decision 06. Preserve backing and historical issuance. Prohibit reuse.';
export function retirePilot(s,a,tx,authorization){
 const t=a.body.terms,h=tx.get(pilotHead);
 exact(t,['approval','series','head','holder','balances','reconciliation','claims','pendingIssues','unpaidRedemptions']);
 assert(!tx.get(retirementKey)&&!tx.get('reserve-sales/v1/head')&&!tx.get('reserve-sales/v1/policy'));
 assert(tx.get(seriesKey)?.id!==pilotSeries,'resolve exchange obligations first');
 const q=tx.get('operator-ballots/'+hex(t.approval)),title='Retire the original pilot series',text=closeText+' '+pilotSeries+' '+a.body.implementation;
 assert(q?.status==='adopted'&&q.id===t.approval&&q.proposal?.title===title&&q.proposal.text===text&&q.proposal.implementationHash===hash([title,text]),'separate retirement rule required');
 assert.equal(t.series,pilotSeries);assert.equal(t.head,hash(h));
 assert(h.issuedCents===1000&&h.reservedCents===1000&&!h.retiredCents);
 assert(t.claims===0&&t.pendingIssues===0&&t.unpaidRedemptions===0);
 assert(!/^0+$/.test(hex(t.reconciliation)));
 const keys=[pilotHolder,holderKey(pilotSeries,t.holder)],holders=keys.map(k=>tx.get(k));
 assert(keys[0]!==keys[1]&&holders[1]?.owner===t.holder);
 assert.equal(t.balances,hash(holders));
 assert(Array.isArray(a.holders)&&a.holders.length===2);
 for(const [i,v] of holders.entries()){
  assert(v.series===pilotSeries&&holderKey(pilotSeries,v.owner)===keys[i]&&!v.exchangeEligible&&v.availableCents===[900,100][i]);
  const consent={domain:'DUEBYTE_INFORMED_PILOT_RETIREMENT_V3',configHash:s.configHash,owner:v.owner,
    intendedAction:a.body,cents:v.availableCents,noReissue:true,noTransfer:true};
  verifyCollateralConsent(consent,a.holders[i],tx.get(credentialRecord(v.owner)));
 }
 const receipt={height:s.height,authorization,decision:decisions[5].id,approval:t.approval,series:pilotSeries,
  holder:t.holder,balances:t.balances,head:t.head,reconciliation:t.reconciliation,retiredCents:1000,outstandingCents:0};
 tx.set(retirementKey,receipt);
 tx.set(pilotHead,{...h,retiredCents:1000,outstandingCents:0,closure:hash(receipt)});
 holders.forEach((v,i)=>tx.set(keys[i],{...v,availableCents:0}));
 return s;
}
export function executeResolution(s,a,tx){
 if(a.type===prepare)return prepareRules(s,a,tx);
 exact(a,['type','body','approvals','consent',...(a.type===retire?['holders']:[])]);
 const authorization=authorized(s,a,tx);
 if(a.type===pledge){
  exact(a.body.terms,['roster','proofs','amount']);
  assert(a.body.terms.roster===grantTerms.roster&&a.body.terms.amount==='4491000000000');
  return applySupplement(s,tx,authorization,a.body.terms.proofs);
 }
 assert.equal(a.type,retire);
 return retirePilot(s,a,tx,authorization);
}
export function auditResolutions(records,s){
 const r=records.get(supplementalKey),g=s.centuryFunds?.mainProgramme?.warmupGrant;
 assert.equal(Boolean(r),!!extra(s));
 if(r){
  assert.equal(r.decision,decisions[4].id);assert.equal(r.authorization,terms(s).collateral.authorization);
  assert.equal(hash(r),terms(s).collateral.receipt);assert.equal(r.rows.length,11);
  assert.deepEqual(r.rows.map(row=>row.node),Object.keys(g.positions).sort());
  for(const [i,row] of r.rows.entries()){
   assert.equal(row.added,allocation(i));assert.equal(g.positions[row.node].supplement,row.added);
   assert.equal(amount(row.after)-amount(row.before),amount(row.added));
  }
 }else for(const pos of Object.values(g?.positions??{}))assert.equal(pos.supplement,undefined);
 const h=records.get(pilotHead),receipt=records.get(retirementKey);
 assert.equal(!!receipt,!!h?.retiredCents);
 if(receipt){
  assert.equal(h.closure,hash(receipt));assert.equal(h.issuedCents,1000);assert.equal(h.retiredCents,1000);
  assert.equal(h.outstandingCents,0);assert.equal(receipt.decision,decisions[5].id);
  assert.equal(records.get(pilotHolder).availableCents,0);assert.equal(records.get(holderKey(pilotSeries,receipt.holder)).availableCents,0);
  assert(!records.get('reserve-sales/v1/head')&&records.get(seriesKey)?.id!==pilotSeries);
 }
}
