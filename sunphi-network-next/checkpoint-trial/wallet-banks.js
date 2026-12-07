// Banking controls in the ordinary Home wallet. Amounts are simulated USD cents.
(()=>{
  const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
  const screen=name=>document.querySelector('[data-screen="'+name+'"]');
  const fmt=c=>(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const names=['Demo Bank 1','Demo Bank 2','Demo Bank 3'];
  const css=el('style');css.textContent='.wallet-bank-controls{display:grid;gap:10px;margin:12px 0 20px;max-width:38rem}.wallet-bank-controls label{display:grid;gap:6px}.wallet-bank-controls select,.wallet-bank-controls input{width:100%}.wallet-bank-actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px}.wallet-bank-controls [type=checkbox]{width:auto}.wallet-bank-dialog{max-width:min(40rem,93vw);max-height:85vh;overflow:auto}.wallet-bank-dialog dd{overflow-wrap:anywhere}.wallet-bank-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:18px}.wallet-bank-grid section{padding:18px}.wallet-bank-dialog::backdrop{background:#000a}';
  document.head.append(css);
  css.append('[data-screen="activity"][data-currency="DBUSD"] #wallet-activity,[data-screen="activity"][data-currency="DBUSD"] .native-payments{display:none!important}');
  function select(values){const s=el('select');for(const v of values)s.add(new Option(v,v));return s;}
  function input(type='text'){const n=el('input');n.type=type;n.autocomplete='off';return n;}
  function field(parent,label,control){const l=el('label',label);l.append(control);parent.append(l);return control;}
  function button(parent,label,fn){
    const b=el('button',label);b.type='button';parent.append(b);
    b.onclick=async()=>{if(b.disabled)return;b.disabled=true;const who=current();try{await fn();}catch(e){if(who===current())message(e.message);}finally{b.disabled=false;}};return b;
  }
  const current=()=>lastStatus?.locked===false?lastStatus.owner:null;
  let state=null,who=null,issuer=names[0],generation=0,pending=null;
  const currency={},bankSelectors=[];
  function message(text){(dialog.open?error:$('notice')).textContent=text;}
  function bankSelector(parent){
    const s=field(parent,'Issuing bank',select(names));bankSelectors.push(s);
    s.onchange=()=>{issuer=s.value;for(const item of bankSelectors)item.value=issuer;invalidate();void refresh();};return s;
  }
  async function call(route,fields={}){
    const requested=current();if(!requested)throw Error('Open your wallet first.');
    const r=await fetch('/wallet-bank/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({owner:requested,issuer,...fields})});
    if(!r.ok){let error;try{error=(await r.json()).error;}catch{}throw Error(error||'Bank operation unavailable.');}
    if(requested!==current())throw Error('The open wallet changed.');
    return r.headers.get('content-type')?.includes('application/pdf')?r.blob():r.json();
  }
  const tab=el('button','Bank deposits');tab.type='button';tab.dataset.tab='bankDeposits';document.querySelector('[data-tab="loans"]').before(tab);
  screens.bankDeposits=['Bank deposits','Preview deposit and redemption documents. These three demonstration banks accept no funds.'];
  const bank=el('div',null,'screen');bank.hidden=true;bank.dataset.screen='bankDeposits';screen('loans').before(bank);tab.onclick=()=>selectTab('bankDeposits');
  const top=el('div',null,'wallet-bank-controls');bank.append(top);bankSelector(top);
  const offer=el('a','Read the bank’s public offer');offer.target='_blank';offer.rel='noopener';top.append(offer);
  const grid=el('div',null,'wallet-bank-grid');bank.append(grid);
  function card(title){const n=el('section');grid.append(n);n.append(el('h2',title));const body=el('div',null,'wallet-bank-controls');n.append(body);return body;}
  const deposit=card('Deposit USD'),funding=field(deposit,'Amount · USD',input());
  button(deposit,'Review deposit invoice',()=>review('invoice',funding));
  const account=card('My USD payout account');account.append(el('p','Use fictional account details.','hint'));
  const holder=field(account,'Account holder',input()),bankName=field(account,'Receiving bank',input()),rail=field(account,'Payment method',select(['US ACH','SWIFT / IBAN']));
  const routing=field(account,'Routing number',input()),number=field(account,'Account number',input()),iban=field(account,'IBAN',input()),bic=field(account,'BIC / SWIFT',input());
  rail.onchange=()=>{routing.parentElement.hidden=number.parentElement.hidden=rail.value!=='US ACH';iban.parentElement.hidden=bic.parentElement.hidden=rail.value==='US ACH';};rail.onchange();
  button(account,'Save payout account',async()=>{await call('account',{account:{holder:holder.value,bank:bankName.value,currency:'USD',...(rail.value==='US ACH'?{rail:'US_ACH',routing:routing.value,number:number.value}:{rail:'SWIFT_IBAN',iban:iban.value,bic:bic.value})}});for(const i of [holder,bankName,routing,number,iban,bic])i.value='';await refresh();message('Payout account saved.');});
  const redeem=card('Redeem DBUSD'),destination=el('p',null,'hint');redeem.append(destination);const withdrawal=field(redeem,'Amount · DBUSD',input());button(redeem,'Review redemption application',()=>review('redeem',withdrawal));
  const docs=card('Invoices and redemption applications');
  function assetSelector(name,title){
    const wrap=el('div',null,'wallet-bank-controls'),s=field(wrap,title,select(['DUBYT','DBUSD']));currency[name]=s;
    const native=name==='send'?$('payment'):name==='receive'?$('receive-address').closest('section'):$('wallet-activity');
    if(name==='activity')$('history-heading').closest('section').classList.add('native-payments');
    (name==='activity'?screen(name).firstElementChild:native).before(wrap);const area=el('section');area.hidden=true;wrap.after(area);
    s.onchange=()=>{invalidate();const dbusd=s.value==='DBUSD';screen(name).dataset.currency=s.value;if(name!=='activity')native.hidden=dbusd;area.hidden=!dbusd;if(dbusd)void refresh();};
    return area;
  }
  const send=assetSelector('send','Payment currency');send.append(el('h2','Send DBUSD'));const sf=el('div',null,'wallet-bank-controls');send.append(sf);bankSelector(sf);
  const to=field(sf,'Recipient public address',input()),payment=field(sf,'Amount · DBUSD',input()),quote=el('p',null,'hint');sf.append(quote);button(sf,'Review payment',()=>review('send',payment));
  const receive=assetSelector('receive','Receiving currency');receive.append(el('h2','Receive DBUSD'),el('p','Your DueByte receiving address. DBUSD transfers will be available when an issuing bank connects.'));const address=el('p',null,'address');receive.append(address);button(receive,'Copy address',()=>navigator.clipboard.writeText(address.textContent));
  const activity=assetSelector('activity','Activity currency');activity.append(el('h2','Wallet activity'));
  const saved=el('details'),savedTitle=el('summary','Open a saved bank receipt');saved.append(savedTitle);activity.append(saved);
  const receiptFile=field(saved,'Receipt file',input('file'));receiptFile.accept='.json,application/json';
  receiptFile.onchange=async()=>{
    const file=receiptFile.files[0],owner=current();receiptFile.value='';if(!file)return;
    try{
      if(file.size>32000)throw Error('Receipt exceeds the file size limit.');
      const packet=JSON.parse(await file.text()),body=packet.body;
      if(owner!==current())return;
      if(packet.example===true){
        const recorded=await call('receipt',{issuer:packet.issuer,kind:'example',ref:packet.ref});
        if(JSON.stringify(packet)!==JSON.stringify(recorded))throw Error('This file does not match an example receipt.');
        return openReceipt(recorded);
      }
      if(body?.domain!=='DUEBYTE_HOME_BANK_DOCUMENT_PREVIEW_V1'||!names.includes(body.issuer))throw Error('Select a saved DBUSD receipt.');
      const entry={issuer:body.issuer,kind:body.kind,ref:body.ref},recorded=await call('receipt',entry);
      if(packet.signature!==recorded.packet.signature||packet.publicKey!==recorded.packet.publicKey||packet.algorithm!==recorded.packet.algorithm||
         JSON.stringify(body)!==JSON.stringify(recorded.packet.body))throw Error('This file does not match the recorded signed receipt.');
      await openReceipt(entry);
    }catch(e){if(owner===current())message(e.message);}
  };
  const filterBox=el('div',null,'wallet-bank-controls');activity.append(filterBox);const search=field(filterBox,'Search activity',input());search.placeholder='Operation, amount, bank or transaction';const rows=el('ul');rows.className=$('activity-feed').className;activity.append(rows);search.oninput=drawHistory;
  const dialog=el('dialog',null,'wallet-bank-dialog');document.body.append(dialog);const title=el('h2'),detail=el('dl'),confirm=el('div',null,'wallet-bank-controls'),actions=el('div',null,'wallet-bank-actions'),error=el('p');error.setAttribute('role','status');dialog.append(title,detail,confirm,error,actions);
  function invalidate(){if(dialog.open)dialog.close();pending=null;}
  dialog.onclose=()=>{confirm.replaceChildren();detail.replaceChildren();actions.replaceChildren();pending=null;};
  function modal(label,fields){
    title.textContent=label;detail.replaceChildren();confirm.replaceChildren();actions.replaceChildren();error.textContent='';
    for(const [key,v] of Object.entries(fields))detail.append(el('dt',key),el('dd',v));
    button(actions,'Close',()=>dialog.close());if(!dialog.open)dialog.showModal();
  }
  function amount(i){assertReady();if(!/^\d{1,7}(\.\d{1,2})?$/.test(i.value.trim()))throw Error('Enter a positive amount with up to two decimal places.');const [whole,fraction='']=i.value.trim().split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!cents||cents>100000000)throw Error('Enter an amount from 0.01 to 1,000,000.00.');return cents;}
  function assertReady(){if(!state||state.owner!==current()||state.offer.issuer!==issuer)throw Error('Wait for this wallet’s bank data.');}
  function download(blob,name){const a=el('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);}
  async function review(kind,i){
    const cents=amount(i),bankName=issuer,recipient=to.value.trim(),version=state.account?.version;
    if(kind==='send'){
      const p=await call('payment-preview',{recipient,cents});
      modal('Review DBUSD payment',{'Issuing bank':p.issuer,Sender:p.sender,Recipient:p.recipient,Amount:fmt(p.cents)+' DBUSD','Available balance':'0.00 DBUSD',Status:'Sending is unavailable until a bank issues DBUSD.'});return;
    }
    const account=kind==='redeem'&&version?await call('redemption-preview',{version}):null;
    const label=kind==='invoice'?'Deposit payment invoice':'DBUSD redemption application';
    const units=kind==='invoice'?'USD':'DBUSD';
    modal(label,{'Issuing bank':issuer,Amount:fmt(cents)+' '+units,Wallet:current(),...(account?{'Account holder':account.holder,'Receiving bank':account.bank,...(account.iban?{IBAN:account.iban,BIC:account.bic}:{'Routing number':account.routing,'Account number':account.number})}:kind==='redeem'?{'USD payout account':destination.textContent}:{}),Status:'Local draft · Not submitted to a bank'});
    if(kind==='redeem'&&!version){button(actions,'Set payout account',()=>{dialog.close();holder.focus();});return;}
    let accepted,password;
    if(kind!=='send'){const link=el('a','Read the public offer of '+issuer);link.href=state.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);accepted=field(confirm,'I accept the selected bank’s public offer.',input('checkbox'));password=field(confirm,'Current wallet password',input('password'));}
    const fingerprint=JSON.stringify([current(),issuer,kind,cents,kind==='send'?recipient:null,kind==='redeem'?version:null]);
    const retryKey='wallet-bank-retry/'+current()+'/'+kind,old=JSON.parse(sessionStorage.getItem(retryKey)||'null');
    const ref=old?.fingerprint===fingerprint?old.ref:crypto.randomUUID();pending=ref;
    button(actions,kind==='invoice'?'Sign and save demo invoice':'Sign and save local draft',async()=>{
      assertReady();if(pending!==ref||issuer!==bankName)throw Error('Review the operation again.');
      if(accepted&&!accepted.checked)throw Error('Accept the offer before signing.');
      sessionStorage.setItem(retryKey,JSON.stringify({ref,fingerprint}));
      await call(kind,{ref,cents,recipient,version,accepted:!!accepted?.checked,password:password?.value,offer:state.offer.sha256});
      if(password)password.value='';sessionStorage.removeItem(retryKey);i.value='';await refresh();await openReceipt({kind,issuer:bankName,ref});
    });
  }
  const labels={invoice:'Deposit invoice',example:'Test transfer',redeem:'Redemption application'};
  async function openReceipt(entry){
    const {issuer,kind,ref}=entry;const e=await call('receipt',{issuer,kind,ref});
    if(kind==='example'){
      modal('Test transfer receipt',{'Example ID':ref,'Issuing bank':issuer,Direction:e.direction,Amount:fmt(e.cents)+' DBUSD',Sender:e.sender,Recipient:e.recipient,'Example network fee':fmt(e.fee)+' DBUSD',Status:'Illustration only · No transfer or block'});
      button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));return;
    }
    const b=e.packet.body;
    const copy=kind==='redeem'?await call('application',{issuer,ref}):null;
    modal(labels[kind]+' receipt',{'Issuing bank':issuer,Amount:fmt(e.cents)+' '+(kind==='invoice'?'USD':'DBUSD'),'Document ID':ref,Wallet:e.owner,...(copy?{'Account holder':copy.account.holder,'Receiving bank':copy.account.bank,...(copy.account.iban?{IBAN:copy.account.iban,BIC:copy.account.bic}:{'Routing number':copy.account.routing,'Account number':copy.account.number}),Consent:copy.consent}:{}),Signed:b.at,Algorithm:e.packet.algorithm,Status:'Local draft · Not submitted to a bank'});
    if(b.offer){const link=el('a','Read the accepted public offer');link.href=b.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);}
    button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e.packet,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));
    if(['invoice','redeem'].includes(kind))button(actions,'Download printable PDF',async()=>download(await call(kind==='invoice'?'invoice-pdf':'redemption-pdf',{ref,issuer}),'DueByte-'+ref+'.pdf'));
  }
  function listRow(parent,e){
    const li=el(parent===rows?'li':'div',null,'wallet-bank-actions'),info=el('div');info.style.flex='1';
    info.append(el('strong',labels[e.kind]),el('p',(e.direction?e.direction+' · ':'')+fmt(e.cents)+' '+(e.kind==='invoice'?'USD':'DBUSD')+' · '+e.issuer));li.append(info);button(li,'Open receipt',()=>openReceipt(e));parent.append(li);
  }
  function drawHistory(){rows.replaceChildren();if(!state)return;const query=search.value.toLowerCase().trim();for(const e of state.history)if([labels[e.kind],e.issuer,e.ref,fmt(e.cents),e.owner,e.recipient].join(' ').toLowerCase().includes(query))listRow(rows,e);if(!rows.children.length)rows.append(el('li',query?'No matching operations.':'No DBUSD operations yet.'));}
  function draw(){
    const s=state;address.textContent=current()||'—';offer.href='/wallet-bank/offer/'+(names.indexOf(issuer)+1);
    let row=$('asset-cards').querySelector('[data-asset=DBUSD]');const native=$('asset-cards').querySelector('[data-asset=DUBYT]');
    if(!row&&native){row=el('tr');row.dataset.asset='DBUSD';row.append(el('th','DBUSD'),el('td'),el('td','Awaiting bank issuance'),el('td'));native.after(row);}
    if(row){row.children[1].textContent=s?'0.00':'—';row.children[3].textContent=current()||'—';}
    quote.textContent='Available · 0.00 DBUSD. No issuing bank is connected.';
    destination.textContent=s?.account?s.account.bank+' · ending '+s.account.ending:'Save a USD payout account to redeem.';
    docs.replaceChildren();for(const e of s?.documents||[])if(e.issuer===issuer)listRow(docs,e);if(!docs.children.length)docs.append(el('p','No documents for this bank yet.'));
    drawHistory();drawRewards();
  }
  function drawRewards(){
    function annotate(parent,text){let p=parent.querySelector('.bank-fee-value');if(!p){p=el('span',null,'bank-fee-value');p.style.display='block';parent.append(p);}p.textContent=text;}
    for(const n of $('wallet-rewards').querySelectorAll('dl>div'))annotate(n,'0.00 DBUSD');
    for(const card of $('nodes-list').querySelectorAll('[data-node]'))for(const metric of card.querySelectorAll('[data-reward]')){
      annotate(metric,'0.00 DBUSD');
    }
  }
  async function refresh(){const gen=++generation,owner=current();if(!owner)return;try{const s=await call('state');if(gen===generation&&owner===current()){state=s;draw();}}catch(e){if(gen===generation&&owner===current()){state=null;draw();message(e.message);}}}
  window.walletBankStatus=()=>{const owner=current();if(owner!==who){who=owner;generation++;invalidate();state=null;
    for(const n of [holder,bankName,routing,number,iban,bic,withdrawal,payment,funding,search,to])n.value='';
    issuer=names[0];for(const s of bankSelectors)s.value=issuer;
    for(const s of Object.values(currency)){s.value='DUBYT';s.onchange();}draw();if(owner)void refresh();}};
  new MutationObserver(()=>{if(!$('asset-cards').querySelector('[data-asset=DBUSD]'))draw();}).observe($('asset-cards'),{childList:true});
  new MutationObserver(drawRewards).observe($('nodes-list'),{childList:true});
  document.addEventListener('click',e=>{if(current()&&e.target.closest('[data-tab],[data-go]'))void refresh();});
  window.walletBankStatus();
})();
