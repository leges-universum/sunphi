import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createCardVerification} from '../operator/financial-registry/card-verification.mjs';
const base=pathToFileURL(resolve(process.argv[2])+'/');
const load=f=>import(new URL(f,base));
const {operatorClient}=await load('research/financial-operator-client.mjs');
const {takeCardEnrollmentURL}=await load('research/payout-card.mjs');
const {manageOperator}=await load('research/home-financial-operators.mjs');
const {operatorProtocol}=await import(process.argv[3]?pathToFileURL(resolve(process.argv[3])):new URL('research/financial-operator-protocol.mjs',base));
const {hash,canonical,verify}=await load('crypto.mjs');
const {signPQConsent,pqOwnerAddress}=await load('pq-owner-address.mjs');
function key(){
  const k=generateKeyPairSync('ml-dsa-44');return {signer:k.privateKey,publicKey:pqOwnerAddress(k.publicKey.export({type:'spki',format:'der'}))};
}
const company=key(),operator=key(),customer=key();
const config={chainId:'sandbox'},policy={network:config.chainId,configHash:hash(config),company:company.publicKey};
const db=new DatabaseSync(':memory:'), dispatch=operatorProtocol(db,policy);
const registry='https://registry.example.com',origin='https://licensed.example.com',now=()=>Math.floor(Date.now()/1000);
const sign=(m,k)=>signPQConsent(Buffer.from(canonical(m)),k.signer);
const payments=new Map();let tokens=0,corrupt=false,cardMode='pending';
const enrollment=hash('sandbox enrollment'),methodRef=hash('sandbox private card reference');
const verifyCard=createCardVerification({operator:operator.publicKey,origin,network:policy.network,configHash:policy.configHash,
  crypto:await load('crypto.mjs'),admitted:async(op,direction,rev)=>dispatch('/v1/routes',{}).routes.some(r=>r.operator===op&&r.direction===direction&&r.directionAdmission===rev),
  sign:m=>sign(m,operator),now,processor:{
    async start(){return {enrollment,url:cardMode==='wrong-origin'?'https://other.example/enroll':origin+'/hosted/sandbox'};},
    async lookup(id,scope){
      assert.equal(id,enrollment);assert.equal(scope.owner,customer.publicKey);
      return {...scope,enrollment,checkedAt:now(),status:['pending','revoked','expired','declined','unsupported'].includes(cardMode)?cardMode:'completed',
        accountVerified:cardMode!=='inactive',holderMatched:cardMode!=='wrong-holder',creditEligible:cardMode!=='cannot-credit',last4:'1234',methodRef};
    }
  }});
