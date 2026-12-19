const dbLabAmount=v=>typeof v==='string'?v.replace(/(\d) USDRM\b/g,'$1 ΦSET'):v;
const dbLabValue=(k,v)=>['Source amount','You send','Service fee included','Payout fee included','Conversion paid','Conversion fee included','Exchange rate','MoneyGram share','Partner share','Operator funding','Funding rate','Operator return','Returned so far','Awaiting return','Original credit','Remaining payout','Fee retained'].includes(k)?dbLabAmount(v):v;
import {moneyText,fiatDigits} from './amounts.mjs';
import {labels,receiptFor} from './receipt.mjs';
import {cardIssue} from './card-policy.mjs';
import {paymentTerms,exactDebit,examples,payoutMenus,destinationFor} from './terms.mjs';
import {listen,validateTicket} from './bridge.mjs';
const $=id=>document.getElementById(id);
let detach,conversion;
$('region').replaceChildren(new Option('Choose a province or territory',''),...Object.entries({
 AB:'Alberta',BC:'British Columbia',MB:'Manitoba',NB:'New Brunswick',NL:'Newfoundland and Labrador',
 NS:'Nova Scotia',NT:'Northwest Territories',NU:'Nunavut',ON:'Ontario',PE:'Prince Edward Island',
 QC:'Quebec',SK:'Saskatchewan',YT:'Yukon'
}).map(([code,name])=>new Option(name,code)));
$('region').onchange=()=>{conversion=null;routeUI()};
$('share').onchange=()=>run('share',{enable:$('share').checked});
$('saved').onchange=()=>{
 const id=$('saved').value;checked=false;routeUI();
 if(id)run('select',{token:id,...selection()});
};
$('forget').onclick=()=>{if($('saved').value)run('forget',{token:$('saved').value})};
$('side').onchange=()=>{conversion=null;$('amount').value='';routeUI();$('amount').focus()};
$('freeze').onclick=()=>run('cutoff',{value:snapshot.closing.last});
$('live-cutoff').onclick=()=>run('cutoff',{value:null});
$('import').onclick=()=>run('import',{lines:$('statement').value});
$('peso').onchange=()=>run('peso',{minor:Number($('peso').value)});
$('estimate').onchange=()=>run('estimate',{stroops:Number($('estimate').value)});
$('processor').onchange=()=>run('processor',{adapter:$('processor').value});
$('watch-days').onchange=()=>run('watch',{days:Number($('watch-days').value)});
$('books').onclick=()=>run('books');
$('amount').oninput=()=>{$('quote-error').hidden=true;conversion=null;routeUI()};
function showScreen(ticket){
 if(ticket)validateTicket(ticket);
 detach?.();detach=null;$('frame').replaceChildren();$('screen').hidden=!ticket;
 if(!ticket)return;
 $('quote').hidden=true;
 if(ticket.browser){
  const open=button('Open test window',()=>{
   const popup=window.open('about:blank','_blank','popup,width=680,height=540');
   if(!popup){open.textContent='Allow popups and try again';return}
   open.disabled=true;
   const stop=listen({contentWindow:popup,set src(url){popup.location.replace(url)}},ticket,data=>run('return',{data}));
   detach=()=>{stop();if(!popup.closed)popup.close()};
  });
  open.id='open-browser';$('frame').append(open);return;
 }
 const frame=document.createElement('iframe');
 frame.title='Isolated provider simulation';
 frame.setAttribute('sandbox','allow-scripts allow-same-origin');
 $('frame').append(frame);
 detach=listen(frame,ticket,data=>run('return',{data}));
}
$('back').onclick=()=>run('cancel');
const pair=d=>d.country+'/'+d.target;
$('plan').replaceChildren(new Option('Conversion only',''),...examples.cash.map(d=>new Option(regionsFor(d.country)+' · '+d.target,pair(d))));
function regionsFor(code){return new Intl.DisplayNames(['en'],{type:'region'}).of(code)}
$('verify-wallet').onclick=()=>run('mobile',{eligible:$('wallet-check').value==='own'});
$('wallet-check').onchange=()=>run('mobile',{eligible:false});
const routes={mobile:'Mobile wallet',cash:'Cash pickup',card:'Card payout',exchange:'Conversion'};
const steps={mobile:['processing','credited'],cash:['funds_received','completed','paid_out'],card:['processing','credited'],exchange:['processing','delivered']};
const faults={submitted:['failed'],processing:['failed'],failed:['refund_pending'],funds_received:['refund_pending'],completed:['refund_pending'],refund_pending:['refunded','refund_failed'],refund_failed:['refund_pending'],credited:['disputed','returned','partial_return'],partial_return:['returned'],disputed:['resolved','returned'],resolved:['returned']};
const scenario={processing:'Start processing',credited:'Credit card',disputed:'Open dispute',returned:'Return funds',partial_return:'Return half',resolved:'Resolve dispute',failed:'Fail instruction',refund_pending:'Start refund',refund_failed:'Fail refund',refunded:'Complete refund',delivered:'Credit USDC',funds_received:'Confirm receipt',completed:'Mark ready for pickup',paid_out:'Confirm collection'};
Object.assign(scenario,{pending_anchor:'Start additional review',quote_expired:'Expire cash quote',refund_requested:'Request refund',refund_mgi_pending:'Process refund',refund_mgi_success:'Approve refund'});
const more={submitted:['pending_anchor','quote_expired'],pending_anchor:['completed','refund_requested','failed'],funds_received:['pending_anchor','refund_requested'],completed:['pending_anchor','refund_requested'],failed:['refund_requested'],quote_expired:['refund_requested'],refund_requested:['refund_mgi_pending','refund_failed'],refund_mgi_pending:['refund_mgi_success','refund_failed'],refund_mgi_success:['refunded','refund_failed']};
const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
let checkFailed=false,refreshTime=0;
function pickupControls(){
 for(const b of document.querySelectorAll('button[data-use-credit]')){
  const order=snapshot?.orders?.find(x=>x.id===b.dataset.useCredit),p=order?.pickup;
  const reason=busy?'Checking the latest balance and fees…':checkFailed?'Check failed. Select Check status to retry.':
   review||!$('screen').hidden?'Finish or close the current review.':
   !p||p.linked||p.gap||p.reason||snapshot.offline||snapshot.errors.length||!snapshot.routes.includes('cash')||!snapshot.position||Date.now()-refreshTime>12000?
    'Check the latest pickup availability.':'';
  b.disabled=!!reason;
  const hint=document.getElementById(b.getAttribute('aria-describedby'));
  if(hint&&hint.textContent!==reason)hint.textContent=reason;
 }
}
let busy=false,snapshot,review,rendered='',checked=false;
function element(tag,content){const el=document.createElement(tag);el.textContent=content;return el}
function button(label,action){const b=element('button',label);b.type='button';b.onclick=action;return b}
function details(title,items){
 const d=document.createElement('details');d.append(element('summary',title));
 for(const line of items.filter(Boolean))d.append(element('p',line));return d;
}
const regions=new Intl.DisplayNames(['en'],{type:'region'});
const menus=payoutMenus($('country'),$('currency'),()=>{conversion=null;checked=false;$('region').value='';routeUI()});
function selection(){
 return $('route').value==='exchange'?{}:{country:$('country').value,currency:$('currency').value,...($('region').disabled?{}:{region:$('region').value}),...(conversion?{conversion:conversion.id}:{})};
}
function setRoute(r,row){
 $('side').value='send';$('quote-error').hidden=true;conversion=null;$('region').value='';$('route').value=r;
 const convert=r==='exchange';
 $('destination').hidden=$('country').disabled=$('currency').disabled=convert;
 if(!convert)menus(r,row);
 checked=false;
}
$('refresh-all').onclick=()=>run('refreshAll');
$('close-screen').onclick=()=>run('dismiss');
$('contract').onchange=()=>routeUI();
for(const [k,label] of [['partner-gb','Test sender GB · CA / CAD only'],['partner-no-limit','Test sender PH · missing limit']]){
 $('payer').add(new Option(label,k));
}
function showRule(){
 const rule=snapshot.directory.find(r=>r.k===$('directory').value);
 if(!rule)return;
 const status=rule.stale?'Expired':rule.enabled?'Available':'Paused';
 const units=n=>moneyText(n,fiatDigits(rule.currency));
 $('limits').textContent=[rule.operator,status,'Revision '+rule.version,units(rule.min)+' to '+units(rule.max)+' '+rule.currency,'Step '+units(rule.increment),'Decimals '+rule.precision].join(' · ');
 $('exact-rule').hidden=rule.kind!=='personal';
 $('exact-rule').textContent=rule.exact===false?'Allow exact payout':'Disable exact payout';
 $('exact-rule').onclick=()=>run('exactRule',{k:rule.k});
 $('payer-box').hidden=rule.route!=='card';
 $('payer-status').textContent=rule.payer?'Profile '+rule.payer.version+' · '+rule.payer.level+' · '+(rule.spec.allowed?rule.spec.fields.join(' · '):'Unavailable')+' · Limit '+(rule.payer.max==null?'Unavailable':units(Math.min(rule.max,rule.payer.max)))+' '+rule.currency:'';
 if(rule.payer?.level==='partner'){
  const p=rule.payer;
  $('payer-status').textContent='Test sender '+(p.sender==='gb-demo'?'GB':'PH')+' → '+rule.country+' · '+(p.max==null?'Limit unavailable':units(p.min)+' to '+units(p.max))+' '+rule.currency+
   ' · '+(rule.stale?'Expired':p.reason||'Hosted verification · '+rule.spec.fields.join(' · '));
 }
 $('load-payer').onclick=()=>run('payer',{k:rule.k,version:rule.version,level:$('payer').value});
 const next={standard:'enhanced',enhanced:'unavailable',unavailable:'standard'}[rule.spec?.level];
 $('card-rule').hidden=!next;
 $('card-rule').textContent='Set card checks to '+(next||'standard');
 $('card-rule').onclick=()=>run('requirements',{k:rule.k,level:next});
 $('toggle-rule').textContent=rule.enabled?'Pause destination':'Enable destination';
 $('toggle-rule').onclick=()=>run('catalogue',{k:rule.k,enable:!rule.enabled});
 $('refresh-rule').onclick=()=>run('catalogue',{k:rule.k,refresh:true});
}
$('directory').onchange=showRule;
function refreshDesk(d){
 const sig=JSON.stringify([d.contracts,d.directory,d.drafts,d.draftNext,draftBefore,d.funding,d.offline,d.errors]);
 if($('directory').dataset.sig===sig)return;
 $('directory').dataset.sig=sig;
 const k=$('directory').value,credit=$('contract').value;
 $('directory').replaceChildren(...d.directory.map(r=>new Option([routes[r.route],r.country,r.currency,r.kind].join(' · '),r.k)));
 if(k)$('directory').value=k;
 showRule();
 $('funding').textContent=d.funding.join(' · ');
 const open=d.contracts.filter(c=>!c.used);
 $('permissions').replaceChildren(...open.map(c=>button((c.authority?'Revoke ':'Approve ')+c.payee,()=>run('grant',{credit:c.credit,enable:!c.authority}))));
 const choices=open.filter(c=>c.authority);
 $('contract').replaceChildren(new Option(choices.length?'Select a contractor':'No approved credits',''),...choices.map(c=>new Option(c.payee+' · 200 ΦSET · '+c.credit.slice(0,8),c.credit)));
 if(choices.some(c=>c.credit===credit))$('contract').value=credit;
 $('pending').replaceChildren(...d.drafts.flatMap(x=>{
  if(x.needsReview)return [element('p','Check the original cash request · '+x.id.slice(0,8))];
  if(x.retry){
   const check=button('Check again · '+x.id.slice(0,8),()=>run('retryCash',{id:x.id}));
   check.disabled=d.offline;
   return [element('p','Status unavailable. Verify this cash request before reviewing it again.'),check];
  }
  const resume=button((x.waiting?'Refresh pending cash details · ':'Resume cash request · ')+x.id.slice(0,8),()=>run('resume',{id:x.id}));
  resume.disabled=d.offline||!!d.errors.length;
  return [resume,button('Discard '+x.id.slice(0,8),()=>run('discard',{id:x.id}))];
 }));
 const nav=$('draft-nav');nav.replaceChildren();
 if(draftTrail.length)nav.append(button('Newer drafts',()=>{if(!busy){draftBefore=draftTrail.pop();run('activity')}}));
 if(d.draftNext)nav.append(button('Older drafts',()=>{if(!busy){draftTrail.push(draftBefore);draftBefore=d.draftNext;run('activity')}}));
}
function routeUI(){
 const r=$('route').value;
 const contractor=snapshot.profile==='business'&&r==='mobile';
 const amount=$('amount');
 if(contractor&&!amount.readOnly){amount.dataset.previous=amount.value;amount.value='200';amount.readOnly=true}
 if(!contractor&&amount.readOnly){amount.value=amount.dataset.previous??'100';amount.readOnly=false;delete amount.dataset.previous}
 $('business').hidden=!contractor;
 const allowed=snapshot.available[r]||[];
 const canUse=(d)=>allowed.some(a=>pair(a)===pair(d));
 if(r!=='exchange'){
  for(const o of $('country').options)o.disabled=!allowed.some(d=>d.country===o.value);
  for(const o of $('currency').options)o.disabled=!!o.value&&!canUse({country:$('country').value,target:o.value});
 }
 for(const o of $('plan').options)o.disabled=!!o.value&&!snapshot.available.cash?.some(d=>pair(d)===o.value);
 const valid=r==='exchange'?!$('plan').selectedOptions[0]?.disabled:allowed.some(d=>d.country===$('country').value&&(!$('currency').value||d.target===$('currency').value));
 const cashBlocked=r==='cash'&&snapshot.cashAvailability.state!=='available';
 const enabled=!cashBlocked&&snapshot.routes.includes(r)&&valid&&!snapshot.offline&&!snapshot.errors.length;
 const province=r==='cash'&&$('country').value==='CA';
 $('province').hidden=$('region').disabled=!province;
 const incomplete=r!=='exchange'&&!$('currency').value||province&&!$('region').value;
 const saved=snapshot.saved.filter(c=>c.country===$('country').value&&c.currency===$('currency').value);
 $('saved-box').hidden=!saved.length;
 const token=checked?snapshot.selected:null;
 const saving=JSON.stringify([saved,token]);
 if($('saved').dataset.list!==saving){
  $('saved').replaceChildren(new Option('Select or add another card',''),...saved.map(c=>new Option('Test card •••• '+c.last4+' · until '+new Date(c.expires*1000).toLocaleTimeString('en-GB'),c.token)));
  $('saved').value=token||'';$('saved').dataset.list=saving;
 }
 $('forget').disabled=!$('saved').value;
 $('saved').disabled=!enabled;
 const max=r==='exchange'||!$('currency').value?500:destinationFor(r,$('country').value,$('currency').value).max??500;
 $('mobile').hidden=r!=='mobile'||contractor;
 $('verify-wallet').disabled=!enabled;
 $('mobile-result').textContent=snapshot.mobileVerified?'Verified test wallet · GCash':'Verify your own test wallet to continue.';
 $('pickup-plan').hidden=r!=='exchange';
 $('task-title').textContent={mobile:'Credit a mobile wallet',cash:'Collect cash',exchange:'Convert to USDC',card:'Transfer to card'}[r];
 $('phase').textContent=review?'02 / Review':$('screen').hidden?'01 / Details':'01 / Verification';
 $('balance-hint').textContent=contractor?'Demo Works · '+snapshot.companyBalance+' ΦSET':'Test balance · '+(r==='cash'?snapshot.USDC+' USDC':snapshot.USDRM+' ΦSET');
 $('cards').hidden=r!=='card';
  const fx=r==='card'&&$('country').value==='PH'&&$('currency').value==='PHP';
  $('usd-funding').hidden=$('use-usd').disabled=!fx;
  if(!fx)$('use-usd').checked=false;
 $('check').textContent=checked&&snapshot.card?'Verified test card •••• '+snapshot.card:'An eligible card in your own name is required.';
 const rule=snapshot.directory.find(x=>x.route===r&&x.country===$('country').value&&x.currency===$('currency').value&&x.kind==='personal');
 const supported=!!rule&&rule.exact!==false&&(!conversion||conversion.plan?.required)&&snapshot.profile==='personal'&&enabled;
 $('sideBox').hidden=!supported&&$('side').value!=='receive';
 $('side').querySelector('[value="receive"]').disabled=!supported;
 const exact=$('side').value==='receive';
 $('required-card').textContent=r==='card'&&rule?.spec?(rule.spec.allowed?'Hosted test checks · '+rule.spec.fields.join(' · '):'Secure card verification unavailable'):'';
 $('amountLabel').textContent=exact?'Exact payout in '+($('currency').value||'selected currency'):'Debit in '+(r==='cash'?'USDC':'ΦSET')+' · Maximum '+max;
 $('guide').textContent=snapshot.profile==='business'&&!contractor?'Personal accounts only. Choose Mobile wallet for a business payout.':snapshot.offline?'Reconnect before starting an instruction.':snapshot.errors.length?'Reconcile the original order first.':!enabled?'This route is paused.':{
  mobile:'Philippines · PHP. This example uses a fictional wallet reference. No phone number is needed.',
  cash:'MoneyGram Ramps simulation. Use Stellar USDC. Convert ΦSET separately if needed. Ready for pickup means the cash is still uncollected.',
  card:'A simulated payout to an existing card that accepts incoming credits. No card number is required.',
  exchange:'This is a separate trade. If a later cash quote expires, your test USDC stays in your account.'
 }[r];
 if(enabled&&contractor)$('guide').textContent='Demo Works · Test manager. Select a contractor to apply one approved credit to a GCash payout in PHP.';
 if(enabled&&!contractor){
  $('guide').textContent+=' Personal test profile · '+({mobile:'Mobile wallet simulation',cash:'MoneyGram simulation',card:'Card processor simulation',exchange:'Exchange simulation'})[r]+'.';
  if(r==='cash')$('guide').textContent+=' Test identity check at pickup. Allow for a network fee in XLM.';
  if(exact&&r==='cash'&&!conversion)$('guide').textContent='Use available USDC first. If you need more, review a separate ΦSET conversion before pickup.';
  if(conversion)$('guide').textContent+=' Converted '+dbLabAmount(conversion.debit)+' to '+conversion.net+'. Only the pickup needs confirmation.';
 }
 if(exact&&!supported)$('guide').textContent='Exact payout unavailable. Choose You send to continue.';
 if(cashBlocked)$('guide').textContent='Cash pickup is '+({stale:'awaiting a fresh availability check',paused:'paused for this account',checking:'being checked'})[snapshot.cashAvailability.state]+'. Refresh cash availability under Simulator administration.';
 $('preview').disabled=exact&&!supported||!enabled||incomplete||(r==='mobile'&&(contractor?!$('contract').value:!snapshot.mobileVerified))||(r==='card'&&(!checked||!snapshot.card));
 $('enroll').disabled=!enabled||incomplete;
 if(r==='card'){
  const country=$('country').value,target=$('currency').value;
  let issue=cardIssue(snapshot.adapter,country,target,null,rule);
  if(enabled&&!incomplete&&!issue&&amount.value){
   try{
    const def={country,target,fee:100,scale:2,limit:50000};
    const value=amount.value.trim().replace(',','.');
    if(!/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(value))throw Error();
    const parts=value.split('.');
    const units=BigInt(parts[0]+(parts[1]||'').padEnd(2,'0'));
    issue=cardIssue(snapshot.adapter,country,target,paymentTerms('card',exact?exactDebit('card',units,def):units,def).output,rule);
   }catch{issue='Check the amount and payout increment.'}
  }
  if(snapshot.adapter==='local')$('required-card').textContent='Philippines only · Whole pesos up to PHP 15,000. '+$('required-card').textContent;
  if(snapshot.heldCard)issue='Check the original card payout before starting another. Its outcome is uncertain.';
  if(issue){
   $('guide').textContent=issue;
   $('preview').disabled=$('enroll').disabled=$('saved').disabled=true;
  }
 }
}
function showReview(q){
 review=q;
 const funding=!!q?.plan?.required;
 $('review-label').textContent=funding?'Step 1 · USDC added to your test wallet':'Recipient gets';
 $('accept').textContent=funding?'Confirm conversion only':'Confirm test instruction';
 for(const opt of $('fault').querySelectorAll('[data-route]'))opt.hidden=opt.disabled=opt.dataset.route!==q?.route;
 $('review-net').textContent=q?.net||'';
 $('validity').textContent='';
 if(q)queueMicrotask(()=>$('review-head').focus());
 $('quote').hidden=!!q;$('review').hidden=!q;
 $('terms').replaceChildren();$('fault').value='normal';
 if(!q)return;
 for(const [k,v] of [
  ['Card details',q.cardInfo],['Payout fee included',q.payoutFee],['Rounding',q.rounding],['Card operator',q.processor],['Coverage',q.scope],
  ['Amount set by',q.exact?'Exact payout':null],['Card checks',q.verification?.fields.join(' · ')],['Company',q.company?.company],['Representative',q.company?.representative],['Contractor',q.company?.payee],['DueByte credit',q.company?.credit.slice(0,12)],['Settlement operator',q.desk],
   ['Available for pickup',q.exchange?.available],['Estimate changed',q.exchange?.changed?'Review the new terms or keep your USDC.':null],
   ['Original pickup estimate',q.exchange?.prior?.net],['Earlier USDC requirement',q.exchange?.prior?.pickup],['Earlier network estimate',q.exchange?.prior?.gas],
   ['Conversion paid',q.exchange?.debit],['Conversion fee included',q.exchange?.fee],['USDC delivered',q.exchange?.net],
  ['Operator funding',q.operatorAmount],['Funding rate',q.operatorRate],['Region',q.region],['Payout country',q.country&&regions.of(q.country)],[q.exchange?'USDC used for pickup':'You send',q.debit],['Service fee included',q.fee],['MoneyGram share',q.mgiFee],['Partner share',q.partnerFee],['Rate',q.rate],
  [q.route==='cash'?'Maximum network fee · Your XLM':'Additional network fee',q.networkFee],['Destination',q.to],['Memo ID',q.memo],
  ['Existing USDC used',q.plan?.use],['Required for pickup',q.plan?.pickup],['Remaining after pickup',q.plan?.change],
   ['Estimated cash',q.plan?.net],['Estimated pickup fee',q.plan?.fee],['Additional pickup network fee',q.plan?.gas],['Estimate only',q.plan?'Pickup needs a separate quote and approval.':null],
   ['Stellar test issuer',['card','mobile'].includes(q.route)?null:snapshot.issuer],['Valid until',new Date(q.expires*1000).toLocaleString('en-GB')],
  ['Test operator',q.origin],['Order ID',q.id]
 ])if(v)$('terms').append(element('dt',k),element('dd',dbLabValue(k,v)));
 $('accept').disabled=false;
}
const dialog=$('receipt');
let activeReceipt=null;
const retryPickup=button('Check again',async()=>{
 const order=activeReceipt;
 if(!order||order.state!=='completed'||!order.needsReview)return;
 retryPickup.disabled=true;
 try{await run('check',{id:order.id})}finally{retryPickup.disabled=!!snapshot?.offline}
});
retryPickup.hidden=true;
$('receipt-note').after(retryPickup);
function showReceipt(o){
 retryPickup.hidden=!(o.needsReview&&o.state==='completed');
 retryPickup.disabled=!!snapshot.offline;
 const r=receiptFor(o);
 activeReceipt=o;
 for(const field of ['title','caption','net','status','note'])$('receipt-'+field).textContent=field==='net'?dbLabAmount(r[field]):r[field];
 for(const [id,rows] of [['receipt-lines',r.rows],['receipt-ids',r.references]]){
  $(id).replaceChildren(...rows.map(([k,v])=>{
   const row=document.createElement('div');
   row.append(element('dt',k),element('dd',dbLabValue(k,v)));return row;
  }));
 }
 $('receipt-error').hidden=true;
 $('receipt-print').disabled=$('receipt-save').disabled=snapshot.offline;
 if(snapshot.offline)$('receipt-note').textContent=(o.verifiedAt?'Last verified '+new Date(o.verifiedAt*1000).toISOString()+'. ':'')+'Offline. Reconnect and check the status before saving or printing.';
 if(!dialog.open){
  $('receipt-references').open=false;
  dialog.showModal();
  dialog.scrollTop=0;
 }
}
function closeReceipt(){
 activeReceipt=null;
 dialog.close();
 for(const id of ['title','caption','net','status','note','lines','ids','error'])$('receipt-'+id).replaceChildren();
}
dialog.oncancel=e=>{e.preventDefault();closeReceipt()};
$('receipt-close').onclick=closeReceipt;
let expanded=false;
window.addEventListener('beforeprint',()=>{
 if(dialog.open){expanded=$('receipt-references').open;$('receipt-references').open=true}
});
window.addEventListener('afterprint',()=>{$('receipt-references').open=expanded});
$('receipt-print').onclick=()=>{if(dialog.open&&activeReceipt)window.print()};
$('receipt-save').onclick=async()=>{
 const o=activeReceipt;
 if(!o||!dialog.open)return;
 const {id,state,version}=o;
 $('receipt-save').disabled=true;$('receipt-error').hidden=true;
 try{
  const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},
   body:JSON.stringify({op:'receipt',id,state,version,revision:o.track?.revision})});
  if(res.headers.get('content-type')!=='application/pdf'){
   if((await res.json()).locked){closeReceipt();await run('status');return}
   throw Error();
  }
  const pdf=await res.blob();
  if(activeReceipt!==o||!dialog.open)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(pdf);
  link.download='DueByte-simulation-'+o.route+'-'+id.slice(0,12)+'-'+state+'.pdf';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
 }catch{
  if(activeReceipt===o){
   $('receipt-error').textContent='Could not save the receipt. Check the latest status and try again.';
   $('receipt-error').hidden=false;
  }
 }finally{$('receipt-save').disabled=false}
};
function draw(o){
 const row=document.createElement('article');row.dataset.id=o.id;
 const label=o.needsReview?'Status needs review':o.track?.label||(o.route==='card'&&o.state==='failed'?'Card payout declined':null)||(o.creationUnknown?'Check the original card request':o.cardHeld?'Awaiting card confirmation':o.ledger?.result==='failed'?'Stellar payment failed':o.ledger?.result==='expired'?'Expired before inclusion':o.awaiting?'Awaiting operator evidence':o.route==='mobile'&&o.state==='credited'?'Credited to wallet':labels[o.state]);
 row.append(element('h3',routes[o.route]+' · '+label),element('p',dbLabAmount(o.debit)+' → '+dbLabAmount(o.net)+(o.country?' · '+regions.of(o.country):'')));
 const path=['submitted',...steps[o.route]],idx=path.indexOf(o.state);
 const actions=element('div','');actions.className='actions';
 if(o.ledger)row.append(element('p','Stellar · '+(o.ledger.result||'Checking original transfer')+' · Network fee '+o.networkFee));
 const basis={id:o.id,from:o.state,version:o.version,revision:o.track?.revision};
 if(o.cardHeld&&!snapshot.offline)actions.append(o.creationUnknown?button('Look up original request',()=>run('lookupCreate',basis)):button('Confirm card payout',()=>run('confirmCard',basis)),button('Cancel card payout',()=>run('cancelCard',basis)));
 if(o.track?.report){
  const report=o.track.report;
  row.append(element('p','Transaction '+report.code+' · '+new Date(report.at*1000).toISOString()));
  if(report.code==='30400')row.append(element('p','Payer temporarily unavailable. Check the original order before choosing another route.'));
  else if(o.track.events.at(-1)?.stage==='99999')row.append(element('p','Unknown response. Check status before trying again.'));
 }
 if(o.track?.guidance)row.append(element('p',o.track.guidance));
 if(o.track?.informationCount>1)row.append(element('p',o.track.informationCount+' outstanding requests · Earliest deadline first'));
 if(o.track?.info){
  const info=o.track.info;
  row.append(element('p',info.label+' · Request '+info.id.slice(0,12)+' · Due '+new Date(info.due*1000).toISOString()));
 }
 if(o.track?.label){
  const status=o.track.checkedAt?o.track.lastKnown+' · '+new Date(o.track.checkedAt*1000).toISOString():'No successful check yet';
  if(o.track.stale)row.append(element('p','Check this payout before requesting another card transfer. No new payment has been sent.'));
  row.append(element('p',(o.track.stale?'Status unavailable. ':'')+'Last confirmed update · '+status));
 }
 if(o.track?.reported)row.append(element('p','Operator report only. The original statement must confirm any balance change.'));
 if(o.track?.label&&!o.track?.reported&&o.state==='processing')row.append(element('p','Credit is not confirmed. Check the original order. Do not send again.'));
 if(!snapshot.offline)for(const stage of o.track?.actions||[]){
  actions.append(button({booked:'Book payout',accepted:'Simulate acceptance',unknown:'Simulate timeout'}[stage],()=>run('track',{id:o.id,version:o.version,revision:o.track.revision,stage})));
 }
 if(!snapshot.offline&&o.route==='card'&&['processing','credited'].includes(o.state)){
  const panel=details('Test provider status',[]);
  const choice=element('select','');choice.setAttribute('aria-label','Sample provider status');
  const variants=o.state==='credited'?[[80000,'Reversal']]:[[10000,'Created'],[20000,'Confirmed'],[50000,'Submitted'],[30210,'Recipient details'],[30305,'Transaction limit'],[40000,'Cancelled'],[90202,'Unsupported recipient'],[90331,'Daily receiving limit'],[60000,'Unexpected cash status'],[30500,'Operator funding unavailable'],[90380,'Possible duplicate'],[90400,'Payout partner unavailable'],[20110,'Under review'],[30000,'Rejected'],[30400,'Payer unavailable'],[70000,'Completed'],[90000,'Declined']];
  for(const [code,name] of [...variants,[99999,'Unknown']])choice.add(new Option(code+' · '+name,code));
  const controls=element('div','');controls.className='actions';
  controls.append(button('Load status',()=>run('decision',{...basis,code:Number(choice.value)})));
  if(o.state==='processing'){
   const info=o.track.info;
   const ref={...basis,request:info?.id??null,infoVersion:info?.version??0};
   const sample=(name,code)=>button(name,()=>run('rfi',{...ref,code}));
   if(!info)controls.append(sample('Request test information','10000'));
   if(info&&o.track.requests.length<32)controls.append(button('Add test request',()=>run('rfi',{...basis,request:null,infoVersion:0,code:'10000',next:o.track.requests.length})));
   if(info?.open){
    controls.append(sample('Expire request','30000'),sample('Cancel information request','40000'));
    if(info.code==='10000'&&!info.overdue)actions.append(button('Review information request',()=>run('rfiScreen',ref)));
    if(info.code==='20000')controls.append(sample('Close information request','50000'));
   }
  }
  panel.append(choice,controls);row.append(panel);
  if(!o.track?.info?.open&&(o.track?.conflict||o.track?.duplicate||o.track?.needsLookup)){
   row.append(element('p','Settlement is on hold. Check the original transfer and compare the statement.'));
   for(const [code,name] of [[70000,'completed'],[30000,'rejected'],[40000,'cancelled']])
    actions.append(button('Test lookup · '+name,()=>run('lookupStatus',{...basis,reference:o.track.reference,code})));
  }
  if(o.track?.confirm)actions.append(button('Confirm test statement',()=>run('evidence',{...basis,result:o.track.confirm})));
 }
 if(o.company)row.append(element('p',o.company.company+' → '+o.company.payee+' · '+o.company.credit.slice(0,12)));
 if(!o.needsReview&&o.route==='cash'&&o.version>0&&!snapshot.offline)actions.append(button('View pickup status',()=>run('view',{id:o.id})));
 if(o.route==='cash'&&o.state==='completed'&&!o.needsReview&&!snapshot.offline){
  const sample=details('Test pickup notification',[]),controls=element('div','');controls.className='actions';
  for(const [name,type] of [['Simulate widget failure','RAMPS_TRANSACTION_FAILED'],['Simulate widget cancellation','RAMPS_CANCEL']])
   controls.append(button(name,()=>run('widgetSignal',{...basis,type})));
  sample.append(controls);row.append(sample);
 }
 if(o.incoming){
  row.append(element('p','Awaiting verified '+o.incoming.role+' · '+o.incoming.amount+' USDC. Credit is not spendable yet.'));
  if(o.incoming.retained)row.append(element('p','Fee retained · '+o.incoming.retained+' USDC'));
  if(!snapshot.offline)actions.append(button('Complete test ledger evidence',()=>run('arrival',{id:o.id})));
 }else
 if(!o.needsReview&&!o.track?.reported&&!o.track?.info?.open&&!o.track?.needsLookup)for(const state of [idx>=0?path[idx+1]:null,...(faults[o.state]||[]),...(o.route==='cash'?more[o.state]||[]:[])].filter(Boolean)){
  actions.append(button(state==='credited'&&o.route==='mobile'?'Credit wallet':scenario[state],()=>run('simulate',{...basis,state,drop:$('drop').checked})));
 }
 if(!o.track?.reported&&['card','mobile'].includes(o.route)&&['credited','partial_return'].includes(o.state)){
  const panel=details('Custom return',[]);
  const field=title=>{
   const l=element('label',title),input=document.createElement('input');
   input.inputMode='decimal';input.maxLength=14;input.placeholder='0.00';l.append(input);panel.append(l);return input;
  };
  const amount=field('Return amount in ΦSET');
  const fee=o.state==='credited'?field('Retain from original fee in ΦSET (optional)'):null;
  const controls=element('div','');controls.className='actions';
  for(const [caption,state] of [['Return part','partial_return'],['Finish return','returned']])
   controls.append(button(caption,()=>run('simulate',{...basis,state,amount:amount.value.trim(),retained:fee?.value.trim(),drop:$('drop').checked})));
  panel.append(controls);row.append(panel);
 }
 if(o.retained)row.append(element('p','Fee retained · '+dbLabAmount(o.retained)));
 if(o.needsReview&&o.state==='completed')row.append(element('p','Status unavailable. Check again.'+(o.verifiedAt?' Last verified '+new Date(o.verifiedAt*1000).toISOString():'')));
 if(o.needsReview)row.append(element('p','Check the original request. Do not travel for pickup or send another transfer.'));
  else if(o.observation)row.append(element('p','Operator update · '+o.observation));
 if(!o.needsReview&&o.depositSubmitted&&!o.observation){
  const minutes=Math.ceil(o.depositConfirmationRemainingMs/60000);
  row.append(element('p',minutes?'Deposit submitted · awaiting confirmation · up to '+minutes+' min. Do not send again.':'Confirmation delayed. Check status or get help. Do not send again.'));
 }
 if(snapshot.offline)row.append(element('p',(o.verifiedAt?'Last verified '+new Date(o.verifiedAt*1000).toISOString()+'. ':'Last known status. ')+'Reconnect to refresh.'));
 if(!o.track?.label&&(o.state==='submitted'||o.state==='processing'))row.append(element('p','Waiting for confirmation. Check status before sending another instruction.'));
 if(o.state==='refund_failed')row.append(element('p','Refund needs attention · Support reference '+o.id.slice(0,12)+(o.verifiedAt?' · Last verified '+new Date(o.verifiedAt*1000).toISOString():'')));
 if(o.outstanding&&!o.incoming)row.append(element('p','Awaiting return · '+dbLabAmount(o.outstanding)));
 if(o.state==='pending_anchor')row.append(element('p','Under review. Check the original order before taking further action.'));
 if(o.conversion)row.append(element('p','Linked conversion · '+o.conversion.slice(0,12)));
 if(o.afterReturn)row.append(element('p','Remaining payout · '+dbLabAmount(o.afterReturn)));
 if(o.returned)row.append(element('p','Returned so far · '+dbLabAmount(o.returned)));
 if(!o.needsReview&&o.state==='completed'&&!o.observation)row.append(element('p','Ready for collection in this simulation. No usable cash code exists.'));
 if(o.pickup&&!o.pickup.linked){
  const p=o.pickup;
  row.append(element('p',p.kept?'USDC kept in your test wallet.':'Conversion complete. Pickup needs separate approval.'));
  if(p.available)row.append(element('p','Available for pickup · '+p.available));
  if(p.original)row.append(element('p','Original estimate · '+p.original+(p.expired?' · Expired':'')));
  if(snapshot.offline||p.reason||snapshot.errors.length)row.append(element('p',(snapshot.offline?'Offline':p.reason||'Review pending')+'. Your USDC stays in your test wallet.'));
  else if(p.current)row.append(element('p','New estimate · '+p.current+' · Requires '+p.cost));
  if(p.gap)row.append(element('p','Short by '+p.gap+'. Review your balance before starting a separate conversion.'));
  if(!p.kept)actions.append(button('Keep USDC',()=>{conversion=null;run('keep',{id:o.id})}));
  if(!snapshot.offline)actions.append(button('Check availability',async()=>{
   await run('availability');
   const p=snapshot.orders.find(x=>x.id===o.id)?.pickup;
   $('support').textContent=p?.reason|| (p?.gap?'Short by '+p.gap:p?.current?'Current pickup estimate · '+p.current:'Choose a destination to review a quote.');
  }));
 }
 if(o.pickup&&!o.pickup.linked&&!snapshot.offline&&!snapshot.errors.length&&!o.pickup.gap&&!o.pickup.reason){
  const use=button('Use USDC for pickup',()=>{
   pickupControls();if(!use.isConnected||use.disabled)return;
   use.disabled=true;
   setRoute('cash',o.plan?destinationFor('cash',o.plan.country,o.plan.currency):undefined);conversion=o;
   if(o.plan?.required){
    $('side').value='receive';$('amount').value=o.plan.amount;$('region').value=o.plan.region||'';
   }else $('amount').value=o.net.split(' ')[0];
   routeUI();$('amount').focus();
  });
  use.dataset.useCredit=o.id;
  const hint=element('p','');hint.className='pickup-status';hint.id='pickup-'+o.id;hint.setAttribute('role','status');
  use.setAttribute('aria-describedby',hint.id);actions.append(use,hint);
 }
 if(o.awaiting&&!snapshot.offline&&o.route!=='exchange')actions.append(button('Simulate final operator refusal',()=>run('decline',{id:o.id})));
 if(o.state==='reserved'&&!o.cardHeld)row.append(element('p','Checking the original instruction. Do not send it again.'));
 actions.append(button(o.needsReview&&o.state==='completed'?'Check again':'Check status',async()=>{
  await run('check',{id:o.id});
  const current=snapshot.orders?.find(x=>x.id===o.id);
  if(current&&!snapshot.offline&&$('error').hidden)$('support').textContent='Checked '+o.id.slice(0,12)+' · '+receiptFor(current).status;
 }));
 actions.append(button('Get help',()=>{
  const report={reference:o.id.slice(0,12),route:o.route,status:label,revision:o.version,timeline:['Reserved',...(o.needsReview?[]:o.steps).flatMap(s=>[labels[s],...(s==='processing'?(o.track?.events||[]).map(e=>({status:e.label,at:new Date(e.at*1000).toISOString()})):[])])],nextCheck:o.nextCheck||'Check the original order manually if needed'};
  $('support').textContent='Support reference '+report.reference+'. Keep the original order. Check its status before trying again. ';
  $('support').append(button('Save support summary',()=>{
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
   link.download='DueByte-test-'+report.reference+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }));
 }));
 actions.append(button('Open receipt',()=>showReceipt(o)));
 row.append(actions,details('History and test references',[
  ['Reserved',...(o.needsReview?[]:o.steps).map(s=>labels[s]||s),o.state==='cancelled'?'Cancelled':null].filter(Boolean).join(' → '),
  'Order '+o.id,'Transfer '+o.transfer,'Provider '+o.providerId,!o.needsReview&&o.mgiTransactionId&&'MoneyGram transaction ID '+o.mgiTransactionId,'Destination '+o.to,'Service fee '+dbLabAmount(o.fee),'Network fee '+o.networkFee
 ]));
 return row;
}
let draftBefore=0,draftTrail=[];
let page={},trail=[],auditCursor=0,deliveryCursor=0;
$('deliveries').onclick=()=>run('deliveries',{before:deliveryCursor});
function browse(filter='all',search=''){
 line=line.then(()=>{
  if(!snapshot||snapshot.locked)return;
  page={filter,search,before:0};trail=[];$('query').value=search;
  return perform('activity');
 });
 return line;
}
const tabs={'all-orders':'all',attention:'attention',returns:'returns'};
for(const [id,key] of Object.entries(tabs))$(id).onclick=()=>browse(key);
$('find-order').onsubmit=e=>{
 e.preventDefault();
 const term=$('query').value.trim().toLowerCase();
 if(!/^[a-f0-9]{0,64}$/.test(term)){
  $('error').hidden=false;$('error').textContent='Use the hexadecimal order reference';return;
 }
 browse('all',term);
};
$('clear-search').onclick=()=>browse();
$('older').onclick=()=>{
 if(!busy&&snapshot.page?.next){trail.push(page.before||0);page.before=snapshot.page.next;run('activity')}
};
$('newer').onclick=()=>{
 if(!busy&&trail.length){page.before=trail.pop();run('activity')}
};
$('audit-local').onclick=()=>run('audit',{before:auditCursor});
for(const b of document.querySelectorAll('[data-availability]'))b.onclick=()=>run('cashAvailability',{state:b.dataset.availability,revision:snapshot.cashAvailability.revision});
function update(data,op){
 if(data.cashAvailability)$('cash-health').textContent='Cash pickup availability · '+data.cashAvailability.state;
 const connectionChanged=snapshot?.offline!==data.offline;
 snapshot=data;
 const hold=$('card-hold'),blocked=data.locked?null:data.heldCard;
 hold.hidden=!blocked;
 if(!blocked){hold.replaceChildren();delete hold.dataset.ref}
 else if(hold.dataset.ref!==blocked.id+data.offline){
  hold.dataset.ref=blocked.id+data.offline;
  const original=async check=>{
   await browse('all',blocked.id);
   if(check)await run('check',{id:blocked.id});
   const found=snapshot.orders?.find(x=>x.id===blocked.id);
   if(found&&!snapshot.locked)showReceipt(found);
  };
  const retry=button('Check status',()=>original(true));retry.disabled=data.offline;
  hold.replaceChildren(element('span','Card payout on hold · •••• '+blocked.last4+' · '+blocked.id.slice(0,12)),
   button('Open original receipt',()=>original(false)),retry);
 }
 if(data.timeoutBeforeSigning){
  $('error').textContent='Status unavailable. Check again before reviewing this cash request.';
  $('error').hidden=false;
 }
 if(data.invalidCashReview){
  showScreen(null);showReview(null);
  $('error').textContent='Cash status changed. Check the original request and review again.';
  $('error').hidden=false;
 }
 $('unlock').hidden=!data.locked;$('home').hidden=$('lock').hidden=!!data.locked;
 if(activeReceipt){
  const fresh=data.orders?.find(o=>o.id===activeReceipt.id);
  if(data.locked||!fresh)closeReceipt();
  else if(connectionChanged||fresh.verifiedAt!==activeReceipt.verifiedAt||fresh.needsReview!==activeReceipt.needsReview||fresh.track?.info?.code!==activeReceipt.track?.info?.code||fresh.track?.info?.overdue!==activeReceipt.track?.info?.overdue||fresh.track?.informationCount!==activeReceipt.track?.informationCount||fresh.track?.revision!==activeReceipt.track?.revision||fresh.version!==activeReceipt.version||fresh.state!==activeReceipt.state)showReceipt(fresh);
 }
 if(data.locked){
  draftBefore=0;draftTrail=[];$('draft-nav').replaceChildren();$('copies').replaceChildren();$('guard').replaceChildren();
  deliveryCursor=0;$('notification-log').replaceChildren();$('deliveries').textContent='Review notifications';
  page={};trail=[];auditCursor=0;$('query').value='';$('audit-note').textContent='';$('audit-local').textContent='Check local history';
  checked=false;rendered='';showScreen(null);showReview(null);
  $('statement').value='';$('amount').readOnly=false;delete $('amount').dataset.previous;delete $('directory').dataset.sig;
   $('book-results').replaceChildren();
  for(const k of ['coverage','closing','payer-status','compared','differences','required-card','permissions','limits','contract','directory','funding','pending','orders','routes','places','rm','dc','xl','account','issuer','issue','check','saved','reserve','support'])$(k).replaceChildren();
  $('guide').replaceChildren();$('review-net').replaceChildren();$('connection').hidden=true;$('offline').checked=false;
  delete $('saved').dataset.list;$('share').checked=false;
  $('use-usd').checked=false;$('plan').value='';$('wallet-check').value='own';setRoute('cash');$('amount').value='100';$('mode').value='eligible';
  $('balance-hint').textContent='';$('error').hidden=true;
  $('welcome').textContent=data.exists?'Unlock test profile':'Create test profile';
  $('restoreLabel').hidden=$('restoreNote').hidden=data.exists;
  return;
 }
 const warning=$('guard');warning.replaceChildren();
 if(data.guard){
  const id=data.guard.id;
  warning.append(element('p','Check instruction '+id.slice(0,12)+' before starting another. This check does not create a new payment.'),button('Check original instruction',()=>run('original',{id})));
 }
 const copies=$('copies');copies.replaceChildren();
 if(data.copyFailed)copies.append(element('p','Test history unavailable. Keep your original journal.'));
 if(data.restored){
  const rows=data.restored.rows.map(r=>routes[r.route]+' · '+r.id.slice(0,12)+' · '+(r.observation==='unknown'?'Outcome unknown':(labels[r.state]||r.state.replaceAll('_',' '))));
  copies.append(details('Read-only copies · '+rows.length,['Saved '+new Date(data.restored.asOf*1000).toISOString()+'. Check the original profile before sending again.',...rows]));
 }else if(op==='history')copies.append(element('p','No additional open instructions found.'));
 if(op==='profile')$('side').value='send';
 if(data.imported){$('statement').value='';$('compared').textContent=data.imported.added+' new · '+data.imported.duplicates+' duplicate rows skipped'}
 const x=data.closing;
 $('coverage').textContent=(x.complete?'Matched closing positions':x.expected||x.issues.length?'Incomplete':'No closing positions')+' · '+x.received+' of '+x.expected+' · '+(x.fixed?'Frozen':'Through')+' entry '+x.cutoff+' · '+x.later+' later rows';
 $('closing').replaceChildren(...[...x.issues,...x.summary].map(v=>element('li',v)));
 $('differences').replaceChildren(...data.statements.map(x=>element('li',x)));
 $('peso').value=String(data.pesoRate);$('estimate').value=String(data.estimate);$('processor').value=data.adapter;$('watch-days').value=String(data.days);
 if(data.report)$('book-results').replaceChildren(...['Last comparison · '+new Date().toISOString()+' · '+(data.report.ok?data.report.count+' movements matched':'Review required'),...data.report.summary].map(v=>element('li',v)));
 $('profile').value=data.profile;refreshDesk(data);
 $('intent').hidden=true;
 $('offline').checked=data.offline;
 $('connection').hidden=!data.offline;
 $('recover').disabled=data.offline;
 if(data.deliveries){
  const {next,rows}=data.deliveries;
  deliveryCursor=next||0;
  $('deliveries').textContent=next?'Review older notifications':'Review notifications';
  $('notification-log').replaceChildren(...(rows.length?rows.map(r=>element('li',[r.ref,r.reason,'Attempts '+r.attempts,r.next].join(' · '))):[element('li','No notifications waiting for review.')]));
 }
 if(data.audit){
  auditCursor=data.audit.next||0;
  $('audit-local').textContent=auditCursor?'Check next page':'Check local history';
  $('audit-note').textContent='Checked '+data.audit.checked+' local orders. '+(data.audit.issues.length?'Review '+data.audit.issues.join(', '):'No discrepancies on this page.');
 }
 if(data.page){
  for(const [id,key] of Object.entries(tabs))$(id).setAttribute('aria-pressed',String(data.page.filter===key));
  $('attention').textContent='Needs attention ('+data.page.attention+')';
  $('older').disabled=!data.page.next;$('newer').disabled=!trail.length;
  $('page-number').textContent='Page '+(trail.length+1)+' · '+data.orders.length+' orders';
 }
 $('share').checked=data.shared;
 $('reserve').textContent=data.position?'Reserved '+data.position.reserved+' XLM · Above reserve '+data.position.spendable+' XLM':'Test account unavailable';
 if(op==='requirements'||op==='exactRule')$('error').textContent='Operator terms changed. Review a new quote.';
 if(op==='requirements'||op==='exactRule')$('error').hidden=false;
 if(op==='profile'||op==='forget'||!data.card)checked=false;
 if(op==='accept'||op==='keep')conversion=null;
 if(op==='select')checked=!!data.card;
 if(op==='enroll'||op==='return')checked=!!data.card;
 if(op==='renew')checked=false;
 if(!['books','watch','arrival','status','recover','simulate','decision','evidence','check','share','activity','audit','track','deliveries'].includes(op)){showReview(data.review);showScreen(data.ticket)}
 if(review&&!data.routes.includes(review.route))showReview(null);
 $('rm').textContent=data.USDRM;$('dc').textContent=data.USDC;$('xl').textContent=data.XLM;
 $('account').textContent='Stellar Testnet address · '+data.address;
 $('issuer').textContent='USDC issuer · '+data.issuer;
 $('issue').textContent=data.errors.map(id=>(data.orders.find(o=>o.id===id)?.awaiting?'Awaiting operator evidence · ':(data.reasons[id]||'Review conflicting or missing evidence')+' · ')+id.slice(0,12)).join(' | ');
 routeUI();
 const sig=JSON.stringify([data.offline,data.routes,data.methods,data.available,data.orders.map(({depositConfirmationRemainingMs,...rest})=>({...rest,minutes:Math.ceil(depositConfirmationRemainingMs/60000)}))]);
 if(sig!==rendered){
  rendered=sig;
  $('orders').replaceChildren(...(data.orders.length?data.orders.map(draw):[element('p',data.page?.filter==='all'&&!data.page.search&&!data.page.before?'No test orders yet.':'No orders match this view.')]));
  $('places').replaceChildren(...Object.entries(examples).flatMap(([route,rows])=>rows.map(d=>{
   const enable=!data.available[route]?.some(a=>pair(a)===pair(d));
   const b=button((enable?'Enable ':'Pause ')+routes[route]+' · '+pair(d),()=>run('place',{route,country:d.country,currency:d.target,enable}));
   b.disabled=!data.methods.includes(route);return b;
  })));
  $('routes').replaceChildren(...Object.keys(routes).map(route=>{
   const enable=!data.methods.includes(route);
   return button((enable?'Enable ':'Pause ')+routes[route],()=>run('route',{route,enable}));
  }));
 }
}
let line=Promise.resolve();
function run(op,fields={}){
 if(['quote','profile','unlock','accept'].includes(op)){draftBefore=0;draftTrail=[]}
 if(['view','resume','quote'].includes(op))fields.browser=$('separate').checked;
 if(op==='simulate')fields.incoming=$('incoming-test').value;
 if(op==='status'&&busy)return;
 line=line.then(()=>perform(op,fields));
 return line;
}
async function perform(op,fields={}){
 busy=true;pickupControls();
 if(op!=='status')$('error').hidden=true;
 const freeze=['quote','enroll','select','forget','mobile'].includes(op);
 if(freeze)$('quote').inert=true;
 try{
  const res=await fetch('/test',{signal:['status','check','availability'].includes(op)?AbortSignal.timeout(8000):undefined,method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op,...fields,draftBefore,page:op==='accept'?{}:page})});
  const data=await res.json();
  if(!res.ok)throw Object.assign(Error(),{testMessage:data.error});
  if(op==='accept'&&data.guard&&['normal','card-hold'].includes(fields.mode)){
   const ack=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'ack',id:fields.id})});
   if(ack.ok&&(await ack.json()).seen===fields.id)data.guard=null;
  }
  if((op==='backup'||op==='archive')&&!data.locked){
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
   link.download=op==='archive'?'duebyte-test-recovery.json':'duebyte-test-keys.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }else {if(op==='accept'){page={};trail=[];$('query').value=''}update(data,op);refreshTime=Date.now();if(['check','status','recover','availability','unlock'].includes(op))checkFailed=false}
 }catch(e){
  if(['status','availability','check'].includes(op)){
   checkFailed=true;
   if(snapshot?.orders?.some(o=>o.state==='completed'&&!o.needsReview)){
    for(const o of snapshot.orders)if(o.state==='completed')o.needsReview=true;
    if(activeReceipt?.state==='completed')showReceipt({...activeReceipt,needsReview:true});
    $('orders').replaceChildren(...snapshot.orders.map(draw));rendered='';
   }
  }
  if(op==='select'||op==='enroll'||op==='return'||op==='accept'&&review?.route==='card'){checked=false;routeUI()}
  if(['accept','return'].includes(op)){showScreen(null);showReview(null)}
  $('error').textContent=e.testMessage||'Request failed. Check the order status before trying again.';
  if(conversion&&['return','quote','accept'].includes(op)){
   $('error').textContent+=' Conversion delivered '+conversion.net+'. Check your available USDC in Activity. Keep it or review the original pickup again.';
  }
  $('error').hidden=false;
 }finally{busy=false;pickupControls();if(freeze)$('quote').inert=false}
}
function fileChoice(){
 const selected=!!$('restore').files.length;
 $('file-choice').textContent=selected?'Backup selected':'No file selected';
 $('remove-file').hidden=!selected;
}
$('choose-file').onclick=()=>$('restore').click();
$('restore').onchange=fileChoice;
$('remove-file').onclick=()=>{$('restore').value='';fileChoice();$('choose-file').focus()};
$('password').oninput=()=>{$('password-hint').hidden=true;$('password').removeAttribute('aria-invalid')};
$('unlock').onsubmit=async e=>{
 e.preventDefault();
 const p=$('password');
 if(p.value.length<12||p.value.length>256){
  $('password-hint').textContent=p.value?'Use 12 to 256 characters for your test password.':'Enter your test password.';
  $('password-hint').hidden=false;p.setAttribute('aria-invalid','true');p.setAttribute('aria-describedby','password-hint');p.focus();return;
 }
 $('password-hint').hidden=true;p.removeAttribute('aria-invalid');
 const file=$('restore').files[0],password=$('password').value;$('password').value='';
 let restore;
 if(file)try{if(file.size>1000000)throw Error();restore=JSON.parse(await file.text())}
 catch{$('error').textContent='Invalid test backup';$('error').hidden=false;return}
 $('restore').value='';fileChoice();await run('unlock',{password,restore,adapter:selected==='card'?intent.get('adapter'):null});
};
$('lock').onclick=()=>run('lock');
$('archive').onclick=()=>run('archive');
$('history').onclick=()=>run('history');
$('export').onclick=()=>run('backup');
$('route').onchange=()=>{setRoute($('route').value);routeUI()};
$('profile').onchange=()=>run('profile',{profile:$('profile').value});
$('mode').onchange=()=>{checked=false;routeUI()};
$('enroll').onclick=()=>{checked=false;routeUI();run('enroll',{...selection(),amount:$('amount').value.trim().replace(',','.')||undefined,exact:$('side').value==='receive',mode:$('mode').value})};
$('quote').onsubmit=e=>{e.preventDefault();
 const hint=$('quote-error');hint.hidden=true;
 for(const name of ['country','currency','region','amount']){
  const field=$(name);
  if(!field.disabled&&!field.value.trim()){
   hint.textContent={country:'Select a payout country.',currency:'Select a payout currency.',region:'Select a province or territory.',amount:'Enter an amount.'}[name];
   hint.hidden=false;field.focus();return;
  }
 }
 const c=snapshot.profile==='business'&&$('route').value==='mobile'&&snapshot.contracts.find(x=>x.credit===$('contract').value);
 run('quote',{...selection(),usdFunding:!$('use-usd').disabled&&$('use-usd').checked,delayed:$('late-quote').checked,exact:$('side').value==='receive',contract:c?{credit:c.credit,payee:c.payee}:undefined,plan:$('route').value==='exchange'?$('plan').value:undefined,route:$('route').value,amount:$('amount').value})};
