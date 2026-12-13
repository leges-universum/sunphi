// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {createPublicKey} from 'node:crypto';
import {exact,hash,hex,integer} from '../crypto.mjs';
import {rpc} from '../client.mjs';
import {paymentEnvelope} from '../indexed-wallet-payment.mjs';
import {boundedHttpQuery} from './bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './bounded-query.mjs';

export async function fundWalletRequest({wallet,view,servers,session,unlock,company},route,q){
  const {config}=wallet.client, cert=view.certificate;
  assert(hash(cert)===wallet.client.verifiedServiceCertificate && cert.height===cert.appHeight+1,'Wallet verification required');
  const list=[...new Set(servers)].slice(0,8);
  assert(list.length>=2,'Two network readers required');
  async function block(url,height){
    const res=await rpc(url,'block',{height:String(height)});
    const header=res.block.header;
    assert(header.chain_id===config.chainId && Number(header.height)===height);
    return {blockDigest:hex(res.block_id.hash.toLowerCase()),root:hex(header.app_hash.toLowerCase())};
  }
  const responses=await Promise.allSettled(list.map(async url=>{
    const [s,h]=await Promise.all([rpc(url,'status'),block(url,cert.height)]);
    assert(s.node_info.network===config.chainId && !s.sync_info.catching_up &&
      /^[a-fA-F0-9]{40}$/.test(s.node_info.id) && h.root===cert.appHash && h.blockDigest===cert.blockHash.toLowerCase());
    return {url,id:s.node_info.id.toLowerCase()};
  }));
  const peers=new Map(responses.filter(r=>r.status==='fulfilled').map(r=>[r.value.id,r.value.url]));
  assert(peers.size>=2,'Two nodes must confirm the wallet checkpoint');session();
  const result=await boundedHttpQuery(wallet.client.bounded.url).withLease(cert.appHash,async query=>{
    async function read(id){
      const request={type:'financial-record',id};
      const v=verifyBoundedQuery(await query(request,cert.appHash),request,cert.appHash,hash(config));
      assert(v.height===cert.appHeight && !v.isolatedIssuance);return v.data;
    }
    const state=await read('fund-sale-status');session();
    if(route==='status'){exact(q,[]);return state;}
    assert(['lookup','relay'].includes(route));
    exact(q,route==='relay'?['sourceHeight','decisionId','password']:['sourceHeight']);
    const height=integer(q.sourceHeight,1);assert(height<=cert.appHeight);
    const [a,b]=await Promise.all([...peers.values()].slice(0,2).map(url=>block(url,height)));
    assert.deepEqual(a,b,'Source block differs between nodes');
    const source=await read('fund-council-block:'+height);
    session();
    if(!source){assert(route==='lookup','Decision unavailable');return {sourceHeight:height,blockDigest:a.blockDigest};}
    const {decision}=source.packet;
    assert(source.sourceHeight===height && hash(decision)===hex(source.decisionId));
    const available=source.decisionId===state.latest?.decisionId && height===state.latest?.height &&
      decision.previous===(state.stop?.decisionId??null) && state.stop?.decisionId!==source.decisionId &&
      decision.until>cert.appHeight && ['pause','resume'].includes(decision.operation);
    if(route==='lookup')return {sourceHeight:height,blockDigest:a.blockDigest,decisionId:source.decisionId,
      decision,available,ballotId:source.ballotId,approvalsCount:source.packet.approvals.length};
    assert(wallet.key.publicKey===company && available && source.decisionId===hex(q.decisionId),'Review the current Fund decision');
    const signer=unlock(q.password);
    assert(signer.publicKey===company && signer.signer?.asymmetricKeyType==='ml-dsa-44');
    const signingKey=createPublicKey(signer.signer).export({format:'der',type:'spki'}).toString('base64');
    const wire=paymentEnvelope(config,{type:'FINANCIAL_PARTNER_OPERATION_V1',operation:'council-'+decision.operation,
      mandate:decision.mandate,signingKey,payload:{sourceHeight:height,decisionId:source.decisionId}},signer);
    session();await wallet.broadcast(wire);
    return {status:'submitted',decisionId:source.decisionId,transaction:hash(wire)};
  });
  session();return result;
}
