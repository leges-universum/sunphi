import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {networkPin,policy as voting} from './adopted-voting.mjs';
export const topic='99331b8be292afb549e4a2bfdff42f63c62d4f692981448e6e9ef433b177f9e8';
export const priorWindow='aabcee4ddc637630f4419abf3b6aaeba13fd5d742d38dd245925e6f45219142d';
export const terms=Object.freeze({
 title:'Keep server registration open with one admission every 45 blocks',
 text:'On approval, continuous server registration starts automatically in the same transaction on this network. It replaces the exhausted registration window of sequence 3. No further vote, manual switch or future activation height is required. The first eligible server may register immediately. Admit at most one eligible server every 45 committed blocks. Keep up to 32 distinct pending server keys in first-in, first-out order. Repeated requests retain their place. A full queue grants no position. Server retries automatically. Home shows the verified position when available. Registration requires no collateral. Linking a wallet requires both the server signature and the wallet owner’s confirmation. Registration gives no voting power or validator seat. Preserve balances, history, existing registrations, wallet links, collateral requirements, rewards, penalties and validator selection. This decision moves no funds.'
});
export const digest=hash([terms.title,terms.text]);
export const chain='duebyte-trial-fresh-20261109-v45';
export const permanent=Object.freeze({domain:'DUEBYTE_OPEN_REGISTRATION_V1',network:chain,configHash:networkPin,spacing:45,limit:32,decision:topic,wording:digest,previous:priorWindow});
const policyId=hash(permanent);
export function continuous(s,head){
 if(s.configHash!==networkPin||head?.policy?.domain!==permanent.domain)return false;
 assert.equal(head.id,policyId);
 assert.deepEqual(head.policy,permanent);
 return true;
}
export function approved(r){
 return r?.id===topic&&r.proposal?.implementationHash===digest&&r.proposal.title===terms.title&&r.proposal.text===terms.text;
}
export function enact(s,r,tx,config){
 if(s.configHash!==networkPin||!approved(r))return true;
 const key='server-enrollment/head',h=tx.get(key);
 if(config.chainId!==chain||r.status!=='open'||!r.original||r.proposal.change||r.proposal.slate||
    hash(r.closurePolicy??null)!==hash(voting)||!s.rewards||h?.id!==priorWindow||hash(h.policy)!==priorWindow||
    h.count!==h.policy.limit||s.height<=h.policy.expires)return false;
 tx.set(key,{id:policyId,policy:{...permanent},count:0,next:s.height,queue:[]});
 return true;
}
