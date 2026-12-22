// Isolated observation service. All RPC calls are reads. No order or payment transport.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {hash,integer} from './crypto.mjs';
import {checkpoint} from './finality.runtime.mjs';
import {issue} from './statement-recovery.mjs';
import {Interface,keccak256} from './ethers-v6.mjs';
const word=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n;
export const abi=new Interface([
 'event Dispute(bytes32 indexed id,uint32 round,uint64 until,bool missed)',
 'event Replaced(bytes32 indexed id,uint32 round,address reviewer,bytes32 mandate)',
 'event Challenged(bytes32 indexed id,uint32 round,address party,bytes32 reasons)',
 'event Allocated(bytes32 indexed id,uint32 round,uint128 award,bool missed)',
 'function read(bytes32) view returns (tuple(tuple(bytes32 commitment,address payer,address recipient,address reviewer,address appeal,address delivery,uint128 principal,uint128 fee,uint128 exitAward,uint64 fundBy,uint64 due,uint64 reviewBy,uint64 window) terms,uint8 phase,uint32 round,bytes32 report,uint128 award,uint64 deadline,uint8 feeOutcome,bool missed))'
]);
function store(folder,fn){
 const db=new DatabaseSync(join(folder,'final-observations.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000;BEGIN IMMEDIATE;CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY,body TEXT NOT NULL);CREATE TABLE IF NOT EXISTS progress(id TEXT PRIMARY KEY,height INTEGER,digest TEXT)');
  const out=fn(db);db.exec('COMMIT');return out;
 }finally{db.close()}
}
// Only a locally configured OP derivation engine may supply the batch contents.
// Bind its replay to the canonical L1 transaction, not just the L1 origin.
export async function derivedBatch(peer,block){
 assert(typeof peer.derive==='function','Base needs an independent OP replay');
 const batch=await peer.batch(block);
 assert(word(batch.transaction)&&word(batch.commitment)&&batch.l2Hash===block.hash);
 const tx=await peer.ethereum('eth_getTransactionByHash',[batch.transaction]);
 const receipt=await peer.ethereum('eth_getTransactionReceipt',[batch.transaction]);
 assert(tx.hash===batch.transaction&&tx.blockHash===batch.l1Hash&&tx.blockNumber===batch.number&&tx.to.toLowerCase()===peer.batchInbox);
 assert(receipt.status==='0x1'&&receipt.transactionHash===tx.hash&&receipt.blockHash===tx.blockHash&&receipt.blockNumber===batch.number);
 const r=await peer.derive(tx,block);
 assert(r.verified===true&&r.chain===8453&&r.number===block.number&&r.hash===block.hash&&r.commitment===batch.commitment);
 if(tx.blobVersionedHashes?.length){
  assert(r.sidecarsVerified===true);assert.deepEqual(r.blobs,tx.blobVersionedHashes);
 }else assert(tx.input!=='0x'&&r.inputHash===keccak256(tx.input));
 return hash(batch);
}
export function after(previous,e){
 if(!previous)return true;
 if(e.height!==previous.height)return e.height>previous.height;
 return previous.block===e.block&&e.log>previous.log&&(e.index??0)>=(previous.index??0);
}
export async function caseEvent(call,block,p,task){
 const receipt=await call('eth_getTransactionReceipt',[task.tx]);
 assert(receipt.status==='0x1'&&receipt.transactionHash===task.tx&&receipt.blockHash===block.hash&&receipt.blockNumber===block.number);
 const logs=receipt.logs.filter(l=>Number(BigInt(l.logIndex))===task.log);
 assert(logs.length===1);
 const [log]=logs;
 assert(log.address===p.contract&&log.removed===false&&log.blockHash===block.hash&&log.blockNumber===block.number&&log.transactionHash===task.tx);
 const {name,args}=abi.parseLog(log);
 if(task.block)assert(task.block===block.hash);
 if(task.index!=null)assert(Number(BigInt(log.transactionIndex))===task.index&&log.transactionIndex===receipt.transactionIndex);
 assert(args.id===p.schedule);
 const raw=await call('eth_call',[{to:p.contract,data:abi.encodeFunctionData('read',[p.schedule])},block.number]);
 const [d]=abi.decodeFunctionResult('read',raw);
 const superseded=name==='Dispute'&&args.missed&&args.round===1n&&d.round===2n;
 assert((superseded||d.round===args.round)&&d.terms.commitment===p.terms.commitment&&d.terms.appeal.toLowerCase()===p.appeal);
 const e={scope:'DueByte/observed-case/1',network:p.network,chain:p.chain,contract:p.contract,schedule:p.schedule,
  round:Number(d.round),index:integer(Number(BigInt(log.transactionIndex??0))),tx:task.tx,log:task.log,height:integer(Number(block.number),1),block:block.hash,final:true};
 if(name==='Allocated'){assert(d.phase===4n&&d.award===args.award);return {...e,phase:'Closed'}}
 e.deadline=integer(Number(d.deadline)*1000);
 if(name==='Dispute'){
  if(!args.missed||superseded||d.phase===4n)return {...e,phase:'History'};
  assert(d.phase===3n&&d.missed&&d.deadline===args.until);
  return {...e,phase:'Missed'};
 }
 if(name==='Challenged'&&d.phase===4n){
  // A ruling can follow the challenge within this block. No new appeal rights.
  assert(!d.missed&&word(d.report)&&word(args.reasons));
  return {...e,phase:'History',challenge:args.reasons,report:d.report};
 }
 if(name==='Challenged'){
  assert(d.phase===3n&&!d.missed&&word(d.report)&&word(args.reasons));
  return {...e,phase:'Disputed',challenge:args.reasons,report:d.report};
 }
 assert(name==='Replaced'&&d.round===2n&&args.reviewer===d.terms.reviewer);
 if(d.phase!==1n){
  assert([2n,3n,4n].includes(d.phase));
  return {...e,phase:'History',reviewer:args.reviewer.toLowerCase(),mandate:args.mandate};
 }
 return {...e,phase:'Replaced',previous:p.reviewer,reviewer:args.reviewer.toLowerCase(),mandate:args.mandate};
}
export async function observeOnce(host,task){
 const {folder,route,peers,manifest,issuer,clock=Date.now,signer,policy:p}=host,now=clock();
 assert(p.chain===route.chainId&&p.contract===manifest.body.contract&&word(task.tx)&&integer(task.log)>=0);
 assert(signer.publicKey===manifest.body.statementKey&&word(p.schedule));
 const id=hash([route.id,p.contract,p.schedule,task.tx,task.log]),key=hash([route.id,p.contract,p.schedule]);
 const cached=store(folder,db=>db.prepare('SELECT body FROM seen WHERE id=?').get(id));
 if(cached){
  const saved=JSON.parse(cached.body);
  assert(!task.block||task.block===saved.body.block);
  assert(now>=saved.body.at);
  if(now-saved.body.at<120000&&!task.refresh)return saved;
 }
 const output=await checkpoint(folder,route,peers,manifest,issuer,now,async head=>{
  if(route.chainId===8453){
   const proof=await Promise.all(peers.map(r=>derivedBatch(r,head)));
   assert.equal(proof[0],proof[1]);
  }
  const rows=await Promise.all(peers.map(async r=>{
   const receipt=await r.call('eth_getTransactionReceipt',[task.tx]);
   assert(BigInt(receipt.blockNumber)<=BigInt(head.number));
   const anchor=await r.call('eth_getBlockByNumber',[receipt.blockNumber,false]);
   assert(anchor.number===receipt.blockNumber&&word(anchor.hash));
   if(anchor.number===head.number)assert(anchor.hash===head.hash);
   const body=await caseEvent(r.call,anchor,p,task);
   assert(keccak256(await r.call('eth_getCode',[p.contract,anchor.number]))===manifest.body.runtime);
   if(cached&&body.phase!=='Closed'&&body.phase!=='History'){
    const raw=await r.call('eth_call',[{to:p.contract,data:abi.encodeFunctionData('read',[p.schedule])},head.number]);
    const [current]=abi.decodeFunctionResult('read',raw);
    assert(current.round===BigInt(body.round)&&current.phase===(['Disputed','Missed'].includes(body.phase)?3n:1n)&&Number(current.deadline)*1000===body.deadline,'Case advanced. Synchronize finalized events.');
   }
   const reread=await r.call('eth_getBlockByNumber',[anchor.number,false]);
   assert(reread.hash===anchor.hash&&reread.number===anchor.number);
   return body;
  }));
  assert.deepEqual(...rows);
  return issue({route:route.id,contract:p.contract,height:Number(head.number),block:head.hash,event:rows[0]},signer);
 });
 const e=output.body.event;
 assert(clock()-now<120000);
 return store(folder,db=>{
  const old=db.prepare('SELECT * FROM progress WHERE id=?').get(key);
  const duplicate=db.prepare('SELECT body FROM seen WHERE id=?').get(id);
  db.exec('CREATE TABLE IF NOT EXISTS originals(id TEXT PRIMARY KEY,body TEXT NOT NULL)');
  if(duplicate){
   const saved=JSON.parse(duplicate.body);
   const {at,firstAt=at,...original}=saved.body;
   assert.deepEqual(original,e);
   assert(old?.digest===hash(e),'Superseded evidence');
   if(at>=now)return saved;
   db.prepare('INSERT OR IGNORE INTO originals VALUES(?,?)').run(id,duplicate.body);
   const fresh=issue({...e,firstAt,at:now},signer);
   db.prepare('UPDATE seen SET body=? WHERE id=?').run(JSON.stringify(fresh),id);
   return fresh;
  }
  if(old){
   assert(e.height>=old.height,'Out-of-order case event');
   if(e.height===old.height){
    const prior=db.prepare('SELECT body FROM seen WHERE json_extract(body,\'$.body.schedule\')=? AND json_extract(body,\'$.body.height\')=?').all(e.schedule,e.height)
     .map(row=>JSON.parse(row.body).body).find(({at,firstAt,...v})=>hash(v)===old.digest);
    assert(prior&&after(prior,e),'Out-of-order case event');
   }
  }
  const signed=issue({...e,at:now},signer);
  db.prepare('INSERT INTO seen VALUES(?,?)').run(id,JSON.stringify(signed));
  db.prepare('INSERT OR REPLACE INTO progress VALUES(?,?,?)').run(key,e.height,hash(e));
  return signed;
 });
}
// Pull and acknowledge only a durable job. A failed acknowledgement replays the same signed result.
export async function runObserver(host,queue,signal){
 while(!signal.aborted){
  const job=await queue.next(signal);
  if(job){
   try{await queue.accept(job,await observeOnce(host,job))}
   catch{await queue.pause(job,'Refresh independent evidence')}
  }
  if(!signal.aborted)await sleep(1500,undefined,{signal}).catch(err=>{if(!signal.aborted)throw err});
 }
}
