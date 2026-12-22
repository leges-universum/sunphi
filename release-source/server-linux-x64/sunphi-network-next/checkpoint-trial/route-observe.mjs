import assert from 'node:assert/strict';
import {Interface,keccak256} from './ethers-v6.mjs';
import {routes,preview} from './routes.mjs';
import {hash,sign} from './crypto.mjs';
import {DatabaseSync} from 'node:sqlite';
import {tuple} from './route-plan.mjs';
const views=new Interface(['function owed(bytes32,address) view returns(uint256)','function token() view returns(address)','function balanceOf(address) view returns(uint256)',
 'function allowance(address,address) view returns(uint256)','function decimals() view returns(uint8)',
 'function read(bytes32) view returns(tuple('+tuple+' terms,uint8 phase,uint32 round,uint64 receiptBy,uint64 objectBy,uint64 appealBy,bytes32 report,uint128 award,uint8 seen,uint8 votes,uint8 outstanding,bool missed))']);
async function query(call,to,height,name,...args){
 const data=views.encodeFunctionData(name,args);
 const result=await call('eth_call',[{to,data},height]);
 return views.decodeFunctionResult(name,result)[0];
}
async function checkCode(call,address,digest,height){
 const code=await call('eth_getCode',[address,height]);
 assert(code!=='0x'&&keccak256(code)===digest);
}
// Require the same canonical block at the lower of two finalized tips.
export async function commonAnchor(peers){
 assert(peers.length===2&&peers[0]!==peers[1]);
 const tips=await Promise.all(peers.map(call=>call('eth_getBlockByNumber',['finalized',false])));
 for(const t of tips)assert(hex(t.hash)&&BigInt(t.hash)>0n);
 const height=num(tips[0].number)<num(tips[1].number)?tips[0].number:tips[1].number;
 const blocks=await Promise.all(peers.map(async(call,i)=>{
  const b=await call('eth_getBlockByNumber',[height,false]);
  assert(b.number===height&&hex(b.hash)&&BigInt(b.hash)>0n);
  if(height===tips[i].number)assert(b.hash===tips[i].hash);
  return {number:b.number,hash:b.hash,timestamp:b.timestamp};
 }));
 assert.deepEqual(blocks[0],blocks[1]);return blocks[0];
}
export async function preflight(plan,peers,pin){
 const {domain:{chainId,verifyingContract:contract},id,token,summary,terms:t}=plan;
 assert(peers.length===2&&peers[0]!==peers[1]&&plan.canPrepare&&plan.paymentsEnabled===false);
 assert(pin.chainId===chainId&&contract===pin.contract&&token===pin.token);
 assert(routes.some(r=>r.lab===chainId&&r.token===summary.token&&r.chainId===summary.chainId&&r.decimals===summary.decimals&&r.asset===summary.asset));
 const common=await commonAnchor(peers);
 async function read(call){
  assert(num(await call('eth_chainId',[]))===BigInt(chainId));
  const block=common,height=block.number;
  assert(hex(block.hash)&&num(height)>=0n&&num(block.timestamp)<BigInt(t.fundBy));
  await checkCode(call,token,pin.tokenCode,height);
  await checkCode(call,contract,pin.contractCode,height);
  assert.equal((await query(call,contract,height,'token')).toLowerCase(),token);
  assert.equal(await query(call,token,height,'decimals'),BigInt(summary.decimals));
  assert.equal((await query(call,contract,height,'read',id)).phase,0n);
  async function account(address,required){
   const balance=await query(call,token,height,'balanceOf',address);
   const allowance=await query(call,token,height,'allowance',address,contract);
   const step=balance<required?'insufficient balance':allowance===required?'exact allowance':allowance===0n?'approve exact amount':'reset allowance';
   return {balance:String(balance),allowance:String(allowance),required:String(required),step};
  }
  const payer=await account(t.payer,BigInt(t.principal)+BigInt(t.fee));
  const reviewer=await account(t.reviewer,BigInt(t.fee)/2n);
  assert.equal((await call('eth_getBlockByNumber',[height,false])).hash,block.hash);
  return {height,block:block.hash,payer,reviewer,paymentsEnabled:false};
 }
 const [a,b]=await Promise.all(peers.map(read));assert.deepEqual(a,b);return a;
}
const abi=new Interface(['event StageFunded(bytes32 indexed schedule,bytes32 indexed id,uint8 index,bytes32 condition,uint64 due)','event Appointed(bytes32 indexed id,uint32 round,address reviewer,bytes32 mandate,uint256 bond,uint256 advance)','event Ruling(bytes32 indexed id,uint32 round,address authority,bytes32 report)','event Paid(bytes32 indexed id,uint32 round,address beneficiary,uint256 amount)','event Transfer(address indexed from,address indexed to,uint256 value)']);
const hex=v=>typeof v==='string'&&/^0x[a-f0-9]{64}$/.test(v);
const num=v=>{assert(typeof v==='string'&&/^0x(0|[1-9a-f][a-f0-9]*)$/.test(v));return BigInt(v)};
// A changed reviewer or a ruling requires the canonical appointment or ruling receipt.
// Each claim is checked independently. A decision by itself is never a receipt.
async function priorEvent(call,claim,contract,tx,name,args,stage=null){
 assert(hex(tx));
 const r=await call('eth_getTransactionReceipt',[tx]);
 assert(r?.transactionHash===tx&&r.status==='0x1'&&r.to===contract&&hex(r.blockHash));
 const height=num(r.blockNumber);
 assert(height<num(claim.blockNumber)||(height===num(claim.blockNumber)&&num(r.transactionIndex)<num(claim.transactionIndex)));
 const block=await call('eth_getBlockByNumber',[r.blockNumber,false]);
 assert(block.number===r.blockNumber&&block.hash===r.blockHash&&block.transactions[Number(num(r.transactionIndex))]===tx);
 const e=abi.encodeEventLog(abi.getEvent(name),args);
 const logs=r.logs.filter(l=>l.address===contract&&l.topics[0]===e.topics[0]&&l.topics[1]===e.topics[1]&&(!stage||l.topics[2]===stage));
 assert.equal(logs.length,1);
 const [l]=logs;
 assert(l.removed===false&&l.transactionHash===tx&&l.blockNumber===r.blockNumber&&l.blockHash===block.hash&&l.transactionIndex===r.transactionIndex);
 assert.deepEqual(l.topics,e.topics);assert.equal(l.data,e.data);
 return {tx,block:r.blockHash,log:String(num(l.logIndex))};
}
export function resolvedPlan(initial,path){
 const {terms:t,domain}=initial;
 const {round,reviewer,reviewBy,report,award,missed,authority}=path;
 assert(Number.isSafeInteger(round)&&round>=1&&round<=81&&typeof missed==='boolean');
 assert(hex(report)&&BigInt(report)>0n&&typeof award==='string'&&/^(0|[1-9][0-9]{0,38})$/.test(award)&&BigInt(award)<=BigInt(t.principal));
 assert(Number.isSafeInteger(reviewBy)&&reviewBy>0);
 const ruling=[t.appeal,t.substitute,domain.verifyingContract].includes(authority);
 assert(ruling?hex(path.rulingTx):authority===null&&round>1&&!missed&&!path.rulingTx);
 if(round===1)assert(reviewer===t.reviewer&&reviewBy===t.reviewBy&&!path.appointmentTx);
 else assert(hex(path.appointmentTx)&&hex(path.mandate)&&BigInt(path.mandate)>0n&&/^0x[0-9a-f]{40}$/.test(reviewer)&&reviewer!==t.reviewer);
 const decision={report,award,refund:String(BigInt(t.principal)-BigInt(award))};
 return {...initial,canPrepare:false,appointments:[],consents:[],decision,resolution:{...path},paymentsEnabled:false};
}
// Both readers are injected. This module has no endpoint or submission method.
export async function observeClaim(plan,tx,beneficiary,amount,peers,pin){
 const {domain:{chainId,verifyingContract:contract},id,token,summary}=plan;
 assert(hex(id)&&summary.mode==='Escrow'&&plan.decision);
 const {terms:t,decision:d}=plan;
 const path=plan.resolution;
 const payerReturn=String(BigInt(d.refund)+(path?.missed?BigInt(t.fee):0n));
 const due=beneficiary===t.payer?payerReturn:beneficiary===t.recipient?d.award:beneficiary===(path?.reviewer??t.reviewer)&&!path?.missed?t.fee:null;
 assert(due!==null&&String(amount)===due&&BigInt(d.refund)+BigInt(d.award)===BigInt(t.principal));
 return verify({chainId,contract,id,token,summary,beneficiary,amount,tx,peers,pin,from:contract,plan});
}
export async function observeTransfer(draft,payer,tx,peers,pin){
 const summary=preview(draft);
 assert(summary.mode==='Transfer'&&/^0x[a-f0-9]{40}$/.test(payer)&&BigInt(payer)>0n&&payer!==summary.beneficiary&&payer!==pin.token);
 const id='0x'+hash(['DueByte/local/direct/v1',draft,payer]);
 return verify({chainId:pin.chainId,contract:null,id,token:pin.token,summary,beneficiary:summary.beneficiary,amount:summary.principal,tx,peers,pin,from:payer});
}
async function verify({chainId,contract,id,token,summary,beneficiary,amount,tx,peers,pin,from,plan}){
 assert(routes.some(r=>r.lab===chainId&&r.token===summary.token&&r.chainId===summary.chainId&&r.decimals===summary.decimals&&r.asset===summary.asset));
 assert(pin.chainId===chainId&&token===pin.token&&(!contract||pin.contract===contract));
 assert(hex(tx)&&peers.length===2&&peers[0]!==peers[1]&&BigInt(amount)>0n);
 const expected=(name,args,address)=>({address,...abi.encodeEventLog(abi.getEvent(name),args)});
 const events=[expected('Transfer',[from,beneficiary,amount],token)];
 const common=await commonAnchor(peers);
 if(contract)events.push(expected('Paid',[id,plan.resolution?.round??1,beneficiary,amount],contract));
 async function read(call){
  assert(num(await call('eth_chainId',[]))===BigInt(chainId));
  const receipt=await call('eth_getTransactionReceipt',[tx]);
  assert(receipt?.status==='0x1'&&receipt.transactionHash===tx&&receipt.to===(contract||token)&&hex(receipt.blockHash));
  if(!contract)assert.equal(receipt.from,from);
  await checkCode(call,token,pin.tokenCode,receipt.blockNumber);
  const verified=[];
  if(contract){
   await checkCode(call,contract,pin.contractCode,receipt.blockNumber);
   const state=await query(call,contract,receipt.blockNumber,'read',id);
   const p=plan.resolution;
   assert([4n,5n].includes(state.phase)&&Number(state.round)===(p?.round??1)&&state.missed===(p?.missed??false));
   const expectedTerms={...plan.terms};
   if(plan.scheduleEvidence){
    const e=plan.scheduleEvidence;
    verified.push(await priorEvent(call,receipt,contract,e.funding,'StageFunded',[e.root,id,e.index,e.condition,e.due],id));
   }
   if(p?.round>1){
    const half=BigInt(plan.terms.fee)/2n;
    verified.push(await priorEvent(call,receipt,contract,p.appointmentTx,'Appointed',[id,p.round,p.reviewer,p.mandate,half,half]));
    expectedTerms.reviewer=p.reviewer;expectedTerms.reviewBy=p.reviewBy;
   }
   if(p?.authority){
    assert([plan.terms.appeal,plan.terms.substitute,contract,...(plan.scheduleEvidence?[plan.scheduleEvidence.lastResort,'0x'+'0'.repeat(40)]:[])].includes(p.authority));
    verified.push(await priorEvent(call,receipt,contract,p.rulingTx,'Ruling',[id,p.round,p.authority,plan.decision.report]));
   }else assert(state.seen===3n&&state.votes===3n&&!state.missed,'Ordinary settlement requires both approvals');
   assert(state.terms.commitment===plan.terms.commitment&&state.report===plan.decision.report&&String(state.award)===plan.decision.award);
   for(const field of Object.keys(expectedTerms))assert.equal(String(state.terms[field]).toLowerCase(),String(expectedTerms[field]));
  }
  const precision=await call('eth_call',[{to:token,data:'0x313ce567'},receipt.blockNumber]);
  assert(hex(precision)&&BigInt(precision)===BigInt(summary.decimals));
  const height=num(receipt.blockNumber);
  const block=await call('eth_getBlockByNumber',[receipt.blockNumber,false]);
  assert(block.hash===receipt.blockHash&&num(block.number)===height&&block.transactions[Number(num(receipt.transactionIndex))]===tx);
  const final=common;
  assert((await call('eth_getBlockByNumber',[final.number,false])).hash===final.hash);
  assert(hex(final.hash)&&num(final.number)>=height);
  const indices=events.map(e=>{
   const hits=receipt.logs.filter(l=>l.address===e.address&&l.topics[0]===e.topics[0]);
   assert.equal(hits.length,1);
   const [l]=hits;
   assert(l.removed===false&&l.transactionHash===tx&&l.blockHash===block.hash&&l.blockNumber===block.number&&l.transactionIndex===receipt.transactionIndex);
   assert.deepEqual(l.topics,e.topics);
   assert.equal(l.data,e.data);
   return num(l.logIndex);
  });
  if(contract)assert(indices[0]<indices[1]);
  const again=await call('eth_getBlockByNumber',[receipt.blockNumber,false]);
  assert(again.hash===block.hash&&(num(final.number)!==height||final.hash===block.hash));
  return {chainId,contract,token,id,tx,beneficiary,...(verified.length?{verified,round:plan.resolution?.round??1,report:plan.decision.report}:{}),amount:String(amount),block:block.hash,height:String(height),log:String(indices[0]),final:final.number,anchor:final.hash};
 }
 const [a,b]=await Promise.all(peers.map(read));
 assert.deepEqual(a,b);
 return {...a,key:[chainId,contract||token,id,beneficiary].join('/'),paymentsEnabled:false};
}

