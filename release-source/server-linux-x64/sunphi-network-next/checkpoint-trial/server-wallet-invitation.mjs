import {continuous} from './research/continuous-policy.mjs';
import {openProfile,trialConfig} from './research/open-profile.mjs';
import assert from 'node:assert/strict';
import {existsSync,linkSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {walletAddress} from './indexed-wallet-payment.mjs';
import {hash,sign} from './crypto.mjs';
import {PROFILE,envelope} from './core.mjs';
import {rpc} from './client.mjs';
import {readRewardIdentity} from './reward-identity.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {openPolicy,initialPayout,REGISTER_SERVER,NOMINATE_RECIPIENT} from './research/server-reward-registration.mjs';

export const recipientRequest='requested-recipient.json';
export function saveRecipient(directory,wallet){
 walletAddress(wallet);
 const file=join(directory,recipientRequest);
 if(!existsSync(file)){
  const temp=file+'.'+randomUUID();
  writeFileSync(temp,JSON.stringify({wallet}),{mode:0o600,flag:'wx',flush:true});
  try{linkSync(temp,file);}catch(error){if(error.code!=='EEXIST')throw error;}finally{unlinkSync(temp);}
 }
 assert.equal(JSON.parse(readFileSync(file)).wallet,wallet,'A different wallet is already requested.');
}

export async function nextServerInvitation({read,height,config,key,wallet}){
 walletAddress(wallet);
 const configHash=hash(config),node=paymentWorkerId(configHash,key.publicKey);
 const account=await read('reward-account',node);
 if(!account){
  const head=await read('server-enrollment',null);
  if(openProfile({configHash})||continuous({configHash},head)){
   if(!head)return {node,status:'Waiting for the registration service'};
   assert.deepEqual(head.policy,openPolicy(configHash));assert.equal(head.id,hash(head.policy));
   const index=head.queue.indexOf(key.publicKey);
   if(index>=0)return {node,status:'Registration queue position '+(index+1),next:head.next};
   if(head.queue.length>=head.policy.limit)return {node,status:'Registration queue full. Retrying automatically',next:head.next};
  }else if(!head || height+1<head.policy.notBefore || height+1>head.policy.expires || head.count>=head.policy.limit)
   return {node,status:'Waiting for network registration'};
  assert(head.id===hash(head.policy)&&head.policy.configHash===configHash&&head.policy.network===config.chainId);
  return {node,status:'Submitting server registration',action:{type:REGISTER_SERVER,window:head.id}};
 }
 if(account.payouts.length){
  assert.deepEqual(account.payouts,[{wallet,weight:1}],'The server already pays another wallet.');
  return {node,status:'Wallet connected'};
 }
 assert.equal(account.management,key.publicKey,'The server has a separate management key.');
 const offer=await read('server-recipient',node),sequence=account.sequence+1;
 if(offer){
  assert(offer.wallet===wallet && offer.management===key.publicKey && offer.sequence===sequence,'Another invitation is pending.');
  return {node,status:'Invitation ready in Home'};
 }
 const body=initialPayout(configHash,node,wallet,sequence);
 return {node,status:'Submitting wallet invitation',action:{type:NOMINATE_RECIPIENT,node,wallet,sequence,previous:null,signature:sign(body,key.privateKey)}};
}

export async function updateServerInvitation(directory,profile,status){
 const wallet=JSON.parse(readFileSync(join(directory,recipientRequest))).wallet,config=profile.config,configHash=hash(config);
 const key=readRewardIdentity(directory,config.chainId);
 assert.equal(key?.configHash,configHash);
 const url='http://127.0.0.1:'+(profile.basePort+1);
 const {block}=await rpc(url,'block',{height:status.sync_info.latest_block_height});
 assert.equal(block.header.chain_id,config.chainId);
 const height=Number(block.header.height)-1,root=block.header.app_hash.toLowerCase();
 const service=profile.schemaUpgrade??profile.fresh;
 assert(Number.isSafeInteger(service?.readPort),'The node needs an indexed registration reader.');
 const http=boundedHttpQuery('http://127.0.0.1:'+service.readPort);
 const {action,...result}=await http.withLease(root,query=>nextServerInvitation({wallet,key:key.work,height,config,read:async(type,id)=>{
  const request={type,id},record=verifyBoundedQuery(await query(request,root),request,root,configHash);
  assert(record.height===height && !record.isolatedIssuance);
  return record.data;
 }}));
 if(action){
  const tx=Buffer.from(JSON.stringify(registrationEnvelope(config,action,key.work))).toString('base64');
  const response=await rpc(url,'broadcast_tx_sync',{tx});
  assert(Number(response.code)===0 || /already exists in cache/i.test(response.log??''),'Registration request declined.');
 }
 const info={...result,height};
 // Keep the proof-bound recipient in memory only, outside server-progress.json.
 if(result.status==='Wallet connected')Object.defineProperty(info,'verifiedRecipient',{value:wallet});
 return info;
}

export function registrationEnvelope(config,action,key){
 const configHash=hash(config);
 if(configHash!==hash(trialConfig))return envelope(config,action,key);
 assert([REGISTER_SERVER,NOMINATE_RECIPIENT].includes(action.type));
 const body={domain:PROFILE+'/TX',configHash,action,author:key.publicKey};
 return {body,signature:sign(body,key.privateKey)};
}
