import {handover} from '../research/pq-migration/scheduled-handover.mjs';
import assert from 'node:assert/strict';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {publicKey} from './crypto.mjs';
import {rpc} from './client.mjs';
import {signBytes} from '../../duebyte-node-installer-20261119/seat-witness.mjs';

// The wallet verifier authenticates the target block. Each displayed signature
// must independently verify for that exact block and a known consensus key.
export function readBlockSignatures(chain,certificate,validators,reply){
 const {commit,header}=reply.signed_header;
 assert.equal(header.chain_id,chain);
 assert.equal(Number(header.height),certificate.height);
 assert.equal(Number(commit.height),certificate.height);
 assert(/^[0-9a-f]{64}$/i.test(certificate.blockHash));
 assert.equal(commit.block_id.hash.toLowerCase(),certificate.blockHash.toLowerCase());
 assert(/^[0-9a-f]{64}$/i.test(commit.block_id.parts.hash));
 assert(Number.isSafeInteger(commit.block_id.parts.total)&&commit.block_id.parts.total>0);
 assert(Number.isSafeInteger(commit.round)&&commit.round>=0);
 assert(Array.isArray(commit.signatures)&&commit.signatures.length<=256);
 const known=new Map();
 for(const {key,mlDsa44} of validators){
  const raw=Buffer.from(mlDsa44??key,mlDsa44===undefined?'base64url':'base64');
  assert(mlDsa44===undefined ? raw.length===32 : raw.length===1312 && raw.toString('base64')===mlDsa44);
  const address=createHash('sha256').update(raw).digest('hex').slice(0,40).toUpperCase();
  assert(!known.has(address),'Duplicate consensus key');
  const verifier=mlDsa44===undefined ? publicKey(key) : createPublicKey({
   format:'der',type:'spki',key:Buffer.concat([Buffer.from('30820532300b06096086480165030403110382052100','hex'),raw])
  });
  known.set(address,{key,verifier,size:mlDsa44===undefined?64:2420});
 }
 const rows=[],seen=new Set();
 for(const sig of commit.signatures){
  if(sig.block_id_flag!==2||!known.has(sig.validator_address))continue;
  const {key,verifier,size}=known.get(sig.validator_address),bytes=Buffer.from(sig.signature,'base64');
  assert(!seen.has(key)&&bytes.length===size&&bytes.toString('base64')===sig.signature);
  assert(verify(null,signBytes(commit,sig,chain),verifier,bytes),'Invalid block signature');
  seen.add(key);rows.push({validator:key,address:sig.validator_address,signature:sig.signature});
 }
 return {height:certificate.height,blockHash:certificate.blockHash,rows};
}

export async function recentBlockSignatures(wallet,project){
 const {state,certificate}=await wallet.view(),authority=state.authority;
 const keys=authority?.posSlashing?.voting?.validators??authority?.validators??wallet.client.config.control.validators;
 const reply=await rpc(wallet.url,'commit',{height:String(certificate.height)});
 const chain=wallet.client.config.chainId,url=wallet.url;
 const validators=await handover.walletVoteKeys(chain,certificate.height,keys,key=>wallet.client.bondedVotingKey(certificate.appHash,key));
 const result=readBlockSignatures(chain,certificate,validators,reply);
 return project(result,state,{canonical:reply.canonical,chain,url,certificate,validators});
}

// Match only a linked server in the same authenticated view used to check the commit.
export async function recentNodeSignature(wallet,node,overview){
 assert(typeof node==='string'&&/^[a-f0-9]{64}$/.test(node),'Invalid server ID.');
 return recentBlockSignatures(wallet,(result,state,proof)=>{
  const linked=overview(state,wallet.key.publicKey).nodes.some(n=>n.kind==='server'&&n.id===node);
  assert(linked,'Server not linked to this wallet.');
  const roster=state.authority?.bondedAdmission?.activeValidators;
  assert(Array.isArray(roster),'Validator list unavailable.');
  const voter=roster.find(v=>v.node===node&&v.power>0);
  if(!voter)return {node,height:result.height,outcome:'inactive'};
  return nodeSignatureResult(node,voter.key,result,proof);
 });
}

// At the tip a gateway can still be collecting votes. Only report absence
// for the canonical commit. Retry once outside the wallet lane, pinned to
// the original verified height, hash and validator keys.
function nodeSignatureResult(node,key,result,{canonical,chain,url,certificate,validators}){
 const height=result.height;
 const classify=(rows,final)=>({node,height,outcome:rows.some(row=>row.validator===key)
  ?'verified':final===true?'absent':'incomplete'});
 const initial=classify(result.rows,canonical);
 if(initial.outcome!=='incomplete')return initial;
 return async valid=>{
  assert(valid(),'Wallet session changed.');
  await new Promise(resolve=>setTimeout(resolve,12000));
  assert(valid(),'Wallet session changed.');
  const reply=await rpc(url,'commit',{height:String(height)});
  assert(valid(),'Wallet session changed.');
  return classify(readBlockSignatures(chain,certificate,validators,reply).rows,reply.canonical);
 };
}