// One record per entitlement and per transfer log. Never replace conflicting evidence.
export async function recordReceipt(file,request,peers,pin){
 const {plan,draft,payer,tx,beneficiary,amount}=request;
 assert(Boolean(plan)!==Boolean(draft));
 const event=plan?await observeClaim(plan,tx,beneficiary,amount,peers,pin):await observeTransfer(draft,payer,tx,peers,pin);
 return persistEvidence(file,[event])[0];
}
function persistEvidence(file,events){
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS route_evidence(entitlement TEXT PRIMARY KEY, log TEXT UNIQUE NOT NULL, body TEXT NOT NULL) STRICT');
  db.exec('BEGIN IMMEDIATE');
  const result=events.map(event=>insertEvidence(db,event));
  db.exec('COMMIT');
  return result;
 }finally{db.close()}
}
function insertEvidence(db,event){
  const log=[event.chainId,event.tx,event.log].join('/');
  const {anchor,final,...stable}=event;
  const body=JSON.stringify(stable);
  const write=db.prepare('INSERT INTO route_evidence VALUES(?,?,?) ON CONFLICT DO NOTHING').run(event.key,log,body);
  assert.equal(db.prepare('SELECT body FROM route_evidence WHERE entitlement=? AND log=?').get(event.key,log)?.body,body,'Conflicting settlement evidence');
  return {...event,inserted:write.changes===1};
}