$('cancel').onclick=()=>run('cancel');
$('accept').onclick=()=>{if(!review)return;$('accept').disabled=true;
 if(review.route==='cash'&&$('fault').value==='status-timeout'){
  const id=review.id;showReview(null);run('retryCash',{id,timeout:true});return;
 }
 run('accept',{id:review.id,mode:$('fault').value})};
$('offline').onchange=()=>run('offline',{enabled:$('offline').checked});
$('recover').onclick=()=>run('recover');
$('renew').onclick=()=>run('renew');
const intent=new URLSearchParams(location.hash.slice(1));
if(location.hash)history.replaceState(null,'',location.pathname);
await run('status');
const selected=intent.get('route'),sample=intent.get('amount');
applyIntent: if(Object.hasOwn(routes,selected)&&/^(0|[1-9]\d{0,5})(\.\d{1,7})?$/.test(sample)){
 let row;
 try{
  if(selected!=='exchange')row=destinationFor(selected,intent.get('country')??undefined,intent.get('currency')??undefined);
  else if(intent.has('country')||intent.has('currency'))throw Error();
 }catch{
  $('error').textContent='Invalid payout selection. Reopen the simulator from Home.';
  $('error').hidden=false;$('enter').disabled=true;
  break applyIntent;
 }
 if(selected==='exchange'&&intent.get('plan'))$('plan').value=intent.get('plan');
 setRoute(selected,row);$('amount').value=sample;
 const exact=row&&intent.get('exact')==='1';
 if(exact)$('side').value='receive';
 $('intent').textContent=routes[selected]+' · '+(exact?'Receive '+sample+' '+row.target:sample+(selected==='cash'?' USDC':' ΦSET')+(row?' → '+row.target+' · '+regions.of(row.country):''))+' · Test funds only';
 $('intent').hidden=false;
}
setInterval(()=>{pickupControls();if(review)$('validity').textContent='Quote expires in '+Math.max(0,Math.ceil(review.expires-Date.now()/1000))+' seconds'},1000);
setInterval(()=>{
 if(review&&review.expires*1000<=Date.now()){
  $('accept').disabled=true;
  $('error').textContent=conversion?'Cash quote expired. Your '+conversion.net+' stays in your test account. Select Edit for a new quote.':'Quote expired. Select Edit and review a fresh quote.';$('error').hidden=false;
 }
 if(snapshot&&!snapshot.locked&&!document.hidden)run('status');
},3000);

