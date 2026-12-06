// Packaged beside consensus-key-handover.mjs. The caller supplies the committed
// parent state and a transaction whose writes commit with the activation block.
import assert from 'node:assert/strict';
import {hash} from '../../checkpoint-trial/crypto.mjs';
import {credentialRecord,verifyEnrollment} from '../../checkpoint-trial/indexed-wallet-payment.mjs';
import {consensusHandoverContext,verifyHandover} from './consensus-key-handover.mjs';

export function ownerBundle(config,genesis,enrollments) {
  assert.equal(genesis.chain_id,config.chainId);
  assert.equal(hash(genesis.app_state),hash(config));
  assert(Array.isArray(enrollments) && enrollments.length===4,'Expected four founding wallets');
  const owners=new Set(), keys=new Set();
  for(const entry of enrollments) {
    verifyEnrollment(entry,config);
    const {author,action}=entry.body;
    assert(!owners.has(author) && !keys.has(action.key),'Duplicate wallet or signer');
    owners.add(author);
    keys.add(action.key);
  }
  const sorted=[...enrollments].sort((a,b)=>a.body.author<b.body.author?-1:1);
  return {domain:'DUEBYTE_FOUR_WALLET_HANDOVER_V1',network:config.chainId,
    genesisHash:hash(genesis),configHash:hash(config),enrollments:sorted};
}

export function applyOwnerHandover(config,genesis,parent,certificate,enrollments,height,tx) {
  assert.equal(height,parent.height+1,'Expected consecutive activation block');
  assert.equal(height,certificate.body.updateHeight,'Wrong wallet activation height');
  const context=consensusHandoverContext(config,genesis,parent);
  verifyHandover(context,certificate,parent.height);
  const bundle=ownerBundle(config,genesis,enrollments);
  assert.equal(certificate.body.ownerEnrollmentHash,hash(bundle),'Uncertified wallet bundle');
  const writes=new Map();
  for(const {body} of bundle.enrollments) {
    const {author,configHash,action:{algorithm,generation,key}}=body;
    const forward=credentialRecord(author), reverse='wallet-signer-owners/v1/'+hash(key);
    assert(!tx.get(forward) && !tx.get(reverse),'Wallet or signer already enrolled');
    writes.set(forward,{configHash,algorithm,generation,key});
    writes.set(reverse,author);
  }
  for(const [key,value] of writes) tx.set(key,value);
}
