import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash,verify} from '../crypto.mjs';

const authorizations=new WeakMap();
const redirects=new WeakMap();
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const nonce=()=>randomBytes(32).toString('hex');

// Only the wallet which started the session can release its short-lived browser link.
export function takeCardEnrollmentURL(wallet,key,now=Math.floor(Date.now()/1000)){
  const link=redirects.get(wallet);
  if(!link||link.key!==key||link.expires<=now)return null;
  redirects.delete(wallet);
  return link.url;
}

export async function cardService({wallet,item,policy,route,q,post,sign,session}){
  assert(item.direction.startsWith('USDB/'),'Select a fiat payout direction.');
  const clock=()=>Math.floor(Date.now()/1000);
  const owner=wallet.key.publicKey;
  assert(item.operator.startsWith('dbq1_')&&owner.startsWith('dbq1_'),'Card verification requires ML-DSA-44 wallet identities.');
  const scope={network:policy.network,configHash:policy.configHash,owner,operator:item.operator,
    origin:item.serviceOrigin,direction:item.direction,directionAdmission:item.directionAdmission};
  const scopeHash=hash(scope);
  let auth=authorizations.get(wallet);
  if(route==='card-start'||q.password||!auth||auth.scope!==scopeHash||auth.until<=clock()){
    assert(q.password,'Unlock your wallet to verify the payout card.');
    const grant={type:'DUEBYTE_CARD_READ_AND_LINK_V1',...scope,nonce:nonce(),expires:clock()+600};
    auth={grant,signature:sign(grant,q.password),scope:scopeHash,until:grant.expires};
    authorizations.set(wallet,auth);
  }
  const start=route==='card-start';
  if(!start)assert(digest(q.enrollment),'Choose a registered payout card.');
  const query={type:start?'DUEBYTE_START_CARD_V1':'DUEBYTE_CHECK_CARD_V1',...scope,
    grant:hash(auth.grant),nonce:nonce(),enrollment:start?null:q.enrollment,expires:Math.min(clock()+60,auth.until)};
  const response=await post(item.serviceOrigin,start?'/v1/duebyte/card/start':'/v1/duebyte/card/status',
    {authorization:auth.grant,customerSignature:auth.signature,query},32768);
  session();
  const m=response.result;
  assert(m?.type==='DUEBYTE_CARD_RESULT_V1'&&m.query===hash(query)&&verify(m,response.signature,item.operator)&&
    Number.isSafeInteger(m.expires)&&m.expires>clock()&&m.expires<=query.expires&&digest(m.enrollment),
    'The operator did not provide a current signed card check.');
  if(start){
    assert(m.status==='pending','Unexpected enrollment status.');
    const url=new URL(m.url);
    assert(url.origin===item.serviceOrigin&&url.protocol==='https:'&&!url.username&&!url.password&&!url.hash,
      'Unapproved card enrollment page.');
    const key=nonce();
    redirects.set(wallet,{url:url.href,key,expires:m.expires});
    return {enrollment:m.enrollment,launch:'/card-enrollment/'+key,status:'pending'};
  }
  assert(m.enrollment===q.enrollment,'The operator returned a different card.');
  const states=['pending','declined','expired','revoked','unsupported','verified'];
  assert(states.includes(m.status),'Unknown card verification result.');
  if(m.status!=='verified')return {status:m.status};
  assert(m.accountVerified===true&&m.holderMatched===true&&m.creditEligible===true&&
    m.currency===item.direction.split('/')[1]&&typeof m.last4==='string'&&/^\d{4}$/.test(m.last4)&&
    digest(m.methodRef),'The operator could not verify card ownership and payout eligibility.');
  return {status:'verified',last4:m.last4,methodRef:m.methodRef};
}
