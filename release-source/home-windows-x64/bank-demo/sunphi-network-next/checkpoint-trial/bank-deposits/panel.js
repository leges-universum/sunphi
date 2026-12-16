'use strict';
const el=id=>document.getElementById(id);
const fmt=n=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
let data, selected, payoutAccount=null, redemption=null, busy=false;
function cents(id) {
  const value=el(id).value.trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value))throw Error('Enter a positive amount with up to two decimal places.');
  const [whole,part='']=value.replaceAll(',','').split('.');
  const n=Number(whole)*100+Number(part.padEnd(2,'0'));
  if(!Number.isSafeInteger(n)||n<1||n>100000000)throw Error('Enter $0.01 to $1,000,000.00.');
  return n;
}
function text(tag,value){const node=document.createElement(tag);node.textContent=value;return node;}
async function api(route,input){
  const options=input?{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':sessionStorage.getItem('duebyte-session')||''},body:JSON.stringify(input)}:{};
  const response=await fetch(route,options),result=await response.json();
  if(!response.ok)throw Error(result.error||'Operation unavailable.');return result;
}
function invoice(i){
  selected=i; const dl=el('details');dl.replaceChildren();
  for(const [label,value] of Object.entries({'Bank':i.issuer,'Demo account':i.account,'Payment reference':i.ref,'Amount':fmt(i.cents)+' USD','Wallet':i.owner,'Status':i.paid?'Credited':'Awaiting bank credit'}))dl.append(text('dt',label),text('dd',value));
  const url='invoice/'+i.ref+'.pdf';el('pdf').href=url;el('print').href=url;el('confirm').hidden=!!i.paid;
  el('signed-offer').href=i.offer.path;el('proof').href='acceptance/'+i.ref+'.json';
  dl.append(text('dt','Signed offer'),text('dd',i.issuer+' · Version '+i.offer.version+' · '+i.acceptedAt));
  if(!el('invoice').open)el('invoice').showModal();
}
function render(){
  if(data.wallet){el('owner').value=data.wallet;el('owner').disabled=true;}
  if(el('offer-link').getAttribute('href')!==data.offer.path)resetConsent();
  el('offer-link').href=data.offer.path;
  el('offer-label').textContent='I agree to the public deposit offer of '+data.issuer+' (version '+data.offer.version+').';
  const owner=el('owner').value;el('balance').textContent=fmt(data.balances[owner])+' USDRM';
  const previous=el('to').value;el('to').replaceChildren(...Object.keys(data.balances).filter(n=>n!==owner).map(n=>new Option(n,n)));
  if(Array.from(el('to').options).some(o=>o.value===previous))el('to').value=previous;
  el('earned-dubyt').textContent=(data.dubytEarned??'—')+' DUBYT';
  el('earned').textContent=fmt(data.earned)+' USDRM';el('nodeBalance').textContent=fmt(data.balances['Service node'])+' USDRM';
  el('reconciliation').textContent='Bank settlement balance: $'+fmt(data.bankCash)+' · Available in wallets: '+fmt(Object.values(data.balances).reduce((a,b)=>a+b,0))+' USDRM';
  el('entries').replaceChildren(...data.activity.map(e=>{const tr=document.createElement('tr');
    const names={issue:'Bank credit',transfer:'Payment to '+e.recipient,reserve:'Reserved for payout',redeemed:'Bank payout confirmed'};
    for(const v of [e.seq,e.owner,names[e.kind],fmt(e.cents)])tr.append(text('td',v));
    const fees=text('td',e.fee?'':'—');
    if(e.fee)fees.append(text('div','0 DUBYT'),text('div',fmt(e.fee)+' USDRM'));
    tr.append(fees);return tr;}));
  if(!data.activity.length){const cell=text('td','No network entries yet.');cell.colSpan=5;const tr=document.createElement('tr');tr.append(cell);el('entries').append(tr);}
  el('invoices').replaceChildren(...data.invoices.filter(i=>i.owner===owner).map(i=>{
    const row=document.createElement('div');row.className='invoice-row';const b=text('button','View invoice');b.className='secondary';b.onclick=()=>invoice(i);
    row.append(text('span',fmt(i.cents)+' USD · '+(i.paid?'Credited':'Awaiting credit')+' · '+i.ref.slice(0,8)),b);return row;}));
  if(!el('invoices').children.length)el('invoices').textContent='No invoices for this wallet.';
}
function showAccount(account){
  payoutAccount=account;
  el('payout-destination').textContent=account?'USD payout to '+account.bank+' · account ending '+account.ending:!data.wallet?'Open your wallet in Home to set a payout account.':'Save a USD payout account for this wallet.';
  if(data.legacyPayouts?.some(p=>p.owner===data.wallet))el('payout-destination').textContent+=' An earlier redemption has reserved funds and needs bank reconciliation.';
  el('redeem-submit').disabled=!account;
}
async function refresh(){
  data=await api('state');render();showAccount(data.wallet?await api('payout-account',{owner:data.wallet}):null);
  const list=el('redemption-list'),apps=data.wallet?await api('redemption-list',{owner:data.wallet}):[];
  list.replaceChildren(...apps.map(({ref})=>{
    const row=text('div','');row.className='invoice-row';
    const open=text('button','View application');open.onclick=()=>run(async()=>showRedemption(await api('redemption-copy',{owner:data.wallet,ref})));
    row.append(text('span',ref),open);return row;
  }));
  if(!apps.length)list.textContent='No signed redemption applications for this wallet.';
  if(parent!==window)parent.postMessage('dbusd-updated',location.origin);
}
async function run(fn){
  if(busy)return;busy=true;el('message').textContent='';
  try{await fn();}catch(e){el('message').textContent=e.message;}finally{busy=false;}
}
// Keep the same command reference across a lost response, including a page reload.
async function submit(route,values,privateFields={}){
  const key='dbusd-pilot-'+data.network+'-'+route, fingerprint=JSON.stringify(values);
  const old=JSON.parse(sessionStorage.getItem(key)||'null');
  const ref=old?.fingerprint===fingerprint?old.ref:crypto.randomUUID();
  sessionStorage.setItem(key,JSON.stringify({ref,fingerprint}));
  const result=await api(route,{...values,ref,...privateFields});await refresh();sessionStorage.removeItem(key);return result;
}
function resetConsent(){el('accept-offer').checked=false;el('consent-password').value='';el('sign-invoice').disabled=true;}
function consentReady(){el('sign-invoice').disabled=!(el('accept-offer').checked && el('consent-password').value && data);}
el('accept-offer').onchange=consentReady;el('consent-password').oninput=consentReady;
el('funding').oninput=resetConsent;el('bank').onchange=resetConsent;
el('deposit').onsubmit=e=>{e.preventDefault();run(async()=>{
  if(!el('accept-offer').checked)throw Error('Accept the bank offer before signing.');
  const values={owner:el('owner').value,issuer:el('bank').value,cents:cents('funding'),offer:data.offer,accepted:true};
  const password=el('consent-password').value;resetConsent();
  invoice(await submit('invoices',values,{password}));
});};
el('confirm').onclick=()=>run(async()=>{await api('confirm',{ref:selected.ref});await refresh();invoice(data.invoices.find(i=>i.ref===selected.ref));el('message').textContent='Bank credit verified and USDRM issued.';});
el('send').onsubmit=e=>{e.preventDefault();run(async()=>{await submit('send',{owner:el('owner').value,recipient:el('to').value,cents:cents('amount')});el('message').textContent='Payment recorded and node fee credited.';});};
function chooseRail(){el('ach-fields').hidden=el('rail').value!=='US_ACH';el('swift-fields').hidden=!el('ach-fields').hidden;}
el('rail').onchange=chooseRail;
el('payout-profile').onsubmit=e=>{e.preventDefault();run(async()=>{
  const rail=el('rail').value;
  const account={holder:el('holder').value,bank:el('destination-bank').value,currency:'USD',rail,...(rail==='US_ACH'?{routing:el('routing').value,number:el('account-number').value}:{iban:el('iban').value,bic:el('bic').value})};
  showAccount(await api('save-payout-account',{owner:data.wallet,account}));e.target.reset();chooseRail();el('payout-settings').open=false;
  el('message').textContent='Payout account saved.';
});};
function showRedemption(copy,accountVersion){
  redemption={copy,accountVersion};const signed=!!copy.proofDigest,a=copy.account;
  const fields={'Application reference':copy.ref,'Amount to redeem':fmt(copy.cents)+' USDRM','Bank payout':fmt(copy.cents)+' USD',
    'Issuing bank':copy.issuer,'Signing wallet':copy.wallet,'Account holder':a.holder,'Receiving bank':a.bank,
    ...(a.rail==='US_ACH'?{'Routing number':a.routing,'USD account number':a.number}:{IBAN:a.iban,'SWIFT / BIC':a.bic}),
    Status:copy.status,'Public offer':copy.offer.issuer+' · Version '+copy.offer.version,
    ...(signed?{'Signed consent':copy.consent,'Signed in UTC':copy.acceptedAt,'Signature algorithm':copy.algorithm,'Acceptance SHA-256':copy.proofDigest}:{})};
  el('redemption-details').replaceChildren(...Object.entries(fields).flatMap(([k,v])=>[text('dt',k),text('dd',v)]));
  el('redemption-offer').href=copy.offer.path;el('redeem-consent').textContent=copy.consent;
  el('authorize-redemption').reset();el('authorize-redemption').hidden=signed;el('sign-redemption').disabled=true;
  el('redemption-print').hidden=el('redemption-pdf').hidden=!signed;el('redemption-error').textContent='';
  if(!el('redemption-dialog').open)el('redemption-dialog').showModal();
}
el('redeem').onsubmit=e=>{e.preventDefault();run(async()=>{
  if(!payoutAccount)throw Error('Save a USD payout account first.');
  const version=payoutAccount.version,amount=cents('withdraw'),key='dbusd-redemption/'+data.network+'/'+data.wallet;
  const previous=JSON.parse(sessionStorage.getItem(key)||'null');
  const ref=previous?.version===version&&previous.amount===amount?previous.ref:crypto.randomUUID();
  sessionStorage.setItem(key,JSON.stringify({ref,amount,version}));
  const draft=await api('redemption-preview',{owner:data.wallet,cents:amount,accountVersion:version,ref});
  showRedemption(draft,version);
});};
el('authorize-redemption').oninput=()=>{el('sign-redemption').disabled=!(el('redeem-accept').checked&&el('redeem-password').value);};
el('authorize-redemption').onsubmit=e=>{e.preventDefault();run(async()=>{
  const {copy,accountVersion}=redemption,owner=data.wallet,ref=copy.ref,password=el('redeem-password').value,accepted=el('redeem-accept').checked;
  el('redeem-password').value='';el('sign-redemption').disabled=true;
  try{
    await api('redeem',{ref,owner,cents:copy.cents,accountVersion,destination:copy.destination,accepted,offer:copy.offer,password});
    showRedemption(await api('redemption-copy',{owner,ref}));sessionStorage.removeItem('dbusd-redemption/'+data.network+'/'+owner);
    await refresh();el('message').textContent='Bank payout confirmed.';
  }catch(error){el('redemption-error').textContent=error.message;}
});};
el('redemption-pdf').onclick=()=>run(async()=>{
  try{
    const ref=redemption.copy.ref,r=await fetch('redemption-pdf',{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':sessionStorage.getItem('duebyte-session')||''},body:JSON.stringify({owner:data.wallet,ref})});
    if(!r.ok)throw Error((await r.json()).error);
    const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='DueByte-redemption-'+ref+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch(e){el('redemption-error').textContent=e.message;}
});
el('redemption-print').onclick=()=>window.print();
el('redemption-close').onclick=()=>el('redemption-dialog').close();
el('redemption-dialog').addEventListener('close',()=>{redemption=null;el('authorize-redemption').reset();el('redemption-details').replaceChildren();});
el('owner').onchange=()=>{resetConsent();if(data)render();};el('close').onclick=()=>el('invoice').close();el('refresh').onclick=()=>run(refresh);
el('amount').oninput=()=>{let total='';try{total=' · Total debit '+fmt(cents('amount')+data.fee)+' USDRM';}catch{}el('cost').textContent='Network fee · 0.10 USDRM'+total;};
run(refresh);
