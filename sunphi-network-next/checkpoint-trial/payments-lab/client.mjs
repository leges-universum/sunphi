import {escrowPanel} from './escrow-ui.mjs';
const dbLabAmount=v=>typeof v==='string'?v.replace(/(\d) USDRM\b/g,'$1 ΦD'):v;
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
const hostMeta=document.querySelector('meta[name="escrow-host"]');
const key=hostMeta?.dataset.session||Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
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
 $('contract').replaceChildren(new Option(choices.length?'Select a contractor':'No approved credits',''),...choices.map(c=>new Option(c.payee+' · 200 ΦD · '+c.credit.slice(0,8),c.credit)));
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
 $('balance-hint').textContent=contractor?'Demo Works · '+snapshot.companyBalance+' ΦD':'Test balance · '+(r==='cash'?snapshot.USDC+' USDC':snapshot.USDRM+' ΦD');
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
 $('amountLabel').textContent=exact?'Exact payout in '+($('currency').value||'selected currency'):'Debit in '+(r==='cash'?'USDC':'ΦD')+' · Maximum '+max;
 $('guide').textContent=snapshot.profile==='business'&&!contractor?'Personal accounts only. Choose Mobile wallet for a business payout.':snapshot.offline?'Reconnect before starting an instruction.':snapshot.errors.length?'Reconcile the original order first.':!enabled?'This route is paused.':{
  mobile:'Philippines · PHP. This example uses a fictional wallet reference. No phone number is needed.',
  cash:'MoneyGram Ramps simulation. Use Stellar USDC. Convert ΦD separately if needed. Ready for pickup means the cash is still uncollected.',
  card:'A simulated payout to an existing card that accepts incoming credits. No card number is required.',
  exchange:'This is a separate trade. If a later cash quote expires, your test USDC stays in your account.'
 }[r];
 if(enabled&&contractor)$('guide').textContent='Demo Works · Test manager. Select a contractor to apply one approved credit to a GCash payout in PHP.';
 if(enabled&&!contractor){
  $('guide').textContent+=' Personal test profile · '+({mobile:'Mobile wallet simulation',cash:'MoneyGram simulation',card:'Card processor simulation',exchange:'Exchange simulation'})[r]+'.';
  if(r==='cash')$('guide').textContent+=' Test identity check at pickup. Allow for a network fee in XLM.';
  if(exact&&r==='cash'&&!conversion)$('guide').textContent='Use available USDC first. If you need more, review a separate ΦD conversion before pickup.';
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
  const amount=field('Return amount in ΦD');
  const fee=o.state==='credited'?field('Retain from original fee in ΦD (optional)'):null;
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
 $('unlock').hidden=!data.locked;$('home').hidden=$('lock').hidden=!!data.locked;updateInternational(!!data.locked);updateEscrow(!!data.locked);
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
function internationalForm(call,choose,history,seed,lab){
 const el=id=>document.getElementById('ix-'+id);
 const menus={"destinations":{"BR":["Brazil","BRL",50000,"Pix"],"DE":["Germany","EUR",9200,"SEPA"],"MX":["Mexico","MXN",172000,"SPEI"],"PH":["Philippines","PHP",560000,"Bank"],"GB":["United Kingdom","GBP",7900,"Faster Payments"],"US":["United States","USD",10000,"ACH"],"JP":["Japan","JPY",1490000,"Bank"]},"recipients":{"self":"Myself · own card or cash","person":"Another person","contractor":"Independent contractor","company":"Company"},"methods":{"any":"All USD routes","card":"Card","bank":"Bank account","cash":"Cash pickup"}};
 const fill=(id,obj)=>Object.entries(obj).forEach(([v,t])=>el(id).add(new Option(Array.isArray(t)?t[0]+' · '+t[1]:t,v)));
 fill('to',menus.destinations);fill('kind',menus.recipients);fill('method',menus.methods);
 for(let i=1;i<=20;i++)el('stage').add(new Option('Milestone '+i,String(i)));
 const change={from:'origin',to:'country',kind:'kind',method:'method',amount:'usd',invoice:'invoice',stage:'stage',funding:'funding',payer:'payer',supplier:'supplier',contract:'contract',budget:'budget'};
 let epoch=0,choices=null,selected=null,preferred=null;
 const feedback=s=>el('feedback').textContent=s;
 function reset(input,route=null){
  preferred=route;
  input={payer:"TEST-BUYER",supplier:"TEST-SELLER",contract:"TEST-WORK",budget:"25000.00",funding:"direct",...(input||{origin:'CA',country:'BR',kind:'contractor',method:'any',usd:'1000.00',invoice:'TEST-1001',stage:0})};
  for(const [id,key] of Object.entries(change))el(id).value=String(input[key]);
  el('accepted').checked=false;
  el('sort').value='net';
  invalidate();
 }
 function business(){return ['company','contractor'].includes(el('kind').value)}
 function invalidate(){
  ++epoch;choices=null;selected=null;feedback('');el('results').replaceChildren();
  el('compare').disabled=false;
  el('business').hidden=!business();
  el('consent').textContent=el('stage').value==='0'?'Invoice approved':'Milestone accepted';
  for(const o of el('to').options)o.disabled=o.value===el('from').value;
  if(el('from').value===el('to').value)el('to').value='BR';
  const allowed=({self:['card','cash'],person:['card','bank'],contractor:['card','bank'],company:['bank']})[el('kind').value];
  for(const o of el('method').options)o.disabled=o.value!=='any'&&!allowed.includes(o.value);
  if(el('method').selectedOptions[0]?.disabled)el('method').value='any';
  const cash=el('method').value==='cash';
  for(const o of el('funding').options)o.disabled=(o.value==='stellar')!==cash||o.value==='balance'&&!['contractor','company'].includes(el('kind').value);
  if(!el('funding').selectedOptions[0]||el('funding').selectedOptions[0].disabled)el('funding').value=cash?'stellar':'direct';
  el('unit').textContent=el('method').value==='cash'?'Total debit · USDC':'Total debit · USD';
  if(!business())el('accepted').checked=false;
  if(!lab)for(const field of document.querySelectorAll('#ix select')){
   const control=document.getElementById(field.id+'-picker');
   if(control){
    control.setAttribute('aria-label',field.parentElement.firstChild.textContent.trim()+' · '+field.selectedOptions[0]?.textContent);
    field.dispatchEvent(new Event('input'));
   }
  }
 }
 function input(){
  return {origin:el('from').value,country:el('to').value,kind:el('kind').value,method:el('method').value,usd:el('amount').value.trim(),
   funding:el('funding').value,
   ...Object.fromEntries(['payer','supplier','contract','budget'].map(k=>[k,business()?el(k).value.trim().toUpperCase():''])),
   invoice:business()?el('invoice').value.trim().toUpperCase():'',stage:business()?Number(el('stage').value):0,accepted:lab&&business()&&el('accepted').checked};
 }
 function paint(){
  if(!choices)return;
  const root=el('results');root.replaceChildren();
  const sort=el('sort').value;
  const list=choices.routes.slice().sort((a,b)=>sort==='net'?b.net-a.net:sort==='time'?a.minutes-b.minutes:a.fees-b.fees);
  for(const q of list){
   const row=document.createElement('article');row.className='ix-row';row.dataset.route=q.id;
   const show=(label,v)=>{
    const cell=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('strong');
    small.textContent=label;strong.textContent=v;cell.append(small,strong);row.append(cell);
   };
   if(preferred===q.id)row.classList.add('ix-choice');
   show(q.rail+(preferred===q.id?' · Selected':''),q.provider);
   row.firstChild.append(Object.assign(document.createElement('small'),{textContent:q.documentedMethod?'Documented method · sample route':'Sample route'}));
   const requirements={bank:'Partner bank reference · '+q.rail,card:(q.funding==='balance'?'Corporate card':'Eligible card')+' · partner token',cash:'Own pickup · test eligibility check'};
   row.firstChild.append(Object.assign(document.createElement('small'),{className:'ix-requires',textContent:requirements[q.method]}));
   const eligibility=choices.availability?.[q.id];
   if(eligibility){
    const note=document.createElement('details');
    note.className='ix-access';
    const title=document.createElement('summary');
    title.textContent=eligibility.status+' · Route terms';note.append(title);
    for(const detail of [eligibility.origin+' → '+eligibility.destination+' · '+eligibility.currency,
      eligibility.funder||'Funding unconfirmed','Verification by '+eligibility.checks,
      'Returns via '+eligibility.returns,'Required · '+eligibility.requirement,
      'Test catalogue · '+eligibility.edition.slice(8),eligibility.next]){
     note.append(Object.assign(document.createElement('small'),{textContent:detail}));
    }
    row.firstChild.append(note);
   }
   show('Recipient gets',intlMoney(q.net,q.currency));
   show('Fee included',intlMoney(q.fees,q.source));
   show('Gross debit',intlMoney(q.debit,q.source));
   show('Test tax',intlMoney(0,q.source));
   show('Terms',lab?'Amount fixed for this test quote':'Indicative only');
   show('Rate per '+q.source,String(q.rate/10000)+' '+q.currency);
   show('Estimate',q.minutes>=60?q.minutes/60+' h':q.minutes+' min');
   const btn=document.createElement('button');btn.type='button';btn.textContent=lab?'Review':'Open in simulator ↗';
   btn.setAttribute('aria-label',btn.textContent+' · '+q.provider+' '+q.rail);
   btn.onclick=()=>{
    if(!choices)return;
    if(lab&&business()&&!el('accepted').checked){feedback('Confirm the invoice or milestone before review.');el('accepted').focus();return}
    choose(choices,q,selected,btn,feedback);
   };
   row.append(btn);root.append(row);
  }
  if(list.length){
   const note=document.createElement('p');note.className='ix-note';
   note.textContent=list[0].source==='USDC'?'Cash pickup uses test Stellar USDC plus 0.0000100 XLM. No conversion from ΦD.':'Funded directly by a test payer in USD. No ΦD is deducted.';
   if(list[0].funding==='balance')note.textContent='Example corporate balance. Provider eligibility is unconfirmed.';
   note.textContent+=' Sample limits '+intlMoney(list[0].minimum,list[0].source)+' – '+intlMoney(list[0].maximum,list[0].source)+'. No confirmed partner routes.';
   note.textContent+=' '+selected.origin+' → '+menus.destinations[selected.country][0]+' · '+menus.recipients[selected.kind]+(business()?' · Requires an accepted test invoice or milestone.':' · Test references only.');
   root.append(note);
  }
 }
 async function compareNow(){
  invalidate();
  const data=input(),rev=epoch;
  if(!/^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(data.usd)||+data.usd<10||+data.usd>10000){feedback('Enter 10 to 10,000 with up to two decimal places.');return}
  if(business()&&(!/^[1-9]\d{0,6}(\.\d{1,2})?$/.test(data.budget)||+data.budget<+data.usd)){feedback('Enter a contract limit at least as large as this payment.');return}
  if(business()&&[data.invoice,data.payer,data.supplier,data.contract].some(v=>!/^TEST-[A-Z0-9]{1,12}$/.test(v))){feedback('Use a test reference such as TEST-1001.');return}
  el('compare').disabled=true;
  try{
   const result=await call(data);
   if(epoch!==rev||!result)return;
   choices=result;selected=data;
   feedback(result.routes.length?(lab?'Prices valid for two minutes. Review one route.':'Choose a route to continue in a separate test profile.'):'No sample route. Check origin, recipient, destination and amount. Corporate balance requires an eligible business card route. Stellar cash is for your own pickup.');
   paint();
  }catch{if(epoch===rev)feedback('Could not load sample routes. Check the test profile and try again.')}
  finally{if(epoch===rev)el('compare').disabled=false}
 }
 for(const id of Object.keys(change)){
  const field=el(id);
  field.addEventListener(field.tagName==='SELECT'?'change':'input',()=>{
   el('accepted').checked=false;
   preferred=null;
   if(id==='kind'){
    el('method').value='any';
    if(business())for(const [k,v] of Object.entries({payer:'TEST-BUYER',supplier:'TEST-SELLER',contract:'TEST-WORK',budget:'25000.00'}))if(!el(k).value)el(k).value=v;
   }
   if(id==='kind'&&business()&&!el('invoice').value)el('invoice').value='TEST-1001';
   invalidate();
  });
 }
 el('accepted').onchange=()=>{if(choices)compareNow();else invalidate()};
 el('sort').onchange=paint;el('compare').onclick=compareNow;el('history-link').onclick=history;
 reset(seed);
 if(!lab)el('accepted').parentElement.hidden=true;
 return {reset,invalidate,compareNow,feedback};
}
function intlMoney(amount,code){
 const scale=code==='JPY'?1:100;
 return (amount/scale).toLocaleString('en-US',{minimumFractionDigits:scale===1?0:2,maximumFractionDigits:scale===1?0:2})+' '+code;
}

function internationalWorkspace(key,onLock){
 const el=id=>document.getElementById('ix-'+id),dialog=el('dialog');
 const params=new URLSearchParams(location.hash.slice(1));
 const enabled=params.get('panel')==='international';
 let seed=null;
 if(enabled&&params.get('input'))try{
  const value=JSON.parse(params.get('input'));
  if(value&&typeof value==='object'&&typeof value.invoice==='string'&&typeof value.usd==='string')seed=value;
 }catch{}
 let active=false,gen=0,pages=[null],next=null,sequence=0;
 const menus={"destinations":{"BR":["Brazil","BRL",50000,"Pix"],"DE":["Germany","EUR",9200,"SEPA"],"MX":["Mexico","MXN",172000,"SPEI"],"PH":["Philippines","PHP",560000,"Bank"],"GB":["United Kingdom","GBP",7900,"Faster Payments"],"US":["United States","USD",10000,"ACH"],"JP":["Japan","JPY",1490000,"Bank"]},"recipients":{"self":"Myself · own card or cash","person":"Another person","contractor":"Independent contractor","company":"Company"},"methods":{"any":"All USD routes","card":"Card","bank":"Bank account","cash":"Cash pickup"}};
 const fmt=sec=>new Date(sec*1000).toISOString().replace('T',' ').slice(0,19)+' UTC';
 function node(tag,text,cls){
  const n=document.createElement(tag);n.textContent=text??'';
  if(cls)n.className=cls;
  return n;
 }
 async function api(task,info={}){
  const id=gen;
  const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'international',task,...info})});
  const data=await res.json();
  if(id!==gen||!active)throw Error();
  if(data.locked){close();onLock();throw Error()}
  if(!res.ok)throw Error();
  return data;
 }
 const form=internationalForm(input=>api('compare',{input}),review,()=>{el('log-title').focus();el('log').scrollIntoView()},null,true);
 function save(doc,name){
  const a=node('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
  a.download='DueByte-SIMULATION-'+name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 function button(parent,label,fn,cls=''){
  const b=node('button',label,cls);b.type='button';
  b.onclick=async()=>{
   if(!active)return;
   const start=gen;
   b.disabled=true;
   try{await fn()}
   catch{if(start===gen)(dialog.open?el('alert'):el('feedback')).textContent='Could not verify this action. Refresh history before trying again.'}
   finally{b.disabled=false}
  };
  parent.append(b);return b;
 }
 function entry(name,value){
  const row=node('div');row.append(node('dt',name),node('dd',String(value)));el('summary').append(row);
 }
 function show(title,input,q,state){
  const box=el('summary');box.replaceChildren();el('tools').replaceChildren();el('buttons').replaceChildren();
  el('alert').textContent='';el('title').textContent=title;
  if(state){
   entry('Remaining credit',intlMoney(state.retained,q.currency));
   entry('Originally quoted',intlMoney(q.net,q.currency));
   entry('Reported amount',state.reported?intlMoney(q.net,q.currency):'No credit report');
   entry('Matched credit',intlMoney(state.credited,q.currency));
   entry('Returned',intlMoney(state.returned,q.currency));
  }else entry('Recipient gets',intlMoney(q.net,q.currency));
  entry('Total test debit',intlMoney(q.debit,q.source));
  entry('Fee included',intlMoney(q.fees,q.source));
  entry('Additional network fee',q.networkExtra);
  entry('Example rate','1 '+q.source+' = '+q.rate/10000+' '+q.currency);
  entry('Estimated time',q.minutes+' minutes');
  entry('Sample route',q.provider+' · '+q.rail);
  entry('Destination',input.origin+' → '+menus.destinations[input.country][0]);
  if(input.contract){
   entry('Payer / supplier',input.payer+' / '+input.supplier);
   entry('Contract / limit',input.contract+' · '+input.budget+' USD');
  }
  entry('Funding',({balance:'Corporate balance',stellar:'Stellar USDC',direct:'Direct USD'})[input.funding]||'Earlier simulation');
  entry('Test schedule',q.revision||'Original · 220');
  entry('Recipient',menus.recipients[input.kind]);
  if(input.invoice){entry('Test invoice',input.invoice);entry('Approved basis',input.stage?'Milestone '+input.stage:'Whole invoice')}
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;el('title').focus({preventScroll:true});
 }
 function cost(price){
  if(!price)return;
  entry('Test tax included',intlMoney(price.tax,price.source));
  entry('Quoted terms','Fixed test amount · round half up · expires '+fmt(price.expires));
  entry('Quote ID',price.quoteId);
 }
 function review(result,q,input){
  show('Review international payment',input,q);cost(result.terms[q.id]);
  const access=result.availability[q.id];
  entry('Test route',access.status+' · '+access.next);
  entry('Verification and returns',access.checks+' checks · '+access.returns);
  el('stamp').textContent='Quote valid until '+fmt(result.expires);
  let retry=null;
  const box=el('tools'),target=node('label','Partner test reference · '+q.rail);
  const choice=node('select'),operator=node('input');
  for(const slot of ['A','B'])choice.add(new Option('TEST-'+q.id.toUpperCase()+'-'+slot,slot));
  target.append(choice);box.append(target);
  if(input.invoice){
   const label=node('label','Designated test operator fingerprint · optional');
   operator.autocomplete='off';operator.maxLength=64;operator.placeholder='Leave empty for local simulation only';
   label.append(operator);box.append(label,node('p','Shared limit checks require the same operator across all devices. No real payment.'));
  }
  const invalidate=()=>{
   retry=null;
   confirm.textContent=operator.value.trim()?'Approve test draft':'Confirm simulation';
   confirm.disabled=!!operator.value.trim()&&!/^[0-9a-f]{64}$/.test(operator.value.trim());
   el('alert').textContent=confirm.disabled?'Enter the verified 64-character fingerprint.':'Review the updated destination and operator before confirming.';
  };
  choice.onchange=invalidate;operator.oninput=invalidate;
  const confirm=button(el('buttons'),'Confirm simulation',async()=>{
   confirm.disabled=true;
   try{
    const row=await api('submit',{token:result.token,route:q.id,quoteId:result.terms[q.id].quoteId,retry,slot:choice.value,schema:q.method,operator:operator.value.trim()||null});
    if(row.blocked){
     if(row.blocked==='retry'){
      retry=row.previous;
      el('alert').textContent='The previous attempt was rejected. Review all terms and approve this new attempt separately.';
      confirm.textContent='Approve new simulation attempt';
      return;
     }
     const reasons={
      contract:'Check the original sending country, contract limit and recipient type.',
      limit:'This payment exceeds the remaining contract limit.',
      legacy:'This invoice is already in earlier test history. Review it first.',
      changed:'The original obligation has different terms. Review its history before making changes.',
      overlap:'A whole invoice and its milestones cannot both be paid.',
      stale:'The previous attempt changed. Check payment history.'
     };
     el('alert').textContent=reasons[row.blocked]||'Review the original order.';
     confirm.remove();return;
    }
    pages=[null];form.invalidate();receipt(row);
    await load();
   }catch{
    form.invalidate();dialog.close();form.feedback('Quote expired or unavailable. Check history before requesting a new quote.');
   }
  },'primary');
  button(el('buttons'),'Back',()=>dialog.close());
 }
 function receipt(data){
  const {order,state,status,events}=data;
  show('International payment receipt',order.input,order.quote,state);cost(order.pricing);
  if(order.pricing){
   const parts=node('div',null,'ix-parts');
   const idx=node('input');idx.type='number';idx.min='1';idx.max='40';idx.value='1';
   const label=node('label','Statement part');label.append(idx);parts.append(label);
   const revision=node('input');revision.type='number';revision.min='1';revision.step='1';revision.value='1';
   const edition=node('label','Statement revision');edition.append(revision);parts.append(edition);
   button(parts,'Save daily test part',async()=>{
    const file=await api('sampleBatch',{id:order.id,index:Number(idx.value),revision:Number(revision.value)});
    save(file,'statement-r'+file.header.revision+'-'+file.page+'-of-'+file.header.parts.length);
    el('alert').textContent='Part '+file.page+' of '+file.header.parts.length+' · '+file.header.provider+' · test receipts for this UTC day';
   });
   el('tools').append(parts);
  }
  el('stamp').textContent=data.phase+' · '+fmt(state.at)+' · Revision '+state.seq;
  const nextStep={Submitted:'Wait for an operator report.',Delayed:'Check the original reference. Do not resend.',Rejected:'Review the reason before starting a new attempt.',Review:'Compare the original statement.',Returned:'Record the return. No automatic retry.','Partly returned':'Check the remaining credit.','Status unknown':'Look up this reference before retrying.','Awaiting statement':'Compare the statement before marking as credited.',Credited:'Keep this test receipt.'};
  entry('Next step',data.pause?'Hold for review. Obtain fresh operator evidence before closing.':data.review?'Unresolved report conflict. Hold for independent review.':data.draft?'Request the reservation once. If the reply is lost, look up this reference.':nextStep[state.phase]);
  if(order.destination){
   entry('Partner test reference',order.destination.token);
   if(order.input.invoice)entry('Shared limit',data.reserved?'Reserved by test operator':data.draft?'Draft only':'Local only · no reservation');
  }
  if(data.phase==='Verification pending')entry('Verification','Look up the original reference. Do not send again.');
  if(data.review)entry('Original status',state.phase+' · signed receipt unchanged');
  if(data.reports.length)entry('Latest imported report',data.reports[0].role+' · #'+data.reports[0].revision+' · '+data.reports[0].finding);
  entry('Last evidence',fmt(state.at));
  entry('Attempt',order.attempt||1);
  if(order.previous)entry('Previous reference',order.previous);
  entry('Order reference',order.id);entry('Provider reference',order.reference);
  entry(data.draft?'Draft created':'Submitted',fmt(order.sent));entry('Statement conflicts',state.issues);
  entry('Test signatures','Verified locally');
  entry('Receipt digest',status.digest);
  if(events.length)entry('Status history',events.map(e=>e.seq+' · '+({notice:'Credit reported',match:'Statement matched',timeout:'Timeout',delay:'Delayed',reject:'Rejected',partial:'Partial return',reverse:'Full return',mismatch:'Statement mismatch'})[e.kind]+' · '+fmt(e.at)).join('\n'));
  const alert=el('alert'),tools=el('tools'),buttons=el('buttons');
  alert.textContent=data.duplicate?'Duplicate blocked. Showing the existing order.':data.stale?'A newer status was found. The previous action was ignored.':
   state.phase==='Review'?'Statement mismatch. Check the reference, currency and amounts.':state.phase==='Status unknown'?'Keep this order. Check its status before any retry.':'';
  const act=async(kind,line)=>{
   const fresh=await api('event',{id:order.id,version:state.seq,kind,line});
   if(dialog.open)receipt(fresh);
   await load();
  };
  if(data.reports.length){
   const group=node('details'),list=node('div');
   group.append(node('summary','Independent reports · import order'),list);tools.append(group);
   function append(rows){
    for(const r of rows)list.append(node('p',r.role+' #'+r.revision+' · '+fmt(r.at)+' · '+r.finding+(r.review?' · Review':'')+' · '+r.evidence,'ix-report'));
    if(rows.length===10){
     const more=button(list,'Earlier reports',async()=>{
      const older=await api('trail',{id:order.id,before:rows.at(-1).cursor});more.remove();append(older);
     });
    }
   }
   append(data.reports);
  }
  if(data.actions.length){
   const details=node('details'),group=node('div','','ix-pages');
   details.append(node('summary','Reconcile test payment'),group);details.open=true;tools.append(details);
   for(const [kind,label] of data.actions)button(group,label,()=>act(kind));
   if(!data.review&&['Awaiting statement','Review'].includes(state.phase)){
    const lab=node('label','Sample statement · amounts in minor units'),txt=node('textarea');
    txt.rows=6;txt.value=JSON.stringify(data.sample,null,2);txt.spellcheck=false;txt.maxLength=500;
    lab.append(txt);details.append(lab);
    button(details,'Compare statement',()=>act('statement',JSON.parse(txt.value)));
   }
  }
  button(buttons,'Save signed receipt',async()=>{
   const {proof}=await api('export',{id:order.id});
   if(proof.body.state.seq!==state.seq){alert.textContent='Status changed. Refresh the receipt before saving.';return}
   save(proof,order.id+'-v'+state.seq);
  },'primary');
  button(buttons,'Print / Save PDF',()=>window.print());
  const upload=node('input');upload.type='file';upload.hidden=true;upload.accept='.json';upload.setAttribute('aria-label','Server report');tools.append(upload);
  upload.onchange=async()=>{
   try{
    const file=upload.files[0];if(!file||file.size>16384)throw Error();
    const report=JSON.parse(await file.text());
    if((report.body?.status?.digest??report.digest)!==status.digest)throw Error();
    const checked=await api('check',{id:order.id,report,reviewer:el('reviewer').value.trim()});
    if(!upload.isConnected||!dialog.open)return;
    const updated=await api('open',{id:order.id});
    if(!upload.isConnected||!dialog.open)return;
    receipt(updated);refresh();
    el('alert').textContent=checked.role?
     'Signed test '+checked.role+' · '+checked.finding+' · Freshness '+checked.freshness+' · '+fmt(checked.at)+'. No status changed.':
     'Unsigned Server report matches this simulation. No identity or bank credit verified.';
   }catch{if(upload.isConnected)alert.textContent='Report is invalid, outdated or for another order.'}
   upload.value='';
  };
  const trust=node('label','Reviewer or operator fingerprint · signed reports only');
  const pinField=node('input');pinField.maxLength=64;pinField.autocomplete='off';pinField.value=el('reviewer').value;
  pinField.placeholder='Verify separately before comparing';
  pinField.oninput=()=>el('reviewer').value=pinField.value;
  trust.append(pinField);tools.append(trust);
  button(buttons,'Compare Server report',()=>upload.click());
  button(buttons,'Close',()=>dialog.close());
 }
 async function load(){
  clearReview();
  const seq=++sequence;
  const list=await api('list',{attention:el('attention').checked,before:pages.at(-1)??undefined});
  if(!active||seq!==sequence)return;
  el('pin').textContent=list.pin;
  el('slice').hidden=list.statementPages<=1;
  el('statement-page').max=list.statementPages;
  if(list.statementPages<=1)el('statement-page').value='1';
  next=list.more;
  const root=el('items');root.replaceChildren();
  if(!list.items.length)root.append(node('p',el('attention').checked?'No payments need attention.':'No international test payments yet.'));
  for(const row of list.items){
   const q=row.quote;
   const line=node('div','','ix-item');
   const label=node('div');
   if(row.attention)line.classList.add('ix-flag');
   label.append(node('strong',row.invoice?row.invoice+(row.stage?' · '+row.stage:''):row.id.slice(0,12)),node('br'),node('small',[row.supplier,fmt(row.sent),row.attempt>1?'Attempt '+row.attempt:''].filter(Boolean).join(' · ')));
   line.append(label,node('span',q.provider+' · '+q.rail),node('span','Quoted '+intlMoney(q.net,q.currency)),node('span',row.phase));
   button(line,'Receipt',async()=>receipt(await api('open',{id:row.id})));
   root.append(line);
  }
  el('page').textContent='Page '+pages.length;
  el('prev').disabled=pages.length===1;el('next').disabled=!next;
 }
 function refresh(){load().catch(()=>{if(active)form.feedback('Could not load history. Try refreshing.')})}
 el('prev').onclick=()=>{if(pages.length>1)pages.pop();refresh()};
 el('next').onclick=()=>{if(next)pages.push(next);next=null;refresh()};
 el('refresh').onclick=()=>{pages=[null];refresh()};
 let batch=null,importId=0,lastFile=null;
 function renderBatch(result){
  batch=result;
  el('lines').replaceChildren();
  el('batch-nav').hidden=!result.complete;
  el('export').disabled=!result.lines;
  const counts=Object.entries(result.counts||{}).map(([label,n])=>label+' '+n).join(' · ')||'No test rows.';
  const status=result.complete?(result.clean?'All rows matched':'Review required')+' · revision '+result.revision+' · ':result.partial?'Partial comparison only · ':'';
  const prev=result.previous;
  const compare=prev?' · Previous revision '+prev.rev+' · '+(prev.counts?Object.entries(prev.counts).map(([k,v])=>k+' '+v).join(' · '):'Incomplete'):'';
  el('counts').textContent=result.reason||status+counts+compare;
  if(result.complete)el('counts').textContent+=' · '+result.mode+' · '+result.zone+' · '+result.exceptionCount+' exceptions across all pages';
  if(!result.complete)return;
  el('position').textContent='Page '+result.page+' of '+result.pages;
  el('earlier').disabled=result.page===1;el('later').disabled=result.page===result.pages;
  for(const r of result.lines)el('lines').append(node('p',r.reference+' · '+r.result));
 }
 async function turn(delta){
  const id=++importId;
  try{
   const result=await api('batch',{file:lastFile,index:batch.page+delta});
   if(id===importId)renderBatch(result);
  }catch{if(id===importId)clearReview()}
 }
 el('earlier').onclick=()=>turn(-1);el('later').onclick=()=>turn(1);
 el('case').onclick=()=>el('casefile').click();
 el('casefile').onchange=async()=>{
  const file=el('casefile').files[0],id=gen;
  el('casefile').value='';
  try{
   if(!file||file.size>32768)throw Error();
   const doc=JSON.parse(await file.text());
   if(id!==gen||!active)return;
   const b=await api('case',{doc,pin:el('reviewer').value.trim()});
   el('summary').replaceChildren();el('tools').replaceChildren();el('buttons').replaceChildren();
   el('title').textContent='Contractor test case';el('stamp').textContent='Simulation · Review required';
   el('alert').textContent='Signed example only. No bank credit verified.';
   entry('Alternative routes',b.method+' / '+b.alternative);
   entry('Test debit',intlMoney(b.gross,b.source));entry('Quoted',intlMoney(b.net,b.currency));entry('Returned',intlMoney(b.returned,b.currency));
   for(const [i,e] of b.events.entries())entry('Step '+(i+1),e);
   button(el('buttons'),'Print',()=>window.print());button(el('buttons'),'Close',()=>dialog.close());
   el('case-status').textContent='Verified test example';dialog.showModal();dialog.scrollTop=0;
  }catch{if(active&&id===gen)el('case-status').textContent='Check the file and independent test fingerprint.'}
 };
 function clearReview(){
  lastFile=null;el('lines').replaceChildren();el('batch-nav').hidden=true;
  ++importId;batch=null;el('counts').textContent='';el('export').disabled=true;el('file').value='';
 }
 el('attention').onchange=()=>{pages=[null];next=null;refresh()};
 el('statement-page').oninput=clearReview;
 const page=()=>{
  const field=el('statement-page');
  if(!field.checkValidity()||!field.value)throw Error();
  return Number(field.value);
 };
 el('template').onclick=async()=>{try{const idx=page();save(await api('template',{page:idx}),'test-rows-'+idx)}catch{if(active)el('counts').textContent='Check the statement page number.'}};
 el('import').onclick=()=>el('file').click();
 el('file').onchange=async()=>{
  const file=el('file').files[0];
  clearReview();
  const id=importId;
  try{
   if(!file||file.size>900000)throw Error();
   const rows=JSON.parse(await file.text());
   if(id!==importId||!active)return;
   const array=Array.isArray(rows);
   const result=array?await api('statement',{rows,page:page()}):await api('batch',{file:rows,index:1});
   if(id!==importId)return;
   lastFile=array?null:rows;renderBatch(result);
  }catch{if(id===importId&&active)el('counts').textContent='Invalid test statement. Use the sample JSON format.'}
 };
 el('export').onclick=async()=>{
  if(!batch?.lines)return;
  const ticket=importId,current=batch;
  try{
   const doc=current.complete?await api('exceptions',{file:lastFile,snapshot:current.snapshot}):
    {...current,lines:current.lines.filter(r=>r.result!=='Matched')};
   if(active&&ticket===importId)save(doc,'exceptions');
  }catch{
   if(ticket===importId){clearReview();el('counts').textContent='Results changed or unavailable. Compare the latest revision before exporting.'}
  }
 };
 function close(){
  clearReview();el('case-status').textContent='';el('reviewer').value='';el('attention').checked=false;
  active=false;gen++;pages=[null];next=null;
  dialog.close();el('work').hidden=true;
  for(const id of ['pin','items','tools','summary','stamp','alert','buttons'])el(id).replaceChildren();
  form.reset();
 }
 if(enabled){
  if(['graphite','light'].includes(params.get('theme'))){
   for(const sheet of document.styleSheets)for(const rule of sheet.cssRules){
    if(rule.media?.mediaText.includes('prefers-color-scheme'))rule.media.mediaText=params.get('theme')==='graphite'?'screen':'not all';
   }
  }
  document.title='International payments · DueByte Home simulator';
  document.querySelector('main h1').textContent='International payments';
  document.querySelector('main h1+p').textContent='Use a separate test profile. Never enter real invoices, card information or wallet credentials.';
 }
 return locked=>{
  if(!enabled)return;
  document.getElementById('home').hidden=true;
  if(locked){if(active)close();return}
  if(active)return;
  active=true;el('work').hidden=false;
  form.reset(seed,params.get('routeId'));seed=null;
  refresh();
  if(params.get('history')==='1')el('log-title').focus();
  else if(params.has('input'))form.compareNow().then(()=>{
   const row=Array.from(el('results').querySelectorAll('article')).find(n=>n.dataset.route===params.get('routeId'));
   if(!row)return;
   form.feedback('Review your selected route. Confirm the invoice or milestone first for business payments.');
  });
 };
}

const updateEscrow=escrowPanel(key,()=>run('status'));
const updateInternational=internationalWorkspace(key,()=>run('status'));
const intent=new URLSearchParams(location.hash.slice(1));
if(location.hash)history.replaceState(null,'',location.pathname);
await run('status');
if(hostMeta){
 const parentOrigin=hostMeta.content;
 hostMeta.remove();
 document.documentElement.classList.add('embedded');
 document.getElementById('lock').textContent='Lock test profile';
 window.addEventListener('message',e=>{
   if(e.source===parent&&e.origin===parentOrigin&&e.data?.type==='escrow-theme')updateEscrow.theme(e.data.theme);
 });
 parent.postMessage('escrow-ready',parentOrigin);
}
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
 $('intent').textContent=routes[selected]+' · '+(exact?'Receive '+sample+' '+row.target:sample+(selected==='cash'?' USDC':' ΦD')+(row?' → '+row.target+' · '+regions.of(row.country):''))+' · Test funds only';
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
