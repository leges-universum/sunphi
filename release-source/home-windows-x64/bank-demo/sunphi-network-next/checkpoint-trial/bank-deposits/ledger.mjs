import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync, createPrivateKey, sign} from 'node:crypto';
import {canonical, hash} from '../crypto.mjs';
import {accounts,asset,fee,money,authenticate,applyAmounts} from '../research/bank-deposit-rules.mjs';
export {accounts,asset,fee,money,authenticate};

export const issuer = 'Demo Clearing Bank';
export function keyPair() {
  const {privateKey, publicKey} = generateKeyPairSync('ml-dsa-44');
  return {privateKey:privateKey.export({format:'pem',type:'pkcs8'}), publicKey:publicKey.export({format:'pem',type:'spki'})};
}
export function signed(body, key) {
  return {body, signature:sign(null, Buffer.from(canonical(body)), createPrivateKey(key.privateKey)).toString('base64')};
}
export function openLedger(file, keys, scope) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS balances(account TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents>=0));
    CREATE TABLE IF NOT EXISTS entries(seq INTEGER PRIMARY KEY, kind TEXT, ref TEXT, digest TEXT, packet TEXT, receipt TEXT, UNIQUE(kind,ref));`);
  for (const id of accounts) db.prepare('INSERT OR IGNORE INTO balances VALUES(?,0)').run(id);
  const get = (kind,ref) => db.prepare('SELECT * FROM entries WHERE kind=? AND ref=?').get(kind,ref);
  function move(account, delta) {
    assert(db.prepare('UPDATE balances SET cents=cents+? WHERE account=? AND cents+?>=0').run(delta,account,delta).changes===1,'Insufficient available USDRM.');
  }
  function apply(message) {
    const {kind,ref,owner,cents,recipient} = message.body;
    assert(/^[0-9a-f-]{36}$/.test(ref) && accounts.includes(owner),'Invalid reference or wallet.');
    money(cents);
    const bankEvent = ['issue','redeemed'].includes(kind);
    authenticate(message, bankEvent ? keys.bank.publicKey : keys[owner].publicKey, scope);
    const digest = hash(message.body);
    db.exec('SAVEPOINT apply_entry');
    try {
      const previous = get(kind,ref);
      if (previous) {
        assert(previous.digest===digest,'Conflicting operation reference.');
        db.exec('RELEASE apply_entry'); return JSON.parse(previous.receipt);
      }
      applyAmounts(message.body,move,()=>{
        const lock=get('reserve',ref);
        return lock && {...JSON.parse(lock.packet).body,digest:lock.digest};
      });
      const receiptBody={scope,asset,kind,ref,owner,cents,digest};
      if(kind==='reserve' && message.body.destination){
        receiptBody.destination=message.body.destination;
        receiptBody.acceptanceDigest=message.body.acceptanceDigest;
      }
      const receipt=keys.node.privateKey?signed(receiptBody,keys.node):{body:receiptBody};
      db.prepare('INSERT INTO entries(kind,ref,digest,packet,receipt) VALUES(?,?,?,?,?)').run(kind,ref,digest,JSON.stringify(message),JSON.stringify(receipt));
      db.exec('RELEASE apply_entry'); return receipt;
    } catch (error) { db.exec('ROLLBACK TO apply_entry; RELEASE apply_entry'); throw error; }
  }
  function activity() {
    return db.prepare('SELECT seq,packet FROM entries ORDER BY seq DESC LIMIT 100').all().map(row=>({seq:row.seq,...JSON.parse(row.packet).body}));
  }
  function history(owner,before) {
    assert(accounts.includes(owner) && Number.isSafeInteger(before) && before>0,'Invalid history cursor.');
    const rows=db.prepare(`SELECT seq,packet FROM entries WHERE seq<? AND (
      json_extract(packet,'$.body.owner')=? OR json_extract(packet,'$.body.recipient')=?
      OR (kind='transfer' AND ?='Service node')) ORDER BY seq DESC LIMIT 21`).all(before,owner,owner,owner);
    const page=rows.slice(0,20).map(row=>({seq:row.seq,...JSON.parse(row.packet).body}));
    return {rows:page,next:rows.length>20?page.at(-1).seq:null};
  }
  return {db,apply,get,activity,history,balances:()=>Object.fromEntries(db.prepare('SELECT * FROM balances').all().map(r=>[r.account,r.cents])),
    pending:()=>db.prepare("SELECT receipt FROM entries l WHERE kind='reserve' AND NOT EXISTS(SELECT 1 FROM entries r WHERE r.kind='redeemed' AND r.ref=l.ref)").all().map(r=>JSON.parse(r.receipt))};
}