// Private release evidence only. Rebuild from a trusted plan and re-read every
// included transfer before reporting coverage. Missing evidence is not nonpayment.
export async function releaseFile(file,plan,peers,pin){
 const db=new DatabaseSync(file,{readOnly:true}),records=new Map();
 try{
  const get=db.prepare('SELECT log,body FROM route_evidence WHERE entitlement=?');
  db.exec('BEGIN');
  for(const account of [plan.terms.payer,plan.terms.recipient,plan.resolution?.reviewer??plan.terms.reviewer]){
   const key=[plan.domain.chainId,plan.domain.verifyingContract,plan.id,account].join('/');
   records.set(key,get.get(key));
  }
  db.exec('COMMIT');
 }finally{db.close()}
 return assembleRelease(key=>records.get(key),plan,peers,pin);
}
async function assembleRelease(lookup,plan,peers,pin){
 const {terms:t,decision:d,resolution:p,domain,id,token,summary}=plan;
 assert(plan.paymentsEnabled===false&&summary.mode==='Escrow'&&d&&hex(d.report));
 const award=BigInt(d.award),refund=BigInt(d.refund),fee=BigInt(t.fee);
 assert(award>=0n&&refund>=0n&&fee>=0n&&award+refund===BigInt(t.principal));
 const reviewer=p?.reviewer??t.reviewer,contract=domain.verifyingContract;
 assert(new Set([t.payer,t.recipient,reviewer]).size===3);
 const entries=[
  ['payer',t.payer,refund,p?.missed?fee:0n],
  ['recipient',t.recipient,award,0n],
  ['reviewer',reviewer,0n,p?.missed?0n:fee]
 ];
 const evidence=entries.map(([,account])=>lookup([domain.chainId,contract,id,account].join('/')));
 const claims=[],seen=new Set();
 for(const [index,[role,account,principal,service]] of entries.entries()){
  const row=evidence[index],amount=principal+service;
  const item={role,account,principal:String(principal),service:String(service)};
  if(!row){claims.push({...item,status:amount===0n?'not_due':'unverified'});continue}
  const saved=JSON.parse(row.body);
  const {anchor,final,...receipt}=await observeClaim(plan,saved.tx,account,amount,peers,pin);
  assert.deepEqual(saved,receipt);
  assert(row.log===[domain.chainId,saved.tx,saved.log].join('/')&&!seen.has(row.log));
  seen.add(row.log);
  claims.push({...item,status:'verified',receipt});
 }
 const body={format:'DueByte/isolated/release-evidence/v1',paymentsEnabled:false,
  id,commitment:t.commitment,chainId:domain.chainId,contract,token,decimals:summary.decimals,
  report:d.report,round:p?.round??1,claims,allClaimsVerified:claims.every(x=>x.status!=='unverified')};
 return {...body,fingerprint:hash(body)};
}
export async function verifyReleaseFile(document,plan,peers,pin){
 // The digest alone is not trusted. Recreate the expected assignments and
 // verify submitted transaction references without importing into the ledger.
 assert(Array.isArray(document.claims)&&document.claims.length===3);
 const records=new Map();
 for(const item of document.claims){
  if(item.status!=='verified')continue;
  const r=item.receipt;
  records.set(r.key,{log:[r.chainId,r.tx,r.log].join('/'),body:JSON.stringify(r)});
 }
 const checked=await assembleRelease(key=>records.get(key),plan,peers,pin);
 assert.deepEqual(document,checked);
 return checked.allClaimsVerified;
}

