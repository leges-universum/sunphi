// Immutable reference to the adopted revision, not its original community filing.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
export const decision='998d96986a77f70e2f86de9ca6b4eb0839feb7fd6a9fbad3ae02419e30c99dc2';
export const wording='3b16256c31371ed2ecc22ccd9b3bdc43e11ab33ca5ac421f1819ae99ee5d8582';
const recordHash='8223cfc2bc24494a78d07dc49b02ce5e0ceecd3d3654eabec0444b37008312f6';
export const networkPin='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c';
export const policy=Object.freeze({rule:'STRICT_MAJORITY_OF_OPENING_WEIGHT_V1',decision,wording,height:374941});
export function adopted(s,get){
 if(s.configHash!==networkPin||!(s.height>policy.height))return false;
 const r=get('operator-ballots/'+decision);
 return r?.status==='adopted'&&r.id===decision&&r.earlyClosure?.height===policy.height&&
  r.proposal.implementationHash===wording&&hash([r.proposal.title,r.proposal.text])===wording&&hash(r)===recordHash;
}
export function winner(r){
 const yes=BigInt(r.yes),no=BigInt(r.no),total=BigInt(r.total);
 assert(yes>=0n&&no>=0n&&total>0n&&yes+no<=total);
 return 2n*yes>total?'yes':2n*no>total?'no':null;
}
