// Offline Fulu mainnet witness. No RPC, transaction builder or settlement authority.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bls} from './eth-bls.mjs';
import {inclusion} from './evidence.runtime.mjs';
import {route} from './market.runtime.mjs';
import {id} from './ethers-v6.mjs';
const pin='0xafa5aa04e42efa12d805b5bc02ba86b9f4ae266aa34122fa2ff5fb195cbede56';
const genesis='0x4b363db94e286120d76eb905340fdd4e54bfe9f06bf33ff6cf5ad27f511bfe95';
const hex=b=>'0x'+b.toString('hex');
const bytes=(x,n)=>{
 assert(typeof x==='string'&&/^0x([a-f0-9]{2})*$/i.test(x)&&x.length===n*2+2);
 return Buffer.from(x.slice(2),'hex');
};
const pair=(a,b)=>createHash('sha256').update(a).update(b).digest();
const pad=b=>{assert(b.length<=32);return Buffer.concat([b,Buffer.alloc(32-b.length)])};
function uint(n,width=8){
 assert(typeof n==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(n)&&BigInt(n)<1n<<BigInt(8*width));
 return pad(Buffer.from(BigInt(n).toString(16).padStart(width*2,'0'),'hex').reverse());
}
function tree(a){
 let nodes=a.slice();
 while(nodes.length&(nodes.length-1))nodes.push(Buffer.alloc(32));
 while(nodes.length>1)nodes=nodes.filter((_,i)=>i%2===0).map((n,i)=>pair(n,nodes[2*i+1]));
 return nodes[0];
}
function branch(root,nodes,i,target){
 assert(nodes.length===Math.floor(Math.log2(i)));
 for(const node of nodes){const b=bytes(node,32);root=i%2?pair(b,root):pair(root,b);i>>=1}
 assert(i===1&&root.equals(bytes(target,32)),'Incorrect SSZ branch');
}
function beacon(h){
 return tree([uint(h.slot),uint(h.proposer_index),bytes(h.parent_root,32),bytes(h.state_root,32),bytes(h.body_root,32)]);
}
function execution(h){
 const x=h.execution,b=bytes(x.logs_bloom,256),extra=bytes(x.extra_data,(x.extra_data.length-2)/2);
 const root=tree([bytes(x.parent_hash,32),pad(bytes(x.fee_recipient,20)),bytes(x.state_root,32),
  bytes(x.receipts_root,32),tree(Array.from({length:8},(_,i)=>b.subarray(32*i,32*i+32))),
  bytes(x.prev_randao,32),uint(x.block_number),uint(x.gas_limit),uint(x.gas_used),uint(x.timestamp),
  pair(pad(extra),uint(String(extra.length))),uint(x.base_fee_per_gas,32),bytes(x.block_hash,32),
  bytes(x.transactions_root,32),bytes(x.withdrawals_root,32),uint(x.blob_gas_used),uint(x.excess_blob_gas)]);
 branch(root,h.execution_branch,25,h.beacon.body_root);
 assert.equal(BigInt(x.timestamp),1606824023n+BigInt(h.beacon.slot)*12n);
 return x;
}
const pubroot=x=>{const p=bytes(x,48);return pair(p.subarray(0,32),pad(p.subarray(32)))};
export function verifiedExecution({boot,update:u}){
 const a=boot.header.beacon,t=u.attested_header.beacon,f=u.finalized_header.beacon;
 assert.equal(hex(beacon(a)),pin);
 const c=boot.current_sync_committee;
 assert.equal(c.pubkeys.length,512);
 branch(pair(tree(c.pubkeys.map(pubroot)),pubroot(c.aggregate_pubkey)),boot.current_sync_committee_branch,86,a.state_root);
 const signatureSlot=BigInt(u.signature_slot);
 assert(BigInt(a.slot)<BigInt(f.slot)&&BigInt(f.slot)<=BigInt(t.slot)&&BigInt(t.slot)<signatureSlot);
 assert(signatureSlot/8192n===BigInt(a.slot)/8192n,'Untrusted committee period');
 branch(beacon(f),u.finality_branch,169,t.state_root);
 const domain=Buffer.concat([bytes('0x07000000',4),pair(pad(bytes('0x06000000',4)),bytes(genesis,32)).subarray(0,28)]);
 const bits=bytes(u.sync_aggregate.sync_committee_bits,64);
 const keys=c.pubkeys.filter((_,i)=>bits[i>>3]&(1<<(i%8))).map(x=>bytes(x,48));
 assert(keys.length*3>=1024);
 const key=bls.aggregatePublicKeys(keys);
 assert(bls.verify(bytes(u.sync_aggregate.sync_committee_signature,96),pair(beacon(t),domain),key,
 {DST:'BLS_SIG_BLS12381G2_XMD:SHA-256_SSWU_RO_POP_'}),'Invalid Ethereum committee signature');
 execution(u.attested_header);
 const x=execution(u.finalized_header);
 return {chain:1,slot:f.slot,height:x.block_number,block:x.block_hash,root:x.state_root,participants:keys.length};
}
const code={
 USDC:'0xd80d4b7c890cb9d6a4893e6b52bc34b56b25335cb13716e0d1d31383e6b41505',
 implementation:'0xcdfb7d322961af3acae7a8f7ee8b69c205b36f576cc5b077f170c7eb8ecbe3ea',
 USDT:'0xb44fb4e949d0f78f87f79ee46428f23a2a5713ce6fc6e0beb3dda78c2ac1ea55',
 DAI:'0x4e36f96ee1667a663dfaac57c4d185a0e369a3a217e0079d49620f34f85d1ac7'
};
export function verifyTokens(witness,proofs){
 const x=verifiedExecution(witness);
 function account(name,address){
  const p=proofs[name];
  assert.equal(p.address.toLowerCase(),address);
  const [, ,storage,hash]=inclusion(x.root,address,p.accountProof);
  assert.equal(hash,code[name],'Token code changed');
  return storage;
 }
 for(const name of ['USDC','USDT','DAI']){
  const r=route('1-'+name);
  assert(r.chainId===1&&r.decimals===(name==='DAI'?18:6));
  const storage=account(name,r.token);
  if(name==='USDC'){
   const slot=id('org.zeppelinos.proxy.implementation');
   const impl=inclusion(storage,slot,proofs.USDC.storageProof[0].proof);
   assert.equal(impl,'0x43506849d7c04f9138d1a2050bbf3a0c054402dd');
   account('implementation',impl);
  }
 }
 return {...x,assets:Object.keys(code),executionEnabled:false};
}
