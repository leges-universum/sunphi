// Read-only, independently pinned test networks. Each reconciliation rebuilds the
// history for one ID at the same finalized block height on two distinct sources.
import {history} from './history.mjs';
import {qualify} from './qualification.mjs';
import assert from 'node:assert/strict';
import {Interface,keccak256,toQuantity} from './ethers-v6.mjs';
import {execution,checkOwners,sepolia,tuple} from './agreement-v2.mjs';
const escrow=new Interface([
 'function read(bytes32) view returns (tuple('+tuple+' terms,uint8 phase,uint32 round,uint64 receiptBy,uint64 objectBy,uint64 appealBy,bytes32 report,uint128 award,uint8 seen,uint8 votes,uint8 outstanding,bool missed))',
 'event PanelBound(bytes32 indexed id,bytes32 policy,address[3] members)',
 'event Recorded(bytes32 indexed id,uint32 round,uint8 phase,bytes32 report,uint128 award)',
 'event Appointed(bytes32 indexed id,uint32 round,address reviewer,bytes32 mandate,uint256 bond,uint256 advance)',
 'event Response(bytes32 indexed id,uint32 round,address actor,uint8 action)',
 'event Ruling(bytes32 indexed id,uint32 round,address authority,bytes32 report)',
 'event Paid(bytes32 indexed id,uint32 round,address beneficiary,uint256 amount)',
 'function token() view returns(address)','function reserved() view returns(uint256)',
 'function owed(bytes32,address) view returns(uint256)'
]);
const asset=new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)','function balanceOf(address) view returns(uint256)','function decimals() view returns(uint8)']);
const low=s=>s.toLowerCase();
const zero='0x'+'0'.repeat(64);
const hex=s=>typeof s==='string'&&/^0x[0-9a-f]{64}$/.test(s);
const same=(a,b)=>assert.deepStrictEqual(a,b);
const num=v=>{const n=Number(BigInt(v));assert(Number.isSafeInteger(n)&&n>=0);return n};
const view=async(r,at,to,abi,name,...args)=>abi.decodeFunctionResult(name,await r('eth_call',[{to,data:abi.encodeFunctionData(name,args)},at]))[0];
const block=(r,v)=>r('eth_getBlockByNumber',[v,false]);
async function bound(r,p,pin,at){
 const addr=p.domain.verifyingContract;
 assert(pin.contract===addr&&pin.token===p.token&&pin.chainId===p.domain.chainId&&
  (pin.chainId===31337||pin.chainId===11155111&&pin.token===sepolia));
 assert(num(await r('eth_chainId',[]))===pin.chainId);
 for(const [to,digest] of [[addr,pin.code],[pin.token,pin.assetCode]]){
  const code=await r('eth_getCode',[to,at]);
  assert(code!=='0x'&&keccak256(code)===digest);
 }
 assert(low(await view(r,at,addr,escrow,'token'))===pin.token&&await view(r,at,pin.token,asset,'decimals')===6n);
}
export async function preflight(packet,ctx,pin,readers,signatures,now=Date.now()){
 const p=execution(packet,ctx,now);
 assert(readers.length===2&&readers[0]!==readers[1]);
 if(pin.chainId===11155111)assert((await qualify(readers,pin)).ready);
 const heads=await Promise.all(readers.map(async r=>{
  const h=await block(r,'finalized');assert(hex(h.hash));
  await bound(r,p,pin,h.number);
  const round=await checkOwners(p,signatures,(k,args)=>r(k,[...args.slice(0,-1),h.number]),now);
  same((await block(r,h.number)).hash,h.hash);
  return {hash:h.hash,round};
 }));
 same(...heads);
 return {id:p.id,round:heads[0].round,verified:true,paymentsEnabled:false};
}
const txFlow=(receipt,token)=>receipt.logs.filter(l=>low(l.address)===token&&l.topics[0]===asset.getEvent('Transfer').topicHash).map(l=>{
 const [a,b,n]=asset.parseLog(l).args;return [low(a),low(b),n];
});
async function scan(r,p,pin,at,hash,tx,prior,logs){
 await bound(r,p,pin,at);
 const addr=pin.contract,t=p.terms,id=p.id;
 const head=await block(r,at);same(head.hash,hash);same(num(head.number),num(at));
 const checkpoint={id,number:at,hash};
 if(prior){
  assert(prior.id===id&&num(prior.number)<=num(at));
  if((await block(r,prior.number))?.hash!==prior.hash)return {status:'reorganized',id};
 }
 if(tx){
  assert(hex(tx));
  const receipt=await r('eth_getTransactionReceipt',[tx]);
  if(!receipt)return {status:'pending',id};
  assert(receipt.transactionHash===tx&&(await block(r,receipt.blockNumber)).hash===receipt.blockHash&&low(receipt.to)===addr);
  if(num(receipt.blockNumber)>num(at))return {status:'included',id};
  if(num(receipt.status)===0)return {status:'reverted',id};
 }
 if(tx)assert(logs.some(l=>l.transactionHash===tx));
 const receipts={},responses=[],deadlines={};
 let panel=null;
 const ids=new Set(),journal=[],paid={},due={},reviewers=[],charges=[];
 let round=0,phase=0,award=0n,report=zero,authorized=false,missed=false;
 const principal=BigInt(t.principal),fee=BigInt(t.fee),half=fee/2n;
 let last=-1n;
 for(const l of logs){
  const key=[pin.chainId,addr,id,l.transactionHash,num(l.logIndex)].join('/');
  const order=(BigInt(l.blockNumber)<<64n)+BigInt(l.logIndex);
  assert(order>last&&!ids.has(key)&&!l.removed&&low(l.address)===addr&&num(l.blockNumber)<=num(at));last=order;ids.add(key);
  const rec=await r('eth_getTransactionReceipt',[l.transactionHash]);
  assert(rec.transactionHash===l.transactionHash&&num(rec.status)===1&&rec.blockHash===l.blockHash&&rec.blockNumber===l.blockNumber);
  assert((await block(r,l.blockNumber)).hash===l.blockHash);
  const raw=rec.logs.find(v=>num(v.logIndex)===num(l.logIndex));
  assert(raw&&raw.data===l.data&&low(raw.address)===addr);same(raw.topics,l.topics);
  const {name,args:a}=escrow.parseLog(l);
  assert(a.id===id);
  const n=name==='PanelBound'?1:num(a.round);
  journal.push({key,block:l.blockHash,kind:name,round:n,data:l.data});
  if(name==='Appointed'){
   responses.length=0;deadlines.receipt=deadlines.vote=deadlines.appeal=0;
   assert(n===round+1&&(round===0?phase===0:phase===3));
   const item=p.appointments[round],who=low(a.reviewer);
   assert(item&&who===item.reviewer&&item.mandate===a.mandate&&a.bond===half&&a.advance===half);
   same(txFlow(rec,p.token),[[who,addr,half],...(round===0?[[t.payer,addr,principal+fee]]:[]),[addr,who,half]]);
   charges.push({round:n,validator:who,bond:String(half),advance:String(half),restored:round?String(half):'0'});
   reviewers.push(who);round=n;authorized=false;
   continue;
  }
  assert(n===round&&n>0);
  if(name==='PanelBound'){
   assert(phase===1&&round===1&&!panel&&a.policy!==zero);
   panel={members:a.members.map(low),policy:a.policy};
  }else if(name==='Ruling'){
   assert(phase===3&&([t.appeal,t.substitute].includes(low(a.authority))||panel&&low(a.authority)===addr)&&a.report!==zero);
   authorized=true;report=a.report;
  }else if(name==='Recorded'){
   const next=num(a.phase);
   assert([[1],[2,3],[3,4],[1,4],[5],[]][phase].includes(next));
   if(next===3)missed=phase===1;
   if(next===1)missed=false;
   phase=next;
   if(next===2||next===3){
    const when=num((await block(r,l.blockNumber)).timestamp);
    if(next===2)deadlines.receipt=when+604800;
    else deadlines.appeal=when+604800;
   }
   if(phase===1)assert(a.report===zero&&a.award===0n);
   if(phase===2)assert(a.report!==zero);
   if(phase===4){
    assert(a.award<=principal&&a.report===report);
    if(!authorized)assert(p.decision&&p.decision.report===a.report&&BigInt(p.decision.award)===a.award);
    due[t.recipient]=a.award;
    due[t.payer]=principal-a.award+(missed?fee:0n);
    due[reviewers.at(-1)]=missed?0n:fee;
    Object.assign(charges.at(-1),{completion:String(missed?0n:fee-half),returnedBond:String(missed?0n:half),feeRefund:String(missed?fee:0n)});
   }
   if(phase===5)assert(award===a.award&&report===a.report);
   award=a.award;report=a.report;
  }else if(name==='Paid'){
   const who=low(a.beneficiary);
   assert(phase===4&&due[who]===a.amount&&a.amount>0n&&!paid[who]);
   same(txFlow(rec,p.token),[[addr,who,a.amount]]);
   const transfer=rec.logs.find(entry=>low(entry.address)===p.token&&entry.topics[0]===asset.getEvent('Transfer').topicHash);
   paid[who]=String(a.amount);
   receipts[who]={network:pin.chainId,token:p.token,contract:addr,id,round,beneficiary:who,
    amount:paid[who],tx:l.transactionHash,event:num(l.logIndex),transfer:num(transfer.logIndex),
    block:l.blockHash,height:num(l.blockNumber),finalizedAt:hash,finalizedHeight:num(at)};
  }else {
   assert(name==='Response'&&phase===2);
   const actor=low(a.actor),action=num(a.action);
   assert([t.payer,t.recipient].includes(actor)&&action<=2&&!responses.some(x=>x.actor===actor&&x.action===action));
   responses.push({actor,action});
   if(action===0&&responses.filter(x=>x.action===0).length===2)
    deadlines.vote=num((await block(r,l.blockNumber)).timestamp)+num(t.window);
  }
 }
 assert(round===0||round===p.appointments.length);
 const deal=await view(r,at,addr,escrow,'read',id);
 assert(num(deal.phase)===phase&&num(deal.round)===round&&deal.report===report&&deal.award===award);
 for(const [field,action] of [['seen',0],['votes',1]]){
  const mask=responses.filter(x=>x.action===action).reduce((n,x)=>n|(x.actor===t.payer?1:2),0);
  assert(num(deal[field])===mask);
 }
 const balance=await view(r,at,p.token,asset,'balanceOf',addr);
 const reserved=await view(r,at,addr,escrow,'reserved');
 assert(balance>=reserved);
 let remaining=phase>0&&phase<4?principal+fee:0n;
 for(const [who,value] of Object.entries(due)){
  const left=value-BigInt(paid[who]||0);
  same(await view(r,at,addr,escrow,'owed',id,who),left);
  remaining+=left;
 }
 assert(remaining<=reserved&&(phase!==5||remaining===0n));
 same((await block(r,at)).hash,hash);
 return {status:phase===5?'finalized':['unfunded','held','reported','challenged','allocated'][phase],id,round,
  checkpoint,charges,journal,paid,receipts,responses,deadlines,panel,contract:addr,report,award:String(award),receiver:t.recipient,received:paid[t.recipient]||'0',
  remaining:String(remaining),balance:String(balance),reserved:String(reserved),authorityDecision:authorized,
  network:pin.chainId,token:p.token};
}
export async function reconcileExecution(packet,ctx,pin,readers,{tx=null,prior=null,replacement=null,historyFile=null}={}){
 try{
  const p=execution(packet,ctx);
  assert(readers.length===2&&readers[0]!==readers[1]);
  const heads=await Promise.all(readers.map(r=>block(r,'finalized')));
  const at=toQuantity(Math.min(...heads.map(h=>num(h.number))));
  const hash=heads.find(h=>num(h.number)===num(at)).hash;assert(hex(hash));
  await Promise.all(readers.map(async r=>{await bound(r,p,pin,at);same((await block(r,at)).hash,hash)}));
  if(replacement){
   assert(hex(tx)&&hex(replacement)&&tx!==replacement);
   const identities=await Promise.all(readers.map(async r=>{
    const [old,next]=await Promise.all([tx,replacement].map(h=>r('eth_getTransactionByHash',[h])));
    assert(old.hash===tx&&next.hash===replacement&&low(old.to)===pin.contract&&low(old.from)===low(next.from)&&old.nonce===next.nonce);
    assert(!await r('eth_getTransactionReceipt',[tx]));
    const rc=await r('eth_getTransactionReceipt',[replacement]);
    assert(rc.transactionHash===replacement&&num(rc.blockNumber)<=num(at)&&(await block(r,rc.blockNumber)).hash===rc.blockHash);
    return [old.from,old.nonce,rc.blockHash];
   }));
   same(...identities);
   return {status:'replaced',id:p.id,tx,replacement,paymentsEnabled:false};
  }
  const page=await history(readers,pin,p.id,num(at),historyFile);
  if(!page)return {status:'reorganized',id:p.id,paymentsEnabled:false};
  if(page.syncing)return {status:'syncing',through:page.through,id:p.id,paymentsEnabled:false};
  const rows=await Promise.all(readers.map(r=>scan(r,p,pin,at,hash,tx,prior,page.logs)));
  same(...rows);
  return {...rows[0],paymentsEnabled:false};
 }catch{return {status:'uncertain',paymentsEnabled:false}}
}
