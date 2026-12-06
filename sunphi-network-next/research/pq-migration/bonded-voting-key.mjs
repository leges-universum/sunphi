import assert from 'node:assert/strict';
import {createHash,createPublicKey,sign,verify} from 'node:crypto';
import {canonical,exact,integer,publicKey} from '../../checkpoint-trial/crypto.mjs';
import {consensusAddress} from '../../checkpoint-trial/consensus-context.mjs';

const prefix='bonded-voting-keys/v1/';
export const bindingKey=stable=>prefix+'validator/'+stable;
export const reverseKey=address=>prefix+'address/'+address;
const spkiPrefix=Buffer.from('30820532300b06096086480165030403110382052100','hex');
function rawKey(next){
  assert(typeof next==='string' && next.length===1752,'Invalid ML-DSA-44 voting key');
  const raw=Buffer.from(next,'base64');
  assert(raw.length===1312 && raw.toString('base64')===next,'Invalid voting key encoding');
  return raw;
}
export const votingAddress=next=>createHash('sha256').update(rawKey(next)).digest('hex').slice(0,40);
function challenge(configHash,validator,anchor,next){
  return Buffer.from(canonical({domain:'DUEBYTE_BONDED_VOTING_KEY_V1',configHash,validator,anchor,next}));
}
export function signJoin(configHash,action,signer){
  assert.equal(signer.asymmetricKeyType,'ml-dsa-44');
  const der=createPublicKey(signer).export({type:'spki',format:'der'});
  assert(der.subarray(0,spkiPrefix.length).equals(spkiPrefix));
  const next=der.subarray(spkiPrefix.length).toString('base64');
  const signature=sign(null,challenge(configHash,action.validator,action.anchor,next),signer);
  return {...action,votingKey:{next,signature:signature.toString('base64')}};
}
export function registerVotingKey(configHash,action,author,height,tx,founding){
  assert.equal(action.type,'JOIN_BONDED_VALIDATOR_V3');
  assert.equal(author,action.validator,'Stable validator authorization required');
  const {validator,anchor,votingKey}=action;
  publicKey(validator);integer(height,1);
  if(!votingKey){
    assert(founding.has(validator),'Confirm an ML-DSA-44 voting key with the updated Server');
    return;
  }
  exact(votingKey,['next','signature']);
  const {next,signature}=votingKey,raw=rawKey(next),address=votingAddress(next);
  assert(typeof signature==='string' && signature.length===3228);
  const sig=Buffer.from(signature,'base64');
  assert(sig.length===2420 && sig.toString('base64')===signature);
  const key=createPublicKey({key:Buffer.concat([spkiPrefix,raw]),type:'spki',format:'der'});
  assert(verify(null,challenge(configHash,validator,anchor,next),key,sig),'Invalid join key possession');
  if(founding.has(validator)){assert.equal(founding.get(validator),next);return;}
  assert(![...founding].some(([old,certified])=>[consensusAddress(old),votingAddress(certified)].includes(address)),
    'Voting address already certified');
  const previous=tx.get(bindingKey(validator)),owner=tx.get(reverseKey(address));
  if(previous){assert.equal(previous.next,next);assert.equal(owner,validator);return;}
  assert(!owner,'Voting key already bound');
  tx.set(bindingKey(validator),{next,height});
  tx.set(reverseKey(address),validator);
}
export function auditVotingKey(records,slot){
  if(!slot.startsWith(prefix))return false;
  const addressSlot=slot.startsWith(prefix+'address/');
  const value=records.get(slot),stable=addressSlot?value:slot.slice((prefix+'validator/').length);
  publicKey(stable);
  const info=records.get(bindingKey(stable));
  assert(info);exact(info,['next','height']);integer(info.height,1);
  const address=votingAddress(info.next);
  assert.equal(slot,addressSlot?reverseKey(address):bindingKey(stable));
  assert.equal(records.get(reverseKey(address)),stable);
  return true;
}
