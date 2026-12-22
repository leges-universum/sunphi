// Signed provider sandbox protocol, separate from the agreement and settlement journals.
import assert from 'node:assert/strict';
import {hash,verify,exact} from './crypto.mjs';
const ref=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(v);
const micro=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,17})$/.test(v);
const scope='DueByte/withdrawal/sandbox/v2';
function authenticated(doc,issuer){
 exact(doc,['body','signature']);
 assert(issuer&&verify(doc.body,doc.signature,issuer)&&doc.body.scope===scope);
 return doc.body;
}
export function routes(matrix,providerKey,country,customer,network){
 const m=authenticated(matrix,providerKey);
 assert(m.environment==='sandbox'&&Array.isArray(m.routes)&&m.routes.length<=250);
 return m.routes.filter(r=>r.country===country&&r.customer===customer&&r.network===network&&
  r.asset==='USDC'&&['personal','business'].includes(customer)&&[31337,11155111].includes(network)&&
  (customer==='personal'?['own-card','own-account'].includes(r.method):r.method==='business-account')&&
  r.verification===(customer==='personal'?'KYC':'KYB')&&['direct','prefunded'].includes(r.funding)&&
  /^[A-Z]{2}$/.test(country)&&/^[A-Z]{3}$/.test(r.currency)&&ref(r.provider)&&ref(r.id)&&
  micro(r.min)&&micro(r.max)&&BigInt(r.max)>=BigInt(r.min)&&r.host===r.provider.toLowerCase()+'.invalid');
}
// Replay the signed order log on every import. Do not modify the settlement object.
export function withdrawal(receipt,recipientKey,providerKey,matrix,quote,consent,history=[],now=Date.now()){
 const item=receipt.receipts?.[receipt.receiver];
 assert(['allocated','finalized'].includes(receipt.status)&&receipt.paymentsEnabled===false&&micro(receipt.received)&&BigInt(receipt.received)>0n&&recipientKey!==providerKey);
 assert(item&&item.amount===receipt.received&&item.beneficiary===receipt.receiver&&item.finalizedAt===receipt.checkpoint.hash&&
  item.finalizedHeight===Number(receipt.checkpoint.number)&&item.height<=item.finalizedHeight&&
  ['id','contract','network','token','round'].every(k=>item[k]===receipt[k]));
 assert(receipt.journal.some(e=>e.kind==='Paid'&&e.block===item.block&&e.key===[item.network,item.contract,item.id,item.tx,item.event].join('/')));
 const q=authenticated(quote,providerKey);
 exact(q,['scope','route','id','deal','recipient','country','customer','amount','cost','fiatMinor','currency','issued','expires','session']);
 const choices=routes(matrix,providerKey,q.country,q.customer,receipt.network).filter(r=>r.id===q.route);
 assert(choices.length===1);
 const route=choices[0];
 assert(q.deal===receipt.id&&q.recipient===receipt.receiver&&ref(q.id)&&ref(q.session)&&q.currency===route.currency);
 assert([q.amount,q.cost,q.fiatMinor].every(micro)&&BigInt(q.fiatMinor)>0n&&BigInt(q.cost)<BigInt(q.amount));
 assert(BigInt(q.amount)<=BigInt(receipt.received)&&BigInt(q.amount)>=BigInt(route.min)&&BigInt(q.amount)<=BigInt(route.max));
 const order=hash([scope,receipt.id,receipt.network,recipientKey,hash(q)]);
 const a=authenticated(consent,recipientKey);
 exact(a,['scope','order','action','at']);
 assert(a.action==='Authorize own withdrawal'&&a.order===order);
 assert([a.at,q.issued,q.expires,now].every(Number.isSafeInteger)&&q.issued<=a.at&&a.at<q.expires&&a.at<=now&&q.expires-q.issued<=900000);
 let state='authorized',seq=0,last=a.at,returned=0n,matched=false;
 const seen=new Map();
 assert(Array.isArray(history)&&history.length<=512);
 for(const doc of history){
  const e=authenticated(doc,providerKey);
  exact(e,['scope','order','seq','at','kind','amount','currency','reference']);
  assert(e.order===order&&ref(e.reference)&&e.currency===q.currency&&micro(e.amount));
  if(seen.has(e.reference)){assert.equal(seen.get(e.reference),hash(e));continue}
  assert(e.seq===++seq&&Number.isSafeInteger(e.at)&&e.at>=last&&e.at<=now);last=e.at;
  seen.set(e.reference,hash(e));
  if(e.kind==='return'){
   assert(state==='paid'&&BigInt(e.amount)>0n);
   returned+=BigInt(e.amount);assert(returned<=BigInt(q.fiatMinor));matched=false;
   if(returned===BigInt(q.fiatMinor))state='returned';
  }else if(e.kind==='statement'){
   assert(['paid','returned'].includes(state)&&BigInt(e.amount)===BigInt(q.fiatMinor)-returned);matched=true;
  }else{
   assert(e.amount===q.fiatMinor);
   if(state==='authorized')assert(e.at<q.expires&&e.kind==='accepted');
   else assert(state==='accepted'&&['failed','paid'].includes(e.kind));
   state=e.kind;
  }
 }
 if(!seq&&now>=q.expires)state='unknown';
 const query=state==='unknown'||['accepted','authorized'].includes(state)&&now-last>=60000;
 return {order,state,matched,returned:String(returned),action:query?'Check status':state==='authorized'?'Open hosted verification':matched?'Reconciled':'Check statement',
  hosted:!query&&state==='authorized'?'https://'+route.host+'/sandbox/'+q.session:null,
  paymentsEnabled:false};
}
export {scope};
