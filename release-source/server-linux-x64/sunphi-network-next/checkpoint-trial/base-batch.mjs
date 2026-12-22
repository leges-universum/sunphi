// Parse one complete Base channel in a finalized Ethereum blob transaction.
// A channel is evidence of publication. It cannot establish execution or settle a claim.
import {decodeRlp,keccak256,encodeRlp,concat,toBeHex} from './ethers-v6.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {brotliDecompressSync} from 'node:zlib';
const sender='0x5050f69a9786f081509234f1a7f4684b5e5b76c9',inbox='0xff00000000000000000000000000000000008453';
const bytes=(x,n)=>{assert(typeof x==='string'&&x.length===2*n+2&&/^0x[0-9a-f]+$/.test(x));return Buffer.from(x.slice(2),'hex')};
function frame(blob){
 const packed=bytes(blob,131072),raw=Buffer.alloc(127*1024);
 for(let i=0;i<1024;i++){
  const k=i*128,j=i*127,[a,b,c,d]=[0,32,64,96].map(t=>packed[k+t]);
  assert((a|b|c|d)<64);
  for(let t=0;t<128;t+=32)packed.copy(raw,j+t,k+t+1,k+t+32);
  raw[j+31]=a|((b&48)<<2);raw[j+63]=(b&15)|((d&15)<<4);raw[j+95]=c|((d&48)<<2);
 }
 const end=4+raw.readUIntBE(1,3);
 assert(raw[0]===0&&raw[4]===0&&end>=28&&end<=raw.length&&raw.subarray(end).every(x=>!x));
 assert.equal(raw.readUInt32BE(23),end-28);
 return {channel:raw.subarray(5,21).toString('hex'),index:raw.readUInt16BE(21),last:raw[end-1],body:raw.subarray(27,end-1)};
}
function spans(data){
 assert(data[0]===1);
 const raw=brotliDecompressSync(data.subarray(1),{maxOutputLength:16*1024*1024});
 const parsed=[];
 let p=0;
 while(p<raw.length){
  const marker=raw[p++];assert(marker>=184&&marker<=187);
  const width=marker-183,length=raw.readUIntBE(p,width);p+=width;
  const end=p+length;assert(length>=44&&end<=raw.length);
  const kind=raw[p++];
  if(kind===0){
   const fields=decodeRlp(raw.subarray(p,end));
   assert.equal(fields.length,5);
   const [parent,n,l1,t,txs]=fields;
   bytes(parent,32);bytes(l1,32);assert(Array.isArray(txs));
   const timestamp=Number(BigInt(t)),origin=Number(BigInt(n));
   assert(Number.isSafeInteger(timestamp)&&Number.isSafeInteger(origin));
   parsed.push({kind,parent,origin,l1,timestamp,hashes:txs.map(value=>keccak256(value))});p=end;continue;
  }
  assert(kind===1||kind===2,'Unsupported batch type '+kind);
  function uint(){
   let n=0;for(let i=0;i<7;i++){
    assert(p<end);const x=raw[p++];n+=(x&127)*2**(7*i);
    if(x<128)return n;
   }throw Error('Invalid span integer');
  }
  const relative=uint(),origin=uint();
  const parent=raw.subarray(p,p+20).toString('hex'),l1=raw.subarray(p+20,p+40).toString('hex');p+=40;
  const count=uint();assert(count>0&&count<=10000);
  p+=Math.ceil(count/8);
  const txCounts=Array.from({length:count},uint);assert(p<=end);
  parsed.push({kind,relative,origin,parent,l1,count,txCounts});p=end;
 }
 assert(parsed.length);return parsed;
}
export async function batchEvidence(readers,txHash,sidecars,kzg){
 bytes(txHash,32);assert(readers.length===2&&readers[0]!==readers[1]);
 const [left,right]=await Promise.all(readers.map(async call=>{
  assert.equal(await call('eth_chainId',[]),'0x1');
  const tx=await call('eth_getTransactionByHash',[txHash]);
  assert(tx.hash===txHash&&tx.from===sender&&tx.to===inbox&&tx.type==='0x3'&&tx.input==='0x');
  assert(tx.blobVersionedHashes.length>0&&tx.blobVersionedHashes.length<=16);
  const block=await call('eth_getBlockByNumber',[tx.blockNumber,false]);
  const receipt=await call('eth_getTransactionReceipt',[txHash]);
  assert(block.number===tx.blockNumber&&block.hash===tx.blockHash&&block.transactions[Number(tx.transactionIndex)]===txHash);
  assert(receipt.transactionHash===txHash&&receipt.status==='0x1'&&receipt.blockHash===tx.blockHash&&receipt.transactionIndex===tx.transactionIndex);
  const final=await call('eth_getBlockByNumber',['finalized',false]);
  assert(BigInt(final.number)>=BigInt(block.number));
  return {height:Number(block.number),block:block.hash,hashes:tx.blobVersionedHashes,slot:(Number(block.timestamp)-1606824023)/12};
 }));
 assert.deepEqual(left,right);
 assert(sidecars.finalized===true&&sidecars.execution_optimistic===false&&Array.isArray(sidecars.data)&&sidecars.data.length<=64);
 assert(sidecars.data.length<=16);
 // Recompute each commitment from the full blob and compare with the finalized transaction.
 const blobs=new Map();
 for(const body of sidecars.data){
  bytes(body,131072);
  const commitment=kzg.blobToKZGCommitment(body).toLowerCase();
  const digest='0x01'+createHash('sha256').update(bytes(commitment,48)).digest('hex').slice(2);
  if(left.hashes.includes(digest)){assert(!blobs.has(digest));blobs.set(digest,body)}
 }
 assert.equal(blobs.size,left.hashes.length);
 const frames=left.hashes.map(digest=>frame(blobs.get(digest)));
 assert(frames.every((f,i)=>f.channel===frames[0].channel&&f.index===i&&f.last===Number(i===frames.length-1)));
 const batches=spans(Buffer.concat(frames.map(f=>f.body)));
 return {txHash,height:left.height,block:left.block,slot:left.slot,blobs:frames.length,channel:frames[0].channel,batches,paymentsEnabled:false};
}
// Denim blocks with only L1 attributes and BaseTime before the sequenced list.
// Other deposits need their own authenticated origin, never silently skip them.
function systemMetadata(block,row,origin){
 const [first,second]=block.transactions;
 const word=n=>toBeHex(n,32);
 const source=(n,parts)=>keccak256(concat([word(n),keccak256(concat(parts))]));
 function deposit(tx,to,digest,index){
  assert(tx.type==='0x7e'&&tx.sourceHash===digest&&tx.blockHash===block.hash&&tx.blockNumber===block.number&&Number(tx.transactionIndex)===index);
  assert(tx.from==='0xdeaddeaddeaddeaddeaddeaddeaddeaddead0001'&&tx.to===to&&tx.value==='0x0'&&tx.mint==='0x0'&&tx.gas==='0xf4240'&&!tx.isSystemTx);
  const payload=encodeRlp([digest,tx.from,to,'0x','0x','0x0f4240','0x',tx.input]);
  assert.equal(keccak256(concat(['0x7e',payload])),tx.hash);
 }
 assert(first.input.startsWith('0x3db6be2b')&&first.input.length>=266);
 const fields=bytes(first.input,(first.input.length-2)/2);
 const seq=fields.readBigUInt64BE(12);
 assert.equal(fields.readBigUInt64BE(20),BigInt(origin.timestamp));
 assert.equal(fields.readBigUInt64BE(28),BigInt(row.origin));
 assert.equal('0x'+fields.subarray(100,132).toString('hex'),row.l1);
 deposit(first,'0x4200000000000000000000000000000000000015',source(1,[row.l1,word(seq)]),0);
 assert(/^0x86bdf394[0-9a-f]{64}$/.test(second.input));
 const ms=Number(BigInt('0x'+second.input.slice(10)));
 assert(ms>=0&&ms<1000&&ms%200===0);
 deposit(second,'0x4200000000000000000000000000000000000030',source(3,[word(block.number)]),1);
 return {sequence:String(seq),millisecond:ms,hashes:[first.hash,second.hash]};
}
export async function proveBlock(evidence,l2,l1,number){
 assert(new Set([...l1,...l2]).size===4&&l2.length===2&&l1.length===2);
 const tag='0x'+number.toString(16);
 const [a,b]=await Promise.all(l2.map(async(call,i)=>{
  assert.equal(await call('eth_chainId',[]),'0x2105');
  const block=await call('eth_getBlockByNumber',[tag,true]);
  assert.equal(block.number,tag);
  assert(BigInt((await call('eth_getBlockByNumber',['finalized',false])).number)>=BigInt(tag));
  const rows=evidence.batches.filter(r=>r.kind===0&&r.parent===block.parentHash&&r.timestamp===Number(block.timestamp));
  assert.equal(rows.length,1,'No unique batch matches the Base parent and timestamp');
  const [row]=rows;
  const pos=block.transactions.findIndex(t=>t.type!=='0x7e');
  assert(pos>=1&&row.hashes.length>0&&block.transactions.slice(pos).every(t=>t.type!=='0x7e'));
  assert.deepEqual(block.transactions.slice(pos).map(t=>t.hash),row.hashes);
  const source=await l1[i]('eth_getBlockByNumber',['0x'+row.origin.toString(16),false]);
  assert(source.hash===row.l1&&Number(source.number)===row.origin&&row.origin<=evidence.height);
  assert.equal(pos,2,'Additional deposit types require separate derivation');
  const metadata=systemMetadata(block,row,source);
  return {number,hash:block.hash,origin:row.origin,originHash:row.l1,sequenced:row.hashes.length,metadata,depositsExcluded:0,executionVerified:false,
   firstTransaction:row.hashes[0],publishedAt:evidence.height,paymentsEnabled:false};
 }));
 assert.deepEqual(a,b);return a;
}