const ctx=k=>({registry,wallet:{key:{publicKey:k.publicKey},client:{config}},session(){},unlock(password){assert.equal(password,'sandbox');return k;}});
const admin=ctx(company),user=ctx(customer);
let invalidAdmission=false;
user.payment=async(route,q)=>{
  if(route==='payment-review')return {series:hash('series'),feeCents:10};
  if(route==='payment-status')return payments.get(q.reference)??{pending:false};
  assert.equal(route,'payment-submit');assert.equal(q.recipient,operator.publicKey);assert.equal(q.cents,20000);
  assert.equal(q.series,hash('series'));assert.equal(q.feeCents,10);
  payments.set(q.reference,{confirmed:true,reference:q.reference});return payments.get(q.reference);
};
const savedFetch=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{
  url=new URL(url);const b=JSON.parse(opts.body);
  if(url.origin===registry){
    assert(!opts.body.includes('LOCAL-TEST-ACCOUNT'),'Bank details reached the register');
    try{
      const result=dispatch(url.pathname,b);
      if(invalidAdmission&&url.pathname==='/v1/history'&&result.rows.length)
        result.rows[0].signature=sign(result.rows[0].decision,customer);
      return Response.json(result);
    }catch{return Response.json({}, {status:400});}
  }
  assert.equal(url.origin,origin);
  if(url.pathname.includes('/duebyte/card/')){
    const g=b.authorization;
    assert.equal(g.type,'DUEBYTE_CARD_READ_AND_LINK_V1');
    assert(verify(g,b.customerSignature,customer.publicKey)&&g.owner===customer.publicKey&&g.operator===operator.publicKey&&g.origin===origin);
    assert.equal(b.query.grant,hash(g));
    const {result}=await verifyCard(url.pathname,b);
    if(cardMode==='stale')result.expires=now()-1;
    if(cardMode==='replay')result.query=hash('previous challenge');
    return Response.json({result,signature:sign(result,cardMode==='wrong-signer'?company:operator)});
  }
  if(url.pathname.endsWith('/bank-details')){
    assert(verify(b.query,b.signature,b.query.owner));
    const {purpose,owner}=b.query;assert.equal(owner,purpose==='beneficiary'?operator.publicKey:customer.publicKey);
    const details={type:'DUEBYTE_BANK_DETAILS_V1',query:hash(b.query),holder:'Sandbox holder',account:'LOCAL-TEST-ACCOUNT',bank:'Sandbox bank',reference:'P-200'};
    const signature=sign(details,operator);if(corrupt)details.reference='changed';return Response.json({details,signature});
  }
  if(url.pathname.endsWith('/beneficiary')){assert.equal(b.account,'LOCAL-TEST-ACCOUNT');tokens++;return Response.json({reference:hash('provider token')});}
  const terms={network:policy.network,configHash:policy.configHash,operator:operator.publicKey,direction:b.direction,
    directionAdmission:b.directionAdmission,inputMinor:b.inputMinor,outputMinor:'1100000',expires:now()+60};
  if(url.pathname.endsWith('/estimate')){const e={type:'DUEBYTE_FIAT_ESTIMATE_V1',...terms};return Response.json({estimate:e,signature:sign(e,operator)});}
  const quote={...terms,type:'DUEBYTE_FIAT_QUOTE_V1',customer:customer.publicKey,reference:hash(['unique test order',b.direction]),
    operatorAdmission:b.operatorAdmission,beneficiaryRef:b.beneficiaryRef,refundRef:hash('refund token'),feeMinor:'0',fiatDecimals:2,method:b.method||'bank-account'};
  if(b.method==='card-token')quote.reference=hash(['card order',b.cardNonce]);
  return Response.json({quote,operatorSignature:sign(quote,operator)});
};
async function change(direction,action){
  const connect=action==='connect';
  const {decision}=await manageOperator({...admin,route:'review',q:{direction,action,operator:operator.publicKey,
    licenceDigest:connect?hash('licence'):null,testDigest:connect?hash('sandbox report'):null,
    reasonDigest:connect?null:hash('violation'),serviceOrigin:connect&&direction!=='operator'?origin:null,
    validUntil:connect?expiry:0}},policy);
  return manageOperator({...admin,route:'submit',q:{decision,password:'sandbox'}},policy);
}
const expiry=now()+300,call=(route,q={})=>operatorClient({...user,route,q},policy);
try {
  const operatorDirectory=()=>operatorClient({...ctx(operator),route:'directory',q:{}},policy);
  assert.equal((await operatorDirectory()).operator,false);
  assert.equal((await call('directory')).operator,false);
  await change('operator','connect');
  assert.equal((await operatorDirectory()).operator,true);
  if(process.argv.includes('--wallet-navigation')){
    assert.equal((await operatorDirectory()).operatorExpires,expiry);
    invalidAdmission=true;await assert.rejects(operatorDirectory());invalidAdmission=false;
    const realNow=Date.now;
    try{Date.now=()=>(expiry+1)*1000;assert.equal((await operatorDirectory()).operator,false);}
    finally{Date.now=realNow;}
  }
  assert.equal((await call('directory')).operator,false);
  assert.equal((await call('directory')).routes.length,0);
  await change('USDB/PHP','connect');
  const [published]=(await call('directory')).routes;assert.equal(published.serviceOrigin,origin);
  const fields={operator:operator.publicKey,direction:'USDB/PHP',inputMinor:'20000'};
  assert.equal((await call('estimate',fields)).outputMinor,'1100000');
  const offer=await call('quote',{...fields,beneficiary:{holder:'Test Customer',bank:'Sandbox Bank',account:'LOCAL-TEST-ACCOUNT'}});
  assert.equal(tokens,1);assert.equal(payments.size,0);
  const accepted=await call('accept',{...fields,offer,password:'sandbox'});
  assert.equal(payments.size,1);
  assert.equal(accepted.reference,hash(['DUEBYTE_FIAT_FUNDING_V1',hash(offer.quote)]));
  const details={order:accepted.id,quote:offer.quote,password:'sandbox'};
  const operatorDetails=()=>operatorClient({...ctx(operator),route:'bank-details',q:details},policy);
  await assert.rejects(call('bank-details',details));assert.equal((await operatorDetails()).account,'LOCAL-TEST-ACCOUNT');
  corrupt=true;await assert.rejects(operatorDetails());corrupt=false;
  await change('PHP/USDB','connect');
  const fiat={...fields,direction:'PHP/USDB'},deposit=await call('quote',fiat);
  const inbound=await call('accept',{...fiat,offer:deposit,password:'sandbox'});
  assert.equal((await call('bank-details',{order:inbound.id,quote:deposit.quote,password:'sandbox'})).reference,'P-200');
  cardMode='wrong-origin';
  await assert.rejects(call('card-start',{...fields,password:'sandbox'}));
  cardMode='pending';
  const link=await call('card-start',{...fields,password:'sandbox'}),grantKey=link.launch.split('/').at(-1);
  assert.equal(takeCardEnrollmentURL({},grantKey),null);
  assert.equal(takeCardEnrollmentURL(user.wallet,grantKey),origin+'/hosted/sandbox');
  assert.equal(takeCardEnrollmentURL(user.wallet,grantKey),null);
  for(const state of ['pending','revoked','expired','declined','unsupported']){
    cardMode=state;
    assert.equal((await call('card-status',{...fields,enrollment})).status,state);
    await assert.rejects(call('quote',{...fields,enrollment}));
  }
  for(const state of ['stale','replay','wrong-signer']){
    cardMode=state;await assert.rejects(call('card-status',{...fields,enrollment}));
  }
  for(const [mode,status] of [['wrong-holder','declined'],['inactive','declined'],['cannot-credit','unsupported']]){
    cardMode=mode;assert.equal((await call('card-status',{...fields,enrollment})).status,status);
    await assert.rejects(call('quote',{...fields,enrollment}));
  }
  cardMode='verified';
  const verified=await call('card-status',{...fields,enrollment});
  assert.equal(verified.last4,'1234');
  await assert.rejects(call('card-status',{...fields,enrollment:hash('different registration')}));
  const cardOffer=await call('quote',{...fields,enrollment});
  assert.equal(cardOffer.quote.method,'card-token');assert.notEqual(cardOffer.quote.beneficiaryRef,methodRef);
  cardMode='revoked';await assert.rejects(call('accept',{...fields,enrollment,offer:cardOffer,password:'sandbox'}));
  assert.equal(payments.size,1);
  cardMode='verified';
  await call('accept',{...fields,enrollment,offer:cardOffer,password:'sandbox'});assert.equal(payments.size,2);
  await change('operator','disconnect');
  if(process.argv.includes('--wallet-navigation'))assert.equal((await operatorDirectory()).operator,false);
  assert.equal((await call('directory')).routes.length,0);
  await assert.rejects(call('accept',{...fields,offer,password:'sandbox'}));
  assert.equal(payments.size,2);
  assert.equal((await call('statement',{role:'customer',direction:'all',password:'sandbox'})).rows.length,3);
  assert.equal((await operatorDetails()).bank,'Sandbox bank');
  console.log('PASS: admitted operator, signed enrollment and bank eligibility results, masked card, unique order beneficiary, revocation before payment, bank-account and card settlement flows.');
}finally{db.close();globalThis.fetch=savedFetch;}
