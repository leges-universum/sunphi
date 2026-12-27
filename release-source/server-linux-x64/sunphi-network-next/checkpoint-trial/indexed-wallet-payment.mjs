// Staged beside core.mjs in a private build of the indexed application.
import assert from 'node:assert/strict';
import {createPublicKey,sign,verify} from 'node:crypto';
import {canonical,exact,hash,publicKey,sign as signOwner,verify as verifyOwner} from './crypto.mjs';
import {checkObligationAdmission} from './obligation-clock.mjs';
import {isPQOwner,pqOwnerAddress,validatePQOwner} from './pq-owner-address.mjs';

export const walletAddress=owner=>isPQOwner(owner)?validatePQOwner(owner):publicKey(owner);

const domain='DUEBYTE_INDEXED_WALLET_TX_V1';
export const enroll='ENROLL_INDEXED_WALLET_SIGNER_V1';
export const rotate='ROTATE_INDEXED_WALLET_SIGNER_V1';
export const trialNetwork='duebyte-trial-indexed-wallet-payments';
const operationalChain='duebyte-trial-fresh-20261109-v45';
const operationalConfig='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c';
const operationalGenesis='0efcd99f18d870cb37ff53397922a81a8569870983e8fb1f7ad15bc8bd9295a2';
export function enrollmentScope(config){
  const configHash=hash(config);
  if(config.chainId==='duebyte-trial-direct-260'&&config.trialOnly===true&&config.directLab?.chain===config.chainId)return {network:config.chainId,configHash};
  if(config.chainId===trialNetwork)return {network:trialNetwork,configHash};
  assert.equal(config.chainId,operationalChain);assert.equal(configHash,operationalConfig);
  return {network:operationalChain,configHash,genesisHash:operationalGenesis};
}
import {CREDIT_FIRST_INVESTOR} from './research/first-investor-reserve.mjs';
const actions=new Set(['DIRECT_SETTLEMENT_V2','DIRECT_NATIVE_MARKET_V1','RECORD_FINANCIAL_PARTNER_MANDATE_V1','FINANCIAL_PARTNER_OPERATION_V1','REGISTER_FUNDED_RESERVE_ORDER_V1','SETTLE_STABILIZATION_SALE_V1','ISSUE_SETTLED_RESERVE_USDB_V1','DISPOSE_NATIVE_HEDGE_LOT_V1','RETIRE_WARMUP_COLLATERAL_NODE_V1','RELEASE_RETIRED_WARMUP_COLLATERAL_V1','POST_WARMUP_COLLATERAL_V1','TRANSFER_USDB_V1','DECLARE_COMPANY_OWN_USD_V1','ISSUE_COMPANY_OWN_USDB_V1','SETTLE_NODE_EXCHANGE_V1',CREDIT_FIRST_INVESTOR,'RESERVE','FINALIZE','EXPIRE','SCHEDULE_PAYMENT_V1','CANCEL_SCHEDULED_PAYMENT_V1',
  'FUND_PAYMENT_WORKER_V1','QUEUE_WORKER_COLLATERAL_RELEASE_V1','CANCEL_WORKER_COLLATERAL_RELEASE_V1',
  'EXECUTE_WORKER_COLLATERAL_RELEASE_V1','CONSOLIDATE_OWNED_OUTPUTS_V1']);
const reserves=new Set(['RESERVE','SCHEDULE_PAYMENT_V1']);
const algorithms=new Map([['ml-dsa-44',[1334,2420]],['ml-dsa-65',[1974,3309]]]);
export const credentialRecord=owner=>'wallet-signers/v1/'+owner;
const reverseRecord=key=>'wallet-signer-owners/v1/'+hash(key);
const retiredPrefix='wallet-retired-signers/v1/';

// Both keys sign the same network, owner, predecessor and successor generation.
export function prepareSignerRotation(config,owner,current,currentKey,newKey){
  const algorithm=newKey.asymmetricKeyType;
  const key=createPublicKey(newKey).export({format:'der',type:'spki'}).toString('base64');
  const body={domain:rotate,author:owner,scope:enrollmentScope(config),configHash:hash(config),
    action:{type:rotate,previous:hash(current),generation:current.generation+1,algorithm,key}};
  const signWith=privateKey=>sign(null,signedBytes(body),privateKey).toString('base64');
  const wire={body,signature:signWith(currentKey),possession:signWith(newKey)};
  validateRotationShape(wire,config);
  check(current,body,wire.signature);
  return wire;
}