// Only a previously reconstructed and authorized V4 plan is accepted.
// A report without the corresponding transfer never becomes claim evidence.
export async function stageReceipt(x,index,path,funding,tx,beneficiary,peers,pin){
 const st=x.stages[index],t=x.schedule.terms;
 assert(x.domain.version==='4'&&x.paymentsEnabled===false&&Number.isSafeInteger(index)&&st.index===index);
 assert(hex(path.report)&&BigInt(path.report)>0n&&hex(funding)&&typeof path.missed==='boolean');
 assert(Number.isSafeInteger(path.round)&&path.round>=1&&path.round<=81);
 assert(path.authority?hex(path.rulingTx):!path.missed&&!path.rulingTx);
 if(path.round===1)assert(path.reviewer===t.reviewer&&path.reviewBy===t.reviewBy&&!path.appointmentTx);
 else assert(hex(path.appointmentTx)&&hex(path.mandate)&&path.reviewer!==t.reviewer&&!x.schedule.payees.includes(path.reviewer));
 const cap=BigInt(st.cap),award=BigInt(path.award);
 assert(award>=0n&&award<=cap&&String(award)===path.award);
 const fee=BigInt(st.fee),refund=cap-award;
 let amount=beneficiary===t.payer?refund+(path.missed?fee:0n):beneficiary===path.reviewer&&!path.missed?fee:0n;
 let rest=award;
 for(const a of st.priority){
  const share=rest<BigInt(a.amount)?rest:BigInt(a.amount);
  if(a.account===beneficiary)amount=share;
  rest-=share;
 }
 assert(rest===0n&&amount>0n);
 const plan={id:st.id,domain:x.domain,token:x.token,terms:{...t,principal:st.cap,fee:st.fee},
  scheduleEvidence:{root:x.id,funding,index,condition:st.condition,due:st.due,lastResort:x.schedule.lastResort},
  decision:{report:path.report,award:path.award,refund:String(refund)},resolution:path};
 return verify({chainId:x.domain.chainId,contract:x.domain.verifyingContract,id:st.id,token:x.token,summary:x.summary,
  beneficiary,amount,tx,peers,pin,from:x.domain.verifyingContract,plan});
}

