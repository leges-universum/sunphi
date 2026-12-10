import assert from 'node:assert/strict';
import {exact, hash} from '../crypto.mjs';
import {MEMORIAL_V4_MICRO} from '../economic-policy-v3.mjs';

export const reservePolicy = Object.freeze({
  network: 'duebyte-trial-fresh-20261109-v45',
  configHash: '5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c',
  ballot: '548d0f10fd9bf75479e73e718bed3686c8c41b19b2232c937d60641635b302fd',
  digest: 'b79cc13c93141920d9f9bdd886497a5508284fb59c1d81ef3c9dd0f8b25e3241',
  company: 'dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es',
  investor: 'dbq1__E_vWWgOEFbpU1kdNiMJd9bYJp-nAtMf0Vfc2I8Cki4',
  amount: String(MEMORIAL_V4_MICRO)
});
export const CREDIT_FIRST_INVESTOR = 'CREDIT_FIRST_INVESTOR_RESERVE_V1';
export const BIND_TREASURY = 'BIND_ADOPTED_TREASURY_DESTINATIONS_V1';
const reserveOutput = hash([CREDIT_FIRST_INVESTOR, reservePolicy]);

export const treasuryDestinationTerms = Object.freeze({
  ballot:reservePolicy.ballot, company:reservePolicy.company, investor:reservePolicy.investor,
  investorAmountMicro:reservePolicy.amount,
  companyChallenge:'93b0ed188889bad91ef592f1b7417216b54193e3071f256bf4829c5ad3dcf57e',
  investorChallenge:'c171082a8eb37d4185fa4669230598cdc618f9032a575cefcd31622865bea332'
});
const destinations=treasuryDestinationTerms;
export const AUTO_FUND='ENABLE_EARLY_INVESTMENT_FUND_V1';
export const earlyFundTerms=Object.freeze({
  priorDecision:'f127e875ca58df703ddd6c63ef64e9796dd7423c7f1147474aa40a3c128a6d19',
  name:'Early Investment Fund',wallet:reservePolicy.investor,amountMicro:reservePolicy.amount,
  timing:'ordinary-issuance-activation',distribution:'standard-wallet-payments'
});
export function enableEarlyFund(s,decision,prior){
  assert.equal(s.configHash,reservePolicy.configHash);
  assert.equal(prior?.id,earlyFundTerms.priorDecision);assert.equal(prior.status,'adopted');
  const p=s.centuryFunds.mainProgramme;
  assert.deepEqual(p.treasuryDestinations,destinations);
  assert(!p.activation&&!p.firstInvestorCredit&&!p.earlyFundDecision&&s.money.time<p.body.start,'requires pre-launch adoption');
  assert(!s.nativeContracts&&!s.economicPreparation.memorial.pending&&s.economicPreparation.memorial.sequence===0);
  assert.match(decision,/^[0-9a-f]{64}$/);
  p.earlyFundDecision=decision;
  return s;
}
export function fundAtLaunch(s){
  const p=s.centuryFunds.mainProgramme;
  assert(p.earlyFundDecision&&p.activation.height===s.height&&s.money.time>=p.body.start);
  assert.deepEqual(p.treasuryDestinations,destinations);
  return allocateReserve(s);
}

function checkDecision(s,ballot){
  assert.equal(s.configHash,reservePolicy.configHash);
  assert.equal(ballot?.id,reservePolicy.ballot);
  assert.equal(ballot.status,'adopted');
  assert.equal(hash([ballot.original.title,ballot.original.text]),reservePolicy.digest);
  assert.equal(ballot.proposal.implementationHash,reservePolicy.digest);
}

