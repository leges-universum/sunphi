import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {closeSync,fsyncSync,openSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {hash} from './crypto.mjs';
import {prepareSignerRotation} from './indexed-wallet-payment.mjs';
import {wrapRotatedSigner} from './indexed-wallet-backup.mjs';

function pending(store,id){
  store.db.exec('CREATE TABLE IF NOT EXISTS pending_signer_change(wallet TEXT PRIMARY KEY, prior TEXT NOT NULL, vault TEXT NOT NULL, wire TEXT NOT NULL)');
  return store.db.prepare('SELECT prior,vault,wire FROM pending_signer_change WHERE wallet=?').get(id);
}
export const hasPendingSignerChange=(store,id)=>!!pending(store,id);

async function credential(wallet){
  const {certificate}=await wallet.view();
  return wallet.client.walletSigner(certificate.appHash,wallet.key.publicKey);
}

// A committed network change can be recovered using only the encrypted intent
// saved locally before broadcast. An RPC acknowledgement never replaces a ledger proof.
export async function recoverSignerChange(store,id,wallet,password,valid){
  const row=pending(store,id);
  if(!row)return null;
  const vault=JSON.parse(row.vault),wire=JSON.parse(row.wire),key=store.openVault(vault,password);
  assert.equal(key.publicKey,wallet.key.publicKey);
  assert.equal(wire.body.author,key.publicKey);
  const target={configHash:hash(wallet.client.config),...key.credential};
  assert.equal(wire.body.action.key,target.key);
  let current=await credential(wallet);
  assert(valid(),'Wallet session changed.');
  if(hash(current)===wire.body.action.previous){
    try{await wallet.broadcast(wire);}catch(error){
      current=await credential(wallet);
      if(hash(current)!==hash(target))throw error;
    }
    const until=Date.now()+60_000;
    while(valid()&&Date.now()<until&&hash(current)===wire.body.action.previous){
      current=await credential(wallet);
      if(hash(current)===wire.body.action.previous)await delay(1_500);
    }
  }
  assert(valid(),'Wallet session changed.');
  assert.deepEqual(current,target,'Waiting for verification of the replacement key. Reopen the wallet or retry to finish.');
  store.db.exec('BEGIN IMMEDIATE');
  try{
    const present=hash(store.vault(id)),next=hash(vault);
    assert(present===next||present===row.prior,'The saved wallet changed during key replacement.');
    if(present!==next){
      const retained=pending(store,id);assert(retained&&retained.vault===row.vault&&retained.wire===row.wire);
      const dir=store.directory(id),temp=join(dir,'.wallet-rotation-'+randomUUID()+'.tmp');
      try{
        writeFileSync(temp,row.vault,{flag:'wx',mode:0o600,flush:true});
        renameSync(temp,join(dir,'wallet.encrypted.json'));
      }finally{rmSync(temp,{force:true});}
    }
    if(process.platform!=='win32'){
      const fd=openSync(store.directory(id),'r');try{fsyncSync(fd);}finally{closeSync(fd);}
    }
    assert.equal(hash(store.vault(id)),next);
    store.db.prepare('DELETE FROM pending_signer_change WHERE wallet=? AND vault=?').run(id,row.vault);
    store.db.exec('COMMIT');
  }catch(error){store.db.exec('ROLLBACK');throw error;}
  return key;
}

export async function requestSignerChange(store,id,wallet,password,algorithm,valid){
  const config=wallet.client.config,active=store.vault(id),key=store.openVault(active,password);
  assert.equal(wallet.key.publicKey,key.publicKey);
  if(!pending(store,id)){
    assert([4,5].includes(active.version),'Restore the enrolled wallet backup first.');
    const current=await credential(wallet);
    assert(valid(),'Wallet session changed.');
    assert.deepEqual(current,{configHash:hash(config),...key.credential},'The saved signing key differs from the registered key.');
    assert(['ml-dsa-44','ml-dsa-65'].includes(algorithm));
    assert(current.algorithm!=='ml-dsa-65'||algorithm==='ml-dsa-65','Choose the current or a stronger algorithm.');
    const {privateKey}=generateKeyPairSync(algorithm);
    const wire=prepareSignerRotation(config,key.publicKey,current,key.signer,privateKey);
    const {generation,key:publicKey}=wire.body.action;
    const vault=wrapRotatedSigner(active.version===4?active:active.founding,password,config,
      {configHash:current.configHash,generation,algorithm,key:publicKey},privateKey);
    store.db.exec('BEGIN IMMEDIATE');
    try{
      assert.equal(hash(store.vault(id)),hash(active));
      store.db.prepare('INSERT INTO pending_signer_change VALUES(?,?,?,?)')
        .run(id,hash(active),JSON.stringify(vault),JSON.stringify(wire));
      store.db.exec('COMMIT');
    }catch(error){store.db.exec('ROLLBACK');throw error;}
  }
  return recoverSignerChange(store,id,wallet,password,valid);
}
