import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {hash} from '../../checkpoint-trial/crypto.mjs';

// The saved wallet holds one signed enrollment. A retry always sends the same
// bytes; only a proof against a verified Home checkpoint releases the payment.
const retryAfter=new WeakMap();

export async function registerFundedSigner(wallet,view){
  const {key,client}=wallet,owner=key.publicKey,entry=key.enrollment;
  if(!entry)return 'confirmed';
  assert.equal(entry.body.author,owner);
  const expected={configHash:hash(client.config),generation:key.credential.generation,
    algorithm:key.credential.algorithm,key:key.credential.key};
  const got=await client.walletSigner(view.certificate.appHash,owner);
  if(got){
    assert.deepEqual(got,expected,'Network payment key differs from the restored wallet');
    return 'confirmed';
  }
  if(!Object.values(view.state.money.outputs).some(o=>o.owner===owner && BigInt(o.value)>0n))return 'unfunded';
  if(Date.now()>=(retryAfter.get(wallet)??0)){
    retryAfter.set(wallet,Date.now()+15000);
    try{await wallet.broadcast(entry);}catch{/* a later checkpoint resolves uncertain admission */}
  }
  return 'pending';
}

export async function confirmFundedSigner(wallet,view,query,{interval=3000,timeout=90000}={}){
  const deadline=Date.now()+timeout;
  do{
    const status=await registerFundedSigner(wallet,view);
    if(status==='confirmed')return view;
    assert(status!=='unfunded','Receive funds before registering this payment key.');
    await delay(interval);
    view=await wallet.view(query);
  }while(Date.now()<deadline);
  throw Error('Payment key registration is awaiting network confirmation. Retry Send after the next verified update.');
}
