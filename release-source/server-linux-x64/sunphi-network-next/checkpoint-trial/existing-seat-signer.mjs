import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const read = file => JSON.parse(readFileSync(file,'utf8'));

// The original enrollment ID remains the service argument across activation.
// The service loader authenticates the volatile FilePV against the signed roster.
export function resolveExistingSigner(home, config, schedule) {
  const folder = path.join(home,'config');
  const original = read(path.join(folder,'priv_validator_key.json')).pub_key;
  assert.equal(original.type,'tendermint/PubKeyEd25519');
  const ed = Buffer.from(original.value,'base64');
  assert.equal(ed.length,32);
  assert.equal(ed.toString('base64'),original.value);
  const stable = ed.toString('base64url');
  const body = schedule.certificate.body;
  assert.equal(config.chainId,body.network);
  assert.deepEqual(config,schedule.authority.config);
  const matching = body.seats.filter(s => s.previous === stable);
  assert.equal(matching.length,1);
  const toml = readFileSync(path.join(folder,'config.toml'),'utf8');
  const setting = name => {
    const values = [...toml.matchAll(new RegExp('^'+name+'\\s*=\\s*"([^"\\r\\n]+)"\\s*$','gm'))];
    assert.equal(values.length,1);
    return values[0][1];
  };
  assert.equal(setting('priv_validator_state_file'),'data/priv_validator_state.json');
  const selected = setting('priv_validator_key_file');
  if (selected === 'config/priv_validator_key.json') return {stable,type:original.type,publicKey:original.value};
  const addr = createHash('sha256').update(ed).digest('hex').slice(0,40).toUpperCase();
  assert.equal(selected,'/run/duebyte-certified-signers/'+addr+'/voting-key.json');
  const next = read(selected).pub_key;
  assert.equal(next.type,'cometbft/PubKeyMlDsa44');
  assert.equal(next.value,matching[0].next);
  return {stable,type:next.type,publicKey:next.value};
}
