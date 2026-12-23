import {routeAllowed,checkMandate,strict,anchor,permit,request} from './scope.runtime.mjs';
// Isolated stage assessments. No live credential source or transaction transport.
import assert from 'node:assert/strict';
import {hash,verify,exact,hex} from './crypto.mjs';
import {inspectFunding} from './recovery.runtime.mjs';
import {Transaction,verifyTypedData,Interface} from './ethers-v6.mjs';

export function checkPolicy(p){
 const keys=[...p.validators,...p.readers,...p.auditors,p.partner.key,p.founder];
 assert(p.auditors.length>=3&&keys.every(x=>typeof x==='string'&&x.length>=43)&&new Set(keys).size===keys.length);
 const a=p.partner;
 assert(a.active===true&&Number.isSafeInteger(a.from)&&Number.isSafeInteger(a.until)&&a.until>a.from);
 assert(p.chain===31337&&p.activation===null&&(strict(p)||p.mode==='isolated-254'));
 if(strict(p)){
  assert(p.duration===1209600&&Number.isInteger(p.pegToleranceBps)&&p.pegToleranceBps>=0&&p.pegToleranceBps<=500);
  assert(hex(a.licence)&&Number.isSafeInteger(a.epoch)&&Object.keys(p.routes).every(k=>routeAllowed(p,k)));
  checkMandate(p);
 }
}
export function permitted(p,route,areas,stage,now){
 checkPolicy(p);
 const a=p.partner,r=p.routes[route];
 assert(r&&['1-USDC','1-USDT','1-DAI'].includes(route)&&a.routes[route]===hash(r),'Route not covered');
 assert(a.scopes.includes(stage)&&['post','reserve','confirm'].includes(stage)&&a.from<=now&&now<a.until,'Authority missing or expired');
 assert(Array.isArray(areas)&&areas.length===(stage==='post'?1:2));
 // Explicit deny by default. These local labels are test vectors, not legal classifications.
 for(const area of areas){
  assert(['LAB','EU-NL','US-NY','US-CA'].includes(area)&&a.areas.includes(area));
  assert(area==='LAB'||route==='1-USDC','Asset review required');
 }
 assert(a.corridors.includes(areas.join('>')),'Direction not covered');
}
export function receipt(s,op,areas,issued){
 return {domain:'DueByte/StageReview/254',network:s.network,tip:s.tip,policy:hash(s.policy),stage:op.kind,
  request:hash(op),areas,issued,decision:'pass'};
}
export function challenge(f,tip){
 assert(f.chain===31337);
 return {domain:{name:'DueByte review only',version:'254',chainId:f.chain,verifyingContract:f.contract},
  types:{Review:[['notice','string'],['reservation','bytes32'],['head','bytes32'],['token','address'],['payer','address'],
   ['recipient','address'],['amount','uint256'],['deadline','uint64']].map(([name,type])=>({name,type}))},
  message:{notice:'I reviewed these terms. No transfer or spending permission.',reservation:'0x'+hash(f),head:'0x'+hex(tip),
   token:f.token,payer:f.payer,recipient:f.recipient,amount:f.payment,deadline:f.until}};
}
export function verifyReview(f,tip,signature){
 const t=challenge(f,tip);
 assert.equal(verifyTypedData(t.domain,t.types,t.message,signature),f.payer,'Wrong external account or reservation');
}
export function reviewed(s,x,actors){
 if(!['post','reserve','confirm'].includes(x.kind))return x;
 const {approval,...op}=x;
 assert(approval&&op.standing===undefined,'Independent check required');
 exact(approval,['body','sig']);
 const {body,sig}=approval,p=s.policy;
 const f=op.kind==='confirm'?s.fills[hex(op.id)]?.terms:op.terms;
 const route=op.kind==='post'?op.packet.body.route:f.route;
 const parties=op.kind==='post'?[op.packet.body.owner]:[f.seller,f.buyer];
 assert(!parties.includes(p.partner.key)&&!actors.includes(p.partner.key));
 if(strict(p)){
  const groups=permit(s,op,approval);
  if(op.kind==='reserve')assert(groups.length===2);
 }else{
 assert(Number.isSafeInteger(body.issued)&&body.issued<=s.time&&s.time-body.issued<=60);
 permitted(p,route,body.areas,op.kind,body.issued);
 permitted(p,route,body.areas,op.kind,s.time);
 assert.deepEqual(body,receipt(s,op,body.areas,body.issued));
 assert(verify(body,sig,p.partner.key),'Invalid independent check');
 }
 if(op.kind==='confirm'){
  const item=s.fills[op.id];
  assert(item.reservedAt<s.height&&s.time+60<f.until,'Refresh or wait for reservation');
  verifyReview(f,anchor(p,f,s.tip),op.signature);
 }
 const key=hash(body);
 assert(!s.used[key]);s.used[key]=true;
 return op;
}
// Only an operator of the isolated harness may derive a call after a local recovery check.
function fundingCall(f){
 assert(f.chain===31337);
 const abi=new Interface(['function fund((bytes32,address,address,uint256,bytes32,uint64))']);
 return {chainId:f.chain,to:f.contract,value:'0',data:abi.encodeFunctionData('fund',[
  ['0x'+hash(f),f.payer,f.recipient,f.payment,'0x'+f.commitment,f.until]])};
}
export function verifiedCall(s,id,packet,file,password,now,fee){
 const item=s.fills[hex(id)],f=item.terms;
 assert(item.confirmed&&!item.locked&&!item.result&&(strict(s.policy)||s.policy.mode==='isolated-254'));
 const head={network:s.network,height:s.height,tip:s.tip,root:s.frame.root};
 inspectFunding(packet,head,s.policy.validators,f,file,password,now,true);
 assert.equal(s.policy.partner.active,true);
 assert(s.policy.partner.until>now&&s.policy.partner.routes[f.route]===hash(s.policy.routes[f.route]));
 const {gasLimit,gasPrice,nonce,allowance}=fee;
 assert(allowance===f.payment&&Number.isSafeInteger(nonce)&&nonce>=0);
 assert([gasLimit,gasPrice].every(v=>typeof v==='string'&&/^[1-9][0-9]{0,17}$/.test(v)));
 const maxFee=BigInt(gasLimit)*BigInt(gasPrice);
 if(strict(s.policy)){
  assert(now>=s.time&&now-s.time<=60&&now+60<f.until&&maxFee<=BigInt(s.policy.maxGasWei));
  permit(s,{kind:'fund',id,nonce,allowance,gasLimit,gasPrice},fee.approval,now);
 }
 const transaction={...fundingCall(f),nonce,type:0,gasPrice,gasLimit};
 return {transaction,maxFeeWei:String(maxFee),from:f.payer,broadcast:false};
}
export function verifyDetached(s,id,packet,file,password,now,fee,raw){
 const expected=verifiedCall(s,id,packet,file,password,now,fee);
 assert(typeof raw==='string'&&raw.length<4096);
 const tx=Transaction.from(raw),t=expected.transaction;
 assert(tx.isSigned()&&tx.from===expected.from&&tx.chainId===31337n&&tx.type===0);
 assert(tx.to===t.to&&tx.value===0n&&tx.data===t.data&&tx.nonce===t.nonce);
 assert(tx.gasLimit===BigInt(t.gasLimit)&&tx.gasPrice===BigInt(t.gasPrice));
 return {id,transactionHash:tx.hash,maxFeeWei:expected.maxFeeWei,broadcast:false};
}
