import {randomBytes as frameRandom} from 'node:crypto';
import {local as currentTrade} from './local227.mjs';
import {local as trade} from './local.mjs';
import {application as agentApplication} from './directory.mjs';
import {handle as escrow} from './escrow-journal.mjs';
import {international} from './desk220.mjs';
import {heldCard} from './card-transport.mjs';
import {recheckDraft} from './ramps.mjs';
import {observe,tracking,freshCardStatus,providerNotice,statementFixture,information,infoNotice} from './card-events.mjs';
import {deliveries,activity,receiptOrder,auditPage} from './activity.mjs';
import {SessionService} from './sessions.mjs';
import {releaseIncoming} from './inbound.mjs';
import {pickup} from './pickup.mjs';
import {cardIssue} from './card-policy.mjs';
import {moneyText,fiatDigits} from './amounts.mjs';
import {paymentTerms,exactDebit} from './terms.mjs';
import {units} from './vault.mjs';
import {selectProcessor} from './processors.mjs';
import {watchDays} from './snapshots.mjs';
import {books} from './balances.mjs';
import {discovery,install,samplePayer} from './payer.mjs';
import {Screens,checks,requirements,checkApproval} from './access.mjs';
import {silent,declineFixture} from './status-service.mjs';
import {coverage,initStatements,importLines,statementReport} from './statement.mjs';
import {launchGateway,publish,openItems,seal,unseal} from './gateway.mjs';
import {blocked,checkOriginal} from './intent.mjs';
import {currentReview} from './cash-companion.mjs';
import {drafts,reopen,view} from './ramps.mjs';
import {totals} from './settlement.mjs';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Lab} from './journal.mjs';
import {hash} from '../crypto.mjs';
import {definitions} from './registry.mjs';
import {createBackup,openBackup,decimal,issuer} from './vault.mjs';
import {widgetRequest,failure} from './widget-contract.mjs';
import {signRequest} from './handoff.mjs';
import {startScreen} from './screen.mjs';

const assets=new Map([['/contracts-ui.mjs','text/javascript'],['/previous226.mjs','text/javascript'],['/escrow.mjs','text/javascript'],['/escrow-ui.mjs','text/javascript'],['/escrow.css','text/css'],['/amounts.mjs','text/javascript'],['/card-policy.mjs','text/javascript'],['/','text/html'],['/receipt.mjs','text/javascript'],['/letterhead.png','image/png'],['/terms.mjs','text/javascript'],['/client.mjs','text/javascript'],['/lab.css','text/css'],['/bridge.mjs','text/javascript'],
 ['/inter.woff2','font/woff2'],['/duebyte-wordmark-light-20261103.png','image/png']]);