function validateRotationShape(wire,config){
  exact(wire,['body','signature','possession']);
  const {body}=wire;
  exact(body,['domain','author','scope','configHash','action']);
  assert.equal(body.domain,rotate);
  walletAddress(body.author);
  assert.deepEqual(body.scope,enrollmentScope(config));
  assert.equal(body.configHash,body.scope.configHash);
  const a=body.action;
  exact(a,['type','previous','generation','algorithm','key']);
  assert.equal(a.type,rotate);
  assert(typeof a.previous==='string'&&/^[0-9a-f]{64}$/.test(a.previous));
  assert(Number.isSafeInteger(a.generation)&&a.generation>0);
  assert(algorithms.has(a.algorithm));
  check(a,body,wire.possession);
}

export function rotateWalletSigner(wire,config,tx){
  validateRotationShape(wire,config);
  const {body}=wire, {author,configHash,action:a}=body;
  const slot=credentialRecord(author), current=tx.get(slot);
  assert(current&&current.configHash===configHash,'Missing current wallet signer');
  assert.equal(hash(current),a.previous,'Wallet signing key changed');
  assert.equal(a.generation,current.generation+1,'Stale signing generation');
  assert(current.algorithm!=='ml-dsa-65'||a.algorithm==='ml-dsa-65','Signing algorithm downgrade');
  assert.equal(tx.get(reverseRecord(current.key)),author);
  assert(!tx.get(reverseRecord(a.key)),'Signing key already used');
  check(current,body,wire.signature);
  // Retain the reverse index to prevent reuse, including by a different owner.
  tx.set(retiredPrefix+hash(current.key),{owner:author,credential:current});
  tx.set(reverseRecord(a.key),author);
  tx.set(slot,{configHash,generation:a.generation,algorithm:a.algorithm,key:a.key});
}

