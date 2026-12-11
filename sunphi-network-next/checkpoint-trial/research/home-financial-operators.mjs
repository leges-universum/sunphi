import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';
import {reservePolicy} from './first-investor-reserve.mjs';
import {checkDecision, decisionType, signDecision} from './financial-operator-register.mjs';

export async function manageOperator({route,q,wallet,session,unlock,registry},policy=reservePolicy) {
  session();
  assert(wallet.key.publicKey===policy.company && hash(wallet.client.config)===policy.configHash,'Management company wallet required.');
  if(route==='status')return {configured:!!registry};
  assert(registry,'The financial operator register is not connected.');
  const request=async(path,body)=>{
    const url=new URL(path,registry);
    assert(url.protocol==='https:' && !url.username && !url.password);
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    session();
    assert(response.ok,'Register rejected the request. Refresh the operator record.');
    const result=await response.json();session();return result;
  };
  if(route==='history'){walletAddress(q.operator);return request('/v1/history',{operator:q.operator,after:q.after??0});}
  if(route==='review'){
    walletAddress(q.operator);
    const head=await request('/v1/head',{operator:q.operator,direction:q.direction});
    const decision={type:decisionType,network:policy.network,configHash:policy.configHash,sender:policy.company,
      operator:q.operator,direction:q.direction,action:q.action,previous:head.direction?.id??null,
      operatorAdmission:q.direction==='operator'?null:head.operator?.id??null,
      licenceDigest:q.licenceDigest,testDigest:q.testDigest,reasonDigest:q.reasonDigest,serviceOrigin:q.serviceOrigin,validUntil:q.validUntil};
    checkDecision(decision,policy);
    const now=Math.floor(Date.now()/1000);
    if(q.action==='disconnect')assert(head.direction?.action==='connect','No admission to disconnect.');
    else{
      assert(q.validUntil>now,'Admission expiry must be in the future.');
      if(q.direction!=='operator')assert(head.operator?.action==='connect' && q.validUntil<=head.operator.validUntil,'Admit the operator for this period first.');
    }
    return {decision};
  }
  assert.equal(route,'submit');
  checkDecision(q.decision,policy);
  const signature=signDecision(q.decision,policy,unlock(q.password));
  session();
  const result=await request('/v1/decision',{decision:q.decision,signature});
  assert.equal(result.id,hash(q.decision),'Unexpected decision receipt.');
  return result;
}
