import assert from 'node:assert/strict';

// Adapter for the admitted operator's HTTPS origin. Its processor adapter
// authenticates directly to the contracted bank or payout processor.
export function createCardVerification({operator,origin,network,configHash,admitted,processor,sign,now,crypto:{exact,hash,verify}}){
  return async function handle(path,{query,authorization,customerSignature}){
    const start=path==='/v1/duebyte/card/start';
    assert(start||path==='/v1/duebyte/card/status');
    const scope=['network','configHash','owner','operator','origin','direction','directionAdmission'];
    exact(authorization,['type',...scope,'nonce','expires']);
    exact(query,['type',...scope,'grant','nonce','enrollment','expires']);
    assert(authorization.type==='DUEBYTE_CARD_READ_AND_LINK_V1'&&query.grant===hash(authorization));
    for(const key of scope)assert.equal(query[key],authorization[key]);
    assert(verify(authorization,customerSignature,query.owner)&&query.operator===operator&&query.origin===origin&&
      query.network===network&&query.configHash===configHash);
    const t=now();
    assert([authorization.nonce,query.nonce].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)));
    assert(Number.isSafeInteger(authorization.expires)&&authorization.expires>t&&authorization.expires<=t+600);
    assert(Number.isSafeInteger(query.expires)&&query.expires>t&&query.expires<=Math.min(t+60,authorization.expires));
    assert(/^USDB\/[A-Z]{3}$/.test(query.direction)&&await admitted(operator,query.direction,query.directionAdmission));
    assert(query.type===(start?'DUEBYTE_START_CARD_V1':'DUEBYTE_CHECK_CARD_V1'));
    const currency=query.direction.split('/')[1];
    const context={owner:query.owner,operator,currency,origin,network,directionAdmission:query.directionAdmission};
    const validRef=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
    const result={type:'DUEBYTE_CARD_RESULT_V1',query:hash(query),expires:query.expires};
    if(start){
      assert.equal(query.enrollment,null);
      // Opening the same signed grant twice returns the same hosted session.
      const started=await processor.start(context,query.grant);
      assert(validRef(started.enrollment));
      const url=new URL(started.url);
      assert(url.origin===origin&&!url.username&&!url.password&&!url.hash&&url.protocol==='https:');
      Object.assign(result,{enrollment:started.enrollment,status:'pending',url:url.href});
    }else{
      assert(validRef(query.enrollment));
      const fact=await processor.lookup(query.enrollment,context);
      // lookup must use a private provider API/authenticated posting, never browser form input.
      assert(fact&&fact.enrollment===query.enrollment&&scope.filter(k=>k in context).every(k=>fact[k]===context[k])&&fact.currency===currency);
      assert(Number.isSafeInteger(fact.checkedAt)&&fact.checkedAt<=now()&&fact.checkedAt>=now()-60,'Refresh the processor result.');
      result.enrollment=query.enrollment;
      if(['pending','expired','declined','revoked','unsupported'].includes(fact.status))result.status=fact.status;
      else{
        assert.equal(fact.status,'completed');
        if(fact.accountVerified!==true||fact.holderMatched!==true)result.status='declined';
        else if(fact.creditEligible!==true)result.status='unsupported';
        else{
          assert(validRef(fact.methodRef)&&typeof fact.last4==='string'&&/^\d{4}$/.test(fact.last4));
          Object.assign(result,{status:'verified',accountVerified:true,holderMatched:true,creditEligible:true,
            currency,last4:fact.last4,methodRef:fact.methodRef});
        }
      }
    }
    assert(result.expires>now());
    return {result,signature:await sign(result)};
  };
}
