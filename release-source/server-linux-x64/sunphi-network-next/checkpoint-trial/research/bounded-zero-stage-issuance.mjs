import {terms as revision,extra as supplemental,credited as additional,checkRules} from './issuance-v3.mjs';
import {pledge,award} from './issuance-v3.mjs';
// Production issuance is restricted to the already admitted terminal pilot.
// This gate supplements controller signatures, supply pins and replay checks.
import assert from 'node:assert/strict';
import {amount} from '../payment-model.mjs';
import {auditZeroStage,guardZeroStageAction} from '../zero-stage.mjs';
import {zeroStageProposal,terminalPilot} from './zero-stage-plan.mjs';
import {ZERO_STAGE_CEILING_MICRO,ISSUE_FOUNDER_ADVANCE} from '../founder-advance-policy.mjs';
import {calendarSource,calendarSourceCeiling} from './calendar-service-custody.mjs';
import {supportIssued} from '../support-accounting.mjs';
import {fixedFundTotal} from './main-programme-transition.mjs';
import {START} from './calendar-node-emission-policy.mjs';

export const ZERO_STAGE_MINTS=Object.freeze([
 'ISSUE_CENTURY_WARMUP_TRANCHE_V1',ISSUE_FOUNDER_ADVANCE,'OPEN_COLLATERAL_SUPPORT_V1'
]);
import {prelaunchCollateral} from '../century-issuance.mjs';
import {postGrant,grantTotal} from './warmup-collateral-grant.mjs';
export function productionIssuanceLimit(s,a,{at=s.money.time}={}){
 if(a?.type===pledge){assert(revision(s)&&at<START&&!supplemental(s));return 10001000000000n;}
 if(!a&&revision(s)&&at>=START){
  const n=calendarSourceCeiling(s,at);
  return fixedFundTotal(s)+supportIssued(s)+n+award(n);
 }
 if(a?.type===postGrant){assert(s.centuryFunds?.mainProgramme&&!s.centuryFunds.mainProgramme.activation&&!s.centuryFunds.mainProgramme.warmupGrant&&at<START);return amount(s.centuryFunds.execution.issuedMicro)+supportIssued(s)+calendarSourceCeiling(s,at)+grantTotal;}
 if(a===null&&calendarSource(s))return (s.centuryFunds?.mainProgramme&&at>=START?fixedFundTotal(s):amount(s.centuryFunds?.execution?.issuedMicro??'0')+prelaunchCollateral(s))+supportIssued(s)+calendarSourceCeiling(s,at);
 if(!ZERO_STAGE_MINTS.includes(a?.type))return 0n;
 const b=s.centuryFunds?.zeroStage?.body;
 assert(b&&terminalPilot(b.settings),'issuance forbidden: terminal pilot admission required');
 auditZeroStage(s);guardZeroStageAction(s,a);
 const p=zeroStageProposal({configHash:b.configHash,root:b.observedRoot,height:b.observedHeight,workers:b.workers,settings:b.settings}).body;
 assert(amount(p.totalInitialMicro)<=amount(ZERO_STAGE_CEILING_MICRO),'zero-stage issuance ceiling');
 return amount(p.totalInitialMicro);
}
