// Banking controls in the ordinary Home wallet. Amounts are simulated USD cents.
(()=>{
  const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
  const screen=name=>document.querySelector('[data-screen="'+name+'"]');
  const fmt=c=>(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const names=['Demo Bank 1','Demo Bank 2','Demo Bank 3'];
  const css=el('style');css.textContent=`
    .wallet-bank-controls{display:grid;gap:12px;margin:12px 0 20px;max-width:38rem}
    .wallet-bank-controls label{display:grid;gap:6px}
    .wallet-bank-controls select,.wallet-bank-controls input{width:100%}
    .wallet-bank-controls input::placeholder{color:var(--muted);font-weight:400;opacity:1}
    .wallet-bank-actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
    [data-screen=bankDeposits]{--bank-pad:clamp(16px,2vw,24px);max-width:72rem}
    .wallet-bank-issuer,.wallet-bank-grid>section{border:1px solid var(--border);border-radius:4px;background:var(--surface)}
    .wallet-bank-issuer{display:flex;flex-wrap:wrap;align-items:end;gap:12px 24px;margin:0 0 20px;padding:var(--bank-pad)}
    .wallet-bank-issuer .bank-select-field{flex:1 1 17rem;max-width:32rem}
    .wallet-bank-issuer a{margin-bottom:8px}
    .wallet-bank-issuer a,.wallet-bank-dialog a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
    .wallet-bank-issuer a:hover,.wallet-bank-dialog a:hover{color:var(--accent)}
    .wallet-bank-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
    .wallet-bank-grid>section{display:grid;grid-template-columns:minmax(13rem,28%) minmax(0,1fr);padding:0;margin:0}
    html:root body:not(.consumer) .wallet-bank-grid>section>h2{padding:var(--bank-pad);margin:0;border-inline-end:1px solid var(--border);background:var(--section);font-size:15px;line-height:1.45;font-weight:550}
    [data-screen=bankDeposits],dialog.wallet-bank-dialog{font-weight:400}
    html:root body [data-screen=bankDeposits] :is(label,input,button),html:root body .wallet-bank-dialog :is(label,input,button,a){font-weight:400}
    html:root body .wallet-bank-dialog>h2{margin:0;font-size:18px;font-weight:550;line-height:1.4}
    .wallet-bank-grid .wallet-bank-controls{padding:var(--bank-pad);margin:0;max-width:none;min-width:0}
    .wallet-bank-grid .wallet-bank-controls>button{justify-self:start;max-width:100%;white-space:normal}
    .wallet-bank-grid .wallet-bank-controls>p{margin:0}
    .wallet-bank-grid .bank-account-fields{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:18px;align-items:start}
    .bank-account-fields>:is(p,.bank-select-field,button){grid-column:1/-1}
    .bank-select-field{display:grid;gap:6px;min-width:0}
    .bank-select-field .theme-select,.wallet-bank-grid label>input{margin:0}
    .wallet-bank-grid label[hidden]{display:none}
    @media(max-width:700px){
      .wallet-bank-grid>section,.wallet-bank-grid .bank-account-fields{grid-template-columns:minmax(0,1fr)}
      html:root body:not(.consumer) .wallet-bank-grid>section>h2{border-inline-end:0;border-bottom:1px solid var(--border)}
    }
    dialog.wallet-bank-dialog{width:min(48rem,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:88vh;overflow:auto}
    .wallet-bank-dialog::backdrop{background:#000a}
    .wallet-bank-dialog .bank-document{width:100%;table-layout:fixed;border-collapse:collapse;margin:16px 0;color:var(--ink);font-size:13px;line-height:1.5}
    .bank-document th,.bank-document td{padding:10px 12px;border:1px solid var(--border);vertical-align:top;text-align:left;overflow-wrap:anywhere}
    .bank-document th{width:36%;background:var(--section);color:var(--muted);font-weight:400}
    .bank-document td{background:var(--surface);font-weight:400}
    .bank-document .document-amount{text-align:right;font-variant-numeric:tabular-nums}
    .bank-document .document-total{font-weight:600}
    .bank-document .document-id{font-family:ui-monospace,Consolas,monospace;font-size:.92em}
    .wallet-bank-dialog .wallet-bank-controls{max-width:none}
    .wallet-bank-dialog .wallet-bank-controls:empty,.wallet-bank-dialog [role=status]:empty{display:none}
    .wallet-bank-dialog label.bank-consent{display:flex;align-items:center;gap:10px}
    .wallet-bank-dialog label.bank-consent input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;margin:0}
    .wallet-bank-dialog .wallet-bank-actions{border-top:1px solid var(--border);padding-top:16px;margin-top:16px}
    @media(max-width:540px){
      html:root body:not(.consumer) dialog.wallet-bank-dialog{padding:16px}
      .wallet-bank-dialog .bank-document{display:block;font-size:12px;border:1px solid var(--border)}
      .bank-document tbody{display:block}
      .bank-document tr{display:grid;grid-template-columns:minmax(7.5rem,36%) minmax(0,1fr)}
      .bank-document tr+tr{border-top:1px solid var(--border)}
      .bank-document th,.bank-document td{width:auto;min-width:0;padding:7px 8px;border:0}
      .bank-document tr:not(.document-wide) th{border-right:1px solid var(--border)}
      .bank-document .document-wide{grid-template-columns:minmax(0,1fr)}
      .bank-document .document-wide th{padding-bottom:0;background:var(--surface)}
      .bank-document .document-wide td{padding-top:3px}
    }
  `;
  document.head.append(css);
  css.append('[data-screen="activity"][data-currency="DBUSD"] #wallet-activity,[data-screen="activity"][data-currency="DBUSD"] .native-payments{display:none!important}');
  function select(values){const s=el('select');for(const v of values)s.add(new Option(v,v));return s;}
  function input(type='text',placeholder=''){const n=el('input');n.type=type;n.autocomplete='off';if(placeholder)n.placeholder=placeholder;return n;}
  const bankSelects=[];
  function field(parent,label,control){
    const l=el('label',label);
    if(control.tagName==='SELECT'){
      control.id='wallet-bank-select-'+bankSelects.length;l.htmlFor=control.id;
      const group=el('div',null,'bank-select-field');group.append(l,control);parent.append(group);bankSelects.push(control);
    }else{l.append(control);parent.append(l);}
    return control;
  }
  function choose(control,value){
    if(control.value===value)return;
    control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));
  }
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
    s.onchange=()=>{if(issuer===s.value)return;issuer=s.value;for(const item of bankSelectors)choose(item,issuer);invalidate();state=null;draw();void refresh();};return s;
  }
  async function call(route,fields={}){
    const requested=current();if(!requested)throw Error('Open your wallet first.');
    const r=await fetch('/wallet-bank/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({owner:requested,issuer,...fields})});
    if(!r.ok){let error;try{error=(await r.json()).error;}catch{}throw Error(error||'Bank operation unavailable.');}
    if(requested!==current())throw Error('The open wallet changed.');
    return r.headers.get('content-type')?.includes('application/pdf')?r.blob():r.json();
  }
  const tab=document.querySelector('[data-tab="loans"]');
  tab.replaceChildren(tab.querySelector('.nav-icon'),document.createTextNode('Bank deposits'));tab.dataset.tab='bankDeposits';
  screens.bankDeposits=['Bank deposits','Choose a demo bank to prepare documents. All drafts stay on this device.'];
  const bank=el('div',null,'screen');bank.hidden=true;bank.dataset.screen='bankDeposits';screen('loans').before(bank);tab.onclick=()=>selectTab('bankDeposits');
  const top=el('div',null,'wallet-bank-issuer');bank.append(top);bankSelector(top);
  const offer=el('a','Read the bank’s public offer');offer.target='_blank';offer.rel='noopener';top.append(offer);
  const grid=el('div',null,'wallet-bank-grid');bank.append(grid);
  function card(title){const n=el('section');grid.append(n);n.append(el('h2',title));const body=el('div',null,'wallet-bank-controls');n.append(body);return body;}
  const deposit=card('Deposit USD');deposit.append(el('p','Enter an amount to preview a demo invoice. No funds are collected.','hint'));
  const funding=field(deposit,'Amount · USD',input('text','0.00'));funding.inputMode='decimal';
  button(deposit,'Review deposit invoice',()=>review('invoice',funding));
  const account=card('My USD payout account');account.classList.add('bank-account-fields');
  const accountHint=el('p',null,'hint');account.append(accountHint);
  const holder=field(account,'Account holder',input('text','Name on the account')),bankName=field(account,'Receiving bank',input('text','Bank name')),rail=field(account,'Payment method',select(['US ACH','SWIFT / IBAN']));
  const routing=field(account,'Routing number',input('text','9 digits')),number=field(account,'Account number',input('text','Include leading zeros')),iban=field(account,'IBAN',input('text','IBAN with country code')),bic=field(account,'BIC / SWIFT',input('text','8 or 11 characters'));
  rail.onchange=()=>{routing.parentElement.hidden=number.parentElement.hidden=rail.value!=='US ACH';iban.parentElement.hidden=bic.parentElement.hidden=rail.value==='US ACH';};rail.onchange();
  button(account,'Save payout account',async()=>{await call('account',{account:{holder:holder.value,bank:bankName.value,currency:'USD',...(rail.value==='US ACH'?{rail:'US_ACH',routing:routing.value,number:number.value}:{rail:'SWIFT_IBAN',iban:iban.value,bic:bic.value})}});for(const i of [holder,bankName,routing,number,iban,bic])i.value='';await refresh();message('Payout account saved.');});
  const redeem=card('Redeem DBUSD'),destination=el('p',null,'hint');redeem.append(destination);const withdrawal=field(redeem,'Amount · DBUSD',input('text','0.00'));withdrawal.inputMode='decimal';button(redeem,'Review redemption application',()=>review('redeem',withdrawal));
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
  const to=field(sf,'Recipient public address',input('text','DueByte wallet address')),payment=field(sf,'Amount · DBUSD',input('text','0.00')),quote=el('p',null,'hint');payment.inputMode='decimal';sf.append(quote);button(sf,'Review payment',()=>review('send',payment));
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
  const dialog=el('dialog',null,'wallet-bank-dialog');document.body.append(dialog);
  const title=el('h2'),table=el('table',null,'bank-document'),detail=table.createTBody();
  title.id='bank-document-title';dialog.setAttribute('aria-labelledby',title.id);table.setAttribute('aria-labelledby',title.id);
  const confirm=el('div',null,'wallet-bank-controls'),actions=el('div',null,'wallet-bank-actions'),error=el('p');
  error.setAttribute('role','status');dialog.append(title,table,confirm,error,actions);
  function invalidate(){if(dialog.open)dialog.close();pending=null;}
  dialog.onclose=()=>{confirm.replaceChildren();detail.replaceChildren();actions.replaceChildren();pending=null;};
  function modal(label,fields){
    title.textContent=label;detail.replaceChildren();confirm.replaceChildren();actions.replaceChildren();error.textContent='';
    for(const [key,v] of Object.entries(fields)){
      const row=detail.insertRow(),label=el('th',key),value=el('td',v);
      label.scope='row';
      if(['Amount','Network fee','Available balance'].includes(key))value.classList.add('document-amount');
      if(key==='Amount')value.classList.add('document-total');
      if(['Wallet','Document ID','Example ID','IBAN','BIC','Routing number','Account number'].includes(key))value.classList.add('document-id');
      if(['Wallet','Status','Document ID','Consent'].includes(key)||String(v).length>28)row.classList.add('document-wide');
      row.append(label,value);
    }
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
    if(issuer!==bankName)return;
    modal(label,{'Issuing bank':issuer,Amount:fmt(cents)+' '+units,Wallet:current(),...(account?{'Account holder':account.holder,'Receiving bank':account.bank,...(account.iban?{IBAN:account.iban,BIC:account.bic}:{'Routing number':account.routing,'Account number':account.number})}:kind==='redeem'?{'USD payout account':'No payout account saved'}:{}),Status:'Local draft · Not submitted to a bank'});
    if(kind==='redeem'&&!version){button(actions,'Set payout account',()=>{dialog.close();holder.focus();});return;}
    let accepted,password;
    if(kind!=='send'){const link=el('a','Read the public offer of '+issuer);link.href=state.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);accepted=input('checkbox');const consent=el('label',null,'bank-consent');consent.append(accepted,document.createTextNode('I accept the public offer of '+issuer+'.'));confirm.append(consent);password=field(confirm,'Current wallet password',input('password','Enter wallet password'));}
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
      modal('Test transfer receipt',{'Example ID':ref,'Issuing bank':issuer,Direction:e.direction,Amount:fmt(e.cents)+' DBUSD',Sender:e.sender,Recipient:e.recipient,'Network fee':fmt(e.fee)+' DBUSD',Status:'Illustration only · No transfer or block'});
      button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));return;
    }
    const b=e.packet.body;
    const copy=kind==='redeem'?await call('application',{issuer,ref}):null;
    modal(labels[kind]+' receipt',{'Issuing bank':issuer,Amount:fmt(e.cents)+' '+(kind==='invoice'?'USD':'DBUSD'),'Document ID':ref,Wallet:e.owner,...(copy?{'Account holder':copy.account.holder,'Receiving bank':copy.account.bank,...(copy.account.iban?{IBAN:copy.account.iban,BIC:copy.account.bic}:{'Routing number':copy.account.routing,'Account number':copy.account.number}),Consent:copy.consent}:{}),Signed:b.at,Algorithm:e.packet.algorithm,Status:'Local draft · Not submitted to a bank'});
    if(b.offer){const link=el('a','Read the accepted public offer of '+b.issuer);link.href=b.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);}
    button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e.packet,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));
    if(['invoice','redeem'].includes(kind))button(actions,'Download printable PDF',async()=>download(await call(kind==='invoice'?'invoice-pdf':'redemption-pdf',{ref,issuer}),'DueByte-'+ref+'.pdf'));
  }
  function listRow(parent,e){
    const li=el(parent===rows?'li':'div',null,'wallet-bank-actions'),info=el('div');info.style.flex='1';
    info.append(el('strong',labels[e.kind]),el('p',(e.direction?e.direction+' · ':'')+fmt(e.cents)+' '+(e.kind==='invoice'?'USD':'DBUSD')+' · '+e.issuer));li.append(info);button(li,'Open receipt',()=>openReceipt(e));parent.append(li);
  }
  function drawHistory(){rows.replaceChildren();if(!state)return;const query=search.value.toLowerCase().trim();for(const e of state.history)if([labels[e.kind],e.issuer,e.ref,fmt(e.cents),e.owner,e.recipient].join(' ').toLowerCase().includes(query))listRow(rows,e);if(!rows.children.length)rows.append(el('li',query?'No matching operations.':'No DBUSD operations yet.'));}
  function draw(){
    const s=state;address.textContent=current()||'—';offer.href='/wallet-bank/offer/'+(names.indexOf(issuer)+1);offer.textContent='Read the public offer of '+issuer;
    let row=$('asset-cards').querySelector('[data-asset=DBUSD]');const native=$('asset-cards').querySelector('[data-asset=DUBYT]');
    if(!row&&native){
      row=el('tr');row.dataset.asset='DBUSD';const wrap=el('div',null,'asset-address'),cell=el('td',null,'asset-address-cell'),name=el('th','DBUSD','asset-name');name.scope='row';
      wrap.append(el('p',null,'address'));cell.append(wrap);row.append(name,el('td',null,'asset-amount'),el('td','Awaiting bank issuance','asset-status'),cell);native.after(row);
    }
    if(row){row.children[1].textContent=s?'0.00':'—';row.querySelector('.address').textContent=current()||'—';}
    quote.textContent='Available · 0.00 DBUSD. No issuing bank is connected.';
    const savedAccount=s?.account?s.account.bank+' · ending '+s.account.ending:null;
    accountHint.textContent=savedAccount?'Saved account: '+savedAccount+'. Enter new details to replace it.':'Save fictional account details for your redemption drafts.';
    destination.textContent=savedAccount?'Payout to '+savedAccount+'. Review the application before signing.':'You can preview an application now. Save a payout account before signing.';
    docs.replaceChildren();for(const e of s?.documents||[])if(e.issuer===issuer)listRow(docs,e);if(!docs.children.length)docs.append(el('p','Documents you sign for '+issuer+' will appear here.','hint'));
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
    issuer=names[0];for(const s of bankSelectors)choose(s,issuer);
    for(const s of Object.values(currency))choose(s,'DUBYT');draw();if(owner)void refresh();}};
  new MutationObserver(()=>{if(!$('asset-cards').querySelector('[data-asset=DBUSD]'))draw();}).observe($('asset-cards'),{childList:true});
  new MutationObserver(drawRewards).observe($('nodes-list'),{childList:true});
  document.addEventListener('click',e=>{if(current()&&e.target.closest('[data-tab],[data-go]'))void refresh();});
  bankSelects.forEach(enhanceWalletSelect);
  window.walletBankStatus();
})();
