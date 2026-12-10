import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {hash} from './crypto.mjs';

const require = createRequire(import.meta.url);
const day = 86400;
export const recoveryDomain = 'DUEBYTE_TRIAL_CONTROL_V1/EXPIRED_POLICY_RECOVERY_V1';

// The signed release supplies exact body hashes. There is no operator input
// or network-supplied trust anchor at this boundary.
export function verifyRecoveryWindow(body, previous) {
  assert(require('./checkpoint-recovery-pins.json').includes(hash(body)), 'unapproved recovery body');
  assert(body.notBefore >= previous.notAfter, 'policy still live');
  assert(body.expires > body.notBefore && body.expires - body.notBefore <= day, 'recovery window');
  assert(body.next.notAfter > body.expires && body.next.notAfter <= body.notBefore + 30 * day, 'recovery term');
  for (const field of ['members', 'threshold', 'maxAge']) {
    assert.deepEqual(body.next[field], previous[field], 'recovery cannot change trust parameters');
  }
}

export function renewalNotice(expiry, now) {
  const seconds = expiry - now;
  if (seconds <= 0) return 'expired';
  if (seconds <= day) return 'urgent-24h';
  if (seconds <= 3 * day) return 'urgent-72h';
  if (seconds <= 7 * day) return 'warning-7d';
  if (seconds <= 14 * day) return 'request-renewal';
  return null;
}
