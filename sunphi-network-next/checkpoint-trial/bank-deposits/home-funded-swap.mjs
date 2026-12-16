import assert from 'node:assert/strict';
import {createHmac,createPrivateKey,randomBytes,sign as signBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {canonical,hash,hex,sign} from '../crypto.mjs';
import {PROFILE} from '../core.mjs';

const action='EXECUTE_FUNDED_NATIVE_SWAP_PILOT_V1';
const decision='ab1a201499050d47957bc34b1c01eae3996d2841201bd3171163f05ee7ad984a';
const asset='DBUSD:demo-clearing-bank';
const reviewKey=randomBytes(32);
const seal=body=>createHmac('sha256',reviewKey).update(canonical(body)).digest();
const decimals=c=>c==='USDB'?2:6;
const other=c=>c==='USDB'?'DUBYT':'USDB';
function units(text,places){
 assert(typeof text==='string'&&/^\d{1,14}(\.\d{1,12})?$/.test(text),'Enter a positive decimal amount.');
 const [w,f='']=text.split('.');assert(f.length<=places,'Too many decimal places.');
 const n=BigInt(w+f.padEnd(places,'0'));assert(n>0n,'Amount must be positive.');return n;
}
function inputs(view,amount){
 const ids=[];let total=0n;
 for(const coin of view.inputs){
  ids.push(hex(coin.id));total+=BigInt(coin.value);
  if(total>=amount)return ids.sort();
  if(ids.length===8)break;
 }
 throw Error('Insufficient spendable DUBYT in the available inputs.');
}
async function rpc(url,path,data){
 const res=await fetch(url+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
  headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(!res.ok)throw Error('The pilot validator could not confirm this request.');
 return res.json();
}
export async function homeFundedSwap({route,q,config,peers,home,owner,unlock,session}){
 const registry=config.bankDepositPilot;
 const enabled=config.trialOnly===true&&config.chainId==='duebyte-trial-bank-deposits'&&registry?.nativeExchangeHeight>0&&
  Array.isArray(peers)&&peers.length===2&&peers[0]!==peers[1]&&peers.every(u=>/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(u));
 if(!enabled){assert.equal(route,'view','Funded exchange is not active.');return {active:false};}
 const configHash=hash(config);
 async function read(query={}){
  const [a,b]=await Promise.all(peers.map(p=>rpc(p,'/view',{owner,configHash,...query})));
  assert.deepEqual(a,b,'Waiting for both pilot validators to agree.');
  assert.equal(a.configHash,configHash);hex(a.root);session();
  assert(a.height>=registry.nativeExchangeHeight,'Awaiting activation height.');return a;
 }
 if(route==='history'){
  assert(Number.isSafeInteger(q.page)&&q.page>=1);
  assert(q.through==null||Number.isSafeInteger(q.through)&&q.through>=0);
  return (await read({history:{page:q.page,through:q.through??null}})).history;
 }
 const view=await read();
 if(route==='view')return {...view,active:true};
 const role=Object.keys(registry.addresses).find(k=>registry.addresses[k]===owner);
 assert(role,'Wallet is outside the pilot bank series.');
 function prepare(){
  assert(['DUBYT','USDB'].includes(q.pay),'Unknown currency.');
  const pay=q.pay,to=other(pay),a=decimals(pay),b=decimals(to);
  if(q.kind==='offer'){
   assert(view.node,'This wallet must manage an eligible node.');
   const limit=units(q.limit,b),numerator=units(q.rate,8)*10n**BigInt(b),denominator=10n**BigInt(8+a);
   const gcd=(x,y)=>y?gcd(y,x%y):x,d=gcd(numerator,denominator);
   const min=denominator/d,max=(limit/(numerator/d))*min;assert(max>=min,'Limit is below one exact fill.');
   if(to==='USDB')assert(BigInt(view.usdb)>=limit,'Insufficient available USDRM.');
   return {kind:'offer',node:view.node.id,sequence:view.node.sequence,revision:(view.revisions[pay]??0)+1,pay,
    numerator:String(numerator/d),denominator:String(min),min:String(min),max:String(max),limit:String(limit),
    expires:view.time+86400,inputs:to==='DUBYT'?inputs(view,limit):[]};
  }
  assert.equal(q.kind,'fill');const o=view.offers.find(x=>x.id===q.offer&&x.pay===pay);
  assert(o&&o.owner!==owner,'Choose another wallet’s current funded offer.');
  assert.equal(q.source,owner,'Use the active wallet as the sending address.');
  assert(Object.values(registry.addresses).includes(q.recipient),'Receiving address is outside the pilot bank series.');
  const input=units(q.amount,a),n=input*BigInt(o.numerator),d=BigInt(o.denominator),out=n/d;
  assert(n%d===0n,'Amount cannot be exchanged exactly at this rate.');
  assert(input>=BigInt(o.min)&&input<=BigInt(o.max)&&out<=BigInt(o.remaining),'Amount exceeds the offer limits.');
  assert(BigInt(view.usdb)>=(pay==='USDB'?input:0n)+BigInt(view.fee),'Insufficient USDRM including the fee.');
  return {kind:'fill',order:hex(q.order),offer:o.id,source:owner,recipient:q.recipient,input:String(input),output:String(out),
   feeCents:view.fee,inputs:pay==='DUBYT'?inputs(view,input):[]};
 }
 if(route==='review'){
  const command=prepare(),until=Date.now()+300000;
  return {command,owner,configHash,until,review:seal({command,owner,configHash,until}).toString('hex')};
 }
 assert.equal(route,'confirm');const cmd=q.command;
 assert(cmd&&['offer','fill'].includes(cmd.kind));
 const body={domain:action,decision,scope:registry.scope,asset,configHash,author:owner,command:cmd};
 const digest=hash(body);
 const recorded=async v=>cmd.kind==='fill'?(await read({digest})).receipt:v.ownOffers.find(o=>o.id===digest);
 const previous=await recorded(view);if(previous)return {record:previous,view};
 assert(Number.isSafeInteger(q.until)&&q.until>=Date.now()&&typeof q.review==='string'&&/^[0-9a-f]{64}$/.test(q.review)&&
  timingSafeEqual(Buffer.from(q.review,'hex'),seal({command:cmd,owner,configHash,until:q.until})),'Review the current terms again.');
 const key=unlock(q.password);assert.equal(key.publicKey,owner);
 const pem=readFileSync(join(home,'bank-series-'+hash(owner)+'.pem'),'utf8');
 const privateKey=createPrivateKey({key:pem,passphrase:q.password});
 const signature=signBytes(null,Buffer.from(canonical(body)),privateKey).toString('base64');
 const outer={domain:PROFILE+'/TX',configHash,action:{type:action,proof:{body,signature}},author:owner};
 session();await rpc(peers[0],'/submit',{body:outer,signature:sign(outer,key.privateKey)});
 const after=await read(),record=await recorded(after);
 assert(record,'Awaiting confirmation on both validators. Retry the same signed terms.');return {record,view:after};
}
