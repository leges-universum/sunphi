import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {hash} from '../crypto.mjs';
import {pqOwnerAddress} from '../pq-owner-address.mjs';
import {hedgeExercise,latestHedge} from '../research/home-native-hedge.mjs';

function setup(){
 const file=join(mkdtempSync(join(tmpdir(),'hedge-check-')),'native-hedge.sqlite');
 const {publicKey,privateKey}=generateKeyPairSync('ml-dsa-44');
 const owner=pqOwnerAddress(publicKey.export({format:'der',type:'spki'}));
 const destination='dbq1_'+Buffer.alloc(32,2).toString('base64url');
 const policy=hash('fixture-policy'),lot=hash('fixture-lot');
 const q={offset:0,lot,previousUsed:'0',quantity:'40000000',minCents:1900,policy,destination,password:'fixture'};
 const config={chainId:'duebyte-trial-hedge-recovery'};
 const page={active:true,policy,returnInventory:destination,lots:[{id:lot,purchasedMicro:'100000000',remainingMicro:'100000000',used:'0',rateNumeratorCents:4750}]};
 const sent=[];
 const wallet={key:{publicKey:owner},client:{config},broadcast:async wire=>{sent.push(wire);throw Error('lost response')}};
 const read=async id=>id.receipt?null:page;
 const run=(fn=read)=>hedgeExercise({wallet,session(){},read:fn,file,unlock:()=>({publicKey:owner,signer:privateKey})},q);
 const latest=r=>latestHedge(file,owner,async()=>r);
 const receipt=reference=>({lot,owner,mode:'EXERCISE',destination,quantity:q.quantity,
  output:hash(['DISPOSE_NATIVE_HEDGE_LOT_V1',hash([owner,reference]),'delivery']),
  cents:1900,height:123,remaining:'60000000',availableCents:2850});
 return {file,owner,run,latest,receipt,sent,page};
}

test('pending exercise reuses the signed request after a lost reply',async()=>{
 const x=setup();
 const a=await x.run(),b=await x.run();
 assert.equal(a.status,'check-receipt');assert.equal(b.reference,a.reference);
 assert.equal(x.sent.length,2);assert.deepEqual(x.sent[0],x.sent[1]);
 const r=x.receipt(a.reference);
 assert.deepEqual(await x.latest(r),{reference:a.reference,receipt:r});
 assert.deepEqual((await x.run(async()=>r)).receipt,r);
 assert.equal(x.sent.length,2);
});

test('after confirmed exercise a missing receipt cannot cause another send',async()=>{
 const x=setup(),a=await x.run();
 await x.latest(x.receipt(a.reference));
 await assert.rejects(x.run(),/missing|synchronise/i);
 assert.equal(x.sent.length,1);
});

test('a previous confirmed hedge cannot regress to pending in Activity',async()=>{
 const x=setup(),a=await x.run();
 await x.latest(x.receipt(a.reference));
 await assert.rejects(x.latest(null),/missing|synchronise/i);
});

test('a changed final hedge receipt is refused and the original is retained',async()=>{
 const x=setup(),a=await x.run(),r=x.receipt(a.reference);
 await x.latest(r);
 for(const field of ['height','availableCents'])await assert.rejects(x.latest({...r,[field]:r[field]+1}),/conflict/i);
 assert.deepEqual((await x.latest(r)).receipt,r);
});

test('a different disposition does not prove the reviewed hedge exercise',async()=>{
 const x=setup(),a=await x.run(),r=x.receipt(a.reference);
 for(const changed of [{mode:'TRANSFER'},{owner:'other'},{cents:1},{lot:hash('other')},{destination:'other'},{quantity:'1'},{output:hash('wrong')}])
  await assert.rejects(x.run(async()=>({...r,...changed})));
 assert.deepEqual((await x.latest(r)).receipt,r);
});

test('confirmation arriving during a second review prevents a stale send',async()=>{
 const x=setup(),a=await x.run(),r=x.receipt(a.reference);
 const review=async id=>{if(id.receipt)return null;await x.latest(r);return x.page;};
 await assert.rejects(x.run(review),/missing|synchronise/i);
 assert.equal(x.sent.length,1);
});
