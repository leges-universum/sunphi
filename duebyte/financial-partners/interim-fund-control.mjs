// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {canonical, hash, hex, integer, exact} from '../crypto.mjs';
import {ballotHead, ballotKey, warmupSigner} from './operator-ballots.mjs';
import {partnerBook} from './financial-partner-mandates.mjs';
import {fundPolicy, zeroLimit} from './fund-control-read.mjs';
export {fundPolicy, zeroLimit};

export const interimTitle = 'Stabilization Fund decision under interim governance';
const scope = 'DueByte Stabilization Fund';
const sourceAt = height => partnerBook + 'fund-council-block/' + integer(height, 1);
const latest = partnerBook + 'fund-council-latest';
const stopKey = partnerBook + 'fund-sale-stop';

function decisionFromBallot(s, tx, config, ballot) {
  assert.equal(ballot?.status, 'adopted');
  const p = ballot.proposal;
  assert.equal(p.title, interimTitle);
  assert.equal(p.implementationHash, hash([p.title, p.text]));
  const head = tx.get(ballotHead);
  assert(Array.isArray(head?.reviewers) && !head.reviewers.length, 'Interim authority has ended');
  assert(!s.networkReserves?.development?.access?.pending && s.networkReserves, 'Interim authority unavailable');
  const founder = warmupSigner(s);
  assert(ballot.admissionPhase === 'warmup' && ballot.admissions?.some(a =>
    a.key === founder && a.decision === 'admit' && a.mandate === null), 'Founder admission required');
  assert(zeroLimit(tx.get, s.height), 'Zero-limit policy required');
  const d = JSON.parse(p.text);
  exact(d, ['domain','network','fund','mandate','operation','previous','sequence','reason','text','evidence','until','recovery']);
  assert.equal(p.text, canonical(d));
  assert(d.domain === interimTitle && d.network === config.chainId && d.fund === scope && d.mandate === fundPolicy);
  const prior = tx.get(stopKey);
  assert.equal(d.operation, prior?.paused ? 'resume' : 'pause');
  assert.equal(d.previous, prior?.decisionId ?? null);
  assert.equal(d.sequence, (prior?.sequence ?? 0) + 1);
  integer(d.until, s.height);
  for (const [v, max] of [[d.reason, 240], [d.text, 2400]]) {
    assert(typeof v === 'string' && v.trim() === v && v.length && Buffer.byteLength(v) <= max);
  }
  hex(d.evidence);
  if (d.operation === 'resume') {
    exact(d.recovery, ['pause','outstandingOrders','unreconciledFills','newReleases','triggerResolved','evidence']);
    assert(d.recovery.pause === prior.decisionId && d.recovery.triggerResolved === true);
    for (const key of ['outstandingOrders','unreconciledFills','newReleases']) assert.equal(d.recovery[key], 0);
    hex(d.recovery.evidence);
  } else assert.equal(d.recovery, null);
  return d;
}

// Only index instructions which pass through the installed ballot interpreter.
// Unrelated ballots and unrecognized instructions retain their normal voting result.
export function indexInterimClosure(s, tx, config, id) {
  const ballot = tx.get(ballotKey(id));
  if (ballot?.status !== 'adopted' || ballot.proposal.title !== interimTitle) return;
  let decision;
  try { decision = decisionFromBallot(s, tx, config, ballot); }
  catch (e) { if (e instanceof assert.AssertionError || e instanceof SyntaxError || e instanceof TypeError) return; throw e; }
  const decisionId = hash(decision), sourceHeight = s.height;
  const existing = tx.get(sourceAt(sourceHeight));
  if (existing && !existing.ballotId) return;
  const source = {sourceHeight, decisionId, ballotId:id, packet:{decision, approvals:[]}};
  // With two votes at the same height the last valid instruction is the one visible for execution.
  // Each original ballot remains in the governance archive.
  tx.set(sourceAt(sourceHeight), source);
  tx.set(latest, {height:sourceHeight, decisionId});
}

export function executeInterim(s, tx, config, reference, operation) {
  exact(reference, ['sourceHeight','decisionId']);
  const source = tx.get(sourceAt(reference.sourceHeight));
  assert(source?.ballotId && source.sourceHeight < s.height &&
    source.decisionId === hex(reference.decisionId), 'Invalid decision block');
  const current = tx.get(latest);
  assert(current?.decisionId===source.decisionId && current.height===source.sourceHeight, 'Decision superseded');
  const history = partnerBook + 'fund-sale-decision/' + source.decisionId;
  assert(!tx.get(history), 'Decision already executed');
  const decision = decisionFromBallot(s, tx, config, tx.get(ballotKey(source.ballotId)));
  assert(hash(decision) === source.decisionId && operation === 'council-' + decision.operation);
  const record = {decision, decisionId:source.decisionId, sourceHeight:source.sourceHeight,
    height:s.height, ballotId:source.ballotId, fund:scope, sequence:decision.sequence, paused:decision.operation==='pause'};
  tx.set(history, record);
  tx.set(stopKey, record);
}
