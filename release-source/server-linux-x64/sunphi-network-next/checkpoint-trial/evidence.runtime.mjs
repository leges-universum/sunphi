import assert from 'node:assert/strict';
import {decodeRlp,encodeRlp,keccak256,AbiCoder} from './ethers-v6.mjs';
import {verify,hash,exact} from './crypto.mjs';
const abi=AbiCoder.defaultAbiCoder();
export const lockKey=f=>keccak256(abi.encode(['bytes32','address','address','uint256','bytes32','uint64'],
 ['0x'+hash(f),f.payer,f.recipient,f.payment,'0x'+f.commitment,f.until]));
export const storageKey=f=>keccak256(abi.encode(['bytes32','uint256'],[lockKey(f),0]));
// Verify inclusion, never infer expiry from an empty path. Require canonical RLP and the full key.
export function inclusion(root,key,nodes,allowAbsent=false){
 assert(Array.isArray(nodes)&&nodes.length>0&&nodes.length<=65);
 let expected=root,tail=keccak256(key).slice(2);
 for(const [i,bytes] of nodes.entries()){
  assert(typeof bytes==='string'&&bytes.length<=4098&&keccak256(bytes)===expected);
  const node=decodeRlp(bytes);
  assert(encodeRlp(node)===bytes&&Array.isArray(node));
  if(node.length===17){
   assert(tail.length);expected=node[parseInt(tail[0],16)];tail=tail.slice(1);
   if(allowAbsent&&expected==='0x'&&i===nodes.length-1)return null;
  }else{
   assert(node.length===2);
   const flag=parseInt(node[0][2],16);
   assert(flag<4&&(flag%2||node[0][3]==='0'));
   const path=node[0].slice(flag%2?3:4);
   if(allowAbsent&&i===nodes.length-1&&!tail.startsWith(path))return null;
   assert(tail.startsWith(path));tail=tail.slice(path.length);
   if(flag>=2){assert(!tail.length&&i===nodes.length-1);return decodeRlp(node[1])}
   assert(path.length);expected=node[1];
  }
  if(Array.isArray(expected))expected=keccak256(encodeRlp(expected));
 }
 throw Error('Incomplete inclusion proof');
}
export function attest(message,signatures,committee){
 assert(committee.length>=3&&new Set(committee).size===committee.length);
 assert(Array.isArray(signatures)&&signatures.length<=committee.length);
 const seen=new Set();
 for(const {id,sig} of signatures){
  assert(!seen.has(id)&&committee.includes(id)&&verify(message,sig,id),'Invalid checkpoint signature');seen.add(id);
 }
 assert(seen.size*3>=committee.length*2,'No checkpoint quorum');
}
export function outcome(f,proof,policy){
 const {header:h,signatures,account,storage}=proof;
 exact(h,['domain','network','chain','height','block','root','time','epoch']);
 assert(h.domain==='DueByte/LocalFinality/254'&&h.network===f.network&&h.epoch===policy.epoch&&h.chain===31337&&f.chain===h.chain);
 assert([h.block,h.root].every(x=>/^0x[a-f0-9]{64}$/.test(x)));
 assert(Number.isSafeInteger(h.height)&&h.height>f.floor&&Number.isSafeInteger(h.time)&&h.time>=f.start);
 attest(h,signatures,policy.readers);
 attest(h,proof.crosscheck,policy.auditors);
 const [, ,state,code]=inclusion(h.root,f.contract,account);
 assert(code===f.code,'Unrecognized settlement bytecode');
 const result=inclusion(state,storageKey(f),storage);
 if(result==='0x01')return 'locked';
 assert(['0x02','0x03','0x04'].includes(result),'A final payment, refund or expiry proof is required');
 if(result!=='0x02')assert(h.time>=f.until);
 return ['','','paid','refunded','unfunded'][Number(result)];
}
export function terminal(f,proof,policy){
 const value=outcome(f,proof,policy);
 assert(value!=='locked','Locked funds are not a terminal outcome');
 return value;
}
