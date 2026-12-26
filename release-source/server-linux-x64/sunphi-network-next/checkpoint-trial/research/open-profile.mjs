import {hash} from '../crypto.mjs';
export const trialConfig=Object.freeze({chainId:'duebyte-rotation-lab-v11',ballotRules:'STRICT_MAJORITY_OF_OPENING_WEIGHT_V1',validatorRoles:'ACTIVE_AND_RETURNING_V1',provenFaultBps:10000,
 draw:'DKG_BLS_9_13_V1',seats:13,capacity:1024,interval:12,rewardPolicy:'PROGRESSIVE_DAILY_AFTER_ROUND_V3',
 registrationSpacing:45,registrationBacklog:32});
const pin=hash(trialConfig);
// Same genesis inputs as v45, with a separate chain ID for full wallet tests.
const walletLab='ffafa8b13dcd0bd82fdfa882a03c512c2d3a1f0dd1b56a0b28ed9063b5fd65ed';
export const openProfile=s=>s?.configHash===pin||s?.configHash===walletLab;
export const registrationNetwork=h=>h===walletLab?'duebyte-trial-open-registration-v1':trialConfig.chainId;
