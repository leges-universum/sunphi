import assert from 'node:assert/strict';
import {amount} from '../payment-model.mjs';
import {lockedSupport} from '../support-accounting.mjs';

export const grantPosition=(s,node)=>s.centuryFunds?.mainProgramme?.warmupGrant?.positions?.[node]??s.workerFunding?.accounts?.[node]?.closed;
export const grantBalance=(s,node)=>amount(grantPosition(s,node)?.remaining??'0');
const positive=x=>x>0n?x:0n;
const min=(a,b)=>a<b?a:b;

// Payment holds for other assignments and the consensus bond stay encumbered.
// Called after release of the faulting assignment and before its stake debit.
export function chargePaymentPenalty(s,id,node,penalty){
  const position=grantPosition(s,id);
  if(!position)return;
  const reserve=lockedSupport(s,id)+amount(node.consensusHeld)+amount(node.taskHeld);
  const remaining=amount(position.remaining);
  const freePersonal=positive(amount(node.stake)-remaining-reserve);
  const grantLoss=min(remaining,positive(penalty-freePersonal));
  position.remaining=String(remaining-grantLoss);
  position.loss=String(amount(position.loss)+grantLoss);
  assert.equal(amount(position.original)+amount(position.supplement??'0'),amount(position.remaining)+amount(position.paid)+amount(position.loss)+amount(position.transferredMicro??'0'));
}

// Consensus unbonding and open payment assignments contribute their actual
// locked balances. Prior third-party grants keep their separately recorded claim.
export function retirementAvailability(s,id){
  const n=s.money.nodes[id],position=grantPosition(s,id),fund=s.workerFunding?.accounts[id];
  assert(position?.retirement&&fund,'registered retirement required');
  const stake=amount(n.stake),thirdParty=lockedSupport(s,id);
  const held=amount(n.consensusHeld)+amount(n.taskHeld);
  const remaining=amount(position.remaining);
  const personal=positive(stake-thirdParty-remaining);
  const freePersonal=positive(personal-held);
  const freeGrant=min(remaining,positive(stake-thirdParty-held-freePersonal));
  return {thirdParty,held,freePersonal,freeGrant};
}
