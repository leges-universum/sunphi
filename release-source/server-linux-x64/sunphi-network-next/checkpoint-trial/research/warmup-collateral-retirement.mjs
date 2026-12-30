import assert from 'node:assert/strict';
import {exact,hash,hex,integer,verify} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {rewardAccountKey} from './bounded-reward-registry.mjs';
import {grantTerms} from './warmup-collateral-consent.mjs';
import {grantPosition,retirementAvailability} from './warmup-grant-principal.mjs';

export const retireGrant='RETIRE_WARMUP_COLLATERAL_NODE_V1';
export const releaseGrant='RELEASE_RETIRED_WARMUP_COLLATERAL_V1';
export function beginRetirement(s,a,tx,reference){
  exact(a,['type','body','signature']);
  const b=a.body;
  exact(b,['domain','configHash','decision','node','beneficiary','registrationSequence','notBefore','expires']);
  assert.equal(a.type,retireGrant);assert.equal(b.domain,retireGrant);
  assert.equal(b.configHash,s.configHash);assert.equal(b.decision,grantTerms.decision);
  const id=hex(b.node),account=tx.get(rewardAccountKey(id)),funding=s.workerFunding?.accounts[id];
  const position=grantPosition(s,id)??(s.workerFunding?.unified&&funding?.owner===b.beneficiary&&funding.initialStakeMicro!==undefined
    ? {original:'0',remaining:'0',paid:'0',loss:'0',beneficiary:b.beneficiary}:null);
  assert(position&&!position.retirement,'active collateral grant required');
  assert(account?.kind==='worker'&&account.sequence===b.registrationSequence);
  assert.deepEqual(account.payouts,[{wallet:b.beneficiary,weight:1}]);
  integer(b.notBefore,1);integer(b.expires,b.notBefore+1);
  assert(b.expires-b.notBefore<=600&&s.money.time>=b.notBefore&&s.money.time<b.expires);
  assert(verify(b,a.signature,account.management),'registered operator retirement signature required');
  const fund=s.workerFunding.accounts[id];
  assert(fund&&!fund.release,'resolve the active owner withdrawal before retirement');
  if(!grantPosition(s,id))fund.closed=position;
  position.retirement={height:s.height,block:hex(s.blockHash),ref:hex(reference),beneficiary:b.beneficiary,
    fundingOwner:fund.owner,registrationSequence:account.sequence,sequence:0};
  s.money.nodes[id].tier='0';
  return s;
}

export function releaseRetired(s,a,tx,reference){
  exact(a,['type','decision','node','sequence']);
  assert.equal(a.type,releaseGrant);assert.equal(a.decision,grantTerms.decision);
  const id=hex(a.node),p=grantPosition(s,id),r=p?.retirement;
  assert(r&&integer(a.sequence,1)===r.sequence+1,'retirement payout already used or out of sequence');
  const n=s.money.nodes[id],fund=s.workerFunding.accounts[id];
  assert(n.tier==='0'&&fund.owner===r.fundingOwner&&!fund.release);
  const {freePersonal,freeGrant,thirdParty,held}=retirementAvailability(s,id);
  const outstanding=amount(fund.depositedMicro)-amount(fund.withdrawnMicro);
  const own=freePersonal<outstanding?freePersonal:outstanding;
  assert(own+freeGrant>0n,'no undisputed remaining principal');
  const receiptKey='warmup-grant/release/'+id+'/'+a.sequence;
  assert(!tx.get(receiptKey));
  const outputs=[];
  for(const [source,owner,value] of [['operator',r.fundingOwner,own],['grant',r.beneficiary,freeGrant]]){
    if(!value)continue;
    const output=hash([releaseGrant,s.configHash,a.decision,id,a.sequence,source]);
    assert(!s.money.outputs[output]);s.money.outputs[output]={owner,value:String(value),unlock:0};
    outputs.push({source,owner,value:String(value),output});
  }
  const before=n.stake;
  n.stake=String(amount(before)-own-freeGrant);fund.withdrawnMicro=String(amount(fund.withdrawnMicro)+own);
  p.remaining=String(amount(p.remaining)-freeGrant);p.paid=String(amount(p.paid)+freeGrant);
  r.sequence=a.sequence;
  tx.set(receiptKey,{source:grantTerms.decision,node:id,beneficiary:r.beneficiary,outputs,
    height:s.height,block:hex(s.blockHash),reference:hex(reference),consensusHeld:n.consensusHeld,
    taskHeld:n.taskHeld,held:String(held),thirdParty:String(thirdParty),grantLoss:p.loss,
    stakeBefore:before,stakeAfter:n.stake,remainingGrant:p.remaining});
  return s;
}
