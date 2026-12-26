import {full,stake} from '../full-stake.mjs';
// Private v10. Read only finalized state. No membership or deposit can be fabricated here.
import {consensusAddress} from '../consensus-context.mjs';

export function role(s,record,link,key,node,wholeVote=false){
 const rule=s.authority?.bondedAdmission,signer=record?.signing;
 if(!rule||!signer||signer.key!==key||record.node!==node||
    link?.address!==consensusAddress(key)||signer.jailed||signer.tombstoned||
    s.money.liability?.discipline?.[node]?.suspended||
    s.centuryFunds?.mainProgramme?.warmupGrant?.positions?.[node]?.retirement)return 'ineligible';
 const account=s.workerFunding?.accounts[node],bond=account?.votingBond;
 if(!account||record.owner!==account.owner||account.release||
    bond?.validator!==key||bond.heldMicro!==signer.bond)return 'ineligible';
 const floor=BigInt(rule.minimumMicro);
 if(floor<=0n||((wholeVote||full(s))?stake(s,node)<floor:BigInt(signer.bond)<floor||
    BigInt(account.depositedMicro)-BigInt(account.withdrawnMicro??'0')<floor))return 'shortfall';
 const roster=s.authority.posSlashing.voting;
 if(roster.validators.some(v=>v.key===key))return signer.removedHeight===null?'active':'ineligible';
 // A binding alone is not proof of past committee membership.
 if(!Number.isSafeInteger(signer.removedHeight)||signer.removedHeight<1||signer.removedHeight>s.height)return 'candidate';
 return 'returning';
}

// The caller iterates the authoritative committee, unexpired ready queue and
// already scheduled handoffs. Do not give a detached former signer a vote.
export function canVote(s,r,link,v,weight,wholeVote=false){
 if((wholeVote||!full(s))&&weight<BigInt(s.authority.bondedAdmission.minimumMicro))return false;
 const status=role(s,r,link,v.key,r.node,wholeVote);
 if(status==='active')return !v.standby;
 if(status!=='returning')return false;
 return v.standby===r.node||[s.authority.posSlashing.voting.pending,s.authority.posSlashing.voting.posNext]
    .some(plan=>plan?.validators.some(x=>x.key===v.key));
}

export function automaticReturn(s,record,link,worker,key){
 const p=s.authority?.posSlashing,anchor=p?.admissions?.anchor;
 if(!anchor||p.activation===null||s.height<p.activation||!p.voting||
    anchor.height>=s.height||s.height-anchor.height>32||
    s.money.nodes[worker.node]?.key!==worker.publicKey||
    role(s,record,link,key,worker.node)!=='returning')return null;
 if([p.voting.pending,p.voting.posNext].some(plan=>plan?.validators.some(m=>m.key===key)))return null;
 return {type:'JOIN_BONDED_VALIDATOR_V3',validator:key,anchor};
}
