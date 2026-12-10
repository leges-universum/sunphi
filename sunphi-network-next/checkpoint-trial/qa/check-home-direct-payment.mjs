import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const app=resolve(process.argv[2]),root=join(app,'sunphi-network-next/checkpoint-trial');
const load=n=>import(pathToFileURL(join(root,n+'.mjs')));
const {homePayment}=await load('research/home-usdb-payment');
const {paymentHeight,transferDecision,paymentId}=await load('research/working-usdb-payment');
const {pqOwnerAddress}=await load('pq-owner-address');
const {hash}=await load('crypto');
const {pilotSeries}=await load('research/company-own-usd');
const {decodeIndexedPayment,authorizeIndexedPayment,credentialRecord}=await load('indexed-wallet-payment');
const {config}=JSON.parse(readFileSync(join(app,'connection-profile.json')));
const terms=JSON.parse(readFileSync('duebyte-node-installer-20261119/reward-reserve/usdb-wallet-transfer-proposal.json'));
const ballot={id:transferDecision,status:'adopted',proposal:{...terms,implementationHash:hash([terms.title,terms.text])}};
const fixture=()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ml-dsa-44');
 const der=publicKey.export({format:'der',type:'spki'});
 return {publicKey:pqOwnerAddress(der),signer:privateKey,credential:{generation:0,configHash:hash(config),algorithm:'ml-dsa-44',key:der.toString('base64')}};
};
const a=fixture(),b=fixture(),db=new DatabaseSync(':memory:');
const balances=new Map([[a.publicKey,1000],[b.publicKey,0]]),receipts=new Map(),queue=[];
let height=paymentHeight-1,lost=false,settled=0;
function wallet(owner){
 const key=owner===a.publicKey?a:b;
 return {db,client:{config},key,broadcast:async wire=>{
  const parsed=decodeIndexedPayment(Buffer.from(JSON.stringify(wire)),config,()=>assert.fail());
  const credential=authorizeIndexedPayment(parsed,hash(config),k=>k===credentialRecord(owner)?key.credential:null);
  assert.equal(credential.key,key.credential.key);queue.push(wire);
  if(lost)throw Error('Simulated lost submission response.');
 }};
}
function confirm(){
 for(const wire of queue.splice(0)){
  const {source,recipient,reference,series,cents,feeCents}=wire.body.action,id=paymentId(source,reference);
  if(receipts.has(id))continue;
  assert.equal(source,wire.body.author);assert.equal(series,pilotSeries);assert.equal(feeCents,0);
  assert(balances.get(source)>=cents);
  balances.set(source,balances.get(source)-cents);balances.set(recipient,balances.get(recipient)+cents);
  receipts.set(id,{source,recipient,reference,series,cents,feeCents,height,time:1800000000});settled++;
 }
}
function request(key,route,q={}){
 return homePayment({wallet:wallet(key.publicKey),owner:key.publicKey,route:'payment-'+route,q,session(){},
  unlock(password){assert.equal(password,'fixture');return key;},accounts:async()=>[{series:pilotSeries,availableCents:balances.get(key.publicKey),feeCents:0}],
  withView:read=>read(async(id,type)=>type==='operator-voting'&&id===transferDecision?ballot:type==='usdb-payment'?receipts.get(id)??null:assert.fail(),height)});
}
const termsA={recipient:b.publicKey,cents:1000};
await assert.rejects(request(a,'review',termsA),/open at block/);height++;
const reviewed=await request(a,'review',termsA);
await assert.rejects(request(a,'submit',{...reviewed,password:'wrong'}));assert.equal(queue.length,0);
lost=true;await assert.rejects(request(a,'submit',{...reviewed,password:'fixture'}),/Simulated/);lost=false;
const pending=await request(a,'status');assert.equal(pending.reference,reviewed.reference);
await request(a,'retry',{reference:pending.reference});assert.deepEqual(queue[0],queue[1]);confirm();
assert.equal((await request(a,'status')).receipt.cents,1000);
await request(a,'retry',{reference:pending.reference});assert.equal(queue.length,0);
assert.equal(settled,1);
const back=await request(b,'review',{recipient:a.publicKey,cents:325});
await request(b,'submit',{...back,password:'fixture'});confirm();
assert.equal((await request(b,'status')).receipt.cents,325);assert.equal(settled,2);
assert.deepEqual([...balances.values()],[325,675]);
console.log(JSON.stringify({beforeActivationBlocked:true,wrongPasswordBlocked:true,lostResponseRecovered:true,identicalSignedRetry:true,settlements:settled,companyFixtureCents:325,recipientFixtureCents:675}));
db.close();
