import assert from 'node:assert/strict';
import {hash, exact, canonical, verify} from '../crypto.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';
import {signPQConsent} from '../pq-owner-address.mjs';

export const decisionType = 'DUEBYTE_FINANCIAL_OPERATOR_DECISION_V1';
const evidence = /^[a-f0-9]{64}$/;
const currencies = new Set(Intl.supportedValuesOf('currency'));
const revisionKey = (wallet, direction) => hash([decisionType, wallet, direction]);
const isDigest = value => typeof value === 'string' && evidence.test(value);
export function atomic(db,work){
  if(db.transactionSync)return db.transactionSync(work);
  db.exec('BEGIN IMMEDIATE');
  try {const result=work();db.exec('COMMIT');return result;}
  catch(err){db.exec('ROLLBACK');throw err;}
}

export function signDecision(decision, policy, key) {
  checkDecision(decision, policy);
  assert(key.publicKey === policy.company && key.signer?.asymmetricKeyType === 'ml-dsa-44');
  const signature = signPQConsent(Buffer.from(canonical(decision)),key.signer);
  assert(verify(decision,signature,policy.company), 'Management company owner key required.');
  return signature;
}

export function checkDecision(d, policy) {
  exact(d, ['type','network','configHash','sender','operator','direction','action','previous',
    'operatorAdmission','licenceDigest','testDigest','reasonDigest','serviceOrigin','validUntil']);
  assert(d.type === decisionType && d.network === policy.network && d.configHash === policy.configHash,
    'Decision belongs to another network.');
  assert.equal(d.sender, policy.company, 'Management company signature required.');
  walletAddress(d.operator);
  assert(d.previous === null || isDigest(d.previous), 'Invalid previous decision.');
  assert(['connect','disconnect'].includes(d.action), 'Invalid action.');
  if (d.direction === 'operator') assert.equal(d.operatorAdmission, null);
  else {
    const [from,to,...extra] = d.direction.split('/');
    assert(!extra.length && ((from === 'USDB' && currencies.has(to)) ||
      (to === 'USDB' && currencies.has(from))), 'Unsupported direction.');
    assert(isDigest(d.operatorAdmission), 'A direction requires a specific operator admission.');
  }
  assert(Number.isSafeInteger(d.validUntil) && d.validUntil >= 0);
  if (d.action === 'connect') {
    assert(isDigest(d.licenceDigest) && isDigest(d.testDigest), 'Licence and sandbox evidence required.');
    if(d.direction!=='operator'){
      const url=new URL(d.serviceOrigin);
      assert(url.protocol==='https:' && url.origin===d.serviceOrigin && /^[a-z][a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname),
        'Use the HTTPS origin of the verified payment service.');
    }else assert.equal(d.serviceOrigin,null);
    assert(d.validUntil > 0 && d.reasonDigest === null);
  } else {
    assert(isDigest(d.reasonDigest), 'A suspension case reference is required.');
    assert(d.validUntil === 0 && d.licenceDigest === null && d.testDigest === null && d.serviceOrigin===null);
  }
}