const routeLabel=r=>r==='cash'?'USDC':'USDRM';
function display(q){
 const input=x=>decimal(BigInt(x),definitions[q.route].scale)+' '+routeLabel(q.route);
 const f=q.card?.facts;
 return {cardInfo:f?[f.issuer,f.kind,f.billing+' billing',f.speed].join(' · '):null,processor:q.processor?.name,scope:q.processor?.scope,exact:!!q.exact,verification:q.verification,company:q.company,desk:q.policy?.operator,country:q.route==='exchange'?null:q.country,currency:q.target,debit:input(q.input),fee:input(q.fee),rate:q.rate,networkFee:decimal(BigInt(q.networkFee),7)+' XLM',
  rounding:q.calculation?.rounding,payoutFee:q.calculation?moneyText(q.calculation.payoutFee,q.calculation.digits)+' '+q.target:null,net:moneyText(q.output,q.route==='exchange'?7:fiatDigits(q.target))+' '+q.target};
}
export function startLab(directory,{agentDirectory=()=>[],interval=5000,idle=600000,gatewayPath=join(directory,'status-test.db')}={}){
 mkdirSync(directory,{mode:0o700,recursive:true});
 const path=join(directory,'test-keys.json'),db=join(directory,'test.db');
 let cutoff=null;
 let current,session,offer,enrollment,card,errors=[],last=0,queue=Promise.resolve(),closed=false;
 let alternate,wallet,offline=false,shared=false,screen,expected,ready,cardCountry,cardCurrency;
 const gateway=launchGateway(gatewayPath);
 let savedHistory=null,copyFailed=false;
 async function mirror(all=false){
  try{await publish(current,gateway,all);copyFailed=false}
  catch{copyFailed=true;if(all)throw Error('Test history unavailable. Check the original instruction.')}
 }
 const pending220=new Map();
 const screens=new Screens();
 const partnerService=new SessionService();
 let transport;
 function cashTicket(q,browser){
  transport=browser===true?'browser':'embedded';
  expected=partnerService.issue(current,q,expected,transport);
  return {...screen.issue(expected),browser:transport==='browser'};
 }
 let approval;
 function clearScreen(){partnerService.clear();screens.clear();screen?.clear();alternate=null;expected=null;ready=null}
 function serial(fn){
  const next=queue.then(()=>{assert(!closed);return fn()});
  queue=next.catch(()=>{});return next;
 }
 let grant;
 function expired(token){
  return token?.startsWith('eec23000feed')&&(token!==grant?.key||!grant.valid());
 }
 function embed({parent,valid}){
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(parent)&&valid());
  const path='/home-escrow/'+frameRandom(32).toString('hex');
  grant={parent,path,valid,until:Date.now()+60000};
  return 'http://127.0.0.1:'+server.address().port+path;
 }
 function lock(){
  pending220.clear();
  savedHistory=null;copyFailed=false;cutoff=null;clearScreen();approval=null;current?.close();current=null;wallet=null;offline=false;shared=false;session=null;offer=null;enrollment=null;card=null;errors=[];
 }
 async function sync(full=false){
  if(!current)return;
  if(Date.now()-last>idle||expired(session))return lock();
  if(!offline){
    errors=await current.recover(full,true);await mirror();
    if(current.db.prepare("SELECT 1 FROM sqlite_master WHERE name='pilot229'").get())
      currentTrade(current,{task:'tick229'},agentDirectory());
  }
 }
 const timer=setInterval(()=>serial(sync).catch(()=>{}),interval);
 timer.unref();
 async function action(token,a){
  if(expired(token)){if(token===session)lock();return {locked:true,exists:existsSync(path)}}
  if(a.op==='status'&&(!current||token!==session))return {locked:true,exists:existsSync(path)};
  if(a.op==='unlock'){
   const fresh=!existsSync(path);
   if(!fresh)assert(existsSync(db)&&existsSync(db+'.sim'),'Test journal missing');
   const backup=fresh?(a.restore??createBackup(a.password)):JSON.parse(readFileSync(path,'utf8'));
   const keys=openBackup(backup,a.password);
   assert(!a.restore||fresh);
   lock();
   const copy=backup.history?unseal(keys,backup.history):null;
   const lab=new Lab(db,keys);
   lab.protectDelivery=true;
   savedHistory=copy;
   try{if(fresh)writeFileSync(path,JSON.stringify({format:backup.format,blob:backup.blob,history:backup.history}),{flag:'wx',mode:0o600})}
   catch(e){lab.close();throw e}
   lab.db.exec("CREATE TABLE IF NOT EXISTS simulator_settings(k TEXT PRIMARY KEY,v INTEGER)");
   if(!lab.db.prepare("SELECT 1 FROM simulator_settings WHERE k='history210'").get()){
    lab.db.exec("BEGIN IMMEDIATE; INSERT OR IGNORE INTO copy_queue SELECT id FROM orders WHERE offer IS NOT NULL AND state NOT IN ('credited','delivered','paid_out','cancelled','refunded','returned','resolved'); INSERT OR IGNORE INTO simulator_settings VALUES('history210',1); COMMIT");
   }
   const setting=k=>lab.db.prepare('SELECT v FROM simulator_settings WHERE k=?').get(k)?.v;
   if([100,200,500].includes(setting('fee')))lab.estimate=setting('fee');
   if([5400,5600,5800].includes(setting('rate')))lab.pesoRate=setting('rate');
   lab.db.exec('CREATE TABLE IF NOT EXISTS hosted_card_checks(token TEXT PRIMARY KEY,revision INTEGER)');
    if(['local','global'].includes(a.adapter))selectProcessor(lab,a.adapter);
    initStatements(lab.db);current=lab;session=token;last=Date.now();await sync();
  }
  if(!current||session!==token||Date.now()-last>idle)return {locked:true,exists:existsSync(path)};
  if(a.op!=='status')last=Date.now();
  if(a.op==='lock'){lock();return {locked:true,exists:true}}
  if(a.op==='trade227'){assert(!offline);return currentTrade(current,a,agentDirectory())}
  if(a.op==='trade226'){assert(!offline&&a.action!=='create'&&!a.create);return trade(current,a,agentDirectory())}
  if(a.op==='escrow'){assert(!offline&&!a.command);return escrow(current,a,agentDirectory())}
  if(a.op==='agentApplication'){assert(!offline);return agentApplication(current.keys,a.kind)}
  if(a.op==='international'){assert(!offline&&typeof a.task==='string');return international(current,a,pending220)}
  if(a.op==='backup'||a.op==='archive'){
   const {format,blob}=JSON.parse(readFileSync(path,'utf8'));
   if(a.op==='backup')return {format,blob};
   assert(!offline,'Reconnect before continuing');
   await mirror(true);
   const rows=await openItems(current,gateway);
   return {format,blob,history:seal(current.keys,rows)};
  }
  if(a.op==='original'||a.op==='ack'){
   assert(!offline,'Reconnect before continuing');
   if(a.op==='original')await sync(true);
   const original=await checkOriginal(current,a.id);
   if(a.op==='ack')return {seen:original.id};
   a.page={search:original.id};
  }
  if(['quote','resume','accept'].includes(a.op)&&blocked(current))throw Error('Check the original instruction first');
  if(a.op==='history'){
   assert(!offline,'Reconnect before continuing');
   await mirror(true);
   const rows=await openItems(current,gateway);
   const other=rows.filter(r=>!current.db.prepare('SELECT 1 FROM orders WHERE id=?').get(r.id));
   if(other.length)savedHistory={asOf:current.now(),rows:other};
  }
  let review,ticket,imported;
  if(a.op==='cutoff'){
   const c=coverage(current,a.value);
   cutoff=a.value===null?null:c.cutoff;
   clearScreen();offer=null;
  }
  if(a.op==='payer'){
   const r=current.desk.list().find(x=>x.k===a.k);
   assert(r?.route==='card'&&a.version===r.version,'Stale payer profile');
   const version=(r.checkRevision??1)+1;
   install(current.desk,r.k,a.level.startsWith('partner-')?samplePayer(a.level,r,version,current.now()):discovery(a.level,version,a.level==='alternate'?150000:100000000));
   approval=null;card=null;offer=null;clearScreen();
  }
  if(a.op==='import'){
   imported=importLines(current,a.lines);
   clearScreen();offer=null;
  }
  if(a.op==='requirements'||a.op==='exactRule'){
   const rule=current.desk.list().find(x=>x.k===a.k);
   assert(rule&&rule.kind==='personal');
   current.desk.revise(a.k,a.op==='exactRule'?{exact:rule.exact===false}:{checks:a.level});
   approval=null;card=null;offer=null;clearScreen();
  }
  if(['lookupCreate','confirmCard','cancelCard','simulate'].includes(a.op)){
   const o=current.order(a.id);
   if(o.q.route==='card'&&a.op==='simulate')assert(!tracking(current,o).reported&&!information(current,o)?.open,'Review the latest test status');
   assert(o.version===a.version&&o.state===a.from&&(o.q.route!=='card'||tracking(current,o).revision===a.revision),'Review the latest test status');
  }
  if(a.op==='decline'){
   clearScreen();offer=null;
   assert(!offline);
   declineFixture(current,current.order(a.id));
   await sync(true);
  }
  if(a.op==='cancel'&&offer?.q.route==='cash')current.db.prepare('DELETE FROM cash_draft WHERE id=?').run(hash(offer.q));
  if(['refreshAll','dismiss','resume','discard','catalogue','grant','view','quote','enroll','route','renew','cancel'].includes(a.op)){clearScreen();offer=null}
  if(offline&&['rfi','rfiScreen','decision','lookupStatus','widgetSignal','cashAvailability','evidence','retryCash','track','decline','resume','view','check','quote','accept','select','enroll','return','mobile'].includes(a.op))throw Error('Reconnect before continuing');
  if(errors.length&&['resume','quote','accept'].includes(a.op))throw Error('Reconcile the original order first');
  if(a.op==='offline'){
   assert(typeof a.enabled==='boolean');
   clearScreen();offer=null;
   offline=a.enabled;
   if(!offline)await sync();
  }else if(a.op==='refreshAll'){
   for(const row of current.desk.list())current.desk.revise(row.k,{});
  }else if(a.op==='catalogue'){
   current.desk.revise(a.k,a.refresh?{}:{enabled:a.enable});
  }else if(a.op==='grant'){
   current.desk.grant(a.credit,a.enable);
  }else if(a.op==='discard'){
   current.db.prepare('DELETE FROM cash_draft WHERE id=? AND owner=?').run(a.id,current.keys.customer.publicKey);
  }else if(a.op==='view'){
   const original=current.order(a.id);
   assert(original.q.route==='cash'&&original.version>0);
   await current.reconcile(a.id);
   expected={...view(current,a.id),access:screens.issue(current,original.q,'view')};
   ticket=cashTicket(original.q,a.browser);
  }else if(a.op==='profile'){
   assert(['personal','business'].includes(a.profile));
   clearScreen();offer=null;enrollment=null;card=null;current.profile=a.profile;wallet=null;
  }else if(a.op==='share'){
   shared=a.enable===true;
  }else if(a.op==='forget'||a.op==='select'){
   clearScreen();offer=null;card=null;enrollment=null;
   if(a.op==='forget')current.card.forget(a.token);
   else{
    assert(current.profile!=='business');
    const saved=current.card.list().find(c=>c.token===a.token&&c.country===a.country&&c.currency===a.currency);
    assert(saved,'Card no longer eligible');
    const check=await current.card.check(saved.token,a.country,a.currency);
    assert(check.status==='verified'&&check.last4===saved.last4,'Card no longer eligible');
    const spec=requirements(current,a.country,a.currency);
     assert(spec.level==='standard'||current.db.prepare('SELECT revision FROM hosted_card_checks WHERE token=?').get(saved.token)?.revision===spec.revision,'Verify your test card again');
     approval={spec,token:saved.token,until:saved.expires};
     enrollment=saved.token;card=saved.last4;
   }
  }else if(a.op==='mobile'){
   assert(!offline);
   clearScreen();offer=null;wallet=null;
   assert(current.profile!=='business');
   if(a.eligible===true)wallet=current.mobileWallet();
  }else if(a.op==='enroll'){
   assert(current.profile!=='business','Business payouts are unavailable in this simulation');
   offer=null;card=null;
   cardCountry=a.country;cardCurrency=a.currency;
   const d=current.registry.payout('card',undefined,a.country,a.currency).body;
   const input=a.amount===undefined?null:a.exact?exactDebit('card',units(a.amount,fiatDigits(d.target)),d):units(a.amount,2);
   const output=input===null?null:paymentTerms('card',input,d).output;
   const policy=current.desk.rule({route:'card',country:d.country,target:d.target,output});
   assert(!a.exact||policy.exact!==false,'Exact payout unavailable');
   const issue=cardIssue(selectProcessor(current).adapter,d.country,d.target,output,policy);
   assert(!issue,issue);
   const spec=requirements(current,cardCountry,cardCurrency);
   enrollment=(await current.card.start(cardCountry,cardCurrency)).enrollment;
   current.card.set(enrollment,a.mode);
   expected={type:'TEST_CARD_RETURN',spec,enrollment,currency:cardCurrency,choice:a.mode};
   if(['eligible','second'].includes(a.mode)){
    const extra=await current.card.start(cardCountry,cardCurrency);
    const choice=a.mode==='eligible'?'second':'eligible';
    current.card.set(extra.enrollment,choice);
    alternate={...expected,enrollment:extra.enrollment,choice};
   }
   ticket=screen.issue(alternate?{...expected,alternate}:expected);
  }else if(a.op==='return'){
   assert(expected&&Date.now()<expectedUntil,'Screen expired. Open a new test screen.');
   if(alternate&&hash(alternate)===hash(a.data))expected=alternate;
   alternate=null;
   if(expected.type==='RAMPS_SIGN_TRANSACTION'&&a.data?.type==='RAMPS_SIGN_ERROR'){
    const reason=failure(a.data,expected.order);
    clearScreen();offer=null;throw Error(reason);
   }
   assert(hash(expected)===hash(a.data));
   const result=expected.attestation?partnerService.consume(current,expected.type==='TEST_VIEW_ONLY'?current.order(expected.order).q:offer.q,a.data,transport):expected;
   expected=null;
   if(result.type==='TEST_RFI_RETURN'){
    const o=current.order(result.order);
    assert(o.version===result.version);
    infoNotice(current,o,result.request,result.revision,'20000');
   }else if(result.type==='TEST_VIEW_ONLY'){
    screens.consume(current,current.order(result.order).q,result.access,'view');
    assert(result.order&&view(current,result.order).order===result.order);
   }else if(result.type==='TEST_CARD_RETURN'){
    assert.deepEqual(result.spec,requirements(current,cardCountry,cardCurrency),'Card requirements changed. Verify again and review a new quote.');
    enrollment=result.enrollment;
    const check=await current.card.check(enrollment,cardCountry,cardCurrency);
    if(check.reason&&check.status==='unsupported')throw Error(check.reason);
    if(check.status==='verified'){
     card=check.last4;
     approval={spec:result.spec,token:enrollment,until:current.db.prepare('SELECT expires FROM card_windows WHERE id=?').get(enrollment).expires};
     current.db.prepare('INSERT OR REPLACE INTO hosted_card_checks VALUES(?,?)').run(enrollment,result.spec.revision);
     current.card.save(enrollment,cardCountry,cardCurrency,card);
    }
   }else{
    const {session:details,access,...request}=result;
    screens.consume(current,offer.q,access,'review');
    current.partner.verify(offer.q,current.now());
    assert(hash(details)===hash(current.partner.config(offer.q)));
    current.validate(offer.q);
    current.checkConversion(offer.q.conversion,BigInt(offer.q.input),{country:offer.q.country,currency:offer.q.target,region:offer.q.region,exact:offer.q.exact});
    assert(currentReview(current,offer),'Check the original cash request');
    ready={origin:offer.q.origin,data:request};
    review=reviewOf(offer.q);
   }
  }else if(a.op==='quote'||a.op==='resume'){
   offer=null;
   assert(a.route!=='card'||card,'Select an eligible test card');
   if(a.route==='card')checkApproval(current,approval,enrollment,a.country,a.currency);
   offer=a.op==='resume'?reopen(current,a.id):await current.quote(a.route,a.amount,enrollment,a.country,a.currency,{usdFunding:a.usdFunding,exact:a.exact,region:a.region,conversion:a.conversion,wallet,contract:a.contract,plan:a.plan,delayed:a.delayed});
   const {q}=offer;
   if(q.route==='cash'&&a.op==='quote'&&a.delayed===true)offer=null;
   else if(q.route==='cash'){
    const proposal=signRequest(q,hash(q));
    expected={...widgetRequest(q,{type:proposal.type,payload:proposal.transaction}),access:screens.issue(current,q,'review'),session:current.partner.config(q)};
    ticket=cashTicket(q,a.browser);
   }else review=reviewOf(q);
  }else if(a.op==='accept'){
   assert(offer&&hash(offer.q)===a.id,'Review the signed quote again');
   assert(['normal','lost-reply','before-send','uncertain'].includes(a.mode)||
    offer.q.route==='cash'&&['ledger-lost','ledger-fail','ledger-expire','widget-lost'].includes(a.mode)||
    offer.q.route==='card'&&['card-hold','create-timeout','confirm-timeout'].includes(a.mode));
   if(offer.q.route==='card')checkApproval(current,approval,enrollment,offer.q.country,offer.q.target);
   assert(offer.q.route!=='cash'||ready);
   await current.accept(offer,a.id,a.mode,ready??undefined);
   clearScreen();
   offer=null;
  }else if(['lookupCreate','cancelCard','confirmCard'].includes(a.op)){
   assert(!offline);
   const o=current.order(a.id);
   assert(o.q.route==='card'&&o.q.preview);
   if(a.op==='cancelCard')await current.cancelCard(a.id);
   else await current.reconcile(a.id,a.op==='lookupCreate'?'lookup-create':'confirm-card');
   await sync();
  }else if(a.op==='widgetSignal'){
   const o=current.order(a.id);
   assert(o.q.companion&&o.state==='completed'&&a.version===o.version);
   current.companion.widgetSignal(o.q.providerId,o.id,a.type);
  }else if(a.op==='cashAvailability'){
   current.setCashAvailability(a.state,a.revision);
  }else if(a.op==='route'){
   assert(typeof a.enable==='boolean');
   current.registry.toggle(a.route,a.enable);offer=null;
  }else if(a.op==='place'){
   clearScreen();offer=null;
   current.registry.setPlace(a.route,a.country,a.currency,a.enable);
  }else if(a.op==='renew'){
   const reg=current.registry;
   reg.v1('operator',false);reg.v1('operator',true);reg.cardDirections();
   offer=null;card=null;enrollment=null;
  }else if(a.op==='keep'){
   const o=current.order(a.id);
   assert(o.q.route==='exchange'&&o.state==='delivered');
   current.db.prepare('INSERT OR IGNORE INTO kept VALUES(?)').run(a.id);
   clearScreen();offer=null;
  }else if(a.op==='peso'){
   assert([5400,5600,5800].includes(a.minor));
   current.pesoRate=a.minor;
   current.db.prepare("INSERT OR REPLACE INTO simulator_settings VALUES('rate',?)").run(a.minor);
   clearScreen();offer=null;
  }else if(a.op==='estimate'){
   assert([100,200,500].includes(a.stroops));
   current.estimate=a.stroops;
   current.db.prepare("INSERT OR REPLACE INTO simulator_settings VALUES('fee',?)").run(a.stroops);
   clearScreen();offer=null;
  }else if(a.op==='processor'){
   selectProcessor(current,a.adapter);
   clearScreen();approval=null;card=null;offer=null;enrollment=null;
  }else if(a.op==='watch'){
   watchDays(current,a.days);
  }else if(a.op==='arrival'){
   assert(!offline,'Reconnect before continuing');
   releaseIncoming(current,a.id);
   await current.reconcile(a.id);await sync();
  }else if(a.op==='retryCash'){
   offer=null;clearScreen();
   try{await recheckDraft(current,a.id,a.timeout===true)}
   catch(e){if(!a.timeout||e.message!=='Status unavailable. Check again.')throw e}
  }else if(a.op==='rfi'||a.op==='rfiScreen'){
   const o=current.order(a.id);
   assert(o.q.route==='card'&&o.state==='processing'&&a.version===o.version);
   if(a.op==='rfi') {
    assert(['10000','30000','40000','50000'].includes(a.code));
    if(a.next!==undefined){
     const count=tracking(current,o).requests.length;
     assert(count>0&&a.next===count&&a.code==='10000'&&a.request===null);
     infoNotice(current,o,hash(['additional-rfi',o.q.operator,o.id,count]),0,a.code,current.now()+3600);
    }else infoNotice(current,o,a.request,a.infoVersion,a.code);
   }else{
    const item=information(current,o);
    assert(!item?.overdue&&item?.code==='10000'&&a.request===item.id&&a.infoVersion===item.version);
    clearScreen();offer=null;
    expected={type:'TEST_RFI_RETURN',order:o.id,request:item.id,version:o.version,revision:item.version};
    ticket={...screen.issue(expected),browser:true};
   }
  }else if(a.op==='decision'||a.op==='lookupStatus'||a.op==='evidence'){
   const o=current.order(a.id);
   assert(o.q.route==='card'&&o.version===a.version&&o.state===a.from,'Review the latest test status');
   if(a.op==='decision')providerNotice(current,o,a.revision,a.code);
   else if(a.op==='lookupStatus')freshCardStatus(current,o,a.revision,a.reference,a.code);
   else statementFixture(current,o,a.revision,a.result);
   current.db.prepare('INSERT OR IGNORE INTO copy_queue VALUES(?)').run(a.id);
  }else if(a.op==='track'){
   assert(['booked','accepted','unknown'].includes(a.stage));
   observe(current,a.id,a.version,a.revision,a.stage);
   current.db.prepare('INSERT OR IGNORE INTO copy_queue VALUES(?)').run(a.id);
  }else if(a.op==='simulate'){
   const poll=current.order(a.id).q.route==='cash'&&silent.has(a.state);
   current.simulate(a.id,a.state,poll||offline||a.drop===true,{amount:a.amount,retained:a.retained,incoming:a.incoming});
   if(poll&&!offline&&!a.drop)await current.reconcile(a.id);
  }else if(a.op==='check'){
   await current.reconcile(a.id);
   current.db.prepare('DELETE FROM followups WHERE id=?').run(a.id);
   await sync();
  }else if(a.op==='recover')await sync(true);
  else assert(['history','original','availability','books','payer','cutoff','import','decline','requirements','exactRule','dismiss','status','unlock','cancel','receipt','activity','audit','deliveries'].includes(a.op));
  if(ticket)expectedUntil=Date.now()+60000;
  const invalidCashReview=!!offer?.q.companion&&!currentReview(current,offer);
  if(invalidCashReview){clearScreen();offer=null;review=null;ticket=null}
  const page=a.op==='receipt'?receiptOrder(current,a.id):activity(current,a.page);
  const snapshot=current.summary(40,page);
  snapshot.page=page.page;
  if(a.op==='deliveries')snapshot.deliveries=deliveries(current,a.before);
  if(a.op==='audit')snapshot.audit=auditPage(current,a.before);
  snapshot.reasons=current.reviewReasons??{};
  snapshot.pesoRate=current.pesoRate??5600;
  snapshot.estimate=current.estimate??100;
  snapshot.adapter=selectProcessor(current).adapter;
  snapshot.days=watchDays(current);
  if(a.op==='books')snapshot.report=books(current);
  const saved=current.card.list();
  if(card&&!saved.some(x=>x.token===enrollment))card=null;
  const orders=snapshot.orders.map(o=>{
   const full=current.order(o.id),{q}=full;
   const track=q.route==='card'?tracking(current,full):null;
   if(offline&&o.route==='cash'&&o.state==='completed')o.needsReview=true;
   const due=current.db.prepare('SELECT due FROM followups WHERE id=?').get(o.id)?.due;
   const partial=o.state==='partial_return';
   let settlement=null;
   if(q.fundingFX&&o.version&&!o.needsReview){
    try{settlement=current.desk.evidence(full,o.version)}
    catch{o.needsReview=true}
   }else if(!q.fundingFX)settlement=q.policy&&['partial_return','returned','disputed','resolved'].includes(o.state)?
    current.db.prepare('SELECT paid,returned FROM funds WHERE id=? AND external=?').get(o.id,q.providerId):null;
   const fiat=n=>moneyText(n,fiatDigits(q.target))+' '+q.target;
   const refund=partial||o.state.startsWith('refund_')||['failed','quote_expired'].includes(o.state);
   const amount=n=>decimal(n,definitions[q.route].scale)+' '+routeLabel(q.route);
   const debit=BigInt(q.input),{paid,held}=totals(current.db,o.id);
   const masked=q.company?q.company.payee+' · GCash':q.route==='mobile'?'GCash test wallet':q.to;
   return {...o,...display(q),...operatorInfo(q,settlement),track,nextCheck:due&&due<1e11?new Date(due*1000).toISOString():null,pickup:o.state==='delivered'?pickup(current,o.id,q):null,...(o.ledger?{networkFee:o.ledger.fee===null?'Pending':decimal(BigInt(o.ledger.fee),7)+' XLM'}:{}),plan:q.plan,conversion:q.conversion,region:q.region,
    originalPaid:settlement?.paid?fiat(settlement.paid):null,
    afterReturn:settlement?.paid&&settlement.returned?fiat(settlement.paid-settlement.returned):null,
    outstanding:refund?amount(debit-paid-held):null,to:q.card?'Test card •••• '+q.card.last4:masked,
    retained:held?amount(held):null,returned:paid?amount(paid):null,providerId:q.providerId,mgiTransactionId:q.mgiTransactionId};
  });
  if(a.op==='receipt'){
   const order=orders.find(o=>o.id===a.id);
   assert(!offline,'Reconnect before continuing');
   assert(order&&order.state===a.state&&order.version===a.version&&(order.track?.revision??0)===(a.revision??0),'Review the latest test status');
   const {receiptPdf}=await import('./receipt-pdf.mjs');
   return receiptPdf(order);
  }
  if(!offline&&a.op!=='status')await mirror();
  snapshot.cashAvailability=current.cashAvailability();
  snapshot.invalidCashReview=invalidCashReview;
  snapshot.heldCard=heldCard(current);
  snapshot.timeoutBeforeSigning=a.op==='retryCash'&&a.timeout===true;
  snapshot.guard=blocked(current);
  snapshot.copyFailed=copyFailed;
  snapshot.restored=savedHistory;
  const batch=current.profile==='business'?{items:[],next:0}:drafts(current,a.draftBefore??0);
  snapshot.drafts=batch.items;snapshot.draftNext=batch.next;
  snapshot.contracts=current.desk.contracts();
  snapshot.directory=current.desk.list().map(r=>r.route==='card'?{...r,spec:checks(r)}:r);
  snapshot.imported=imported;
  snapshot.statements=statementReport(current);
  snapshot.closing={...coverage(current,cutoff),fixed:cutoff!==null};
  snapshot.funding=current.desk.report();
  const linked=offer?.q.conversion?current.order(offer.q.conversion).q:null;
  if(review&&linked){
    const p=linked.plan;
    review.exchange={...display(linked),prior:p,available:current.accountView().available+' USDC',
     changed:!!p&&(p.net!==review.net||p.gas!==review.networkFee||!!p.pickup&&p.pickup!==review.debit||!!p.fee&&p.fee!==review.fee)};
   }
  let position;
  try{position=current.accountView()}catch{snapshot.routes=snapshot.routes.filter(route=>route!=='cash')}
  if(wallet)try{current.checkMobile(wallet)}catch{wallet=null}
  return {...snapshot,mobileVerified:!!wallet,offline,position,shared,saved,selected:card?enrollment:null,profile:current.profile||'personal',orders,issuer,review,card,errors,ticket};
 }
 let expectedUntil=0;
 function operatorInfo(q,s){
  if(q.route==='cash'&&q.cashFees)return {mgiFee:moneyText(q.cashFees.mgi,7)+' USDC',partnerFee:moneyText(q.cashFees.partner,7)+' USDC'};
  if(!q.fundingFX)return {};
  const money=v=>moneyText(v,2)+' USD';
  return {operatorAmount:money(q.cardPlan.amounts.funding.amount),operatorRate:'1 USD = 56 PHP',
   operatorReturn:s?.operatorTotals?.returned?money(s.operatorTotals.returned):null};
 }
 function reviewOf(q){
  return {id:hash(q),route:q.route,...operatorInfo(q),...display(q),region:q.region,expires:q.expires,origin:q.origin,method:q.method,
   plan:q.plan,to:q.card?'Test card •••• '+q.card.last4:q.company?q.company.payee+' · GCash':q.route==='mobile'?'GCash test wallet':q.to,memo:q.memo};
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
   if(req.method==='GET'&&grant&&req.url===grant.path){
    assert(req.headers['sec-fetch-dest']==='iframe'&&grant.valid()&&Date.now()<grant.until);
    grant.path=null;
    grant.key='eec23000feed'+frameRandom(26).toString('hex');
    const csp=res.getHeader('Content-Security-Policy');
    res.setHeader('Content-Security-Policy',csp.replace("frame-ancestors 'none'","frame-ancestors "+grant.parent));
    res.setHeader('Content-Type','text/html; charset=utf-8');
    const meta='<meta name="escrow-host" content="'+grant.parent+'" data-session="'+grant.key+'">';
    return res.end(readFileSync(join(import.meta.dirname,'lab.html'),'utf8').replace('<head>','<head>'+meta).replace(' autofocus>','>'));
   }
   if(req.method==='GET'&&assets.has(req.url)){
    res.setHeader('Content-Type',assets.get(req.url)+'; charset=utf-8');
    return res.end(readFileSync(join(import.meta.dirname,req.url==='/'?'lab.html':req.url.slice(1))));
   }
   res.setHeader('Content-Type','application/json');
   const key=req.headers['x-lab'];
   assert(req.method==='POST'&&req.url==='/test'&&req.headers.origin==='http://'+host&&
    req.headers['content-type']==='application/json'&&typeof key==='string'&&/^[0-9a-f]{64}$/.test(key));
   const parts=[];let n=0;
   for await(const part of req){n+=part.length;assert(n<=1050000);parts.push(part)}
   const data=JSON.parse(Buffer.concat(parts).toString());
   const result=await serial(()=>action(key,data));
   if(Buffer.isBuffer(result)){
    res.setHeader('Content-Type','application/pdf');
    return res.end(result);
   }
   res.end(JSON.stringify(result));
  }catch(e){
   res.statusCode=400;
   const safe=['Refresh cash availability','Status unavailable. Check again.','Camera permission denied. Resume the original test request.','Test screen cancelled. No approval given.','Check the original cash request','Check the original card payout first','Test history unavailable. Check the original instruction.','Test history too large','Check the original instruction first','Card payout eligibility not confirmed for this route','Unconfirmed cash details','Different cash details','Use the hexadecimal order reference','Review the latest test status','Refresh the Stellar fee estimate','Network fee exceeds the approved limit','Insufficient XLM above reserve','Fee payer changed','Insufficient XLM reserve','Complete the pending conversion first','Stale payer profile','Review the planned pickup again','Invalid statement cutoff','Check Stellar evidence before continuing','Uncertain dispatch. Restore provider evidence.','Conflicting status evidence','Secure card verification unavailable','Card requirements changed. Verify again and review a new quote.','Use the test statement format','Exact payout unavailable','Amount cannot be paid exactly. Change the amount or enter a debit.','Screen expired. Open a new test screen.','Verify your test card again','Check the contractor, credit and authority','Insufficient operator funding','Operator statement needs review','Card request changed','Check payout limits and increment','Operator terms changed','Refresh the test catalogue','Provider route unavailable','Check the remaining return amount','Invalid retained fee','Verify your test mobile wallet','Reconnect before continuing','Reconcile the original order first','Check your existing cash request','Select the original conversion amount','No Stellar account in this test backup','Select a province or territory','Stale test balance','Business payouts are unavailable in this simulation','Card no longer eligible','Insufficient test funds','Amount outside test limits','Enter a decimal amount','Too many decimal places',
    'Check incoming Stellar evidence','Refresh the Stellar account and review again','Insufficient trustline capacity','Insufficient test USDC','Missing earlier payment evidence',
    'Select an eligible test card','Test processor unavailable','Incorrect test password or damaged backup',
    'Test journal missing','Mismatched test journal pair','Quote expired','Test processor unavailable',
    'Review the signed quote again','Route paused','Refresh admission','Reconcile the previous Stellar transfer first'];
   res.end(JSON.stringify({error:safe.includes(e.message)?e.message:'Test request rejected. Check the profile, route and quote.'}));
  }
 });
 server.on('close',()=>{closed=true;clearInterval(timer);screen?.screen.close();queue.then(lock).finally(()=>gateway.close())});
 return new Promise((resolve,reject)=>{
  server.once('error',e=>{clearInterval(timer);reject(e)});
  server.listen(0,'127.0.0.1',async()=>{
   const url='http://127.0.0.1:'+server.address().port+'/';
   try{screen=await startScreen(url.slice(0,-1));resolve({server,url,embed,position:()=>serial(()=>{
    if(!shared||!current||Date.now()-last>idle)return {};
    return current.accountView();
   }),unshare:()=>serial(()=>{shared=false})})}
   catch(e){server.close();reject(e)}
  });
 });
}