function signedBytes(body){return Buffer.from(canonical(body));}
function intentBody(configHash,owner,generation,algorithm,intent){
  return {domain:'DUEBYTE_INDEXED_WALLET_INTENT_V1',configHash,owner,generation,algorithm,intent};
}
function check(record,body,signature){
  assert(record&&algorithms.has(record.algorithm),'unregistered wallet signer');
  const [keySize,signatureSize]=algorithms.get(record.algorithm);
  assert(typeof signature==='string'&&signature.length===4*Math.ceil(signatureSize/3),'invalid wallet signature size');
  const der=Buffer.from(record.key,'base64'),sig=Buffer.from(signature,'base64');
  assert(der.length===keySize&&der.toString('base64')===record.key&&sig.length===signatureSize&&sig.toString('base64')===signature);
  const key=createPublicKey({key:der,format:'der',type:'spki'});
  assert.equal(key.asymmetricKeyType,record.algorithm);
  assert(verify(null,signedBytes(body),key,sig),'invalid wallet signature');
}
export function signWalletIntent(config,key,intent){
  assert.equal(intent.sender,key.publicKey);
  const {generation=0}=key.credential??{},algorithm=key.signer.asymmetricKeyType;
  assert(algorithms.has(algorithm));
  return sign(null,signedBytes(intentBody(hash(config),key.publicKey,generation,algorithm,intent)),key.signer).toString('base64');
}
function collateralMessage(body,record){
  assert.equal(record.configHash,body.configHash,'Collateral network changed');
  return {domain:'DUEBYTE_INDEXED_COLLATERAL_CONSENT_V1',generation:record.generation,algorithm:record.algorithm,body};
}
export function signCollateralConsent(body,key){
  assert.equal(body.owner,key.publicKey,'Wrong collateral owner');
  if(!key.signer)return signOwner(body,key.privateKey);
  const record={...key.credential,configHash:body.configHash};
  assert.equal(record.algorithm,key.signer.asymmetricKeyType);
  return sign(null,signedBytes(collateralMessage(body,record)),key.signer).toString('base64');
}
export function verifyCollateralConsent(body,signature,record){
  if(!record){
    assert(!isPQOwner(body.owner) && verifyOwner(body,signature,body.owner),'Collateral owner signature invalid');
    return;
  }
  check(record,collateralMessage(body,record),signature);
}
export function paymentEnvelope(config,action,key,legacyEnvelope){
  if(!key.signer)return legacyEnvelope(config,action,key);
  assert(actions.has(action.type),'unsupported wallet action');
  const body={domain,configHash:hash(config),author:key.publicKey,algorithm:key.signer.asymmetricKeyType,
    generation:key.credential?.generation??0,action};
  return {body,signature:sign(null,signedBytes(body),key.signer).toString('base64')};
}
// A decoded PQ transaction is only executable after authorizeIndexedPayment
// checks the credential at the authenticated parent of this action.
export function decodeIndexedPayment(bytes,config,legacyParse,allowFundedEnrollment=false){
  assert(bytes.length>0&&bytes.length<=65536);
  const t=JSON.parse(bytes.toString('utf8'));
  if(t?.body?.domain===rotate){
    assert(config.chainId===trialNetwork||(allowFundedEnrollment&&config.chainId===operationalChain));
    validateRotationShape(t,config);
    return t;
  }
  if(t?.body?.domain===enroll){
    assert((config.chainId==='duebyte-trial-direct-260'&&config.directLab?.chain===config.chainId&&config.trialOnly===true)||config.chainId===trialNetwork || (allowFundedEnrollment && config.chainId===operationalChain));
    verifyEnrollment(t,config);
    if(config.chainId===operationalChain)assert(isPQOwner(t.body.author),'New registrations require a PQ-bound address');
    return t;
  }
  if(t?.body?.domain!==domain)return legacyParse(bytes,config);
  // An operational envelope also needs an existing scoped signer at execution.
  enrollmentScope(config);
  exact(t,['body','signature']);
  const b=t.body;
  exact(b,['domain','configHash','author','algorithm','generation','action']);
  assert.equal(b.configHash,hash(config));walletAddress(b.author);
  assert(Number.isSafeInteger(b.generation)&&b.generation>=0&&algorithms.has(b.algorithm));
  assert(actions.has(b.action.type),'unauthorized PQ action');
  if(reserves.has(b.action.type)){
    assert.equal(b.author,b.action.signed.intent.sender);
    checkObligationAdmission(config,b.action.signed.intent);
  }
  return t;
}
export function verifyEnrollment(t,config){
  const native=isPQOwner(t?.body?.author);
  exact(t,native?['body','possession']:['body','signature','possession']);
  exact(t.body,['domain','author','scope','configHash','action']);
  const {author,configHash,action}=t.body;
  assert.equal(t.body.domain,enroll);assert.deepEqual(t.body.scope,enrollmentScope(config));
  assert.equal(configHash,t.body.scope.configHash);walletAddress(author);
  exact(action,['type','algorithm','generation','key']);
  assert.equal(action.type,enroll);assert.equal(action.generation,0);
  assert.equal(action.algorithm,'ml-dsa-44');
  if(native)assert.equal(pqOwnerAddress(Buffer.from(action.key,'base64')),author,'Incorrect founding payment key');
  else assert(verifyOwner(t.body,t.signature,author),'missing owner authorization');
  check(action,{domain:enroll+'/POSSESSION',body:t.body},t.possession);
}
export function authorizeIndexedPayment(t,configHash,get){
  const b=t.body;
  if(!actions.has(b.action.type))return;
  let record=get(credentialRecord(b.author));
  if(b.domain===domain && ['RECORD_FINANCIAL_PARTNER_MANDATE_V1','FINANCIAL_PARTNER_OPERATION_V1','TRANSFER_USDB_V1'].includes(b.action.type) && !record){
    assert(b.configHash===operationalConfig && b.generation===0 && b.algorithm==='ml-dsa-44');
    const der=Buffer.from(b.action.signingKey,'base64');
    assert.equal(pqOwnerAddress(der),b.author,'Payment signing key does not match the address.');
    record={configHash,algorithm:b.algorithm,generation:0,key:b.action.signingKey};
  }
  if(b.domain===domain && b.author==='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es' &&
    ['REGISTER_FUNDED_RESERVE_ORDER_V1', 'SETTLE_STABILIZATION_SALE_V1', 'ISSUE_SETTLED_RESERVE_USDB_V1', 'DISPOSE_NATIVE_HEDGE_LOT_V1','DECLARE_COMPANY_OWN_USD_V1','ISSUE_COMPANY_OWN_USDB_V1'].includes(b.action.type)){
    if(record)assert.equal(record.key,b.action.signingKey,'Company signer has changed.');
    else{
      assert(b.configHash===operationalConfig && b.generation===0 && b.algorithm==='ml-dsa-44');
      const der=Buffer.from(b.action.signingKey,'base64');
      assert.equal(pqOwnerAddress(der),b.author,'Company founding key mismatch.');
      record={configHash,algorithm:b.algorithm,generation:0,key:b.action.signingKey};
    }
  }
  if(b.domain!==domain){
    assert(!isPQOwner(b.author) && !(reserves.has(b.action.type)&&isPQOwner(b.action.signed.intent.sender)),
      'Native post-quantum payments require a registered signer');
    assert(!record,'retired payment key');
    if(reserves.has(b.action.type))assert(!get(credentialRecord(b.action.signed.intent.sender)),'retired intent key');
    return;
  }
  assert(record&&record.configHash===configHash&&b.configHash===configHash,'missing scoped wallet credential');
  assert.equal(record.algorithm,b.algorithm);assert.equal(record.generation,b.generation);
  check(record,b,t.signature);
  return record;
}
export function enrollWallet(body,tx){
  const {author,configHash,action:{algorithm,generation,key}}=body;
  const slot=credentialRecord(author),reverse='wallet-signer-owners/v1/'+hash(key);
  assert((tx.get('owners/'+hash(author))?.count??0)>0,'enrollment requires a funded owner');
  assert(!tx.get(slot)&&!tx.get(reverse),'wallet or signer already enrolled');
  tx.set(slot,{configHash,algorithm,generation,key});tx.set(reverse,author);
}
export function verifyIndexedIntent(record,intent,signature){
  check(record,intentBody(record.configHash,intent.sender,record.generation,record.algorithm,intent),signature);
}
export function auditSignerEntry(records,slot,config){
  const prefix='wallet-signers/v1/',reverse='wallet-signer-owners/v1/';
  if(slot.startsWith(prefix)){
    enrollmentScope(config);
    const owner=slot.slice(prefix.length),r=records.get(slot);walletAddress(owner);
    exact(r,['configHash','generation','algorithm','key']);
    assert.equal(r.configHash,hash(config));assert(Number.isSafeInteger(r.generation)&&r.generation>=0);
    assert(algorithms.has(r.algorithm)&&(r.generation>0||r.algorithm==='ml-dsa-44'));
    const der=Buffer.from(r.key,'base64');
    assert.equal(der.length,algorithms.get(r.algorithm)[0]);
    assert.equal(der.toString('base64'),r.key);
    assert.equal(createPublicKey({key:der,format:'der',type:'spki'}).asymmetricKeyType,r.algorithm);
    assert.equal(records.get(reverse+hash(r.key)),owner);return true;
  }
  if(slot.startsWith(reverse)){
    const owner=records.get(slot);walletAddress(owner);
    const r=records.get(credentialRecord(owner));assert(r);
    if(slot!==reverse+hash(r.key))assert.equal(records.get(retiredPrefix+slot.slice(reverse.length))?.owner,owner);
    return true;
  }
  if(slot.startsWith(retiredPrefix)){
    const saved=records.get(slot);exact(saved,['owner','credential']);
    const {owner,credential:r}=saved;walletAddress(owner);
    exact(r,['configHash','generation','algorithm','key']);
    assert.equal(r.configHash,hash(config));assert(algorithms.has(r.algorithm));
    assert.equal(slot,retiredPrefix+hash(r.key));assert.equal(records.get(reverseRecord(r.key)),owner);
    assert(Number.isSafeInteger(r.generation)&&r.generation>=0&&r.generation<records.get(credentialRecord(owner)).generation);
    return true;
  }
  return false;
}
