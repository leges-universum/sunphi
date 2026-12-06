import assert from 'node:assert/strict';
import {createPrivateKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {signJoin,votingAddress} from './bonded-voting-key.mjs';

// The enrollment identity and the FilePV voting identity have separate roles.
// Bind the actual key used by the local consensus process to its signed join.
export function proveRunningVotingKey(home,config,configHash,action,status){
  assert.equal(status.node_info.network,config.chainId);
  assert.equal(status.sync_info.catching_up,false,'Server is synchronizing');
  const live=status.validator_info;
  assert.equal(live.pub_key.type,'cometbft/PubKeyMlDsa44','The local voting signer must be activated first');
  const toml=readFileSync(join(home,'config/config.toml'),'utf8');
  const location=toml.match(/^priv_validator_key_file\s*=\s*"([^"\r\n]+)"\s*$/m)?.[1];
  assert(location,'Missing local consensus key location');
  const file=JSON.parse(readFileSync(resolve(home,location),'utf8'));
  assert.equal(file.pub_key.type,live.pub_key.type);
  assert.equal(file.pub_key.value,live.pub_key.value);
  assert.equal(votingAddress(file.pub_key.value).toUpperCase(),live.address);
  assert.equal(file.priv_key.type,'cometbft/PrivKeyMlDsa44');
  const raw=Buffer.from(file.priv_key.value,'base64');
  const der=Buffer.concat([Buffer.from('30820a18020100300b060960864801650304031104820a0404820a00','hex'),raw]);
  try{
    assert(raw.length===2560,'Unexpected local voting credential size');
    const proof=signJoin(configHash,action,createPrivateKey({key:der,format:'der',type:'pkcs8'}));
    assert.equal(proof.votingKey.next,live.pub_key.value);
    return proof;
  }finally{raw.fill(0);der.fill(0);}
}
