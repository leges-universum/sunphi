// Translate Comet identities to the stable keys used by collateral and penalties.
// The caller supplies a previously authenticated authority snapshot for this handover.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {integer} from '../../checkpoint-trial/crypto.mjs';
import * as consensus from '../../checkpoint-trial/consensus-context.mjs';
import {verifyHandover} from './consensus-key-handover.mjs';
import {bindingKey,reverseKey} from './bonded-voting-key.mjs';

// Earlier packaged readers enforce this ordering but do not export their comparator.
const compareFaults = consensus.compareConsensusFaults ?? ((a,b) =>
  a.height-b.height || (a.address<b.address ? -1 : a.address>b.address ? 1 : 0) ||
  a.type-b.type || a.time-b.time || a.power-b.power || a.totalPower-b.totalPower);

export class BondedHandover {
  #previous = new Set();
  #successors = new Map();
  #keys = new Map();
  #activation;

  constructor(authority, certificate, approvedAt) {
    verifyHandover(authority, certificate, approvedAt);
    this.#activation = integer(certificate.body.updateHeight + 2, 3);
    for (const {previous, next} of certificate.body.seats) {
      const stable = consensus.consensusAddress(previous);
      const bytes = Buffer.from(next, 'base64');
      const successor = createHash('sha256').update(bytes).digest('hex').slice(0, 40);
      assert(!this.#previous.has(stable) && !this.#successors.has(successor), 'Duplicate validator address');
      this.#previous.add(stable);
      this.#successors.set(successor, stable);
      this.#keys.set(previous, bytes.toString('base64url'));
    }
    for (const address of this.#previous) assert(!this.#successors.has(address), 'Overlapping key epochs');
  }

  #stableAddress(address, signedHeight, get) {
    const successor = this.#successors.get(address);
    if (signedHeight < this.#activation) {
      assert(!successor, 'Successor key predates activation');
      return address;
    }
    assert(!this.#previous.has(address), 'Retired validator key');
    if(successor)return successor;
    const key=get?.(reverseKey(address));
    if(key){
      const binding=get(bindingKey(key));
      assert(binding && binding.height<=signedHeight,'Voting key predates admission');
      return consensus.consensusAddress(key);
    }
    return address;
  }

  collateralContext(context, applicationHeight, get) {
    integer(applicationHeight, 1);
    consensus.validateConsensusContext(context);
    const votes = context.votes.map(v => ({...v,address:this.#stableAddress(v.address, applicationHeight - 1,get)}))
      .sort((a, b) => a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
    const misbehavior = context.misbehavior.map(e => {
      assert(e.height < applicationHeight, 'Evidence must precede this block');
      return {...e,address:this.#stableAddress(e.address, e.height,get)};
    }).sort(compareFaults);
    return consensus.validateConsensusContext({round:context.round, votes, misbehavior});
  }

  // Comet applies updates decided at H to the voting set at H+2. Translating
  // also applies to a zero-power removal or to the readmission of a bonded seat.
  subsequentUpdates(updates, decisionHeight, get) {
    integer(decisionHeight, 1);
    assert(decisionHeight > this.#activation - 2, 'Use the handover at its own decision height');
    return updates.map(update => {
      const binding=this.#keys.has(update.key)?null:get?.(bindingKey(update.key));
      if(binding)assert(binding.height<=decisionHeight);
      const key = this.#keys.get(update.key) ?? (binding && Buffer.from(binding.next,'base64').toString('base64url'));
      assert(key, 'Bonded seat requires an enrolled consensus key');
      return {...update,type:'ml_dsa_44',key};
    });
  }
}
