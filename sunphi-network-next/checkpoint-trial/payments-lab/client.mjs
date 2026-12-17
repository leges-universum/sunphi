import {listen} from './bridge.mjs';
const $=id=>document.getElementById(id);
let detach;
function showScreen(ticket){
 detach?.();detach=null;$('frame').replaceChildren();$('screen').hidden=!ticket;
 if(!ticket)return;
 $('quote').hidden=true;
 const frame=document.createElement('iframe');
 frame.title='Isolated provider simulation';
 frame.setAttribute('sandbox','allow-scripts allow-same-origin');
 $('frame').append(frame);
 detach=listen(frame,ticket,data=>run('return',{data}));
}
$('back').onclick=()=>run('cancel');
const routes={cash:'Cash pickup',card:'Card payout',exchange:'Conversion'};
const steps={cash:['funds_received','completed','paid_out'],card:['processing','credited'],exchange:['processing','delivered']};
const labels={reserved:'Awaiting reconciliation',submitted:'Submitted',funds_received:'Funds received',completed:'Ready for pickup',paid_out:'Cash collected',processing:'Processing',credited:'Credited to card',delivered:'USDC received',refund_pending:'Refund pending',refund_failed:'Refund failed',refunded:'Refunded',returned:'Returned',disputed:'Disputed',failed:'Failed',cancelled:'Cancelled',resolved:'Resolved'};
const faults={submitted:['failed'],processing:['failed'],failed:['refund_pending'],funds_received:['refund_pending'],completed:['refund_pending'],refund_pending:['refunded','refund_failed'],refund_failed:['refund_pending'],credited:['disputed','returned'],disputed:['resolved','returned'],resolved:['returned']};
const scenario={processing:'Start processing',credited:'Credit card',disputed:'Open dispute',returned:'Return funds',resolved:'Resolve dispute',failed:'Fail instruction',refund_pending:'Start refund',refund_failed:'Fail refund',refunded:'Complete refund',delivered:'Credit USDC',funds_received:'Confirm receipt',completed:'Mark ready for pickup',paid_out:'Confirm collection'};
const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
let busy=false,snapshot,review,rendered='',checked=false;
function element(tag,content){const el=document.createElement(tag);el.textContent=content;return el}
function button(label,action){const b=element('button',label);b.type='button';b.onclick=action;return b}
function details(title,items){
 const d=document.createElement('details');d.append(element('summary',title));
 for(const line of items.filter(Boolean))d.append(element('p',line));return d;
}
function routeUI(){
 const r=$('route').value;
 const enabled=snapshot.routes.includes(r);
 $('cards').hidden=r!=='card';
 $('check').textContent=checked&&snapshot.card?'Verified test card •••• '+snapshot.card:'An eligible card in your own name is required.';
 $('amountLabel').textContent='Debit in '+(r==='cash'?'USDC':'USDRM')+' · Maximum 500';
 $('guide').textContent=!enabled?'This route is paused.':{
  cash:'MoneyGram Ramps simulation. Use Stellar USDC. Convert USDRM separately if needed. Ready for pickup means the cash is still uncollected.',
  card:'A simulated payout to an existing card that accepts incoming credits. No card number is required.',
  exchange:'This is a separate trade. If a later cash quote expires, your test USDC stays in your account.'
 }[r];
 $('preview').disabled=!enabled||(r==='card'&&(!checked||!snapshot.card));
 $('enroll').disabled=!enabled;
}
function showReview(q){
 review=q;
 $('quote').hidden=!!q;$('review').hidden=!q;
 $('terms').replaceChildren();$('fault').value='normal';
 if(!q)return;
 for(const [k,v] of [
  ['Route',routes[q.route]],['Test operator',q.origin],['Total debit',q.debit],['Service fee included',q.fee],['Rate',q.rate],
  ['Additional network fee',q.networkFee],['Net proceeds',q.net],['Destination',q.to],['Memo ID',q.memo],
  ['Stellar test issuer',q.route==='card'?null:snapshot.issuer],['Valid until',new Date(q.expires*1000).toLocaleString()],
  ['Order ID',q.id]
 ])if(v)$('terms').append(element('dt',k),element('dd',v));
 $('accept').disabled=false;
}
function draw(o){
 const row=document.createElement('article');row.dataset.id=o.id;
 row.append(element('h3',routes[o.route]+' · '+labels[o.state]),element('p',o.debit+' → '+o.net));
 const path=['submitted',...steps[o.route]],idx=path.indexOf(o.state);
 const actions=element('div','');actions.className='actions';
 for(const state of [idx>=0?path[idx+1]:null,...(faults[o.state]||[])].filter(Boolean)){
  actions.append(button(scenario[state],()=>run('simulate',{id:o.id,state,drop:$('drop').checked})));
 }
 row.append(actions,details('History and test references',[
  ['Reserved',...o.steps.map(s=>labels[s]||s),o.state==='cancelled'?'Cancelled':null].filter(Boolean).join(' → '),
  'Order '+o.id,'Transfer '+o.transfer,'Provider '+o.providerId,o.mgiTransactionId&&'Cash reference '+o.mgiTransactionId
 ]));
 return row;
}
function update(data,op){
 snapshot=data;
 $('unlock').hidden=!data.locked;$('home').hidden=$('lock').hidden=!!data.locked;
 if(data.locked){
  checked=false;rendered='';showScreen(null);showReview(null);
  for(const k of ['orders','routes','rm','dc','xl','account','issuer','issue','check'])$(k).replaceChildren();
  $('welcome').textContent=data.exists?'Unlock test profile':'Create test profile';
  $('restoreLabel').hidden=$('restoreNote').hidden=data.exists;
  return;
 }
 if(op==='enroll'||op==='return')checked=!!data.card;
 if(op==='renew')checked=false;
 if(!['status','recover','simulate'].includes(op)){showReview(data.review);showScreen(data.ticket)}
 if(review&&!data.routes.includes(review.route))showReview(null);
 $('rm').textContent=data.USDRM;$('dc').textContent=data.USDC;$('xl').textContent=data.XLM;
 $('account').textContent='Stellar Testnet address · '+data.address;
 $('issuer').textContent='USDC issuer · '+data.issuer;
 $('issue').textContent=data.errors.length?'Check the failed reconciliation for '+data.errors.join(', '):'';
 routeUI();
 const sig=JSON.stringify([data.routes,data.orders]);
 if(sig!==rendered){
  rendered=sig;
  $('orders').replaceChildren(...(data.orders.length?data.orders.map(draw):[element('p','No test orders yet.')]));
  $('routes').replaceChildren(...Object.keys(routes).map(route=>{
   const enable=!data.routes.includes(route);
   return button((enable?'Enable ':'Pause ')+routes[route],()=>run('route',{route,enable}));
  }));
 }
}
let line=Promise.resolve();
function run(op,fields={}){
 if(op==='status'&&busy)return;
 line=line.then(()=>perform(op,fields));
 return line;
}
async function perform(op,fields={}){
 busy=true;
 if(op!=='status')$('error').hidden=true;
 try{
  const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op,...fields})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error);
  if(op==='backup'&&!data.locked){
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
   link.download='duebyte-test-keys.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }else update(data,op);
 }catch(e){
  if(['accept','return'].includes(op)){showScreen(null);showReview(null)}
  $('error').textContent=e.message||'Request failed. Reconcile before trying again.';$('error').hidden=false;
 }finally{busy=false}
}
$('unlock').onsubmit=async e=>{
 e.preventDefault();
 const file=$('restore').files[0],password=$('password').value;$('password').value='';
 let restore;
 if(file)try{if(file.size>50000)throw Error();restore=JSON.parse(await file.text())}
 catch{$('error').textContent='Invalid test backup';$('error').hidden=false;return}
 $('restore').value='';await run('unlock',{password,restore});
};
$('lock').onclick=()=>run('lock');
$('export').onclick=()=>run('backup');
$('route').onchange=routeUI;
$('mode').onchange=()=>{checked=false;routeUI()};
$('enroll').onclick=()=>{checked=false;routeUI();run('enroll',{mode:$('mode').value})};
$('quote').onsubmit=e=>{e.preventDefault();run('quote',{route:$('route').value,amount:$('amount').value})};
$('cancel').onclick=()=>showReview(null);
$('accept').onclick=()=>{if(!review)return;$('accept').disabled=true;run('accept',{id:review.id,mode:$('fault').value})};
$('recover').onclick=()=>run('recover');
$('renew').onclick=()=>run('renew');
await run('status');
setInterval(()=>{
 if(review&&review.expires*1000<=Date.now()){
  $('accept').disabled=true;
  $('error').textContent='Quote expired. Select Edit and review a fresh quote.';$('error').hidden=false;
 }
 if(snapshot&&!snapshot.locked&&!document.hidden)run('status');
},3000);
