import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {challenge,format,units,quote,pairs,held,restricted,intent,chain,evm,userPreview} from './direct-market.mjs';
import {hash} from './crypto.mjs';
import qrcode from './direct-qr.mjs';
const fmt=x=>format(x,6);
function amounts(l){
 return {min:fmt(l.min),max:fmt(l.max),available:fmt(l.remaining),
  prices:Object.fromEntries(Object.entries(l.prices).map(([t,x])=>[t,format(x,pairs[t])]))};
}
export function summary(s,owner){
 assert(s.cfg.chain===chain&&s.cfg.trialOnly&&s.cfg.evm===evm&&s.accounts[owner]);
 const account=s.accounts[owner];
 const lots=Object.values(s.lots).filter(l=>!l.closed&&
 (owner===l.seller||(!restricted(s,l.seller)&&BigInt(l.remaining)>=BigInt(l.min))))
 .map(l=>({id:l.id,mine:l.seller===owner,seller:l.seller,...amounts(l),expires:l.expires}));
 const orders=Object.values(s.orders).filter(o=>[o.seller,o.buyer].includes(owner)).map(o=>({
  ...o,mine:o.seller===owner,quantity:fmt(o.amount),price:format(o.due,pairs[o.token]),
  suspended:!!(s.holds[o.seller]||s.holds[o.buyer]),
  canRelease:o.seller===owner&&!s.holds[o.seller]&&!s.holds[o.buyer]&&['paid','overdue'].includes(o.status)
 }));
 const requests=Object.values(s.requests).filter(r=>[r.buyer,r.seller].includes(owner)).map(r=>({
  id:r.id,mine:r.seller===owner,quantity:fmt(r.amount),price:format(r.due,pairs[r.token]),token:r.token,
  party:r.seller===owner?r.buyer:r.seller,expires:r.expires
 }));
 const pending=orders.filter(o=>o.buyer===owner&&held(o)).reduce((v,o)=>v+BigInt(o.amount),0n);
 return {now:s.now,network:chain,owner,free:fmt(account.free),pending:fmt(pending),restricted:restricted(s,owner),
   eligibilityHold:!!s.holds[owner],addresses:account.addresses.slice(),lots:s.holds[owner]?[]:lots,requests,orders};
}
// Client prepares a short-lived immutable action. Confirmation consumes it once.
export function homeDirect(owner,scope,{read,submit,consent}){
 let pending=null,link=null;
 const shown=new Set();
 return async function request(q){
  const s=await read();
  assert(s.scope===scope&&s.cfg.chain===chain&&s.cfg.trialOnly&&s.accounts[owner]);
  if(q.op==='qr'){
   const o=s.orders[q.order];assert(o&&o.buyer===owner&&o.status==='reserved'&&!s.holds[o.seller]&&!s.holds[o.buyer]);
   const code=qrcode(0,'M');code.addData(o.to);code.make();
   const size=code.getModuleCount();
   return {matrix:Array.from({length:size},(_,y)=>Array.from({length:size},(_,x)=>code.isDark(y,x)))};
  }
  if(q.op==='status'){
   const view=summary(s,owner);
   view.notifications=[];
   for(const o of view.orders.filter(x=>x.canRelease)){
    const seconds=o.releaseBy-s.now;
    const level=seconds<0?'overdue':seconds<=300?'5':seconds<=900?'15':'received';
    const k=o.id+level;
    if(!shown.has(k)){shown.add(k);view.notifications.push({order:o.id,level})}
   }
   return view;
  }
  if(q.op==='cancelReview'){pending=null;return {cancelled:true}}
  if(q.op==='confirm'){
   const p=pending;pending=null;
   assert(p&&q.ticket===p.ticket&&p.body.seq===s.accounts[owner].seq+1&&p.body.until>s.now,'Review again');
   const packet=await consent(p.body);
   assert(packet.body===p.body&&packet.body.who===owner&&hash(packet.body)===p.ticket);
   return submit(packet);
  }
  const a=q.data;
  if(q.op==='challenge'){
   const address=a.address.toLowerCase();assert(/^0x[a-f0-9]{40}$/.test(address));
   link={address,nonce:randomBytes(32).toString('hex'),until:s.now+300};
   return {message:challenge(s,owner,link)};
  }
  assert.equal(q.op,'review');let action,details;
  switch(a.kind){
   case 'link':
    assert(link&&link.address===a.address.toLowerCase()&&link.until>s.now);
    action={kind:'link',...link,proof:a.proof};link=null;details={address:action.address};break;
   case 'offer':{
    const prices={};
    for(const token of Object.keys(pairs))if(a[token])prices[token]=units(a[token],pairs[token]);
    assert(Object.keys(prices).length>0,'Set at least one price');
    action={kind:'offer',total:units(a.total,6),min:units(a.min,6),max:units(a.max,6),prices,address:a.address,expires:s.now+86400};
    if(s.native){
     const list=Object.entries(s.coins).filter(([,o])=>o.owner===owner).sort(([a,x],[b,y])=>x.value===y.value?(a<b?-1:1):BigInt(x.value)>BigInt(y.value)?-1:1);
     let sum=0n;action.inputs=[];
     for(const [id,o] of list.slice(0,8)){sum+=BigInt(o.value);action.inputs.push(id);if(sum>=BigInt(action.total))break}
     assert(sum>=BigInt(action.total),'Insufficient available ΦX in eight spendable outputs');action.inputs.sort();
    }
    details={quantity:fmt(action.total),min:a.min,max:a.max,prices:Object.fromEntries(Object.keys(prices).map(t=>[t,a[t]])),address:a.address,expires:action.expires,
     terms:'This sets aside inventory. Only you can approve a buyer’s request. Sign delivery within 30 minutes of verified payment. Late delivery suspends new sales.'};break;
   }
   case 'cancel':
    action={kind:'cancel',lot:a.lot};details={lot:a.lot};break;
   case 'request':{
    const l=s.lots[a.lot],amount=units(a.amount,6),due=quote(l,a.token,amount);
    action={kind:'request',lot:l.id,token:a.token,amount,due,address:a.address};
    details={quantity:fmt(amount),payment:format(due,pairs[a.token])+' '+a.token,
     buyer:owner,seller:l.seller,from:a.address,terms:'Ask only. No funds change hands. Wait for a confirmed seller reservation. Do not pay now.'};break;
   }
   case 'dismiss':{
    const r=s.requests[a.request];assert(r);
    action={kind:'dismiss',request:r.id};details={request:r.id,quantity:fmt(r.amount),token:r.token,terms:'Close this request without moving funds.'};break;
   }
   case 'reserve':{
    const r=s.requests[a.request];assert(r&&r.seller===owner);
    const {lot,buyer,token,amount,due,from,to}=r;
    action={kind:'reserve',request:r.id,lot,buyer,token,amount,due,from,to};
    details={quantity:fmt(amount),payment:format(due,pairs[token])+' '+token,contract:s.cfg.contracts[token],
     buyer,seller:owner,from,to,expires:r.expires,window:'15 minutes from reservation for inclusion on test chain 31370',
     fee:'0 ΦX in this trial. External gas is separate.',delivery:'A separate seller signature is due within 30 minutes of confirmed payment.',
     fallback:'Only verified unpaid reserves return after 24 hours. Uncertain payments stay under review. No automatic refund.'};break;
   }
   case 'appeal':{
    action={kind:'appeal',order:a.order,evidence:a.evidence};
    details={order:a.order,evidence:a.evidence};break;
   }
   case 'release':{
    const o=s.orders[a.order];assert(o&&o.seller===owner&&o.payment&&['paid','overdue'].includes(o.status));
    action={kind:'release',order:o.id,buyer:o.buyer,amount:o.amount,payment:o.payment};
    details={order:o.id,buyer:o.buyer,quantity:fmt(o.amount),received:format(o.due,pairs[o.token])+' '+o.token,
     from:o.from,to:o.to,transaction:'0x'+o.receipt.tx,deadline:new Date(o.releaseBy*1000).toISOString(),fee:'0 ΦX (test only)'};break;
   }
   default:throw Error('Unknown action');
  }
  const body=intent(s,owner,action);
  userPreview(s,body);
  pending={ticket:hash(body),body};
  return {ticket:pending.ticket,kind:action.kind,details,network:chain,owner};
 };
}