// Trusted stage paths come from the caller, never from an imported record.
// A missing path is unresolved. Absence of a receipt is not proof of nonpayment.
export async function recordStageReceipt(file,...args){
 return persistEvidence(file,[await stageReceipt(...args)])[0];
}
async function reconcileStages(x,funding,paths,lookup,peers,pin){
 assert(x.domain.version==='4'&&x.paymentsEnabled===false&&hex(funding));
 assert(Array.isArray(paths)&&paths.length===x.stages.length);
 const claims=[],stages=[],logs=new Set();
 for(const st of x.stages){
  const path=paths[st.index];
  let principal=0n,service=0n;
  if(path){
   for(const account of [x.schedule.terms.payer,path.reviewer,...st.priority.map(a=>a.account)]){
    const key=[x.domain.chainId,x.domain.verifyingContract,st.id,account].join('/');
    const item=lookup(key);
    if(!item)continue;
    const event=await stageReceipt(x,st.index,path,funding,item.tx,account,peers,pin);
    const {anchor,final,...stable}=event;
    assert.deepEqual(item,stable);
    const log=[event.chainId,event.tx,event.log].join('/');
    assert(!logs.has(log));logs.add(log);claims.push(stable);
    const fee=account===(path.missed?x.schedule.terms.payer:path.reviewer)?BigInt(st.fee):0n;
    service+=fee;principal+=BigInt(event.amount)-fee;
   }
  }
  assert(principal<=BigInt(st.cap)&&service<=BigInt(st.fee));
  stages.push({id:st.id,principalVerified:String(principal),serviceVerified:String(service),
   status:!path?'unresolved':principal===BigInt(st.cap)&&service===BigInt(st.fee)?'verified':'incomplete'});
 }
 const body={format:'DueByte/isolated/stage-evidence/v1',paymentsEnabled:false,id:x.id,funding,stages,claims};
 return {...body,fingerprint:hash(body)};
}
export async function stageLedger(file,x,funding,paths,peers,pin){
 const db=new DatabaseSync(file,{readOnly:true}),items=new Map();
 try{
  const get=db.prepare('SELECT body,log FROM route_evidence WHERE entitlement=?');
  db.exec('BEGIN');
  for(const st of x.stages){
   const path=paths[st.index];
   if(!path)continue;
   for(const account of [x.schedule.terms.payer,path.reviewer,...st.priority.map(a=>a.account)]){
    const key=[x.domain.chainId,x.domain.verifyingContract,st.id,account].join('/');
    const row=get.get(key);
    if(!row)continue;
    const saved=JSON.parse(row.body);
    assert.equal(row.log,[saved.chainId,saved.tx,saved.log].join('/'));
    items.set(key,saved);
   }
  }
  db.exec('COMMIT');
 }finally{db.close()}
 return reconcileStages(x,funding,paths,key=>items.get(key),peers,pin);
}
export async function restoreStages(file,doc,x,funding,paths,peers,pin){
 assert(doc.id===x.id&&doc.funding===funding&&Array.isArray(doc.claims)&&doc.claims.length<=12*x.stages.length);
 const items=new Map(doc.claims.map(r=>[r.key,r]));
 const checked=await reconcileStages(x,funding,paths,key=>items.get(key),peers,pin);
 assert.deepEqual(doc,checked);
 return persistEvidence(file,checked.claims);
}