// Applied only by adoption of the executable financial proposal.
export function bindTreasuryDestinations(s,action,ballot){
  exact(action,['type']);assert.equal(action.type,BIND_TREASURY);
  checkDecision(s,ballot);
  const p=s.centuryFunds?.mainProgramme;
  assert(p,'ordinary programme has not been prepared');
  if(p.treasuryDestinations){assert.deepEqual(p.treasuryDestinations,destinations);return s;}
  assert(!s.nativeContracts && !s.economicPreparation.memorial.pending &&
    s.economicPreparation.memorial.sequence===0,'prior rights require reconciliation');
  assert.equal(s.centuryFunds.manifest.memorial.totalMicro,reservePolicy.amount);
  p.treasuryDestinations={...destinations};
  return s;
}

export function auditFirstInvestorReserve(s) {
  const programme = s.centuryFunds?.mainProgramme;
  if(programme?.treasuryDestinations)assert.deepEqual(programme.treasuryDestinations,destinations);
  if (!programme?.firstInvestorCredit) return;
  assert.equal(s.configHash, reservePolicy.configHash);
  const receipt = programme.firstInvestorCredit;
  exact(receipt, ['height', 'output']);
  assert(Number.isSafeInteger(receipt.height) && receipt.height >= programme.activation.height && receipt.height <= s.height);
  assert.equal(receipt.output, reserveOutput);
  if(programme.earlyFundDecision){
    assert.equal(receipt.height,programme.activation.height);
    assert(s.economicPreparation.memorial.transferred);
    assert.equal(s.economicPreparation.memorial.balanceMicro,'0');
  }else assert.deepEqual(s.money.outputs[reserveOutput], {
    owner: reservePolicy.investor, value: reservePolicy.amount, unlock: Number.MAX_SAFE_INTEGER
  }, 'investor reserve must remain locked pending the investment closing');
  assert(!s.nativeContracts && !s.economicPreparation.memorial.pending, 'overlapping legacy rights');
}

// Invoked in the regular atomic transaction frame. The ballot comes from the
// authenticated store. No caller supplies an amount, beneficiary or UTXO.
export function creditFirstInvestorReserve(s, action, ballot, author) {
  exact(action, ['type']);
  assert.equal(action.type, CREDIT_FIRST_INVESTOR);
  assert.equal(author, reservePolicy.investor, 'the designated custodian must request the restricted credit');
  checkDecision(s,ballot);
  const programme = s.centuryFunds?.mainProgramme;
  assert(programme?.activation && s.money.time >= programme.body.start, 'ordinary issuance is pending');
  assert.deepEqual(programme.treasuryDestinations,destinations,'the network must bind both destinations before credit');
  if(programme.earlyFundDecision)assert(programme.firstInvestorCredit,'automatic funding required at launch');
  return allocateReserve(s);
}
function allocateReserve(s){
  const programme=s.centuryFunds.mainProgramme;
  if (programme.firstInvestorCredit) {
    auditFirstInvestorReserve(s);
    return s;
  }
  const {memorial, planHash} = s.economicPreparation;
  const allocation = s.centuryFunds.manifest.memorial;
  assert(!s.nativeContracts && memorial.sequence === 0 && !memorial.pending, 'prior rights require reconciliation');
  assert(memorial.issued && !memorial.transferred && memorial.balanceMicro === reservePolicy.amount, 'allocation unavailable');
  assert.equal(allocation.totalMicro, reservePolicy.amount);
  const source = hash({domain:'ISSUE_CENTURY_FUNDS_V1', configHash:s.configHash, planHash, kind:'memorial'});
  assert.deepEqual(s.money.outputs[source], {owner:allocation.account, value:reservePolicy.amount, unlock:0}, 'full source required');
  assert(!s.money.outputs[reserveOutput], 'reserve output collision');
  s.money.outputs[source] = {owner:allocation.account, value:'0', unlock:0};
  s.money.outputs[reserveOutput] = {owner:reservePolicy.investor, value:reservePolicy.amount, unlock:programme.earlyFundDecision?0:Number.MAX_SAFE_INTEGER};
  programme.firstInvestorCredit = {height:s.height, output:reserveOutput};
  memorial.balanceMicro = '0';
  memorial.transferred = true;
  auditFirstInvestorReserve(s);
  return s;
}
