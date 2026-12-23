// Private one-stage wheat contract. All token amounts use atomic USDC units.
import assert from 'node:assert/strict';
import {hash,verify,exact} from './crypto.mjs';

const money=x=>{assert(typeof x==='string'&&/^(0|[1-9][0-9]{0,37})$/.test(x));return BigInt(x)};
export function specification(x){
 exact(x,['commodity','asset','ordered','minimum','price','fee','fallback','exception']);
 assert(x.commodity==='wheat'&&x.asset==='USDC'&&x.exception==='signed-review');
 const size=money(x.ordered),min=money(x.minimum),price=money(x.price),principal=size*price;
 assert(min>0n&&size>=min&&price>0n&&principal<2n**128n&&money(x.fallback)<=principal);
 assert(money(x.fee)>=2n&&money(x.fee)<=principal);
 return {principal:String(principal),condition:'Wheat / tonnes / USDC · '+hash(['DueByte/Quantity/256',x])};
}
export function inspect({spec,schedule,terms,condition,verifier,document},signed){
 const rule=specification(spec),{body:b,signature}=signed;
 assert(condition===rule.condition&&String(terms.principal)===rule.principal&&String(terms.fee)===spec.fee);
 assert(String(terms.exitAward)===spec.fallback&&Number.isSafeInteger(Number(terms.window))&&Number(terms.window)>=86400);
 assert(/^0x[a-f0-9]{64}$/.test(schedule)&&verify(b,signature,verifier));
 exact(b,['scope','schedule','condition','document','tonnes','quality','award','reason']);
 assert(b.scope==='DueByte/ShipmentFinding/256'&&b.schedule===schedule&&b.condition===condition);
 assert(b.document===hash(document)&&document.schedule===schedule&&document.tonnes===b.tonnes&&document.quality===b.quality);
 const weight=money(b.tonnes),award=money(b.award),principal=money(rule.principal);
 assert(['accepted','rejected'].includes(b.quality)&&weight<=money(spec.ordered)&&award<=principal);
 const normal=b.quality==='rejected'?0n:weight>=money(spec.minimum)?weight*money(spec.price):null;
 const exception=normal!==award;
 assert(typeof b.reason==='string'&&b.reason.length<=1024&&!/[\p{C}]/u.test(b.reason));
 if(exception)assert(b.reason.trim().length>=12,'An exception requires a signed explanation');
 return {report:'0x'+hash(signed),supplier:String(award),buyer:String(principal-award),exception,
  window:Number(terms.window),requiresReview:true,collected:false};
}
// Use only for new V4 cost reviews. Signed historical schedules remain readable.
export function capacity(plan){
 assert(plan.paymentsEnabled===false&&plan.domain.version==='4');
 assert(Array.isArray(plan.stages)&&plan.stages.length>=1&&plan.stages.length<=8);
 assert.equal(plan.schedule.stages.length,plan.stages.length);
 const payees=new Set();
 for(const [i,stage] of plan.stages.entries()){
  assert.deepEqual(stage.priority,plan.schedule.stages[i].priority);
  assert(Array.isArray(stage.priority)&&stage.priority.length>=1&&stage.priority.length<=10);
  for(const {account} of stage.priority){
   assert(/^0x[0-9a-fA-F]{40}$/.test(account)&&BigInt(account)>0n);
   payees.add(account.toLowerCase());
  }
 }
 assert(payees.size<=10);assert.deepEqual([...payees].sort(),[...plan.schedule.payees].sort());
 return {stages:plan.stages.length,payees:payees.size};
}
export async function reviewCost(plan,op,tx,peers,pin,limits,reader,now=Date.now()){
 capacity(plan);
 assert(peers.length===2&&peers[0]!==peers[1]);
 const {quoteCost}=await import('./cost-quote.mjs');
 const quote=await quoteCost(plan,op,tx,peers,pin,limits,reader,now);
 return validateCost(plan,op,tx,quote,reader.publicKey,Date.now());
}
export function validateCost(plan,op,tx,quote,reader,now){
 const {body:b,signature}=quote;
 capacity(plan);
 assert(verify(b,signature,reader)&&b.scope==='DueByte/operation-cost/v1'&&b.schedule===plan.id&&b.appointment===plan.appointment);
 assert(b.request===hash(tx)&&b.from===tx.from&&b.to===tx.to&&b.op===op);
 assert([now,b.issued,b.expires].every(Number.isSafeInteger)&&b.expires===b.issued+120000&&b.issued<=now&&now<b.expires);
 assert(money(b.gas)>0n&&money(b.price)>0n&&money(b.estimate)===money(b.gas)*money(b.price)+money(b.publication));
 return {quote,canBroadcast:false};
}