// Search is transient. The original control remains responsible for selection and change events.
const homeSearch=(()=>{
 let active=null;
 const dismiss=(anchor,focus=false)=>{
  if(!active||active.anchor!==anchor)return;
  const {popup,controller,watch,controls,expanded}=active;
  active=null;controller.abort();watch.disconnect();popup.remove();
  for(const [attr,value] of [['aria-expanded',expanded],['aria-controls',controls]])
   if(value===null)anchor.removeAttribute(attr);else anchor.setAttribute(attr,value);
  if(focus&&anchor.isConnected&&!anchor.disabled)anchor.focus({preventScroll:true});
 };
 const eligible=o=>!o.hidden&&!o.matches(':disabled')&&!o.closest('optgroup[hidden]')&&
  (o.dataset.walletId??o.value??'').trim()!==''&&o.textContent.trim()!=='';
 const fold=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
 function open(anchor,source,choose,title,initial=''){
  if(active?.anchor===anchor){dismiss(anchor,true);return true}
  if(active)dismiss(active.anchor);
  const options=[...(source.options||source.children)].filter(eligible);
  if(options.length<6||anchor.disabled)return false;
  const controller=new AbortController(),{signal}=controller;
  const make=(tag,cl)=>Object.assign(document.createElement(tag),{className:cl});
  const popup=make('div','home-search'),head=make('div','search-head'),input=make('input','search-query'),
   list=make('div','search-list'),empty=make('div','search-empty');
  popup.setAttribute('role','group');popup.setAttribute('aria-label',title);
  popup.id='home-option-search';list.id=popup.id+'-list';
  head.append(input);popup.append(head,list,empty);
  list.setAttribute('role','listbox');list.setAttribute('aria-label',title);
  input.type='text';input.autocomplete='off';input.spellcheck=false;
  input.placeholder='Search '+title.toLowerCase()+'…';input.setAttribute('aria-label','Search '+title);
  input.setAttribute('role','combobox');input.setAttribute('aria-controls',list.id);
  input.setAttribute('aria-expanded','true');input.setAttribute('aria-autocomplete','list');
  input.value=initial;
  empty.setAttribute('role','status');empty.textContent='No matches';
  const signature=()=>JSON.stringify([anchor.disabled,...[...(source.options||source.children)].map(o=>[o.textContent,o.dataset.walletId??o.value,eligible(o)])]);
  const start=signature();
  const watch=new MutationObserver(()=>{if(signature()!==start)dismiss(anchor)});
  watch.observe(source,{attributes:true,childList:true,subtree:true,characterData:true});
  active={anchor,popup,controller,watch,controls:anchor.getAttribute('aria-controls'),expanded:anchor.getAttribute('aria-expanded')};
  anchor.setAttribute('aria-controls',popup.id);anchor.setAttribute('aria-expanded','true');
  const rect=anchor.getBoundingClientRect(),below=innerHeight-rect.bottom;
  const above=below<285&&rect.top>below;
  const width=Math.min(innerWidth-16,Math.max(rect.width,215));
  popup.style.width=width+'px';
  popup.style.left=Math.max(8,Math.min(rect.left,innerWidth-width-8))+'px';
  popup.style.maxHeight=Math.min(318,Math.max(88,(above?rect.top:below)-14))+'px';
  popup.style[above?'bottom':'top']=(above?innerHeight-rect.top:rect.bottom)+4+'px';
  let rows=[],current;
  function highlight(row){
   current?.classList.remove('pointed');current=row;
   if(!row){input.removeAttribute('aria-activedescendant');return}
   row.classList.add('pointed');input.setAttribute('aria-activedescendant',row.id);
   const r=row.getBoundingClientRect(),viewport=list.getBoundingClientRect();
   if(r.top<viewport.top)list.scrollTop-=viewport.top-r.top;
   else if(r.bottom>viewport.bottom)list.scrollTop+=r.bottom-viewport.bottom;
  }
  function select(o){
   const valid=signature()===start&&!anchor.disabled;
   if(valid&&!source.contains(o))o=[...(source.options||source.children)].filter(eligible)[options.indexOf(o)];
   dismiss(anchor,true);if(valid&&o&&eligible(o))choose(o);
  }
  function filter(){
   const query=fold(input.value);list.replaceChildren();current=null;
   rows=options.filter(o=>fold(o.textContent+' '+(o.value||'')).includes(query)).map((o,i)=>{
    const row=make('div','search-option');row.id=list.id+'-'+i;
    row.textContent=o.textContent;row.setAttribute('role','option');
    row.setAttribute('aria-selected',String(o.selected??(o.getAttribute('aria-selected')==='true')));
    row.onpointermove=()=>{if(current!==row)highlight(row)};
    row.onmousedown=e=>e.preventDefault();row.onclick=()=>select(o);
    list.append(row);return row;
   });
   empty.hidden=!!rows.length;list.scrollTop=0;
   highlight(query?rows[0]:rows.find(r=>r.getAttribute('aria-selected')==='true')||rows[0]);
  }
  input.oninput=filter;
  input.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Tab'){dismiss(anchor,true);return}
   if(!['ArrowUp','ArrowDown','Enter','Escape'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Escape')return dismiss(anchor,true);
   if(e.key==='Enter')return current?.click();
   if(rows.length)highlight(rows[(rows.indexOf(current)+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length]);
  };
  const removed=new MutationObserver(()=>{
   if(!anchor.isConnected||!anchor.getClientRects().length||anchor.disabled)dismiss(anchor);
  });
  removed.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled']});
  signal.addEventListener('abort',()=>removed.disconnect(),{once:true});
  const outside=e=>{if(!popup.contains(e.target)&&!anchor.contains(e.target))dismiss(anchor)};
  document.addEventListener('pointerdown',outside,{capture:true,signal});
  document.addEventListener('focusin',outside,{capture:true,signal});
  document.addEventListener('scroll',e=>{
   if(!popup.contains(e.target)&&Math.abs(anchor.getBoundingClientRect().top-rect.top)>1)dismiss(anchor);
  },{capture:true,signal});
  window.addEventListener('resize',()=>dismiss(anchor),{signal});
  source.addEventListener('change',()=>dismiss(anchor),{signal});
  (anchor.closest('dialog[open]')||document.body).append(popup);
  input.focus({preventScroll:true});filter();return true;
 }
 function native(e){
  const el=e.target.closest?.('select');
  if(!el||el.multiple||el.size>1||el.disabled||el.hidden||e.defaultPrevented)return;
  const key=e.type==='keydown';
  if(key&&(e.ctrlKey||e.metaKey||!['Enter',' ','ArrowUp','ArrowDown','F4'].includes(e.key)&&e.key.length!==1))return;
  if(!key&&e.button!==0)return;
  const title=el.getAttribute('aria-label')||el.labels?.[0]?.firstChild?.textContent.trim()||'options';
  if(open(el,el,o=>{
   if(el.selectedIndex===o.index)return;
   el.selectedIndex=o.index;
   for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}));
  },title,key&&e.key.length===1?e.key.trim():'')){e.preventDefault();e.stopPropagation()}
 }
 document.addEventListener('pointerdown',native,true);
 document.addEventListener('keydown',native,true);
 return {open,dismiss,owns:(anchor,target)=>active?.anchor===anchor&&active.popup.contains(target)};
})();
