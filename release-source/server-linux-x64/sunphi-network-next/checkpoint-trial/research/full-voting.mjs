import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {network} from '../full-stake.mjs';
import {adopted,policy} from './adopted-voting.mjs';

export const basis='FULL_CONFIRMED_NODE_STAKE_V1';
export const terms=Object.freeze({
 title:'Count all confirmed validator collateral equally in voting',
 text:'On duebyte-trial-fresh-20261109-v45, approval immediately replaces the personal contribution limit for every ballot opened thereafter. Count each serving validator once, including those waiting for their turn. Each must meet the current minimum with its own full confirmed node collateral and have a valid voting bond. Keep all other eligibility and sanction checks. Each ΦX in confirmed node stake carries one ΦX of voting weight regardless of source. Sum eligible stakes by owner. Do not deduct support or initial stake, cap by deposits or bond, count holds twice, add outside escrow or apply reward multipliers. Freeze owners, weights and total at opening. Existing and closed ballots retain their snapshots. More than 50% of all eligible opening weight for one option closes voting automatically. No other changes to voting, block signing, rewards, withdrawals or penalties.'
});
export const wording=hash([terms.title,terms.text]);
export function enactVoting(s,r,h,get){
 if(s.configHash!==network||r.proposal.implementationHash!==wording)return true;
 if(h.votingBasis||!r.original||r.proposal.change||r.proposal.slate||r.status!=='open'||
    r.proposal.title!==terms.title||r.proposal.text!==terms.text||
    hash(r.closurePolicy??null)!==hash(policy)||!adopted(s,get))return false;
 h.votingBasis={basis,wording,decision:r.id,height:s.height};
 return true;
}
export function fullVoting(s,get){
 if(s.configHash!==network)return false;
 const p=get('operator-ballots/head')?.votingBasis;
 if(!p)return false;
 const r=get('operator-ballots/'+p.decision);
 assert(p.basis===basis&&p.wording===wording&&Number.isSafeInteger(p.height)&&p.height<=s.height&&
  r?.id===p.decision&&r.status==='adopted'&&r.proposal.implementationHash===wording&&
  r.proposal.title===terms.title&&r.proposal.text===terms.text&&r.openHeight<=p.height&&
  hash(r.closurePolicy)===hash(policy)&&adopted(s,get),'Invalid voting basis');
 return true;
}
