import assert from 'node:assert/strict';
import {hash} from '../../checkpoint-trial/crypto.mjs';
import {validatorSet} from '../../checkpoint-trial/validator-authority.mjs';
import {BondedHandover} from './bonded-handover.mjs';
import {consensusHandoverContext,handoverChanges,verifyHandover} from './consensus-key-handover.mjs';
import {ownerBundle,applyOwnerHandover} from './owner-handover.mjs';
import {bindingKey,registerVotingKey} from './bonded-voting-key.mjs';

export class BoundedKeyHandover {
  #certificate;
  #authority;
  #entries;
  #bonded;
  #successorKeys;
  constructor(authority,certificate,entries,approvedAt) {
    verifyHandover(authority,certificate,approvedAt);
    const bundle=ownerBundle(authority.config,authority.genesis,entries);
    assert.equal(certificate.body.ownerEnrollmentHash,hash(bundle),'Unexpected owner enrollment set');
    this.#certificate=structuredClone(certificate);
    this.#authority=structuredClone(authority);
    this.#entries=structuredClone(entries);
    this.#bonded=new BondedHandover(authority,certificate,approvedAt);
    this.#successorKeys=new Map(certificate.body.seats.map(({previous,next})=>[previous,next]));
  }

  async walletVoteKeys(chain,height,members,lookup) {
    assert.equal(chain,this.#certificate.body.network);
    assert(Number.isSafeInteger(height) && height>0);
    if(height<this.#certificate.body.updateHeight+2)return members;
    const keys=[];
    for(const {key} of members){
      const binding=this.#successorKeys.has(key)?null:await lookup(key);
      if(binding)assert(binding.height<=height);
      const mlDsa44=this.#successorKeys.get(key)??binding?.next;
      assert(mlDsa44,'Missing certified consensus key for this validator');
      keys.push({key,mlDsa44});
    }
    return keys;
  }

  usesVotingKeys(height){return height>=this.#certificate.body.updateHeight;}
  foundingKey(stable){return this.#successorKeys.get(stable);}
  canSchedule(stable,height,get){
    return !this.usesVotingKeys(height)||this.#successorKeys.has(stable)||!!get(bindingKey(stable));
  }
  registerJoin(state,action,author,tx){
    return registerVotingKey(state.configHash,action,author,state.height,tx,this.#successorKeys);
  }

  onBlockStart(config,parent,height,tx) {
    const decision=this.#certificate.body.updateHeight;
    if(height!==decision-1 && height!==decision)return;
    const context=consensusHandoverContext(config,this.#authority.genesis,parent);
    assert.equal(context.generation,this.#authority.generation,'Committee generation changed');
    assert.equal(validatorSet(context.members).hash,this.#certificate.body.previousSetHash,'Committee changed');
    const voting=parent.authority.posSlashing?.voting??parent.authority;
    assert(!voting.pending && !voting.posNext,'Conflicting scheduled committee change');
    if(height===decision){
      applyOwnerHandover(config,this.#authority.genesis,parent,this.#certificate,this.#entries,height,tx);
    }
  }

  collateralRequest(request,get) {
    if(!request.consensus || request.height<this.#certificate.body.updateHeight+2)return request;
    return {...request,consensus:this.#bonded.collateralContext(request.consensus,request.height,get)};
  }

  finalizeUpdates(height,updates,get) {
    if(height<=this.#certificate.body.updateHeight)
      return handoverChanges(this.#authority,this.#certificate,height,updates);
    return {updates:this.#bonded.subsequentUpdates(updates,height,get)};
  }
}
