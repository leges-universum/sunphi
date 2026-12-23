// Isolated EIP-1193 order reader and detached signature journal. Never submits a transaction.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Interface,keccak256,getAddress} from './ethers-v6.mjs';
import {hash} from './crypto.mjs';
import {current,routeAllowed,strict,request} from './scope.runtime.mjs';
import {verifiedCall,verifyDetached} from './stage-review.runtime.mjs';
import {outcome} from './evidence.runtime.mjs';

const token=new Interface(['function decimals() view returns(uint8)','function allowance(address,address) view returns(uint256)']);
const read=(p,method,...params)=>p.request({method,params});
async function pair(sources,fn){
 assert(sources.length===2&&sources[0]!==sources[1]);
 let timeout;
 try{
  const [a,b]=await Promise.race([Promise.all(sources.map(fn)),new Promise((_,reject)=>{
   timeout=setTimeout(()=>reject(Error('Provider unavailable')),8000);
  })]);
  assert.deepEqual(a,b,'Providers disagree');return a;
 }finally{clearTimeout(timeout)}
}
export async function quote(s,id,sources,gasLimit){
 const f=s.fills[id].terms,r=s.policy.routes[f.route];
 assert(strict(s.policy)&&f.chain===31337&&routeAllowed(s.policy,f.route)&&f.until>s.time+60);
 assert(!s.controls.paused&&!s.controls.revoked&&s.controls.epoch===s.policy.partner.epoch);
 assert(r.token===f.token&&r.contract===f.contract&&r.code===f.code);
 const state=await pair(sources,async p=>{
  assert.equal(BigInt(await read(p,'eth_chainId')),31337n);
  const h=await read(p,'eth_getBlockByNumber','latest',false);
  assert(Math.abs(Number(h.timestamp)-s.time)<=60);
  const code=async a=>{const c=await read(p,'eth_getCode',a,h.number);assert(c!=='0x');return keccak256(c)};
  assert.equal(await code(f.token),r.tokenCode);assert.equal(await code(f.contract),f.code);
  if(current(s.policy)){
    const q={to:f.token,data:token.encodeFunctionData('decimals')};
    assert.equal(BigInt(await read(p,'eth_call',q,h.number)),BigInt(r.scale),'Unexpected decimals');
   }
   const data=token.encodeFunctionData('allowance',[f.payer,f.contract]);
  const allowance=String(BigInt(await read(p,'eth_call',{to:f.token,data},h.number)));
  assert.equal(allowance,f.payment);
  const nonce=Number(await read(p,'eth_getTransactionCount',f.payer,'pending'));
  assert(Number.isSafeInteger(nonce)&&nonce>=0);
  const gasPrice=String(BigInt(await read(p,'eth_gasPrice')));
  assert(/^[1-9][0-9]{0,7}$/.test(gasLimit)&&BigInt(gasPrice)*BigInt(gasLimit)<=BigInt(s.policy.maxGasWei));
  assert.equal((await read(p,'eth_getBlockByNumber',h.number,false)).hash,h.hash);
  return {hash:h.hash,fee:{nonce,gasLimit,gasPrice,allowance}};
 });
 return {...state,scope:request(s,{kind:'fund',id,...state.fee}),broadcast:false};
}
export function journal(path){
 const db=new DatabaseSync(path);
 db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS attempts (deal TEXT PRIMARY KEY, identity TEXT UNIQUE, intent TEXT, tx TEXT, status TEXT)');
 const get=(key)=>db.prepare('SELECT * FROM attempts WHERE deal=?').get(key);
 const deal=(s,id)=>hash([s.network,id]);
 const key=(f,nonce)=>hash([f.chain,f.payer,nonce]);
 const intent=t=>hash([t.chainId,t.to,t.data,t.nonce]);
 return {
  prepare(args){
   const [s,id]=args,f=s.fills[id].terms;
   assert(strict(s.policy));
   const view=verifiedCall(...args),t=view.transaction;
   db.prepare('INSERT INTO attempts VALUES (?,?,?,NULL,?)').run(deal(s,id),key(f,t.nonce),hash(t),'awaiting signature');
   return {...view,refundAfter:f.until,recipient:f.recipient,amount:f.payment};
  },
  accept(args,raw){
   const [s,id]=args,k=deal(s,id);
   const result=verifyDetached(...args,raw),t=verifiedCall(...args).transaction;
   const row=get(k);
   assert(row?.status==='awaiting signature'&&row.intent===hash(t));
   assert.equal(db.prepare("UPDATE attempts SET tx=?,intent=?,status='unconfirmed' WHERE deal=? AND tx IS NULL").run(result.transactionHash,intent(t),k).changes,1);
   return result;
  },
  status(s,id){return get(deal(s,id))?.status??'none'},
  async inspect(s,id,nonce,sources,replacement=null,proof=null){
   const k=deal(s,id),row=get(k),f=s.fills[id].terms;
   assert(row&&row.identity===key(f,nonce));
   const tx=replacement??row.tx;
   if(tx)assert(/^0x[a-fA-F0-9]{64}$/.test(tx));
   const report=await pair(sources,async p=>{
    assert.equal(BigInt(await read(p,'eth_chainId')),31337n);
    const used=Number(await read(p,'eth_getTransactionCount',f.payer,'latest'));
    const item=tx&&await read(p,'eth_getTransactionByHash',tx);
    if(!item)return {status:used>nonce?'nonce consumed':'unknown'};
    assert(item.hash===tx&&getAddress(item.from)===f.payer&&Number(item.nonce)===nonce);
    if(!item.to||BigInt(item.value)!==0n||intent({chainId:31337,to:getAddress(item.to),data:item.input,nonce})!==row.intent)
     return {status:'different replacement'};
    const receipt=await read(p,'eth_getTransactionReceipt',tx);
    if(!receipt)return {status:'pending'};
    assert(receipt.transactionHash===tx&&receipt.blockHash===item.blockHash);
    assert.equal((await read(p,'eth_getBlockByNumber',receipt.blockNumber,false)).hash,receipt.blockHash);
    return {status:Number(receipt.status)===1?'awaiting proof':'reverted',block:receipt.blockHash};
   });
   // A receipt or a nonce is never authority for releasing a reservation.
   if(proof){
    assert(proof.header.time<=s.time);
    report.evidence=outcome(f,proof,s.policy);
   }
   return {...report,replacement:!!replacement&&replacement!==row.tx,retry:false,broadcast:false};
  },
  close(){db.close()}
 };
}
