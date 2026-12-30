import assert from 'node:assert/strict';
import {exact,hash,hex,integer} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {credentialRecord,verifyCollateralConsent} from '../indexed-wallet-payment.mjs';
import {rewardAccountKey} from './bounded-reward-registry.mjs';
import {ballotKey} from './operator-ballots.mjs';
import {grantTerms,checkGrantPacket} from './warmup-collateral-consent.mjs';

export const postGrant='POST_WARMUP_COLLATERAL_V1';
export const grantTotal=11n*BigInt(grantTerms.grantMicro);
export const grantReceipt='warmup-grant/'+grantTerms.decision;
export const grantAccount=node=>'warmup-grant/node/'+hex(node);
export function auditCollateralGrant(records,s){
  const header=s.centuryFunds?.mainProgramme?.warmupGrant;
  const receipt=records.get(grantReceipt);
  if(!header){assert(!receipt);return;}
  assert.equal(header.receiptHash,hash(receipt));
  assert.equal(header.decision,grantTerms.decision);assert.equal(header.amount,String(grantTotal));
  assert.equal(receipt.total,header.amount);assert.equal(receipt.credits.length,11);
  assert.equal(hash(receipt.credits.map(r=>r.node)),hash(Object.keys(header.positions).sort()));
  const paid=new Map();
  for(const [key,r] of records){
    if(!key.startsWith('warmup-grant/release/'))continue;
    assert((header.positions[r.node]??s.workerFunding?.accounts[r.node]?.closed)?.retirement);assert.equal(r.source,grantTerms.decision);
    const seq=Number(key.split('/').at(-1));integer(seq,1);
    assert.equal(key,'warmup-grant/release/'+r.node+'/'+seq);
    assert(seq<=(header.positions[r.node]??s.workerFunding?.accounts[r.node]?.closed).retirement.sequence);
    const net=r.outputs.reduce((sum,o)=>sum+amount(o.value),0n);
    assert.equal(amount(r.stakeBefore)-amount(r.stakeAfter),net);
    for(const o of r.outputs){
      const retired=(header.positions[r.node]??s.workerFunding?.accounts[r.node]?.closed).retirement;
      assert(['grant','operator'].includes(o.source));
      assert.equal(o.owner,o.source==='grant'?retired.beneficiary:retired.fundingOwner);
      if(o.source==='grant')paid.set(r.node,(paid.get(r.node)??0n)+amount(o.value));
    }
  }
  for(const c of receipt.credits){
    assert.deepEqual(records.get(grantAccount(c.node)),c);
    const pos=header.positions[c.node];
    assert.equal(pos.beneficiary,c.beneficiary);assert.equal(pos.original,grantTerms.grantMicro);
    assert.equal(amount(c.stakeAfter)-amount(c.stakeBefore),amount(pos.original));
    assert.equal(amount(pos.paid),paid.get(c.node)??0n);
    assert.equal(amount(pos.original)+amount(pos.supplement??'0'),amount(pos.remaining)+amount(pos.paid)+amount(pos.loss)+amount(pos.transferredMicro??'0'));
    if(pos.transferredMicro!==undefined){
      const f=s.workerFunding.accounts[c.node];
      assert(s.workerFunding.unified&&pos.remaining==='0'&&f.owner===pos.beneficiary);
      assert(amount(f.depositedMicro)>=amount(pos.openingMicro)+amount(pos.transferredMicro));
    }
    assert(amount(pos.remaining)<=amount(s.money.nodes[c.node].stake));
    if(pos.retirement)assert.equal(s.money.nodes[c.node].tier,'0');
  }
}

// Called in one authenticated execution frame. All authorizations are checked
// before updating balances. The execution engine commits or rolls back the frame.
export function postCollateralGrant(s,a,tx,reference){
  exact(a,['type','decision','qualification','lastHeight','witnesses']);
  assert.equal(a.type,postGrant);
  hex(a.qualification);
  integer(a.lastHeight,1);
  assert(a.lastHeight>=s.height&&a.lastHeight<=s.height+250,'allocation signing window');
  assert.equal(a.decision,grantTerms.decision);
  assert.equal(s.configHash,grantTerms.configHash);
  const ballot=tx.get(ballotKey(a.decision));
  assert.equal(ballot?.id,a.decision);
  assert.equal(ballot.status,'adopted');
  assert.equal(ballot.proposal.implementationHash,grantTerms.terms);
  assert.equal(hash([ballot.proposal.title,ballot.proposal.text]),grantTerms.terms);
  const programme=s.centuryFunds.mainProgramme;
  assert(programme&&!programme.activation&&s.money.time<programme.body.start,'pre-launch only');
  assert(!programme.warmupGrant&&!tx.get(grantReceipt),'grant already posted');
  const cap=amount(s.centuryFunds.manifest.warmup.totalMicro);
  const pilot=amount(s.centuryWarmup.fundedMicro);
  assert.equal(cap,10000000000000n);
  assert.equal(pilot,amount(programme.body.baseline.partialWarmupMicro));
  const future=cap-pilot-grantTotal;
  assert(future>=0n);
  const supply=amount(String(amount(s.money.supply)+grantTotal));
  assert(supply<=amount(s.economicPreparation.plan.capMicro));
  const account=id=>tx.get(rewardAccountKey(id));
  checkGrantPacket(a.witnesses,id=>s.money.nodes[id],account,
    owner=>tx.get(credentialRecord(owner)),verifyCollateralConsent);
  const credits=a.witnesses.map(({node})=>{
    assert(!tx.get(grantAccount(node)),'existing collateral grant record');
    const worker=s.money.nodes[node],beneficiary=account(node).payouts[0].wallet;
    const stakeAfter=String(amount(worker.stake)+BigInt(grantTerms.grantMicro));
    amount(stakeAfter);
    return {node,beneficiary,stakeBefore:worker.stake,stakeAfter,credit:grantTerms.grantMicro};
  });
  const positions={};
  for(const row of credits){
    const worker=s.money.nodes[row.node];
    worker.stake=row.stakeAfter;
    if(s.money.liability?.consents[row.node]&&!s.money.liability.discipline[row.node]?.suspended&&
       amount(worker.tier)>0n&&!s.workerFunding?.accounts[row.node]?.release){
      worker.tier='40000000000';
    }
    tx.set(grantAccount(row.node),row);
    positions[row.node]={beneficiary:row.beneficiary,original:row.credit,
      remaining:row.credit,paid:'0',loss:'0',retirement:null};
  }
  const receipt={decision:a.decision,qualification:a.qualification,height:integer(s.height,1),block:hex(s.blockHash),
    reference:hex(reference),total:String(grantTotal),future:String(future),credits};
  tx.set(grantReceipt,receipt);
  programme.warmupGrant={decision:a.decision,receiptHash:hash(receipt),amount:String(grantTotal),positions};
  s.money.supply=String(supply);
  return s;
}
