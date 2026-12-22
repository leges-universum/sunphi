// Provider qualification boundary. No network client, credentials or payment method.
import assert from 'node:assert/strict';
import {hash,verify,integer} from './crypto.mjs';
import {routes} from './routes.mjs';
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
export function qualifyCorridor(row,scope,trust,now){
 const b=scope?.body;
 assert(b&&trust?.partner&&trust.compliance&&trust.partner!==trust.compliance);
 assert(verify(b,scope.signature,trust.partner)&&verify(b,scope.review,trust.compliance));
 assert(b.scope==='DueByte/sandbox/corridor/1'&&b.environment==='sandbox'&&b.paymentsEnabled===false);
 assert(integer(b.from)<=now&&integer(b.until)>now&&b.until-b.from<=30*86400000);
 assert(b.escrowProceeds===true&&b.ownDestination===true&&b.provider===row.provider&&b.country===row.country&&b.currency===row.currency&&row.currency==='EUR');
 const route=routes.find(r=>r.id===b.route&&r.token===row.token&&r.asset==='USDC'&&r.decimals===row.decimals);
 assert(route&&b.token===route.token&&b.chain===route.chainId);
 assert(['terms','limits','fees','liability','returns','callbacks','reconciliation','privacy','onboarding'].every(k=>digest(b.evidence[k])));
 assert(digest(row.destination)&&row.paymentsEnabled===false&&row.status==='Reserved'&&!row.sent);
 assert(BigInt(row.gross)-BigInt(row.fee)===BigInt(row.net)&&BigInt(row.net)>0n);
 assert(BigInt(row.amount)>=BigInt(b.min)&&BigInt(row.amount)<=BigInt(b.max)&&BigInt(b.min)>0n);
 if(row.provider==='ramp'){
  assert(b.customer==='personal'&&b.verification==='KYC'&&b.source==='own-usdc'&&row.source===b.source);
  assert(row.symbol===b.symbol&&['card','account'].includes(row.kind)&&b.method===row.kind);
 }else{
  assert(row.provider==='paysend'&&b.customer==='business'&&b.verification==='KYB'&&b.source==='converted-eur'&&row.source===b.source);
  assert(row.kind==='account'&&b.method==='account'&&b.prefunded===true);
 }
 return hash(b);
}
export function sandboxRequest(row,item,approval){
 assert(digest(approval)&&item.invoice===row.invoice&&item.net===row.net&&item.destinationRef===row.destination);
 const common={approval,reference:item.idempotencyKey,environment:'sandbox',paymentsEnabled:false};
 if(row.provider==='ramp'){
  const options=item.options;
  assert(options.inAsset===row.symbol&&options.inAssetValue===row.amount&&options.outAsset===row.currency&&options.defaultFlow==='OFFRAMP');
  return {...common,provider:'ramp',sale:{enabledFlows:['OFFRAMP'],defaultFlow:'OFFRAMP',inAsset:row.symbol,
   inAssetValue:row.amount,outAsset:row.currency},destination:'Seller owned',method:row.kind};
 }
 assert(digest(item.conversion)&&item.task.invoiceId===row.invoice&&item.task.type==='pay.toAccount');
 return {...common,provider:'paysend',conversion:item.conversion,tasks:[{type:'pay.toAccount',payload:{
  invoiceId:row.invoice,destinationToken:row.destination,amount:row.net,currency:row.currency}}]};
}
