import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Lab} from './journal.mjs';
import {hash} from '../crypto.mjs';
import {definitions} from './registry.mjs';
import {createBackup,openBackup,decimal,issuer} from './vault.mjs';
import {signRequest} from './handoff.mjs';
import {startScreen} from './screen.mjs';

const assets=new Map([['/','text/html'],['/receipt.mjs','text/javascript'],['/letterhead.png','image/png'],['/terms.mjs','text/javascript'],['/client.mjs','text/javascript'],['/lab.css','text/css'],['/bridge.mjs','text/javascript'],
 ['/inter.woff2','font/woff2'],['/duebyte-wordmark-light-20261103.png','image/png']]);
const routeLabel=r=>r==='cash'?'USDC':'USDRM';
function display(q){
 const input=x=>decimal(BigInt(x),definitions[q.route].scale)+' '+routeLabel(q.route);
 return {country:q.route==='exchange'?null:q.country,currency:q.target,debit:input(q.input),fee:input(q.fee),rate:q.rate,networkFee:decimal(BigInt(q.networkFee),7)+' XLM',
  net:decimal(BigInt(q.output),q.route==='exchange'?7:2)+' '+q.target};
}
export function startLab(directory,{interval=5000,idle=600000}={}){
 mkdirSync(directory,{mode:0o700,recursive:true});
 const path=join(directory,'test-keys.json'),db=join(directory,'test.db');
 let current,session,offer,enrollment,card,errors=[],last=0,queue=Promise.resolve(),closed=false;
 let screen,expected,ready,cardCountry,cardCurrency;
 function clearScreen(){screen?.clear();expected=null;ready=null}
 function serial(fn){
  const next=queue.then(()=>{assert(!closed);return fn()});
  queue=next.catch(()=>{});return next;
 }
 function lock(){
  clearScreen();current?.close();current=null;session=null;offer=null;enrollment=null;card=null;errors=[];
 }
 async function sync(){
  if(!current)return;
  if(Date.now()-last>idle)return lock();
  errors=await current.recover();
 }
 const timer=setInterval(()=>serial(sync).catch(()=>{}),interval);
 timer.unref();
 async function action(token,a){
  if(a.op==='status'&&(!current||token!==session))return {locked:true,exists:existsSync(path)};
  if(a.op==='unlock'){
   const fresh=!existsSync(path);
   if(!fresh)assert(existsSync(db)&&existsSync(db+'.sim'),'Test journal missing');
   const backup=fresh?(a.restore??createBackup(a.password)):JSON.parse(readFileSync(path,'utf8'));
   const keys=openBackup(backup,a.password);
   assert(!a.restore||fresh);
   lock();
   const lab=new Lab(db,keys);
   try{if(fresh)writeFileSync(path,JSON.stringify({format:backup.format,blob:backup.blob}),{flag:'wx',mode:0o600})}
   catch(e){lab.close();throw e}
   current=lab;session=token;last=Date.now();await sync();
  }
  if(!current||session!==token||Date.now()-last>idle)return {locked:true,exists:existsSync(path)};
  if(a.op!=='status')last=Date.now();
  if(a.op==='lock'){lock();return {locked:true,exists:true}}
  if(a.op==='backup')return JSON.parse(readFileSync(path,'utf8'));
  let review,ticket;
  if(['quote','enroll','route','renew','cancel'].includes(a.op)){clearScreen();offer=null}
  if(a.op==='profile'){
   assert(['personal','business'].includes(a.profile));
   clearScreen();offer=null;enrollment=null;card=null;current.profile=a.profile;
  }else if(a.op==='enroll'){
   assert(current.profile!=='business','Business payouts are unavailable in this simulation');
   offer=null;card=null;
   cardCountry=a.country;cardCurrency=a.currency;
   enrollment=(await current.card.start(cardCountry,cardCurrency)).enrollment;
   current.card.set(enrollment,a.mode);
   expected={type:'TEST_CARD_RETURN',enrollment};
   ticket=screen.issue(expected);
  }else if(a.op==='return'){
   assert(expected&&Date.now()<=expectedUntil&&hash(expected)===hash(a.data));
   const result=expected;expected=null;
   if(result.type==='TEST_CARD_RETURN'){
    const check=await current.card.check(enrollment,cardCountry,cardCurrency);
    if(check.status==='verified')card=check.last4;
   }else{
    ready={origin:offer.q.origin,data:result};
    review=reviewOf(offer.q);
   }
  }else if(a.op==='quote'){
   offer=null;
   assert(a.route!=='card'||card,'Select an eligible test card');
   offer=await current.quote(a.route,a.amount,enrollment,a.country,a.currency);
   const {q}=offer;
   if(q.route==='cash'){
    expected=signRequest(q,hash(q));
    ticket=screen.issue(expected);
   }else review=reviewOf(q);
  }else if(a.op==='accept'){
   assert(offer&&hash(offer.q)===a.id,'Review the signed quote again');
   assert(['normal','lost-reply','before-send'].includes(a.mode));
   assert(offer.q.route!=='cash'||ready);
   await current.accept(offer,a.id,a.mode,ready??undefined);
   clearScreen();
   offer=null;
  }else if(a.op==='route'){
   assert(typeof a.enable==='boolean');
   current.registry.toggle(a.route,a.enable);offer=null;
  }else if(a.op==='renew'){
   const reg=current.registry;
   reg.v1('operator',false);reg.v1('operator',true);reg.cardDirections();
   offer=null;card=null;enrollment=null;
  }else if(a.op==='simulate'){
   current.simulate(a.id,a.state,a.drop===true);
  }else if(a.op==='recover')await sync();
  else assert(['status','unlock','cancel','receipt'].includes(a.op));
  if(ticket)expectedUntil=Date.now()+60000;
  const snapshot=current.summary(40);
  const orders=snapshot.orders.map(o=>{
   const {q}=current.order(o.id);
   return {...o,...display(q),to:q.card?'Test card •••• '+q.card.last4:q.to,
    returned:o.state==='partial_return'?decimal(BigInt(q.input)/2n,2)+' USDRM':null,providerId:q.providerId,mgiTransactionId:q.mgiTransactionId};
  });
  if(a.op==='receipt'){
   const order=orders.find(o=>o.id===a.id);
   assert(order&&order.state===a.state&&order.version===a.version,'Review the latest test status');
   const {receiptPdf}=await import('./receipt-pdf.mjs');
   return receiptPdf(order);
  }
  if(current.profile==='business')snapshot.routes=[];
  return {...snapshot,profile:current.profile||'personal',orders,issuer,review,card,errors,ticket};
 }
 let expectedUntil=0;
 function reviewOf(q){
  return {id:hash(q),route:q.route,...display(q),expires:q.expires,origin:q.origin,method:q.method,
   to:q.card?'Test card •••• '+q.card.last4:q.to,memo:q.memo};
 }
 const server=createServer(async(req,res)=>{
  const host='127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if(!screen){res.writeHead(503);return res.end()}
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-src "+screen.origin+"; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  try{
   assert(req.headers.host===host);
   if(req.method==='GET'&&assets.has(req.url)){
    res.setHeader('Content-Type',assets.get(req.url)+'; charset=utf-8');
    return res.end(readFileSync(join(import.meta.dirname,req.url==='/'?'lab.html':req.url.slice(1))));
   }
   res.setHeader('Content-Type','application/json');
   const key=req.headers['x-lab'];
   assert(req.method==='POST'&&req.url==='/test'&&req.headers.origin==='http://'+host&&
    req.headers['content-type']==='application/json'&&typeof key==='string'&&/^[0-9a-f]{64}$/.test(key));
   const parts=[];let n=0;
   for await(const part of req){n+=part.length;assert(n<=65536);parts.push(part)}
   const data=JSON.parse(Buffer.concat(parts).toString());
   const result=await serial(()=>action(key,data));
   if(Buffer.isBuffer(result)){
    res.setHeader('Content-Type','application/pdf');
    return res.end(result);
   }
   res.end(JSON.stringify(result));
  }catch(e){
   res.statusCode=400;
   const safe=['Business payouts are unavailable in this simulation','Card no longer eligible','Insufficient test funds','Amount outside test limits','Enter a decimal amount','Too many decimal places',
    'Select an eligible test card','Test processor unavailable','Incorrect test password or damaged backup',
    'Test journal missing','Mismatched test journal pair','Quote expired','Test processor unavailable',
    'Review the signed quote again','Route paused','Refresh admission','Reconcile the previous Stellar transfer first'];
   res.end(JSON.stringify({error:safe.includes(e.message)?e.message:'Test request rejected. Check the profile, route and quote.'}));
  }
 });
 server.on('close',()=>{closed=true;clearInterval(timer);screen?.screen.close();queue.then(lock)});
 return new Promise((resolve,reject)=>{
  server.once('error',e=>{clearInterval(timer);reject(e)});
  server.listen(0,'127.0.0.1',async()=>{
   const url='http://127.0.0.1:'+server.address().port+'/';
   try{screen=await startScreen(url.slice(0,-1));resolve({server,url})}
   catch(e){server.close();reject(e)}
  });
 });
}
