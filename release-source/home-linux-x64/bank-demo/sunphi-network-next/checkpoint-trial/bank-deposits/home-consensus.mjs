import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {rpc} from '../client.mjs';
import {entryId,pilotChain} from '../research/bank-deposit-rules.mjs';
import {boundedHttpQuery} from '../research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from '../research/bounded-query.mjs';

export function connectBankConsensus(config,connection,bounded,verifiedView){
  const registry=config.bankDepositPilot;
  assert(config.trialOnly && config.chainId===pilotChain && registry);
  const query=boundedHttpQuery(bounded.url),configHash=hash(config);
  return (keys,scope)=>{
    assert.equal(registry.scope,scope);
    for(const [role,key] of Object.entries(registry.keys))assert.equal(keys[role].publicKey,key);
    return {close(){},async submit(packet){
      const body=packet.body,request={type:'dbusd-entry',id:entryId(body.kind,body.ref)};
      const wire=Buffer.from(JSON.stringify(packet)).toString('base64'),digest=hash(body);
      let broadcast=false,lastError;
      for(const end=Date.now()+45000;Date.now()<end;){
        const certificate=verifiedView()?.certificate;
        let record;
        if(certificate){
          const root=certificate.appHash;
          try{
            const proof=await query.withLease(root,q=>q(request,root));
            const result=verifyBoundedQuery(proof,request,root,configHash);
            assert.equal(result.height,certificate.appHeight);
            record=result.data;
          }catch(e){lastError=e;}
          if(record){
            assert.equal(record.digest,digest,'Conflicting USDRM operation in the signed chain.');
            return {height:record.height};
          }
          if(record===null && !broadcast){
            const result=await rpc(connection.rpc,'broadcast_tx_sync',{tx:wire});
            broadcast=true;
            if(result.code!==0)lastError=Error('USDRM transaction rejected by mempool.');
          }
        }
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      throw Error('USDRM inclusion could not be verified. '+(lastError?.message??'Waiting for a verified Home checkpoint.'));
    }};
  };
}
