// Ethereum mainnet, post-Byzantium receipts. Recompute the canonical block receipt commitment.
import assert from 'node:assert/strict';
import {encodeRlp as reference,keccak256 as referenceHash} from './ethers-v6.mjs';
import {createHash,getHashes} from 'node:crypto';
// Only byte strings and nested lists occur in receipt tries. Bound lengths
// using the existing RPC body and receipt limits. Never silently truncate hex.
function pack(v){
 const list=Array.isArray(v);
 if(!list)assert(typeof v==='string'&&v.length%2===0&&/^0x[0-9a-f]*$/.test(v));
 const data=list?Buffer.concat(v.map(pack)):Buffer.from(v.slice(2),'hex');
 const n=data.length,base=list?192:128;
 if(!list&&n===1&&data[0]<128)return data;
 if(n<=55)return Buffer.concat([Buffer.from([base+n]),data]);
 const width=Math.ceil(n.toString(16).length/2);
 const prefix=Buffer.alloc(width+1);
 prefix[0]=base+55+width;
 prefix.writeUIntBE(n,1,width);
 return Buffer.concat([prefix,data]);
}
const encodeRlp=v=>'0x'+pack(v).toString('hex');
const keccak256=getHashes().includes('keccak-256')
 ?v=>'0x'+createHash('keccak-256').update(Buffer.from(v.slice(2),'hex')).digest('hex')
 :referenceHash;
for(const v of ['0x','0x00','0x80',[],['0x7f',[],['0x'+'ef'.repeat(256)]]]){
 const encoded=reference(v);
 assert.equal(encodeRlp(v),encoded);
 assert.equal(keccak256(encoded),referenceHash(encoded));
}
import {assets} from './exchange-ethereum.mjs';
export const tag=n=>'0x'+n.toString(16);
export function number(x){
 const n=Number(x);
 assert(Number.isSafeInteger(n)&&n>=0&&tag(n)===x);
 return n;
}
const bytes=n=>n===0?'0x':'0x'+n.toString(16).padStart(Math.ceil(n.toString(16).length/2)*2,'0');
function check(s,n){
 assert(typeof s==='string'&&/^0x(?:[0-9a-f]{2})*$/.test(s)&&(n===undefined||s.length===2+n*2));
 return s;
}
const compact=(p,leaf)=>'0x'+((leaf?2:0)+(p.length%2))+(p.length%2?'':'0')+p;
function branch(rows,depth){
 if(rows.length===1)return [compact(rows[0].key.slice(depth),true),rows[0].value];
 const first=rows[0].key;
 let stop=depth;
 while(stop<first.length&&rows.every(r=>r.key[stop]===first[stop]))stop++;
 if(stop>depth)return [compact(first.slice(depth,stop),false),child(rows,stop)];
 const groups=Array.from({length:16},()=>[]);
 for(const r of rows){
  assert(r.key.length>depth);
  groups[parseInt(r.key[depth],16)].push(r);
 }
 return [...groups.map(g=>g.length?child(g,depth+1):'0x'),'0x'];
}
function child(rows,depth){
 const node=branch(rows,depth),encoded=encodeRlp(node);
 return encoded.length<66?node:keccak256(encoded);
}
export function receiptRoot(receipts){
 if(!receipts.length)return keccak256(encodeRlp('0x'));
 const rows=receipts.map((r,i)=>{
  const type=number(r.type);
  assert(type<=4&&['0x0','0x1'].includes(r.status));
  const logs=r.logs.map(l=>[check(l.address,20),l.topics.map(t=>check(t,32)),check(l.data)]);
  const encoded=encodeRlp([bytes(number(r.status)),bytes(number(r.cumulativeGasUsed)),check(r.logsBloom,256),logs]);
  return {key:encodeRlp(bytes(i)).slice(2),value:type?bytes(type)+encoded.slice(2):encoded};
 });
 return keccak256(encodeRlp(branch(rows,0)));
}
const transfer='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const address=t=>{assert(/^0x0{24}[0-9a-f]{40}$/.test(t));return '0x'+t.slice(-40)};
export function decodeBlock(b,rs){
 const height=number(b.number),time=number(b.timestamp);
 check(b.hash,32);check(b.parentHash,32);check(b.receiptsRoot,32);
 assert(Array.isArray(rs)&&Array.isArray(b.transactions)&&rs.length===b.transactions.length&&rs.length<=16384);
 assert.equal(new Set(b.transactions).size,rs.length);
 assert.equal(receiptRoot(rs),b.receiptsRoot,'Receipt root mismatch');
 let offset=0,gas=0;
 const events=[];
 for(const [i,r] of rs.entries()){
  const tx=check(b.transactions[i],32);
  const linked=x=>assert(x.transactionHash===tx&&x.transactionIndex===tag(i)&&x.blockNumber===b.number&&x.blockHash===b.hash);
  linked(r);
  assert(number(r.cumulativeGasUsed)>gas);
  gas=number(r.cumulativeGasUsed);
  assert(r.status==='0x1'||!r.logs.length);
  for(const l of r.logs){
   linked(l);
   assert(l.removed===false&&number(l.logIndex)===offset++);
   if(l.topics[0]!==transfer||!assets.some(a=>a.token===l.address))continue;
   assert.equal(l.topics.length,3);
   const value=BigInt(check(l.data,32));
   if(value)events.push({contract:l.address,from:address(l.topics[1]),to:address(l.topics[2]),
    value:String(value),tx,index:number(l.logIndex)});
  }
 }
 assert.equal(number(b.gasUsed),gas);
 return {height,time,hash:b.hash,parent:b.parentHash,root:b.receiptsRoot,events};
}