// The service supplies its pinned owner identity, network and UTC time.
// The same authority store must guard both admission updates and order acceptance.
export class FinancialOperatorRegister {
  constructor(db, policy) {
    this.db = db;
    this.policy = Object.freeze({...policy});
    db.exec(`CREATE TABLE IF NOT EXISTS financial_operator_decisions (
      sequence INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, subject TEXT NOT NULL,
      decision TEXT NOT NULL, signature TEXT NOT NULL, accepted_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS financial_operator_latest ON financial_operator_decisions(subject, sequence DESC)`);
  }
  latest(operator, direction = 'operator') {
    const row = this.db.prepare('SELECT id, decision FROM financial_operator_decisions WHERE subject=? ORDER BY sequence DESC LIMIT 1')
      .get(revisionKey(operator, direction));
    return row ? {id:row.id, ...JSON.parse(row.decision)} : null;
  }
  apply(d, signature, now) {
    checkDecision(d, this.policy);
    assert(Number.isSafeInteger(now) && now > 0);
    assert(verify(d, signature, this.policy.company), 'Invalid management company signature.');
    const id = hash(d);
    return atomic(this.db,()=>{
      if (!this.db.prepare('SELECT 1 FROM financial_operator_decisions WHERE id=?').get(id)) {
        const prior = this.latest(d.operator, d.direction);
        assert.equal(d.previous, prior?.id ?? null, 'Decision changed. Refresh before signing.');
        if (d.action === 'connect') assert(d.validUntil > now, 'Admission expired.');
        else assert(prior?.action === 'connect', 'No active admission to disconnect.');
        if (d.direction !== 'operator') {
          const operator = this.latest(d.operator);
          assert(operator?.id === d.operatorAdmission && operator.action === 'connect', 'Operator admission changed.');
          if (d.action === 'connect') assert(d.validUntil <= operator.validUntil, 'Direction exceeds operator admission.');
        }
        this.db.prepare('INSERT INTO financial_operator_decisions(id,subject,decision,signature,accepted_at) VALUES(?,?,?,?,?)')
          .run(id,revisionKey(d.operator,d.direction),JSON.stringify(d),signature,now);
      }
      return id;
    });
  }
  history(operator, after = 0) {
    walletAddress(operator);
    assert(Number.isSafeInteger(after) && after >= 0);
    return this.db.prepare(`SELECT sequence,id,decision,signature,accepted_at FROM financial_operator_decisions
      WHERE json_extract(decision,'$.operator')=? AND (?=0 OR sequence<?) ORDER BY sequence DESC LIMIT 26`)
      .all(operator,after,after).map(row=>({...row,decision:JSON.parse(row.decision)}));
  }
  routes(now) {
    const rows=this.db.prepare(`SELECT decision FROM financial_operator_decisions d
      WHERE sequence=(SELECT MAX(sequence) FROM financial_operator_decisions WHERE subject=d.subject)
      AND json_extract(decision,'$.action')='connect' AND json_extract(decision,'$.direction')<>'operator'
      AND json_extract(decision,'$.validUntil')>?`).all(now);
    return rows.map(r=>JSON.parse(r.decision)).flatMap(d=>{
      const admission=this.active(d.operator,d.direction,now);
      if(!admission)return [];
      const signed=id=>{
        const r=this.db.prepare('SELECT decision,signature FROM financial_operator_decisions WHERE id=?').get(id);
        return {decision:JSON.parse(r.decision),signature:r.signature};
      };
      return [{operator:d.operator,direction:d.direction,serviceOrigin:d.serviceOrigin,...admission,
        operatorProof:signed(admission.operatorAdmission),directionProof:signed(admission.directionAdmission)}];
    });
  }
  active(operator, direction, now) {
    assert(Number.isSafeInteger(now) && now > 0);
    if (direction === 'operator') return null;
    const parent = this.latest(operator), route = this.latest(operator,direction);
    if (parent?.action !== 'connect' || route?.action !== 'connect' || parent.validUntil <= now ||
        route.validUntil <= now || route.operatorAdmission !== parent.id) return null;
    return {operatorAdmission:parent.id, directionAdmission:route.id};
  }
  // A synchronous insert in the same SQLite database serializes order acceptance with suspension.
  accept(quote, now, insertOrder) {
    return atomic(this.db,()=>{
      const required = this.active(quote.operator,quote.direction,now);
      assert(required && required.operatorAdmission === quote.operatorAdmission &&
        required.directionAdmission === quote.directionAdmission, 'Operator or direction unavailable.');
      assert(Number.isSafeInteger(quote.expires) && quote.expires > now, 'Quote expired.');
      const result = insertOrder();
      assert(!result?.then, 'Order insertion must be synchronous.');
      return result;
    });
  }
}