// Reconcile finalized stage state with independently checked claim logs. A
// missing log never converts an allocated balance into a confirmed payment.
export async function settlementStatement(x,funding,paths,file,peers,pin,reader){
 const height=await commonAnchor(peers),contract=x.domain.verifyingContract;
 assert(x.paymentsEnabled===false&&x.domain.version==='4'&&pin.contract===contract&&pin.token===x.token&&pin.chainId===x.domain.chainId);
 assert(routes.some(p=>p.lab===pin.chainId&&p.id===x.summary.chainId+'-'+x.summary.asset));
 const ledger=file?await stageLedger(file,x,funding,paths,peers,pin):null;
 const read=async call=>{
  assert(num(await call('eth_chainId',[]))===BigInt(pin.chainId));
  await checkCode(call,contract,pin.contractCode,height.number);
  await checkCode(call,x.token,pin.tokenCode,height.number);
  assert.equal((await query(call,contract,height.number,'token')).toLowerCase(),x.token);
  assert.equal(Number(await query(call,x.token,height.number,'decimals')),x.summary.decimals);
  const rows=[];
  for(const st of x.stages){
   const cap=BigInt(st.cap),i=st.index;
   await priorEvent(call,{blockNumber:height.number,transactionIndex:'0xffffffff'},contract,funding,'StageFunded',[x.id,st.id,i,st.condition,st.due],st.id);
   const state=await query(call,contract,height.number,'read',st.id);
   assert(state.terms.commitment===x.schedule.terms.commitment&&state.terms.principal===cap&&state.terms.fee===BigInt(st.fee));
   assert(state.phase>=1n&&state.phase<=5n);
   const locked=state.phase<4n,disputed=state.phase===3n;
   let available=0n,paid=0n,returned=0n;
   const receipts=ledger?.claims.filter(c=>c.id===st.id)??[];
   if(locked)assert(!receipts.length);
   if(!locked){
    const path=paths[i];
    assert(path&&path.report===state.report&&path.award===String(state.award)&&path.round===Number(state.round));
    assert(path.reviewer===state.terms.reviewer.toLowerCase()&&path.missed===state.missed);
    let remaining=state.award;
    for(const a of [...st.priority,{account:x.schedule.terms.payer,amount:'0'}]){
     const payer=a.account===x.schedule.terms.payer;
     const value=payer?cap-state.award:remaining<BigInt(a.amount)?remaining:BigInt(a.amount);
     if(!payer)remaining-=value;
     const service=payer&&state.missed?BigInt(st.fee):0n;
     const due=await query(call,contract,height.number,'owed',st.id,a.account);
     const record=receipts.find(c=>c.beneficiary===a.account);
     if(due){assert(due===value+service&&!record);available+=value}
     if(record){
      assert(!due&&BigInt(record.height)<=BigInt(height.number)&&BigInt(record.amount)===value+service);
      if(payer)returned+=value;else paid+=value;
     }
    }
    assert(remaining===0n);
   }
   const held=locked?cap:0n,unknown=cap-held-paid-returned-available;
   assert(unknown>=0n);
   rows.push({index:i,round:Number(state.round),held:String(held),available:String(available),paid:String(paid),returned:String(returned),
    unknown:String(unknown),disputed,report:state.report,receipts:receipts.map(r=>({tx:r.tx,log:r.log,amount:r.amount,beneficiary:r.beneficiary}))});
  }
  assert.equal((await call('eth_getBlockByNumber',[height.number,false])).hash,height.hash);
  return rows;
 };
 const [rows,b]=await Promise.all(peers.map(read));assert.deepEqual(rows,b);
 const body={scope:'DueByte/stage-balances/v1',schedule:x.id,appointment:x.appointment,funding,height:String(num(height.number)),block:height.hash,rows};
 return {body,signature:sign(body,reader.privateKey)};
}
