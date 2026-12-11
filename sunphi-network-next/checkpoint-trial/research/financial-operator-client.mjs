import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {canonical,hash,verify} from '../crypto.mjs';
import {signPQConsent} from '../pq-owner-address.mjs';
import {checkDecision} from './financial-operator-register.mjs';
import {reservePolicy} from './first-investor-reserve.mjs';
import {cardService} from './payout-card.mjs';
const statementSessions=new WeakMap();

async function post(origin,path,body,limit=1_048_576){
  const url=new URL(path,origin);
  assert(url.protocol==='https:' && url.origin===origin && !url.username && !url.password);
  const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert(r.ok && r.headers.get('content-type')?.includes('application/json'),'Payment service unavailable.');
  const chunks=[];let length=0;
  for await(const chunk of r.body){length+=chunk.length;assert(length<=limit,'Payment service response too large.');chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function verifyRoute(item,policy,now){
  for(const [scope,id,proof] of [['operator',item.operatorAdmission,item.operatorProof],[item.direction,item.directionAdmission,item.directionProof]]){
    const d=proof.decision;
    checkDecision(d,policy);
    assert(d.action==='connect'&&d.operator===item.operator&&d.direction===scope&&d.validUntil>now);
    assert(hash(d)===id&&verify(d,proof.signature,policy.company));
  }
  const route=item.directionProof.decision;
  assert(route.operatorAdmission===item.operatorAdmission&&route.serviceOrigin===item.serviceOrigin);
  return {operator:item.operator,direction:item.direction,serviceOrigin:item.serviceOrigin,
    operatorAdmission:item.operatorAdmission,directionAdmission:item.directionAdmission};
}

export async function operatorClient({route,q,wallet,session,unlock,registry,payment},policy=reservePolicy){
  session();
  const p=policy,owner=wallet.key.publicKey,now=()=>Math.floor(Date.now()/1000);
  const nowSeconds=now();
  if(!registry||hash(wallet.client.config)!==p.configHash){
    if(route==='directory')return {routes:[],configured:false};
    throw Error('The financial operator register is not connected.');
  }
  const sign=(message,password)=>{
    session();const key=unlock(password);assert(key.publicKey===owner && key.signer?.asymmetricKeyType==='ml-dsa-44');
    const signature=signPQConsent(Buffer.from(canonical(message)),key.signer);
    assert(verify(message,signature,owner),'Wallet owner signature required.');return signature;
  };
  if(route==='bank-details'){
    const quote=q.quote,id=hash(quote),payout=quote.direction.startsWith('USDB/');
    assert(id===q.order && quote.network===p.network && quote.configHash===p.configHash);
    assert.equal(owner,payout?quote.operator:quote.customer,'Only the receiving operator or depositing customer can open these instructions.');
    let proof,after=0;
    do {
      const history=await post(registry,'/v1/history',{operator:quote.operator,after});
      session();proof=history.rows.find(row=>row.id===quote.directionAdmission);
      if(!proof && history.next!==null)assert(Number.isSafeInteger(history.next)&&history.next>0&&(!after||history.next<after));
      after=history.next;
    }while(!proof&&after);
    assert(proof,'Original admission unavailable.');
    const d=proof.decision;
    checkDecision(d,p);
    assert(hash(d)===quote.directionAdmission&&d.direction===quote.direction&&d.operator===quote.operator&&
      d.operatorAdmission===quote.operatorAdmission&&d.action==='connect'&&verify(d,proof.signature,p.company));
    const query={type:'DUEBYTE_READ_BANK_DETAILS_V1',network:p.network,configHash:p.configHash,origin:d.serviceOrigin,
      owner,order:id,purpose:payout?'beneficiary':'deposit-instructions',expires:now()+90};
    const result=await post(d.serviceOrigin,'/v1/duebyte/bank-details',{query,signature:sign(query,q.password)},32768);
    session();const m=result.details;
    assert(m.type==='DUEBYTE_BANK_DETAILS_V1'&&m.query===hash(query)&&verify(m,result.signature,quote.operator),'Invalid operator instructions.');
    for(const k of ['holder','bank','account','reference'])assert(typeof m[k]==='string'&&m[k].trim().length>0&&m[k].length<=160&&!/[\u0000-\u001f\u007f]/u.test(m[k]));
    return {holder:m.holder,bank:m.bank,account:m.account,reference:m.reference};
  }
  if(route==='statement'){
    assert(['operator','customer'].includes(q.role));
    let pass=statementSessions.get(wallet);
    if(!pass||pass.query.role!==q.role||pass.query.expires<=now()){
      if(!q.password)return {unlock:true};
      const query={type:'DUEBYTE_READ_OPERATOR_STATEMENT_V1',network:p.network,configHash:p.configHash,owner,
        role:q.role,expires:now()+240};
      pass={query,signature:sign(query,q.password)};statementSessions.set(wallet,pass);
    }
    const result=await post(registry,'/v1/statement',{...pass,direction:q.direction,before:q.before??0});session();return result;
  }
  if(route==='funding-status'){
    assert(typeof q.order==='string' && /^[a-f0-9]{64}$/.test(q.order));
    return payment('payment-status',{reference:hash(['DUEBYTE_FIAT_FUNDING_V1',q.order])});
  }
  const directory=await post(registry,'/v1/routes',{});session();
  const routes=directory.routes.map(item=>verifyRoute(item,p,now()));
  if(route==='directory'){
    const head=await post(registry,'/v1/head',{operator:owner,direction:'operator'});session();
    const admission=head.operator;
    let operatorExpires=0;
    if(admission?.action==='connect' && admission.validUntil>now()){
      let after=0;
      do {
        const page=await post(registry,'/v1/history',{operator:owner,after});session();
        const proof=page.rows.find(row=>row.id===admission.id);
        if(proof){
          const d=proof.decision;checkDecision(d,p);
          assert(d.operator===owner && d.direction==='operator' && d.action==='connect' &&
            hash(d)===admission.id && verify(d,proof.signature,p.company),'Invalid operator admission.');
          operatorExpires=d.validUntil;break;
        }
        if(page.next===null)break;
        assert(Number.isSafeInteger(page.next)&&page.next>0&&(!after||page.next<after));
        after=page.next;
      }while(after);
    }
    return {configured:true,routes,operator:operatorExpires>now(),operatorExpires};
  }
  const item=routes.find(r=>r.operator===q.operator && r.direction===q.direction);
  assert(item,'Operator or direction unavailable.');
  const card=(route,fields)=>cardService({wallet,item,policy:p,route,q:fields,post,sign,session});
  const cardBeneficiary=(ref,nonce)=>hash(['DUEBYTE_CARD_ORDER_BENEFICIARY_V1',p.network,item.operator,item.direction,owner,ref,nonce]);
  if(route==='card-start')return card(route,q);
  if(route==='card-status'){
    const {status,last4}=await card(route,q);
    return last4?{status,last4}:{status};
  }
  if(route==='estimate'){
    assert(typeof q.inputMinor==='string' && /^[1-9]\d{0,14}$/.test(q.inputMinor));
    const result=await post(item.serviceOrigin,'/v1/duebyte/estimate',{...item,inputMinor:q.inputMinor,network:p.network,configHash:p.configHash},16384);
    const e=result.estimate;
    assert(e.type==='DUEBYTE_FIAT_ESTIMATE_V1'&&e.network===p.network&&e.configHash===p.configHash&&e.operator===item.operator&&e.direction===item.direction);
    assert(e.directionAdmission===item.directionAdmission&&e.inputMinor===q.inputMinor&&typeof e.outputMinor==='string'&&/^[1-9]\d{0,14}$/.test(e.outputMinor));
    assert(Number.isSafeInteger(e.expires)&&e.expires>now()&&e.expires<=now()+900&&verify(e,result.signature,item.operator));
    session();return {outputMinor:e.outputMinor,expires:e.expires};
  }
  if(route==='quote'){
    assert(typeof q.inputMinor==='string' && /^[1-9]\d{0,14}$/.test(q.inputMinor));
    let beneficiaryRef,cardBinding;
    if(q.enrollment){
      const result=await card('card-status',{enrollment:q.enrollment});
      assert.equal(result.status,'verified','Verify your payout card before exchanging.');
      const nonce=randomBytes(32).toString('hex');
      cardBinding={method:'card-token',methodRef:result.methodRef,cardNonce:nonce};
      beneficiaryRef=cardBeneficiary(result.methodRef,nonce);
    }else if(q.direction.startsWith('USDB/')){
      const {holder,account,bank}=q.beneficiary;
      for(const v of [holder,account,bank])assert(typeof v==='string'&&v.trim().length>=2&&v.length<=120,'Complete the beneficiary bank details.');
      const token=await post(item.serviceOrigin,'/v1/duebyte/beneficiary',{customer:owner,direction:item.direction,
        directionAdmission:item.directionAdmission,method:'bank-account',holder,bank,account},8192);
      beneficiaryRef=token.reference;session();
    }else beneficiaryRef=hash(['DUEBYTE_FIAT_DEPOSIT_BENEFICIARY_V1',p.network,item.operator,owner]);
    assert(typeof beneficiaryRef==='string' && /^[a-f0-9]{64}$/.test(beneficiaryRef),'Payment service did not confirm the beneficiary.');
    const result=await post(item.serviceOrigin,'/v1/duebyte/quote',{...item,customer:owner,inputMinor:q.inputMinor,
      beneficiaryRef,...cardBinding,network:p.network,configHash:p.configHash},32768);
    session();checkQuote(result,item,owner,p,now());
    assert(result.quote.inputMinor===q.inputMinor&&result.quote.beneficiaryRef===beneficiaryRef);
    if(item.direction.startsWith('USDB/'))assert.equal(result.quote.method,q.enrollment?'card-token':'bank-account');
    const funding=item.direction.startsWith('USDB/')?await payment('payment-review',{recipient:item.operator,cents:Number(result.quote.inputMinor)}):null;
    session();return {quote:result.quote,operatorSignature:result.operatorSignature,...(cardBinding?{cardNonce:cardBinding.cardNonce}:{}),funding:funding?{series:funding.series,feeCents:funding.feeCents}:null};
  }
  assert.equal(route,'accept');
  checkQuote(q.offer,item,owner,p,nowSeconds);
  const id=hash(q.offer.quote),consent={type:'DUEBYTE_ACCEPT_FIAT_QUOTE_V1',network:p.network,configHash:p.configHash,order:id};
  const paysUSDB=item.direction.startsWith('USDB/');
  if(paysUSDB&&q.offer.quote.method==='card-token'){
    const result=await card('card-status',{enrollment:q.enrollment,password:q.password});
    assert(typeof q.offer.cardNonce==='string'&&/^[a-f0-9]{64}$/.test(q.offer.cardNonce)&&result.status==='verified'&&
      cardBeneficiary(result.methodRef,q.offer.cardNonce)===q.offer.quote.beneficiaryRef,'Payout card is no longer eligible.');
  }
  if(paysUSDB){
    const funding=await payment('payment-review',{recipient:item.operator,cents:Number(q.offer.quote.inputMinor)});
    assert(funding.series===q.offer.funding?.series && funding.feeCents===q.offer.funding?.feeCents,'Payment fee or series changed. Review a fresh quote.');
  }
  const result=await post(registry,'/v1/order',{quote:q.offer.quote,operatorSignature:q.offer.operatorSignature,customerSignature:sign(consent,q.password)});
  session();assert.equal(result.id,id);
  if(paysUSDB && result.state==='awaiting-funds'){
    const reference=hash(['DUEBYTE_FIAT_FUNDING_V1',id]);
    try{
      const funding=await payment('payment-submit',{reference,recipient:item.operator,cents:Number(q.offer.quote.inputMinor),
        series:q.offer.funding.series,feeCents:q.offer.funding.feeCents,password:q.password});
      return {...result,reference,funding};
    }catch{
      return {...result,reference,funding:{confirmed:false},notice:'Order accepted. Check the funding receipt before retrying.'};
    }
  }
  return result;
}
function checkQuote({quote,operatorSignature},route,owner,policy,now){
  assert(quote.type==='DUEBYTE_FIAT_QUOTE_V1'&&quote.network===policy.network&&quote.configHash===policy.configHash);
  assert(quote.operator===route.operator&&quote.customer===owner&&quote.direction===route.direction&&
    quote.operatorAdmission===route.operatorAdmission&&quote.directionAdmission===route.directionAdmission);
  assert(Number.isSafeInteger(quote.expires)&&quote.expires>now&&quote.expires<=now+900);
  assert(['inputMinor','outputMinor'].every(k=>typeof quote[k]==='string'&&/^[1-9]\d{0,14}$/.test(quote[k])));
  assert(typeof quote.feeMinor==='string'&&/^(0|[1-9]\d{0,14})$/.test(quote.feeMinor));
  for(const k of ['reference','beneficiaryRef','refundRef'])assert(typeof quote[k]==='string'&&/^[a-f0-9]{64}$/.test(quote[k]));
  const fiat=quote.direction.split('/').find(c=>c!=='USDB');
  assert.equal(quote.fiatDecimals,new Intl.NumberFormat('en',{style:'currency',currency:fiat}).resolvedOptions().maximumFractionDigits);
  assert(['bank-account','card-token'].includes(quote.method)&&verify(quote,operatorSignature,route.operator));
}
