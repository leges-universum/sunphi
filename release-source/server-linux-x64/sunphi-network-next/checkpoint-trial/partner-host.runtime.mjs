// Isolated integration boundary. An approved sandbox transport is supplied by the host.
// No browser navigation, on-chain transfer or credentials in the handoff.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
export function partnerHost(book,adapters){
 const pick=provider=>{
  assert(provider==='ramp'||provider==='paysend');
  const a=adapters[provider];
  assert(a?.environment==='sandbox'&&a.provider===provider&&a.paymentsEnabled===false);
  return a;
 };
 async function submit(proof){
  const invoice=proof.body.invoice;
  const row=book.inspect(invoice),adapter=pick(row.provider);
  assert(row.status==='Reserved'&&row.destination&&row.currency==='EUR'&&row.net===proof.body.net);
  const order=book.prepare(proof);
  const {setup}=order;
  assert(order.paymentsEnabled===false);
  const common={idempotencyKey:hash([row.provider,invoice,order.reference]),invoice,reference:order.reference,quote:order.quote,
   destinationRef:row.destination,proof:order.proof,currency:row.currency,net:row.net};
  let request;
  if(row.provider==='ramp'){
   assert(setup.defaultFlow==='OFFRAMP'&&setup.inAssetValue===row.amount&&setup.outAsset==='EUR'&&setup.inAsset.endsWith('_USDC'));
   request={...common,kind:'Hosted sale',method:row.kind,options:setup};
  }else{
   assert(row.kind==='account'&&setup.type==='pay.toAccount'&&setup.invoiceId===invoice&&setup.amount===row.net&&setup.currency==='EUR');
   request={...common,kind:'Prefunded payout',task:setup,conversion:proof.body.conversion};
  }
  // Only the original dispatch can enter here. Any uncertain outcome enters reconciliation.
  let response;
  try{response=await adapter.submit(Object.freeze(request))}
  catch{return {invoice,state:'Reconcile',paymentsEnabled:false}}
  assert(response.body.invoice===invoice&&response.body.provider===row.provider);
  return book.accept(response);
 }
 async function recover(invoice,reason='Timeout'){
  const row=book.inspect(invoice),adapter=pick(row.provider);
  if(row.provider==='paysend'&&!row.partnerId&&row.sent)return 'Await signed acknowledgement';
  const instruction=book.lookup(invoice,reason);
  const response=await adapter.status(instruction);
  if(!response)return 'Unresolved';
  const {session,statement,missing,credit}=response;
  for(const value of [session,statement,missing].filter(Boolean))assert(value.body.invoice===invoice);
  if(missing){assert(!session&&!statement);return book.missing(missing,credit)}
  if(session&&!row.partnerId)book.accept(session);
  if(!statement)return 'Pending';
  return statement.body.scope==='DueByte/sandbox/cumulative-return/1'?book.refund(statement,credit):book.settle(statement);
 }
 function notification(provider,raw,signature){
  const a=pick(provider);
  return book.notice(provider,raw,signature,a.noticeKey);
 }
 function reconcile(invoice,statement,credit){
  assert(statement.body.invoice===invoice);
  return statement.body.scope==='DueByte/sandbox/cumulative-return/1'?book.refund(statement,credit):book.settle(statement);
 }
 return Object.freeze({submit,recover,reconcile,notification,acknowledge:envelope=>book.accept(envelope),exceptions:book.exceptions});
}
