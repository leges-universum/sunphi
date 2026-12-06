// Offline preparation and verification. Callers provide the already authenticated
// chain, prior roster and governance generation; a certificate cannot supply them.
import assert from 'node:assert/strict';
import {createPublicKey, verify} from 'node:crypto';
import {canonical, exact, hash, integer} from '../../checkpoint-trial/crypto.mjs';
import {validatorSet, validatorQuorum} from '../../checkpoint-trial/validator-authority.mjs';
import {posVotingAuthority} from '../../checkpoint-trial/research/pos-authority-transition.mjs';

const spkiPrefix = Buffer.from('30820532300b06096086480165030403110382052100', 'hex');
const domain = 'DUEBYTE_CONSENSUS_KEY_HANDOVER_V1';
const ownerHandoverDomain = 'DUEBYTE_CONSENSUS_AND_OWNER_HANDOVER_V2';

export function consensusHandoverContext(config, genesis, parentState) {
  assert.equal(parentState.configHash, hash(config));
  const voting = posVotingAuthority(parentState.authority);
  return {config, genesis, members: voting.validators, generation: voting.generation};
}

function decode(value, length) {
  assert(typeof value === 'string' && value.length === 4 * Math.ceil(length / 3));
  const raw = Buffer.from(value, 'base64');
  assert(raw.length === length && raw.toString('base64') === value, 'Invalid encoding');
  return raw;
}

export function handoverBody({config, genesis, members, generation}, replacements, updateHeight, ownerEnrollmentHash) {
  integer(generation, 0);
  integer(updateHeight, 1);
  assert.equal(genesis.chain_id, config.chainId);
  assert.equal(hash(genesis.app_state), hash(config));
  const set = validatorSet(members);
  assert.equal(set.version, 2, 'Expected weighted validator authority');
  assert.equal(replacements.length, members.length);
  const oldKeys = new Set(members.map(member => member.key));
  const newKeys = new Set();
  const seats = replacements.map(row => {
    exact(row, ['previous', 'next']);
    assert(oldKeys.delete(row.previous), 'Unknown or duplicate prior seat');
    decode(row.next, 1312);
    assert(!newKeys.has(row.next), 'Duplicate successor');
    newKeys.add(row.next);
    return {previous: row.previous, next: row.next};
  }).sort((a, b) => a.previous < b.previous ? -1 : 1);
  const body = {domain, network:config.chainId, genesisHash:hash(genesis), configHash:hash(config),
    generation, previousSetHash:set.hash, algorithm:'ML-DSA-44', updateHeight, seats};
  if (ownerEnrollmentHash === undefined) return body;
  assert(typeof ownerEnrollmentHash === 'string' && /^[a-f0-9]{64}$/.test(ownerEnrollmentHash));
  return {...body,domain:ownerHandoverDomain,ownerEnrollmentHash};
}

export function verifyHandover(context, certificate, committedHeight) {
  exact(certificate, ['body', 'approvals', 'possessions']);
  integer(committedHeight, 0);
  const {body, approvals, possessions} = certificate;
  assert.deepEqual(body, handoverBody(context, body.seats, body.updateHeight, body.ownerEnrollmentHash));
  assert(committedHeight < body.updateHeight, 'Handover height has already been reached');
  const quorum = validatorQuorum(body, approvals, context.members);
  assert.equal(possessions.length, body.seats.length);
  const expected = new Set(body.seats.map(row => row.next));
  for (const proof of possessions) {
    exact(proof, ['key', 'signature']);
    assert(expected.delete(proof.key), 'Unexpected successor proof');
    const raw = decode(proof.key, 1312);
    const key = createPublicKey({key:Buffer.concat([spkiPrefix, raw]), format:'der', type:'spki'});
    const challenge = possessionChallenge(body, proof.key);
    assert(verify(null, Buffer.from(canonical(challenge)), key, decode(proof.signature, 2420)),
      'Missing successor key possession');
  }
  return quorum;
}

export function possessionChallenge(body, key) {
  assert([domain, ownerHandoverDomain].includes(body.domain) && body.seats.some(row => row.next === key));
  return {domain:body.domain+'/POSSESSION', handover:hash(body), key};
}

// During a replay the caller supplies the authoritative roster at this block.
// A scheduled key-only handover must not supersede another membership update.
export function consensusKeyUpdates(context, certificate, height, ordinaryUpdates) {
  integer(height, 1);
  if (height !== certificate.body.updateHeight) return ordinaryUpdates;
  assert.equal(ordinaryUpdates.length, 0, 'Concurrent validator membership update');
  verifyHandover(context, certificate, height - 1);
  const seats = new Map(certificate.body.seats.map(row => [row.previous, row.next]));
  return [
    ...context.members.map(member => ({key:member.key, power:0})),
    ...context.members.map(member => ({
      type:'ml_dsa_44', key:decode(seats.get(member.key),1312).toString('base64url'), power:member.power
    }))
  ];
}

// Comet checks validator updates against the parameters already committed at
// the start of the block. Admit the algorithm one block before rotating keys.
export function handoverChanges(context, certificate, height, ordinaryUpdates) {
  if (height === certificate.body.updateHeight - 1) {
    assert.equal(ordinaryUpdates.length, 0, 'Concurrent validator membership update');
    verifyHandover(context, certificate, height - 1);
    return {admitMLDSA44:true, updates:[]};
  }
  return {updates:consensusKeyUpdates(context, certificate, height, ordinaryUpdates)};
}
