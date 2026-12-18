// Banking controls in the ordinary Home wallet. Amounts are simulated USD cents.
(()=>{
  // Keep protocol values, ids and signed directions unchanged.
  const symbol=v=>v==='USDB'||v==='DBUSD'?'USDRM':v;
  const directionLabel=v=>v.split('/').map(symbol).join('/');
  const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
  const screen=name=>document.querySelector('[data-screen="'+name+'"]');
  const fmt=c=>(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const issuer='Demo Bank 1';
  const css=el('style');css.textContent=`
    .wallet-bank-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:12px 0 20px}
    .wallet-bank-controls>button{justify-self:start;max-width:100%;white-space:normal}
    .wallet-bank-controls label{display:grid;gap:6px}
    .wallet-bank-controls select,.wallet-bank-controls input{width:100%}
    .wallet-bank-controls input::placeholder{color:var(--muted);font-weight:400;opacity:1}
    .wallet-bank-actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
    .bank-receive-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px}
    .bank-receive-row>p{margin:0;max-width:100%}
    .bank-receive-row>.address{overflow-wrap:anywhere}
    .exchange-check{display:flex;align-items:center;gap:10px;margin:12px 0}
    .exchange-check input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;margin:0}
    .exchange-check+small{display:block;color:var(--muted)}
    .exchange-activation,.bank-tasks{display:flex;gap:10px 14px;align-items:center;flex-wrap:wrap;margin:12px 0}
    .exchange-activation .create-exchange,.bank-tasks button[aria-pressed=true]{border-color:var(--accent);font-weight:600}
    .exchange-activation .exchange-status{color:var(--success)}
    .exchange-management>summary{cursor:pointer;padding:12px 0;font-weight:600}
    .exchange-management[hidden],.wallet-bank-grid>section[hidden]{display:none!important}
    .wallet-bank-issuer,.wallet-bank-grid>section{padding:16px;border:1px solid var(--border);border-radius:4px;background:var(--surface)}
    .wallet-bank-issuer{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:0 0 16px}
    .wallet-bank-issuer h2,.issuer-record,.issuer-record dd{margin:0}
    .issuer-record{display:grid;grid-template-columns:minmax(8rem,32%) minmax(0,1fr);font-size:14px;line-height:1.5}
    .issuer-record dt,.issuer-record dd{border-bottom:1px solid var(--border);padding:8px 0;overflow-wrap:anywhere}
    .issuer-record dt{color:var(--muted);padding-right:16px}
    .wallet-bank-issuer a{justify-self:start}
    .wallet-bank-issuer a,.wallet-bank-dialog a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
    .wallet-bank-issuer a:hover,.wallet-bank-dialog a:hover{color:var(--accent)}
    .wallet-bank-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
    .wallet-bank-grid>section{margin:0}
    html:root body:not(.consumer) .wallet-bank-grid>section>h2{margin:0 0 12px;font-weight:550}
    [data-screen=bankDeposits],dialog.wallet-bank-dialog{font-weight:400}
    html:root body [data-screen=bankDeposits] :is(label,input,button),html:root body .wallet-bank-dialog :is(label,input,button,a){font-weight:400}
    .wallet-bank-grid .wallet-bank-controls{margin:0}
    .wallet-bank-grid .wallet-bank-controls>p{margin:0}
    .bank-select-field{display:grid;gap:6px;min-width:0}
    .bank-select-field .theme-select,.wallet-bank-grid label>input{margin:0}
    .wallet-bank-grid label[hidden]{display:none}
    .wallet-bank-dialog .bank-document{width:100%;table-layout:fixed;border-collapse:collapse;margin:16px 0;color:var(--ink);font-size:13px;line-height:1.5}
    .bank-document th,.bank-document td{padding:10px 12px;border:1px solid var(--dialog-line);vertical-align:top;text-align:left;overflow-wrap:anywhere}
    .bank-document th{width:36%;background:var(--dialog-label);color:var(--muted);font-weight:400}
    .bank-document td{background:var(--dialog-value);font-weight:400}
    .bank-document .document-amount{text-align:right;font-variant-numeric:tabular-nums}
    .bank-document .document-total{font-weight:600}
    .bank-document .document-id{font-family:ui-monospace,Consolas,monospace;font-size:.92em}
    .wallet-bank-dialog .wallet-bank-controls:empty,.wallet-bank-dialog [role=status]:empty{display:none}
    .wallet-bank-dialog label.bank-consent{display:flex;align-items:center;gap:10px}
    .wallet-bank-dialog label.bank-consent input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;margin:0}
    @media(max-width:540px){
      .wallet-bank-dialog .bank-document{display:block;font-size:12px;border:1px solid var(--dialog-line)}
      .bank-document tbody{display:block}
      .bank-document tr{display:grid;grid-template-columns:minmax(7.5rem,36%) minmax(0,1fr)}
      .bank-document tr+tr{border-top:1px solid var(--dialog-line)}
      .bank-document th,.bank-document td{width:auto;min-width:0;padding:7px 8px;border:0}
      .bank-document tr:not(.document-wide) th{border-right:1px solid var(--dialog-line)}
      .bank-document .document-wide{grid-template-columns:minmax(0,1fr)}
      .bank-document .document-wide th{padding-bottom:0;background:var(--dialog-value)}
      .bank-document .document-wide td{padding-top:3px}
    }
  `;
  document.head.append(css);
  css.append('[data-screen="activity"][data-currency="DBUSD"] #wallet-activity,[data-screen="activity"][data-currency="DBUSD"] .native-payments{display:none!important}');
  function select(values){const s=el('select');for(const v of values)s.add(new Option(symbol(v),v));return s;}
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
  let state=null,who=null,generation=0,pending=null,bankWallet=null;
  const currency={};
  function message(text){(dialog.open?error:$('notice')).textContent=text;}
  function issuingBankRecord(parent){
    const heading=el('h2','USDRM issuing bank');
    heading.id='usdb-bank-record-title';
    const record=el('dl',null,'issuer-record');
    record.setAttribute('aria-labelledby',heading.id);
    for(const [label,value] of [
      ['Registered bank name','Not designated'],
      ['Reserve currency','USD'],
      ['Deposit and redemption','Handled by the same issuing bank'],
      ['Bank API','Not connected'],
      ['Document environment','Test · '+issuer]
    ])record.append(el('dt',label),el('dd',value));
    parent.append(heading,record);
  }
  async function call(route,fields={}){
    const requested=current();if(!requested)throw Error('Open your wallet first.');
    const bankContext=route==='payment-preview'||route.startsWith('exchange-')?{}:{issuer};
    const r=await fetch('/wallet-bank/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({owner:requested,...bankContext,...fields})});
    if(!r.ok){let error;try{error=(await r.json()).error;}catch{}throw Error(error||'Bank operation unavailable.');}
    if(requested!==current())throw Error('The open wallet changed.');
    return r.headers.get('content-type')?.includes('application/pdf')?r.blob():r.json();
  }
  const bank=document.createDocumentFragment();
  const drawCompany=(()=>{
  const companyPanel=el('section',null,'wallet-bank-controls'),companyAddress='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';
  companyPanel.classList.add('company-issue');
  css.append('.company-issue{padding:16px}.company-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:12px 16px}.company-issue details{padding:12px 16px}.company-issue summary{cursor:pointer}.company-issue input:focus-visible{outline:1px solid var(--accent);outline-offset:1px}.company-issue .wallet-bank-actions{align-items:end;margin:12px 0}.company-issue .wallet-bank-actions label{flex:1 1 10rem}');
  companyPanel.append(el('h2','Credit USDRM from company reserves'));
  const companyStatus=el('p'),step=el('p'),depositForm=el('details'),form=el('div',null,'company-form');
  step.setAttribute('role','status');
  depositForm.append(el('summary','1. Declare USD held in reserve'),form);
  const companyInputs={};
  for(const [name,label,type] of [['holder','Account holder','text'],['bank','Reserve bank','text'],['account','USD account number or IBAN','text'],['posting','Bank posting reference','text'],['valueDate','Value date (MM/DD/YYYY)','text'],['cents','Reserved amount in USD','text']]){
    companyInputs[name]=field(form,label,input(type,''));companyInputs[name].maxLength=160;
  }
  const dateText=companyInputs.valueDate;
  dateText.placeholder='MM/DD/YYYY';dateText.maxLength=10;
  function isoValueDate(report=true){
    const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateText.value.trim());
    const iso=m&&m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');
    const time=iso?Date.parse(iso+'T00:00:00Z'):NaN;
    if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==iso){
      if(!report)return '';
      dateText.setCustomValidity('Enter a valid date in MM/DD/YYYY format.');dateText.reportValidity();dateText.focus();throw Error(dateText.validationMessage);
    }
    dateText.value=iso.slice(5,7)+'/'+iso.slice(8,10)+'/'+iso.slice(0,4);return iso;
  }
  dateText.oninput=()=>dateText.setCustomValidity('');
  const dateRow=el('div',null,'company-date'),datePick=input('date',''),calendar=el('button','▦');
  calendar.type='button';calendar.setAttribute('aria-label','Choose value date');calendar.title='Choose value date';
  const dateLabel=dateText.parentElement,dateGroup=el('div',null,'company-date-field');dateText.id='company-value-date';dateLabel.htmlFor=dateText.id;
  dateLabel.replaceWith(dateGroup);dateGroup.append(dateLabel,dateRow);dateRow.append(dateText,calendar,datePick);datePick.tabIndex=-1;datePick.setAttribute('aria-hidden','true');
  datePick.onchange=()=>{if(datePick.value){const [y,m,d]=datePick.value.split('-');dateText.value=m+'/'+d+'/'+y;dateText.setCustomValidity('');}};
  calendar.onclick=()=>{datePick.value=isoValueDate(false);datePick.showPicker();};
  const issueLine=el('div',null,'company-credit-line'),history=el('details'),list=el('div'),pager=el('div',null,'wallet-bank-actions');
  const amountLabel=el('label','Amount to credit'),quantity=el('output'),digits=el('span'),unit=el('span','USDRM','credit-unit');
  quantity.id='company-credit-amount';amountLabel.htmlFor=quantity.id;quantity.setAttribute('aria-live','polite');
  quantity.append(digits,' ',unit);issueLine.append(amountLabel,quantity);
  const issueStep=el('section',null,'company-credit'),issueHint=el('p');
  issueHint.setAttribute('aria-live','polite');
  issueStep.append(issueLine,issueHint);
  issueStep.hidden=true;depositForm.hidden=true;
  history.append(el('summary','Issuance history'),list,pager);
  history.classList.add('issuance-register');
  const postingDate=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
  const postingTime=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  let companyView=null,companyPage=1,companyThrough=null,companyEpoch=0,companyRefreshing=false,companyRetry;
  let balanceCheckedAt;
  let userBalanceOwner=null,userBalanceAt,userBalanceCents=null,userBalanceRequest=0;
  function drawCompanyBalance(){
    const row=$('asset-cards').querySelector('[data-asset=DBUSD]');
    const owner=current();
    if(!row||!owner||lastStatus.network!=='duebyte-trial-fresh-20261109-v45')return;
    const cents=owner===companyAddress?companyView?.balanceCents:userBalanceOwner===owner?userBalanceCents:null;
    const verified=!lastStatus.error&&Number.isSafeInteger(cents)&&cents>=0;
    row.querySelector('.asset-amount').textContent=verified?cash(cents):'—';
    row.querySelector('.asset-status').textContent=verified?'Verified by DueByte':'Awaiting verified balance';
    quote.textContent=verified?'Available balance · '+cash(cents)+' USDRM':'Checking available USDRM.';
  }
  const cash=c=>(c/100).toFixed(2),available=d=>d.cents-d.used;
  let funding,waiting=null,continueDeposit=null;
  function updateAmount(){
    funding=companyView?.deposits.find(d=>d.reference===continueDeposit)??companyView?.deposits.slice().sort((a,b)=>a.height-b.height||a.reference.localeCompare(b.reference))[0];
    const draft=companyInputs.cents.value.trim();
    generate.disabled=true;issueStep.hidden=!!waiting||!companyView||(!funding&&(companyView.head.reservedCents>=1000||!draft));
    if(issueStep.hidden)return;
    if(funding){
      digits.textContent=fmt(available(funding));
      issueHint.textContent='Confirmed deposit: '+cash(funding.cents)+' USD'+(funding.used?' · Previously issued: '+cash(funding.used)+' USDRM':'')+'.';
      generate.disabled=false;return;
    }
    digits.textContent=/^\d{1,9}(\.\d{1,2})?$/.test(draft)?fmt(Math.round(Number(draft)*100)):'—';
    try{
      const cents=parseCents(draft);
      if(cents+companyView.head.reservedCents>1000)throw Error('Remaining pilot reserve allowance: '+cash(1000-companyView.head.reservedCents)+' USD.');
      issueHint.textContent='Sign the deposit declaration, then sign issuance for this amount.';
      generate.disabled=false;
    }catch(e){issueHint.textContent=e.message;}
  }
  companyInputs.cents.oninput=updateAmount;
  function parseCents(text){
    if(!/^\d{1,9}(\.\d{1,2})?$/.test(text.trim()))throw Error('Enter a USD amount with up to two decimal places.');
    const [whole,frac='']=text.trim().split('.');const n=Number(whole)*100+Number(frac.padEnd(2,'0'));
    if(n<1||n>1000)throw Error('The pilot amount must be between 0.01 and 10.00.');return n;
  }
  async function companyCall(route,args={}){
    const epoch=companyEpoch,result=await call('company-usdb/'+route,args);
    if(epoch!==companyEpoch||current()!==companyAddress)throw Error('Wallet session changed.');return result;
  }
  async function refreshCompany(){
    if(companyRefreshing||!companyPanel.isConnected)return;
    clearTimeout(companyRetry);
    const epoch=companyEpoch;companyRefreshing=true;
    try{
      const view=await companyCall('view');companyView=view;
      drawCompanyBalance();
      companyStatus.textContent='Declared reserve: '+cash(view.head.reservedCents)+' USD · Issued: '+cash(view.head.issuedCents)+' USDRM';
      const receipt=view.confirmed?.find(row=>row.kind==='issue')?.ref;
      waiting=view.pending??null;
      const canDeclare=view.head.reservedCents<1000,canIssue=view.deposits.length>0;
      depositForm.hidden=!!waiting||!canDeclare||canIssue;
      if(!depositForm.hidden)depositForm.open=true;
      if(receipt){companyInputs.cents.value='';}
      updateAmount();
      if(waiting){
        step.textContent='Signed and submitted. Waiting for network confirmation…';
        companyRetry=setTimeout(refreshCompany,4000);
      }else if(canIssue)step.textContent='Reserve confirmed. Sign issuance for the amount shown.';
      else if(view.head.issuedCents&&view.head.issuedCents===view.head.reservedCents)step.textContent='Issuance confirmed. Receipts are available in Issuance history.';
      else if(view.head.reservedCents>view.head.issuedCents)step.textContent='Reserve confirmed. Open the company wallet that recorded the deposit to issue against it.';
      else step.textContent='Enter the bank deposit details and the USD amount.';
      if(history.open&&history.dataset.retry){delete history.dataset.retry;void loadHistory();}
      if(receipt){if(history.open)void loadHistory();await showCompanyReceipt(receipt);}
      else if(!waiting&&continueDeposit&&funding?.reference===continueDeposit&&!dialog.open){continueDeposit=null;reviewIssue();}
    }catch(e){if(epoch===companyEpoch){companyStatus.textContent=e.message;companyView=null;drawCompanyBalance();issueStep.hidden=true;generate.disabled=true;
      step.textContent=waiting?'Checking the signed instruction.':'Waiting for verified reserve data.';
      if(waiting||/Waiting for a fresh verified network block|indexed query failed/i.test(e.message))companyRetry=setTimeout(refreshCompany,5000);
    }}
    finally{if(epoch===companyEpoch)companyRefreshing=false;}
  }
  async function showCompanyReceipt(ref){
    const fields=await companyCall('receipt',{ref});modal('USDRM issuance receipt',fields);
    button(actions,'Save PDF',async()=>download(await companyCall('pdf',{ref}),'DueByte-USDRM-'+ref+'.pdf'));
  }
  async function companyHistory(page=1){
    const pageEpoch=++companyPage;const r=await companyCall('history',{page,through:page===1?null:companyThrough});
    if(!history.open||pageEpoch!==companyPage)return;
    companyThrough=r.through;list.replaceChildren();pager.replaceChildren();
    if(!r.through){list.textContent='No issuance records.';return;}
    const table=el('table',null,'issuance-table'),thead=el('thead'),header=el('tr'),body=el('tbody');
    const columns=['Posted (UTC)','Entry no.','Block','Credit (USDRM)','Receipt'];
    table.setAttribute('aria-label','Confirmed USDRM credits');
    for(const label of columns){const th=el('th',label);th.scope='col';header.append(th);}
    thead.append(header);table.append(thead,body);list.append(table);
    for(const row of r.rows){
      const line=el('tr'),when=el('time'),instant=new Date(row.time*1000);
      if(Number.isFinite(instant.getTime())){
        when.dateTime=instant.toISOString();
        when.append(postingDate.format(instant),el('small',postingTime.format(instant)));
      }else when.textContent='—';
      const cells=columns.map(label=>{const td=el('td');td.dataset.label=label;line.append(td);return td;});
      cells[0].append(when);cells[1].textContent=row.sequence??'—';cells[2].textContent=row.height;
      cells[3].textContent='+'+cash(row.cents);
      button(cells[4],'View receipt',()=>showCompanyReceipt(row.reference));
      body.append(line);
    }
    const pages=Math.ceil(r.through/5);pager.append(el('span','Operations '+((page-1)*5+1)+'–'+Math.min(page*5,r.through)+' of '+r.through));
    if(pages===1)return;
    button(pager,'‹ Previous',()=>companyHistory(page-1)).disabled=page===1;
    for(const i of [...new Set([1,page-1,page,page+1,pages])].filter(i=>i>0&&i<=pages).sort((a,b)=>a-b)){
      const b=button(pager,String(i),()=>companyHistory(i));if(i===page)b.setAttribute('aria-current','page');
    }
    button(pager,'Next ›',()=>companyHistory(page+1)).disabled=page===pages;
  }
  async function loadHistory(){
    const epoch=companyEpoch;
    try{await companyHistory();}catch(e){if(epoch===companyEpoch&&history.open){list.textContent=e.message;history.dataset.retry='1';}}
  }
  history.ontoggle=()=>{if(history.open)void loadHistory();};
  function signCompany(route,fields,args){
    modal(route==='declare'?'Confirm company reserve declaration':'Confirm USDRM credit',fields);
    const password=field(confirm,'Company wallet password',input('password',''));
    const signature=button(actions,route==='declare'?'Sign declaration':'Sign credit',async()=>{
      if(!password.value){password.focus();throw Error('Enter the company wallet password to sign.');}
      const pass=password.value;password.value='';
      error.textContent='Submitting the signed instruction. Please wait…';
      const result=await companyCall(route,{...args,password:pass});dialog.close();
      if(route==='declare')continueDeposit=result.ref;
      if(!result.confirmed){waiting={kind:route,ref:result.ref};step.textContent='Signed and submitted. Waiting for network confirmation…';issueStep.hidden=true;depositForm.hidden=true;}
      if(companyRefreshing){clearTimeout(companyRetry);companyRetry=setTimeout(refreshCompany,1000);}else await refreshCompany();
      if(result.confirmed&&route==='issue'){if(history.open)await companyHistory();await showCompanyReceipt(result.ref);}
    });
    password.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();signature.click();}};
    password.focus();
  }
  function reviewDeclaration(){
    if(!companyView)throw Error('Refresh the verified reserve first.');
    const args={};for(const [name,i] of Object.entries(companyInputs)){args[name]=i.value.trim();if(!args[name])throw Error('Complete all deposit details.');}
    args.cents=parseCents(args.cents);args.valueDate=isoValueDate();
    signCompany('declare',{'Declaration':'I confirm that the company’s own USD have been finally credited and set aside for USDRM.','Account holder':args.holder,'Reserve bank':args.bank,'USD account':args.account,'Posting reference':args.posting,'Value date':dateText.value,'Reserve':cash(args.cents)+' USD','USDRM to credit':cash(args.cents)+' USDRM'},args);
  }
  function reviewIssue(){
    const d=funding,cents=available(d);
    signCompany('issue',{'Amount':cash(cents)+' USDRM','Issued to':companyAddress,'Reserve evidence':'Company-signed declaration',...d.details,'Deposit reference':d.reference},
      {deposit:d.reference,used:d.used,cents});
  }
  const generate=button(issueLine,'Credit USDRM',()=>{if(funding)reviewIssue();else reviewDeclaration();});
  css.append('.company-date-field{display:grid;align-content:start;gap:6px}.company-date{display:flex;align-items:stretch;gap:6px;position:relative}.company-date input[type=text]{min-width:0;flex:1}.company-date input[type=date]{position:absolute;right:0;bottom:0;opacity:0;pointer-events:none;width:1px;height:1px;padding:0}.company-date button{padding:0 10px}');
  css.append(`
    .issuance-register{container-type:inline-size;min-width:0}
    .company-issue .issuance-table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;margin-block:12px}
    .issuance-table th,.issuance-table td{border-bottom:1px solid var(--border);text-align:start;padding:12px 8px;vertical-align:middle}
    .issuance-table th{font-size:.82rem;color:var(--muted)}
    .issuance-table small{display:block;color:var(--muted);margin-top:.2em}
    .issuance-table :is(th,td):nth-child(n+4){text-align:end}
    .issuance-table td:nth-child(4){font-weight:650}
    .company-issue .issuance-register .wallet-bank-actions{align-items:center;flex-wrap:wrap}
    .issuance-register .wallet-bank-actions>span:first-child{margin-inline-end:auto}
    @container (max-width:36rem){
      .issuance-table thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
      .issuance-table tbody,.issuance-table tr{display:block}
      .issuance-table tbody tr{padding-block:8px;border-block-end:1px solid var(--border)}
      .issuance-table tbody td{display:flex;justify-content:space-between;align-items:center;gap:12px;border:0;padding:4px 0;text-align:end}
      .issuance-table td::before{content:attr(data-label);color:var(--muted);font-weight:400;text-align:start}
    }
    .company-issue [hidden]{display:none!important}
    .company-issue .company-credit{container-type:inline-size;background:var(--surface);border:1px solid var(--border);padding:16px 20px}
    .company-credit-line{display:grid;grid-template-columns:minmax(0,1fr) minmax(15rem,20rem) 9rem;gap:12px 22px;align-items:center}
    .company-credit-line label{font-weight:600;margin:0;color:var(--ink)}
    .company-credit-line output{display:block;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums lining-nums;font-weight:600;font-size:1.4rem;line-height:1.3}
    .company-credit-line .credit-unit{font-size:.75rem;letter-spacing:.04em;color:var(--muted);margin-inline-start:.25em}
    .company-credit-line button{width:100%;white-space:nowrap;min-height:42px}
    .company-issue .company-credit>p{margin:13px 0 0;border-top:1px solid var(--border);padding-top:10px;color:var(--muted);font-size:.87rem;line-height:1.45;min-height:1.45em;box-sizing:content-box}
    @container (max-width:37rem){
      .company-credit-line{grid-template-columns:minmax(0,1fr);gap:8px}
      .company-credit-line output{text-align:right;font-size:1.25rem}
      .company-credit-line button{margin-top:4px}
      .company-issue .company-credit>p{min-height:2.9em}
    }
  `);
  const refreshBtn=el('div',null,'wallet-bank-actions');button(refreshBtn,'Refresh reserve',refreshCompany);
  companyPanel.append(companyStatus,step,refreshBtn,depositForm,issueStep,history);
  function drawCompany(){
    const owner=current(),working=lastStatus?.network==='duebyte-trial-fresh-20261109-v45';
    const user=working&&owner!==companyAddress?owner:null;
    if(user!==userBalanceOwner){
      userBalanceOwner=user;userBalanceAt=undefined;userBalanceCents=null;userBalanceRequest++;
    }
    if(user&&!lastStatus.error&&userBalanceAt!==(lastStatus.checkedAt??null)){
      userBalanceAt=lastStatus.checkedAt??null;
      const request=++userBalanceRequest;
      void call('company-usdb/balance').then(result=>{
        if(request===userBalanceRequest&&current()===user&&result.owner===user){
          userBalanceCents=result.balanceCents;drawCompanyBalance();
        }
      }).catch(()=>{if(request===userBalanceRequest){userBalanceCents=null;drawCompanyBalance();}});
    }
    drawCompanyBalance();
    if(current()===companyAddress&&lastStatus.network==='duebyte-trial-fresh-20261109-v45'){
      const opening=!companyPanel.isConnected;
      if(opening){screen('networkManagement').append(companyPanel);companyStatus.textContent='Checking verified reserve…';generate.disabled=true;}
      if(opening||(!companyRefreshing&&lastStatus.checkedAt!==balanceCheckedAt&&!lastStatus.error)){
        balanceCheckedAt=lastStatus.checkedAt;void refreshCompany();
      }
    }else if(companyPanel.isConnected){
      clearTimeout(companyRetry);delete history.dataset.retry;
      companyEpoch++;companyPage++;companyView=null;balanceCheckedAt=undefined;companyRefreshing=false;companyPanel.remove();companyStatus.textContent='';
      issueStep.hidden=true;depositForm.hidden=true;step.textContent='';waiting=null;funding=null;
      for(const i of Object.values(companyInputs))i.value='';
      continueDeposit=null;digits.textContent='';depositForm.open=false;history.open=false;list.replaceChildren();pager.replaceChildren();
    }
  }

return drawCompany;
})();
  const management=el('details',null,'exchange-management'),operator=el('div');
  management.hidden=true;management.append(el('summary','Manage my exchange'),operator);
  function showOperator(node){
    selectTab('collateral');management.open=true;
    const destination=Array.from(operator.children).find(s=>s.dataset.server===node)||management;
    destination.scrollIntoView({block:'start'});management.querySelector('summary').focus({preventScroll:true});
  }
  const customer=el('div');customer.id='usdb-board-controls';
  const sellForm=el('div',null,'wallet-bank-controls');customer.append(sellForm);
  const sale=field(sellForm,'Total to spend · USDRM',input('text','0.00'));sale.inputMode='decimal';
  sellForm.append(el('p','Request a rate from all server exchanges. Compare the DUBYT amounts and choose an exchange yourself. Requests and selections on this board are indicative.','hint'));
  const boardMessage=el('p',null,'hint');sellForm.append(boardMessage);
  const customerRows=el('div');customer.append(customerRows);
  const board=(kind,data={},nonce=crypto.randomUUID())=>call('board-'+kind,{data,nonce});
  const micro=text=>{
    const v=BigInt(text);return (v/1000000n).toString()+'.'+(v%1000000n).toString().padStart(6,'0');
  };
  const utc=ms=>new Date(ms).toISOString().slice(11,19)+' UTC';
  const post=button(sellForm,'Review exchange request',()=>{
    const cents=amount(sale);
    modal('Exchange request',{Amount:fmt(cents)+' USDRM',Visibility:'All verified server exchanges',Validity:'24 hours',Status:'Request for rates · No funds reserved'});
    const key='dbusd-board-post/'+current();
    button(actions,'Publish request',async()=>{
      const prior=JSON.parse(sessionStorage.getItem(key)||'null');
      const nonce=prior?.cents===cents?prior.nonce:crypto.randomUUID();sessionStorage.setItem(key,JSON.stringify({cents,nonce}));
      await board('post',{cents},nonce);sessionStorage.removeItem(key);dialog.close();sale.value='';await myRequests();message('Request published. Open Compare offers to choose an exchange.');
    });
  });
  const reload=button(sellForm,'My requests',()=>myRequests());
  function item(parent,title){
    const row=el('div',null,'wallet-bank-controls');row.append(el('strong',title));parent.append(row);return row;
  }
  async function myRequests(after=0){
    const data=await board('mine',{after});customerRows.replaceChildren(el('h3','My exchange requests'));
    if(!data.rows.length)customerRows.append(el('p','No requests on this page.','hint'));
    for(const r of data.rows){
      const row=item(customerRows,fmt(r.cents)+' USDRM · '+r.status);
      row.append(el('span',r.id,'address'));
      button(row,r.status==='selected'?'View selection':'Compare offers',()=>showOffers(r));
      if(r.status==='open')button(row,'Cancel request',async()=>{await board('cancel',{request:r.id});await myRequests();});
    }
    if(data.next)button(customerRows,'Next requests',()=>myRequests(data.next));
    if(after)button(customerRows,'First page',()=>myRequests());
  }
  async function showOffers(r,after=0,directory=false){
    const data=await board(directory?'directory':'offers',{request:r.id,after});
    customerRows.replaceChildren(el('h3',(directory?'Published exchange rates for ':'Offers for ')+fmt(r.cents)+' USDRM'));
    if(!data.rows.length)customerRows.append(el('p',directory?'No exchanges have a current published rate.':'No individual offers yet. Browse published rates to choose an exchange now.','hint'));
    if(directory||data.status==='open')button(customerRows,directory?'Individual offers':'Browse all exchange rates',()=>showOffers(r,0,!directory));
    for(const o of data.rows){
      const row=item(customerRows,'You receive '+micro(o.receiveMicro)+' DUBYT');
      row.append(el('span','Server '+o.node,'address'),el('span','Operator '+o.owner,'address'),
        el('span','Rate · '+micro(o.rateMicro)+' DUBYT per USDRM'),el('span','Bank terms recorded with this offer'));
      if(data.choice===o.id)row.append(el('strong','Selected by you · No funds transferred'));
      else if(directory||data.status==='open'){
        row.append(el('span','Offer expires at '+utc(o.expires)));
        button(row,'Choose this exchange',()=>{
          const source=$('exchange-pay-coin-address').value.trim(),dest=$('exchange-receive-coin-address').value.trim();
          if(source!==current())throw Error('Select the wallet that owns the USDRM being offered.');
          if(dest!==current()&&dest!==o.owner)throw Error('Use your wallet or the node wallet on this offer.');
          modal('Review exchange choice',{'Sending address':source,'Receiving address':dest,'Server node':o.node,'Exchange wallet':o.owner,'You sell':fmt(r.cents)+' USDRM',
            'Exchange rate':micro(o.rateMicro)+' DUBYT per USDRM','You receive':micro(o.receiveMicro)+' DUBYT',Status:'Indicative selection · No funds transferred'});
          const nonce=crypto.randomUUID();
          button(actions,'Confirm choice',async()=>{await board(directory?'choose-rate':'choose',directory?{request:r.id,offer:o.id}:{offer:o.id},nonce);dialog.close();await showOffers(r);});
        });
      }
    }
    if(data.next)button(customerRows,'Next offers',()=>showOffers(r,data.next,directory));
    button(customerRows,'Refresh offers',()=>showOffers(r,0,directory));button(customerRows,'Back to requests',()=>myRequests());
  }
  screen('collateral').append(management);
  {
    const hub=$('exchange-hub'),fields=el('div',null,'exchange-choice');
    const coins=['DUBYT','USDB'];
    function leg(id,title,addressTitle){
      const group=el('div'),label=el('label',title),coin=select(coins);
      coin.id='exchange-'+id+'-coin';label.htmlFor=coin.id;
      const addressLabel=el('label',addressTitle,'exchange-address-label'),address=input('text','DueByte wallet address');
      address.id=coin.id+'-address';addressLabel.htmlFor=address.id;
      address.spellcheck=false;address.autocomplete='off';
      group.append(label,coin,addressLabel,address);fields.append(group);
      return {coin,address};
    }
    const pay=leg('pay','You pay','Sending address'),receive=leg('receive','You receive','Receiving address');
    pay.coin.value='USDB';receive.coin.value='DUBYT';hub.querySelector('h2').after(fields);
    hub.classList.add('native-pairs');
    const saved=el('details');saved.append(el('summary','Previous rate requests'));
    customer.querySelector('.wallet-bank-controls').hidden=true;
    saved.append(customer);hub.after(saved);saved.ontoggle=()=>{if(saved.open)void myRequests().catch(e=>message(e.message));};
    const past=el('details');past.id='previous-external-exchanges';
    past.append(el('summary','Previous external exchanges'));
    for(const id of ['broker-panel','two-way-panel','legacy-purchase-panel']){
      const panel=$(id);if(panel)past.append(panel);
    }
    saved.after(past);
    const venueSale=el('section');venueSale.id='external-venue-sale';venueSale.append(el('h2','Sell on an exchange'));
    const asset=field(venueSale,'Coin to sell',select(coins)),availability=el('p',null,'hint');
    availability.setAttribute('role','status');venueSale.append(availability);
    asset.onchange=()=>{availability.textContent='No connected exchange currently accepts '+symbol(asset.value)+' sell orders on the DueByte network.';};
    asset.onchange();hub.after(venueSale);
    let owner=null;
    window.scheduleExchangePicker=()=>{
      const active=current();
      if(owner!==active){owner=active;pay.address.value=receive.address.value=active||'';}
      window.updateNodeDirectory?.(pay.coin.value,receive.coin.value);
    };
    const other=c=>coins.find(v=>v!==c);
    pay.coin.onchange=()=>{receive.coin.value=other(pay.coin.value);window.scheduleExchangePicker();};
    receive.coin.onchange=()=>{pay.coin.value=other(receive.coin.value);window.scheduleExchangePicker();};
    window.scheduleExchangePicker();
  }

  let providerFingerprint='',lastVerification=null;
  const venueCoins=['DUBYT','USDB'];
  function venueTerms(form,n){
    const panel=el('fieldset',null,'venue-rate-panel');
    panel.append(el('legend','Rates by currency pair'));
    form.prepend(panel);
    const pair=el('div',null,'venue-rate-grid'),rates=el('div',null,'venue-rate-grid');
    panel.append(pair,rates);
    function currency(label,key){
      const control=select(venueCoins),name=el('label',label),group=el('div',null,'bank-select-field');
      control.id='venue-'+n.id+'-'+key;
      name.htmlFor=control.id;
      group.append(name,control);pair.append(group);
      return control;
    }
    const from=currency('Customer pays','from'),to=currency('Customer receives','to');
    to.value='USDB';
    const editors=new Map();
    function editor(paid,received,heading){
      const key=paid+'/'+received;
      if(!editors.has(key)){
        const card=el('div',null,'venue-rate-editor'),title=el('strong'),price=input('text','0.000000');
        price.inputMode='decimal';
        card.append(title);
        field(card,symbol(received)+' per 1 '+symbol(paid),price);
        const result=el('output');
        let publishing=false;
        const cursor=BigInt('0x'+n.id);
        const after=cursor>0n?{after:(cursor-1n).toString(16).padStart(64,'0')}:{};
        void board('venues',{pair:key,...after}).then(({rows})=>{
          const quote=rows.find(row=>row.node===n.id&&row.rate>0&&row.expires>Date.now());
          if(publishing||!quote)return;
          const value=String(quote.rate/1000000);
          if(!price.value)price.value=value;
          result.textContent='Current rate: '+value+' '+symbol(received)+' per '+symbol(paid)+'.';
        }).catch(()=>{if(!publishing)result.textContent='Current rate unavailable.';});
        button(card,'Publish '+symbol(paid)+' → '+symbol(received),async()=>{
          const value=price.value.trim();
          if(!/^\d{1,7}(?:\.\d{1,6})?$/.test(value))throw Error('Enter a positive rate with up to six decimal places.');
          const [whole,fraction='']=value.split('.');
          const rateMicro=Number(whole)*1000000+Number(fraction.padEnd(6,'0'));
          if(rateMicro<=0)throw Error('The rate must be positive.');
          publishing=true;
          await board('register-venue',{node:n.id});
          await board('set-pair-rate',{node:n.id,pair:key,rateMicro});
          result.textContent='Published for 24 hours: '+value+' '+symbol(received)+' per '+symbol(paid)+'.';
        });
        card.append(result);editors.set(key,{card,title});
      }
      const {card,title}=editors.get(key);title.textContent=heading;
      return card;
    }
    let syncFrom,syncTo;
    function draw(changed,opposite){
      if(changed.value===opposite.value)opposite.value=venueCoins.find(c=>c!==changed.value);
      syncFrom?.();syncTo?.();
      rates.replaceChildren(editor(from.value,to.value,'Customer sells '+symbol(from.value)),
        editor(to.value,from.value,'Customer buys '+symbol(from.value)));
    }
    from.onchange=()=>draw(from,to);to.onchange=()=>draw(to,from);draw(from,to);
    queueMicrotask(()=>{
      if(!form.isConnected)return;
      const lifetime=new AbortController();
      syncFrom=enhanceWalletSelect(from,{signal:lifetime.signal});
      syncTo=enhanceWalletSelect(to,{signal:lifetime.signal});
      const observer=new MutationObserver(()=>{
        if(!form.isConnected){lifetime.abort();observer.disconnect();}
      });
      observer.observe(form.parentElement.parentElement,{childList:true});
    });
  }
  {
    const hub=$('exchange-hub'),box=el('section');
    box.className='indicative-directory';
    box.append(el('h3','Exchange operators'));
    const fields=el('div',null,'operator-fields');box.append(fields);hub.append(box);
    const quantity=field(fields,'Amount to exchange',input('text','0.00'));
    quantity.id='native-exchange-amount';quantity.inputMode='decimal';
    const picker=field(fields,'Exchange operator',select([]));
    picker.add(new Option('No available operator',''));picker.disabled=true;
    const exchange=button(fields,'Exchange',()=>{});exchange.disabled=true;
    const payout=el('output','No executable offer is available for this pair.');
    fields.append(payout);
    const beneficiaries=el('div',null,'operator-fields');
    box.append(beneficiaries);beneficiaries.hidden=true;
    const holder=field(beneficiaries,'Account holder',input('text')),bankName=field(beneficiaries,'Beneficiary bank',input('text'));
    const account=field(beneficiaries,'Account number or IBAN',input('text'));
    const confirmDialog=el('dialog',null,'wallet-bank-dialog');
    document.body.append(confirmDialog);
    const cardRow=el('div',null,'wallet-bank-actions'),cardDlg=el('dialog',null,'wallet-bank-dialog');
    cardRow.hidden=true;box.insertBefore(cardRow,beneficiaries);document.body.append(cardDlg);
    const cardLabel=el('span','Payout card');cardRow.append(cardLabel);
    let activeCard=null,cardRevision=0;
    const cardKey=(route)=>JSON.stringify(['duebyte-payout-card-v1',current(),route.operator,route.direction,route.directionAdmission]);
    const linkCard=button(cardRow,'Link or verify card',()=>{
      const available=entries.filter(r=>r.direction===pair());
      if(!available.length)return;
      const who=current(),direction=pair(),revision=++cardRevision;
      const valid=()=>cardDlg.open&&revision===cardRevision&&who===current()&&direction===pair();
      cardDlg.replaceChildren(el('h2','Link payout card'));
      cardDlg.setAttribute('aria-label','Link payout card');
      const operator=select(available.map(r=>r.operator));operator.id='card-enrollment-operator';
      const opLabel=el('label','Financial operator');opLabel.htmlFor=operator.id;cardDlg.append(opLabel,operator);
      operator.value=estimate?.operator||available[0].operator;const syncOperators=enhanceWalletSelect(operator);syncOperators();
      const password=field(cardDlg,'Wallet password',input('password'));
      const feedback=el('p');feedback.setAttribute('role','status');cardDlg.append(feedback);
      const actions=el('div',null,'wallet-bank-actions');cardDlg.append(actions);
      const launch=el('a','Open secure card verification');launch.hidden=true;launch.target='_blank';launch.rel='noopener noreferrer';actions.append(launch);
      let pollTimer,deadline=0,busy=false;
      const scheduleCheck=()=>{if(valid()&&Date.now()<deadline)pollTimer=setTimeout(()=>operate(false),5000);};
      const operate=async(start)=>{
        if(busy||!valid())return;busy=true;clearTimeout(pollTimer);
        const route=available.find(r=>r.operator===operator.value),key=cardKey(route);
        const saved=localStorage.getItem(key+'.pending')||localStorage.getItem(key),secret=password.value;
        password.value='';operator.disabled=true;syncOperators();begin.disabled=check.disabled=true;
        try{
          if(!start&&!saved)throw Error('Start card verification first.');
          const result=await client(start?'card-start':'card-status',{operator:route.operator,direction,
            enrollment:saved,password:secret});
          if(!valid())return;
          if(start){
            if(!/^\/card-enrollment\/[a-f0-9]{64}$/.test(result.launch))throw Error('Invalid verification link.');
            localStorage.setItem(key+'.pending',result.enrollment);launch.href=result.launch;launch.hidden=false;
            feedback.textContent='Complete the check on the secure provider page. This window checks for the result automatically.';
            deadline=Date.now()+300000;scheduleCheck();
          }else if(result.status==='verified'){
            localStorage.setItem(key,saved);localStorage.removeItem(key+'.pending');
            activeCard={key,enrollment:saved,last4:result.last4};cardDlg.close();
            if(rates.some(r=>cardKey(r)===key)){picker.value=route.operator;chooseRate();}else display();
          }else{
            activeCard=null;feedback.textContent=({pending:'Verification is still pending.',declined:'The provider declined this card.',
              expired:'Verification expired. Start again.',revoked:'This card registration was revoked.',unsupported:'This card cannot receive the selected currency.'})[result.status];
            if(result.status==='pending')scheduleCheck();else localStorage.removeItem(key+'.pending');
            chooseRate();
          }
        }catch(e){if(valid())feedback.textContent=e.message;}
        finally{busy=false;operator.disabled=false;syncOperators();begin.disabled=check.disabled=false;}
      };
      const begin=button(actions,'Start verification',()=>operate(true));
      const check=button(actions,'Check result',()=>operate(false));
      operator.onchange=()=>{clearTimeout(pollTimer);deadline=0;launch.hidden=true;feedback.textContent='';};
      button(actions,'Close',()=>cardDlg.close());
      cardDlg.onclose=()=>{clearTimeout(pollTimer);password.value='';++cardRevision;linkCard.focus();};cardDlg.showModal();
    });
    const bankInstead=button(cardRow,'Use bank account',()=>{activeCard=null;chooseRate();});
    const pay=$('exchange-pay-coin'),receive=$('exchange-receive-coin');
    const syncPayMenu=enhanceWalletSelect(pay),syncReceiveMenu=enhanceWalletSelect(receive);
    const client=(route,data={})=>call('financial-operators/'+route,data);
    const pair=()=>pay.value+'/'+receive.value;
    const native=c=>c==='USDB'||c==='DUBYT';
    const digits=c=>c==='USDB'?2:new Intl.NumberFormat('en',{style:'currency',currency:c}).resolvedOptions().maximumFractionDigits;
    function asMinor(s,c){
      const m=/^(\d{1,14})(?:\.(\d+))?$/.exec(s.trim()),n=digits(c);
      if(!m||(m[2]||'').length>n)return null;
      const a=BigInt(m[1]+(m[2]||'').padEnd(n,'0'));
      return a>0n&&a<=999999999999999n?String(a):null;
    }
    function money(s,c){
      const n=digits(c),v=String(s).padStart(n+1,'0');
      return (n?v.slice(0,-n)+'.'+v.slice(-n):v)+' '+symbol(c);
    }
    let entries=[],rates=[],seq=0,timer,request=0,owner=null,stamp=0,estimate=null,submitting=false;
    const clearDetails=()=>{for(const control of [holder,bankName,account])control.value='';};
// Inserted inside the Home wallet exchange controller.
    let purchaseRows=[],purchaseOwner=null,purchaseNetwork=null,loadGeneration=0;
    let purchaseHeight=null,purchasePending=false,nativePolicy=null,hedgeQuote=null,signingHedge=false;
    const routeStyle=el('style');routeStyle.textContent='#exchange-hub.purchase-protection #funded-exchange{display:none!important}#exchange-hub.purchase-protection .indicative-directory{display:block!important}';
    routeStyle.textContent+='#exchange-hub.native-pairs > #exchange-chooser{display:none!important}';
    document.head.append(routeStyle);
    function decimals(value,places){
      const s=String(value).padStart(places+1,'0'),fraction=s.slice(-places).replace(/0+$/,'');
      return s.slice(0,-places)+(fraction?'.'+fraction:'');
    }
    function rateLabel(lot){
      const numerator=BigInt(lot.rateNumeratorCents)*10000n,denominator=BigInt(lot.rateDenominatorMicro);
      let n=numerator,d=denominator;while(d){const r=n%d;n=d;d=r;}
      const rate=numerator*1000000n/denominator;
      return numerator*1000000n%denominator===0n?decimals(rate,6):String(numerator/n)+'/'+String(denominator/n);
    }
    const lotValue=lot=>'protected/'+lot.posting;
    const lotName=lot=>'USDRM · '+decimals(lot.remainingMicro,6)+' DUBYT at '+rateLabel(lot)+' USDRM/DUBYT · '+lot.asset;
    function selectedLot(){return purchaseOwner===current()&&pay.value==='DUBYT'&&purchaseRows.find(r=>lotValue(r)===receive.value);}
    function showProtection(){
      hedgeQuote=null;
      const lot=selectedLot();hub.classList.toggle('purchase-protection',!!lot);
      if(!lot)return false;
      for(const side of ['pay','receive']){
        const addr=$('exchange-'+side+'-coin-address');addr.value=current();addr.readOnly=true;
      }
      const match=/^(0|[1-9]\d{0,14})(?:\.(\d{1,6}))?$/.exec(quantity.value.trim());
      const q=match?BigInt(match[1])*1000000n+BigInt((match[2]||'').padEnd(6,'0')):0n;
      const total=BigInt(lot.purchasedMicro),remaining=BigInt(lot.remainingMicro),opened=BigInt(lot.rateNumeratorCents);
      const cents=q>0n&&q<=remaining?(total-remaining+q)*opened/total-(total-remaining)*opened/total:0n;
      payout.textContent=cents>0n?'You receive '+decimals(cents,2)+' USDRM.':
        'Enter an available quantity worth at least 0.01 USDRM.';
      picker.replaceChildren(new Option('Personal hedge pool',''));
      picker.disabled=true;exchange.disabled=!(cents>0n&&lot.native&&nativePolicy);beneficiaries.hidden=cardRow.hidden=true;
      if(!exchange.disabled)hedgeQuote={offset:lot.offset,lot:lot.id,previousUsed:lot.used,quantity:String(q),minCents:Number(cents),policy:nativePolicy.policy,destination:nativePolicy.returnInventory};
      return true;
    }
    function reviewHedge(){
      if(!hedgeQuote||signingHedge)return;
      const quote={...hedgeQuote},who=current(),generation=loadGeneration;
      const valid=()=>who===current()&&generation===loadGeneration;
      confirmDialog.replaceChildren(el('h2','Review hedge exchange'),
        el('p','Return '+decimals(quote.quantity,6)+' DUBYT for '+decimals(quote.minCents,2)+' USDRM.'),
        el('p','USDRM receiving wallet: '+who),el('p','DUBYT return address: '+quote.destination));
      const password=field(confirmDialog,'Wallet password',input('password')),status=el('p'),actions=el('div',null,'wallet-bank-actions');
      status.setAttribute('role','status');confirmDialog.append(status,actions);
      button(actions,'Confirm exchange',async()=>{
        if(signingHedge||!valid()||!password.value)return;
        if(!hedgeQuote||JSON.stringify(quote)!==JSON.stringify(hedgeQuote)){status.textContent='The lot changed. Review the new amount.';return;}
        signingHedge=true;const secret=password.value;password.value='';
        try{
          let result=await api('/reserve/native/exercise',{...quote,password:secret});
          for(let i=0;valid()&&!result.receipt&&i<15;i++){
            status.textContent='Checking the network receipt…';await new Promise(resolve=>setTimeout(resolve,1000));
            const reply=await api('/reserve/native/receipt',{reference:result.reference});result={...result,...reply};
          }
          if(!valid())return;
          if(!result.receipt){status.textContent='Awaiting confirmation. Reference: '+result.reference;return;}
          const r=result.receipt;confirmDialog.close();quantity.value='';purchaseHeight=null;await refreshPurchaseRows(true);
          if(valid())modal('Hedge exchange receipt',{'USDRM credited':decimals(r.cents,2)+' USDRM','DUBYT returned':decimals(r.quantity,6)+' DUBYT','Remaining in lot':decimals(r.remaining,6)+' DUBYT · '+decimals(r.availableCents,2)+' USDRM','Block':String(r.height),'Reference':result.reference});
        }catch(e){if(valid())status.textContent=e.message;}finally{signingHedge=false;}
      });
      button(actions,'Back',()=>confirmDialog.close());confirmDialog.onclose=()=>{password.value='';};confirmDialog.showModal();password.focus();
    }
    const latestExercise=el('p');latestExercise.hidden=true;screen('activity').append(latestExercise);
    let activityRead=0;
    async function restoreHedgeReceipt(){
      const tag=++activityRead,who=current();latestExercise.hidden=true;latestExercise.textContent='';
      if(!who||screen('activity').hidden)return;
      try{
        const {reference,receipt:r}=await api('/reserve/native/latest',{});
        if(tag!==activityRead||current()!==who||screen('activity').hidden||!reference)return;
        latestExercise.textContent=r?'Hedge exchange · '+decimals(r.quantity,6)+' DUBYT → '+decimals(r.cents,2)+' USDRM · Block '+r.height+' · '+reference:'Hedge exchange awaiting confirmation · '+reference;
        latestExercise.hidden=false;
      }catch{/* The regular Activity feed remains available during a peer outage. */}
    }
    new MutationObserver(()=>void restoreHedgeReceipt()).observe(screen('activity'),{attributes:true,attributeFilter:['hidden']});
    async function refreshPurchaseRows(force){
      const who=current(),network=lastStatus?.network,height=String(lastStatus?.height??lastStatus?.checkedAt??'');
      if(who!==purchaseOwner||network!==purchaseNetwork){
        ++loadGeneration;purchaseOwner=who;purchaseNetwork=network;purchaseRows=[];nativePolicy=null;
        void restoreHedgeReceipt();
        purchasePending=false;purchaseHeight=null;
      }
      if(!who||screen('exchange').hidden||purchasePending||(!force&&purchaseHeight===height))return;
      const generation=loadGeneration;purchasePending=true;
      try{
        let cursor='',rows=[],native=null;
        if(who.startsWith('dbq1_')){
          try{native=await api('/reserve/native/page',{offset:0});}catch{/* Older peers still support the preview. */}
        }
        if(generation!==loadGeneration||who!==current())return;
        const previousPolicy=nativePolicy?.policy;
        nativePolicy=native?.active?{policy:native.policy,returnInventory:native.returnInventory}:null;
        if(nativePolicy){
          let offset=0;
          for(;;){
            if(!native.active||native.policy!==nativePolicy.policy)throw Error('Network policy changed.');
            rows.push(...native.lots.filter(l=>l.beneficiary===who&&l.availableCents>0).map(l=>({...l,offset,native:true})));
            if(native.next===null)break;
            if(!Number.isSafeInteger(native.next)||native.next<=offset)throw Error('Invalid purchase page.');
            offset=native.next;native=await api('/reserve/native/page',{offset});
            if(generation!==loadGeneration||who!==current())return;
          }
        }else do{
          const data=await api('/reserve/purchases',{scope:'lots',after:cursor});
          if(generation!==loadGeneration||who!==current()||network!==lastStatus?.network)return;
          rows.push(...data.lots.filter(l=>l.beneficiary===who&&BigInt(l.remainingMicro)>0n&&l.availableCents>0));
          cursor=data.next;
        }while(cursor);
        purchaseHeight=height;
        if(previousPolicy===nativePolicy?.policy&&JSON.stringify(rows)===JSON.stringify(purchaseRows))return;
        const trigger=$('exchange-receive-coin-picker'),open=trigger.getAttribute('aria-expanded')==='true';
        purchaseRows=rows;display();
        if(open&&!screen('exchange').hidden&&trigger.getAttribute('aria-expanded')==='false')trigger.click();
      }catch(error){
        if(generation===loadGeneration){
          purchaseHeight=null;nativePolicy=null;
          if(purchaseRows.length){purchaseRows=[];display();}
        }
        throw error;
      }finally{if(generation===loadGeneration)purchasePending=false;}
    }
    const reloadLots=(force=true)=>{void refreshPurchaseRows(force).catch(()=>{});};
    new MutationObserver(()=>{if(!screen('exchange').hidden)reloadLots();}).observe(screen('exchange'),{attributes:true,attributeFilter:['hidden']});
    const treasuryPanel=el('section',null,'wallet-bank-controls'),treasuryStatus=el('div');
    const treasuryRead=el('button','Read reserve balances and postings'),older=el('button','Earlier Ethereum transfers');
    older.hidden=true;
    treasuryPanel.append(el('h2','Reserve balances and USDRM allocations'),treasuryRead,treasuryStatus,older);
    screen('networkManagement').append(treasuryPanel);
    let historyCursor=null,treasuryGeneration=0;
    async function readTreasury(past){
      if(!companyAccess())return;
      const who=current(),gen=++treasuryGeneration;
      treasuryRead.disabled=older.disabled=true;
      if(!past){historyCursor=null;older.hidden=true;treasuryStatus.replaceChildren();}
      function active(){return gen===treasuryGeneration&&who===current()&&companyAccess()&&!screen('networkManagement').hidden;}
      function line(s){if(active())treasuryStatus.append(el('p',s));}
      try{
        if(!past){
          try{
            const balance=await api('/reserve/purchases',{scope:'balances'});
            for(const row of balance.balances)line(row.asset+' · '+decimals(row.units,6)+' · '+row.account+' · Ethereum block '+balance.height);
          }catch{line('Current external reserve balances unavailable.');}
          let after='';
          do{
            if(!active())return;
            const data=await api('/reserve/purchases',{scope:'company',after});
            if(!data.active)line('Personal purchase protection is awaiting network activation.');
            else if(!after&&!data.lots.length)line('No confirmed reserve postings.');
            for(const lot of data.lots){
              line(lot.posting+' · '+decimals(lot.netUnits,lot.asset==='USD'?2:6)+' '+lot.asset+' · From '+(lot.sender||'unidentified source')+' to '+lot.reserveAccount+
                (lot.issueRef?' · '+decimals(lot.fundCents??lot.companyCents,2)+' USDRM to '+(lot.fundAccount?'the Stabilization Fund':lot.companyWallet)+' · '+decimals(lot.rateNumeratorCents,2)+' USDRM to '+lot.escrow+
                 ' for '+lot.beneficiary+' · '+decimals(lot.releasedCents,2)+' USDRM released to that wallet.':' · Awaiting issuance.'));
            }
            after=data.next;
          }while(after);
        }
        if(!active())return;
        const data=await api('/reserve/purchases',{scope:'incoming',...(past?{through:historyCursor}:{})});
        if(!active())return;
        line('Ethereum transfers · blocks '+data.fromBlock+'–'+data.throughBlock);
        if(!data.incoming.length)line('No incoming transfers in this range.');
        for(const row of data.incoming)line(decimals(row.units,6)+' '+row.asset+' · From '+row.from+' to '+row.account+' · '+row.posting);
        historyCursor=data.nextThrough;older.hidden=!historyCursor;
      }catch{line('Reserve history unavailable. Retry this range.');}
      finally{if(gen===treasuryGeneration)treasuryRead.disabled=older.disabled=false;}
    }
    treasuryRead.onclick=()=>void readTreasury(false);older.onclick=()=>void readTreasury(true);
    function clearTreasury(){++treasuryGeneration;treasuryRead.disabled=older.disabled=false;older.hidden=true;historyCursor=null;treasuryStatus.replaceChildren();}
    new MutationObserver(()=>{if(screen('networkManagement').hidden)clearTreasury();}).observe(screen('networkManagement'),{attributes:true,attributeFilter:['hidden']});
    const buyBox=el('details',null,'wallet-bank-controls');
    buyBox.append(el('summary','Protected purchase through Leges Universum LLC'));
    const ordinaryBox=el('details',null,'wallet-bank-controls'),marketState=el('p'),marketLinks=el('div',null,'actions');
    const checkMarkets=el('button','Check Kraken markets');checkMarkets.type='button';marketState.setAttribute('role','status');
    ordinaryBox.append(el('summary','Buy or sell DUBYT on Kraken'),el('p','Trade from your own Kraken account at market or limit prices. Personal purchase protection applies only to the separate company route.'),checkMarkets,marketState,marketLinks);
    async function refreshMarkets(){
      checkMarkets.disabled=true;marketLinks.replaceChildren();marketState.textContent='Checking Kraken…';
      try{
        const data=await api('/reserve/buy/markets',{});
        for(const {quote,url} of data.markets){
          if(!['USD','USDC','USDT'].includes(quote)||url!=='https://pro.kraken.com/app/trade/dubyt-'+quote.toLowerCase())continue;
          const link=el('a','Trade DUBYT/'+quote+' on Kraken');link.href=url;link.target='_blank';link.rel='noopener noreferrer';marketLinks.append(link);
        }
        marketState.textContent=marketLinks.childElementCount?'Choose an available market.':'Kraken currently lists no online DUBYT market for USD, USDC or USDT.';
      }catch{marketState.textContent='Kraken market availability could not be verified.';}
      finally{checkMarkets.disabled=false;}
    }
    checkMarkets.onclick=()=>void refreshMarkets();ordinaryBox.ontoggle=()=>{if(ordinaryBox.open&&!checkMarkets.disabled)void refreshMarkets();};
    const buyForm=el('form',null,'wallet-bank-controls'),buyStatus=el('p'),buyHistory=el('div');
    buyStatus.setAttribute('role','status');
    const buyField=(title,control)=>{const label=el('label',title);label.append(control);buyForm.append(label);return control;};
    const settlement=buyField('Payment asset',el('select'));
    for(const a of ['USD','USDC','USDT'])settlement.add(new Option(a,a));
    const buyQty=buyField('DUBYT quantity',el('input')),buyLimit=buyField('Maximum total payment including fees',el('input'));
    for(const input of [buyQty,buyLimit]){input.required=true;input.inputMode='decimal';}
    const reviewBuy=el('button','Review request');reviewBuy.type='submit';buyForm.append(reviewBuy);
    const reviewBox=el('div',null,'wallet-bank-controls'),summary=el('p');
    const pwLabel=el('label','Wallet password'),pw=el('input');pw.type='password';pw.autocomplete='current-password';pwLabel.append(pw);
    const approve=el('button','Sign and save request'),change=el('button','Edit request');
    reviewBox.append(summary,pwLabel,approve,change);reviewBox.hidden=true;
    buyBox.append(el('p','Sign a purchase request and export it for the company. Exchange execution requires an approved institutional route.'),buyForm,reviewBox,buyStatus,buyHistory);
    hub.after(ordinaryBox,buyBox);
    const intake=el('details',null,'wallet-bank-controls'),intakeStatus=el('div'),fileInput=el('input'),importLabel=el('label','Signed purchase request file');
    fileInput.type='file';fileInput.accept='.json,application/json';importLabel.append(fileInput);
    intake.append(el('summary','Company purchase requests'),importLabel,intakeStatus);screen('networkManagement').append(intake);
    async function showInbox(){
      const who=current(),epoch=buyEpoch;if(!companyAccess())return;
      const data=await api('/reserve/buy/inbox',{});
      if(epoch!==buyEpoch||who!==current()||!companyAccess())return;
      intakeStatus.replaceChildren();for(const {intent:i} of data.requests){
        const expired=i.expires<=Date.now()/1000;
        intakeStatus.append(el('p',i.id+' · '+decimals(i.quantityMicro,6)+' DUBYT · up to '+
          decimals(i.maxDebitUnits,i.asset==='USD'?2:6)+' '+i.asset+' · '+i.wallet+' · '+(expired?'Expired':'Received for review')));
        if(!expired){const native=i.domain==='BUY_DUBYT_WITH_NATIVE_HEDGE_LOCK_V1',prepare=el('button',native?'Export signed purchase for settlement':'Export for network registration');prepare.type='button';intakeStatus.append(prepare);
          prepare.onclick=async()=>{try{const draft=await api('/reserve/buy/prepare',{id:i.id});
            if(epoch!==buyEpoch||!companyAccess())return;downloadBuyFile(draft,(native?'DueByte-settlement-':'DueByte-registration-')+i.id);
          }catch{if(epoch===buyEpoch)intakeStatus.textContent='Could not prepare the request. Refresh the inbox.';}};}
      }
      if(!data.requests.length)intakeStatus.textContent='No requests received.';
    }
    intake.ontoggle=()=>{if(intake.open)void showInbox().catch(()=>{});};
    fileInput.onchange=async()=>{const epoch=buyEpoch,file=fileInput.files[0];fileInput.value='';
      if(!file||!companyAccess())return;
      try{if(file.size>12000)throw Error('Invalid request size.');const packet=JSON.parse(await file.text());
        if(epoch!==buyEpoch||!companyAccess())return;await api('/reserve/buy/import',{packet});await showInbox();
      }catch{if(epoch===buyEpoch)intakeStatus.textContent='Import failed. Check the signature, wallet network and expiry.';}};
    let reviewed=null,buyEpoch=0,buyBusy=false;
    function clearBuyForm(){++buyEpoch;reviewed=null;pw.value=buyQty.value=buyLimit.value='';settlement.selectedIndex=0;reviewBox.hidden=true;buyForm.hidden=false;buyHistory.replaceChildren();buyStatus.textContent='';intakeStatus.replaceChildren();fileInput.value='';}
    function asBuyUnits(raw,scale){
      const m=/^(0|[1-9]\d{0,19})(?:\.(\d+))?$/.exec(raw.trim());
      if(!m||(m[2]||'').length>scale)throw Error('Enter a positive amount with the supported precision.');
      const units=BigInt(m[1])*10n**BigInt(scale)+BigInt((m[2]||'').padEnd(scale,'0'));
      if(units<=0n||units>18446744073709551615n)throw Error('Amount outside the supported range.');
      return String(units);
    }
    function downloadBuyFile(data,name){
      const href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})),a=el('a');
      a.href=href;a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
    }
    function showPacket(packet){
      const line=el('p','Saved locally · '+packet.intent.id+' · '+decimals(packet.intent.quantityMicro,6)+' DUBYT');
      const download=el('button','Export signed request');download.type='button';
      download.onclick=()=>{if(packet.intent.wallet!==current()||packet.intent.network!==lastStatus?.network)return;
        downloadBuyFile(packet,'DueByte-buy-'+packet.intent.id);};
      buyHistory.append(line,download);
    }
    async function loadBuyHistory(){
      const who=current(),epoch=buyEpoch;if(!who)return;
      const data=await api('/reserve/buy/latest',{});
      if(epoch!==buyEpoch||who!==current())return;
      buyHistory.replaceChildren();for(const packet of data.packets)showPacket(packet);
    }
    buyBox.ontoggle=()=>{if(buyBox.open)void loadBuyHistory().catch(()=>{});else pw.value='';};
    buyForm.onsubmit=e=>{
      e.preventDefault();const wallet=current();if(!wallet)return;
      try{
        const now=Math.floor(Date.now()/1000),asset=settlement.value;
        reviewed={domain:nativePolicy?'BUY_DUBYT_WITH_NATIVE_HEDGE_LOCK_V1':'REGISTER_PROTECTED_BUY_REQUEST_V1',...(nativePolicy?{reservePolicy:nativePolicy.policy}:{}),network:lastStatus.network,venue:'Kraken',route:'company_account',wallet,id:crypto.randomUUID(),asset,
          quantityMicro:asBuyUnits(buyQty.value,6),maxDebitUnits:asBuyUnits(buyLimit.value,asset==='USD'?2:6),created:now,expires:now+(nativePolicy?300:86400)};
        summary.textContent='Buy '+decimals(reviewed.quantityMicro,6)+' DUBYT for up to '+decimals(reviewed.maxDebitUnits,asset==='USD'?2:6)+' '+asset+
          ', including fees. Execution through Leges Universum LLC. Receiving wallet: '+wallet+'. Expires '+new Date(reviewed.expires*1000).toISOString()+'.';
        if(nativePolicy)summary.textContent+=' The delivered DUBYT will be locked in this purchase lot. Exercising the lot returns DUBYT for 95% of its purchase value in USDRM.';
        buyStatus.textContent='';buyForm.hidden=true;reviewBox.hidden=false;pw.focus();
      }catch(error){buyStatus.textContent=error.message;}
    };
    change.onclick=()=>{reviewed=null;pw.value='';reviewBox.hidden=true;buyForm.hidden=false;};
    approve.onclick=async()=>{
      const intent=reviewed,epoch=buyEpoch;if(buyBusy||!intent||intent.wallet!==current()||!pw.value)return;
      buyBusy=true;approve.disabled=change.disabled=true;
      const password=pw.value;pw.value='';
      try{
        const {packet}=await api('/reserve/buy/sign',{intent,password});
        if(epoch!==buyEpoch||intent.wallet!==current())return;
        clearBuyForm();showPacket(packet);buyStatus.textContent='Signed and saved locally. No order sent to Kraken.';
        void loadBuyHistory().catch(()=>{});
      }catch(error){if(epoch===buyEpoch)buyStatus.textContent=error.message;}
      finally{buyBusy=false;approve.disabled=change.disabled=false;}
    };

    function currencies(){
      for(const [control,side] of [[pay,0],[receive,1]]){
        const values=side===0?[...new Set(['DUBYT','USDB',...entries.map(r=>r.direction.split('/')[0])])]:
          [...new Set([...(native(pay.value)?['DUBYT','USDB']:[]),...entries.filter(r=>r.direction.split('/')[0]===pay.value).map(r=>r.direction.split('/')[1])])];
        if(nativePolicy){
          if(side===0){for(const asset of ['USD','USDC','USDT'])if(!values.includes(asset))values.push(asset);}
          else if(['USD','USDC','USDT'].includes(pay.value)&&!values.includes('DUBYT'))values.unshift('DUBYT');
        }
        if(side===1&&pay.value==='DUBYT'&&purchaseOwner===current())values.splice(values.indexOf('USDB')+1,0,...purchaseRows.map(lotValue));
        const old=control.value,existing=[...control.options].map(o=>o.value);
        if(values.join('|')!==existing.join('|')||(side===1&&purchaseRows.some(l=>[...control.options].some(o=>o.value===lotValue(l)&&o.textContent!==lotName(l))))){
          control.replaceChildren(...values.map(v=>{const lot=purchaseRows.find(l=>lotValue(l)===v);return new Option(lot?lotName(lot):symbol(v),v);}));
          control.value=values.includes(old)?old:values[0]||'';
        }
      }
      if(pay.value===receive.value)receive.value=pay.value==='USDB'?'DUBYT':'USDB';
    }
    function display(){
      currencies();syncPayMenu();syncReceiveMenu();
      const ticket=++seq;clearTimeout(timer);estimate=null;rates=[];
      const direction=pair(),fiat=!selectedLot()&&(!native(pay.value)||!native(receive.value));
      hub.classList.toggle('fiat-route',fiat);
      for(const [coin,id] of [[pay,'pay'],[receive,'receive']]){
        const address=$('exchange-'+id+'-coin-address'),label=hub.querySelector('label[for="'+address.id+'"]');
        label.dataset.nativeLabel??=label.textContent;label.textContent=label.dataset.nativeLabel;
        if(fiat&&!address.readOnly)address.dataset.nativeValue=address.value;
        if(!fiat&&address.readOnly){address.value=address.dataset.nativeValue??current()??'';delete address.dataset.nativeValue;}
        address.readOnly=fiat;
        if(fiat)address.value=current()||'';
        address.hidden=label.hidden=false;
        if(fiat&&!native(coin.value)){label.textContent=pay.value==='USDB'?'Operator wallet receiving USDRM':'Operator wallet';address.value='';}
      }
      const buying=Boolean(nativePolicy&&receive.value==='DUBYT'&&['USD','USDC','USDT'].includes(pay.value));
      buyBox.hidden=Boolean(nativePolicy)&&!buying;
      if(buying){settlement.value=pay.value;settlement.disabled=true;buyBox.open=true;}
      else settlement.disabled=false;
      if(showProtection())return;
      exchange.disabled=picker.disabled=true;
      picker.replaceChildren(new Option('No available operator',''));
      beneficiaries.hidden=true;cardRow.hidden=!(pay.value==='USDB'&&!native(receive.value)&&entries.some(r=>r.direction===pair()));
      const bound=entries.find(r=>r.direction===pair()&&activeCard?.key===cardKey(r));
      cardLabel.textContent=bound?'Payout card •••• '+activeCard.last4:'Payout card';bankInstead.hidden=!bound;
      payout.textContent=fiat?'Enter an amount to check operator quotes.':'No executable offer is available for this pair.';
      if(!fiat)return;
      const options=entries.filter(r=>r.direction===direction),minor=asMinor(quantity.value,pay.value);
      if(!options.length){payout.textContent='No operator supports this direction.';return;}
      if(!minor)return;
      payout.textContent='Checking available rates…';
      timer=setTimeout(async()=>{
        const results=await Promise.allSettled(options.map(async r=>({...r,...await client('estimate',{operator:r.operator,direction,inputMinor:minor})})));
        if(ticket!==seq)return;
        rates=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
        picker.replaceChildren(new Option(rates.length?'Choose an operator':'No available operator',''));
        for(const r of rates)picker.add(new Option(r.operator+' · '+money(r.outputMinor,receive.value),r.operator));
        picker.disabled=!rates.length;
        const linked=rates.find(r=>activeCard?.key===cardKey(r));
        if(linked)picker.value=linked.operator;else if(rates.length===1)picker.value=rates[0].operator;
        chooseRate();
      },300);
    }
    function chooseRate(){
      clearDetails();estimate=rates.find(r=>r.operator===picker.value);
      const useCard=estimate&&activeCard?.key===cardKey(estimate);
      const linked=useCard||(!estimate&&entries.some(r=>r.direction===pair()&&activeCard?.key===cardKey(r)));
      cardLabel.textContent=linked?'Payout card •••• '+activeCard.last4:'Payout card';bankInstead.hidden=!linked;
      beneficiaries.hidden=!(estimate&&pay.value==='USDB')||!!useCard;
      if(hub.classList.contains('fiat-route')){
        $('exchange-'+(pay.value==='USDB'?'receive':'pay')+'-coin-address').value=estimate?.operator||'';
      }
      exchange.disabled=!estimate||submitting;
      payout.textContent=estimate?'You receive '+money(estimate.outputMinor,receive.value):rates.length?'Choose an operator.':'No available offer for this amount.';
    }
    picker.onchange=chooseRate;quantity.oninput=display;
    const oldPay=pay.onchange,oldReceive=receive.onchange;
    pay.onchange=()=>{if(native(pay.value)&&native(receive.value))oldPay?.();else if(!native(pay.value))currencies();
      else if(!entries.some(r=>r.direction===pair()))receive.value=pay.value==='USDB'?'DUBYT':'USDB';clearDetails();display();};
    receive.onchange=()=>{if(selectedLot()){clearDetails();display();return;}if(nativePolicy&&receive.value==='DUBYT'&&['USD','USDC','USDT'].includes(pay.value)){clearDetails();display();return;}if(native(receive.value)&&native(pay.value))oldReceive?.();else if(!native(receive.value))pay.value='USDB';
      else if(!entries.some(r=>r.direction===pair()))pay.value=receive.value==='USDB'?'DUBYT':'USDB';clearDetails();display();};
    exchange.onclick=async()=>{if(selectedLot()){reviewHedge();return;}
      const choice=estimate,ticket=seq,who=current();
      if(!choice||submitting)return;
      if(choice.expires<=Date.now()/1000){display();return;}
      submitting=true;exchange.disabled=true;
      try{
        const beneficiary={holder:holder.value.trim(),account:account.value.trim(),bank:bankName.value.trim()};
        const card=activeCard?.key===cardKey(choice)?activeCard:null;
        const offer=await client('quote',{operator:choice.operator,direction:pair(),inputMinor:asMinor(quantity.value,pay.value),beneficiary,enrollment:card?.enrollment});
        if(ticket!==seq||estimate!==choice||who!==current())return;
        const q=offer.quote,dl=el('dl',null,'issuer-record');
        const data=[['Operator',q.operator],['You pay',money(q.inputMinor,pay.value)],['You receive',money(q.outputMinor,receive.value)],
          ['Operator fee included in input',money(q.feeMinor,pay.value)],['Expires',new Date(q.expires*1000).toISOString()]];
        if(offer.funding)data.push(['Network fee',money(offer.funding.feeCents,'USDB')],['Beneficiary',card?'Payout card •••• '+card.last4:beneficiary.holder+' · '+beneficiary.bank+' · ending '+beneficiary.account.slice(-4)]);
        for(const [k,v] of data)dl.append(el('dt',k),el('dd',v));
        confirmDialog.replaceChildren(el('h2','Review exchange'),dl);
        const password=field(confirmDialog,'Wallet password',input('password'));
        const error=el('p');error.setAttribute('role','status');confirmDialog.append(error);
        const actions=el('div',null,'wallet-bank-actions');confirmDialog.append(actions);
        button(actions,'Sign exchange',async()=>{
          if(ticket!==seq||estimate!==choice||who!==current()){confirmDialog.close();return;}
          try{
            const r=await client('accept',{operator:q.operator,direction:q.direction,offer,enrollment:card?.enrollment,password:password.value});
            confirmDialog.close();clearDetails();
            const receipt={'Order':r.id,'Order status':r.state,'Paid amount requested':money(q.inputMinor,pay.value),
              'Net amount quoted':money(q.outputMinor,receive.value),'Operator':q.operator,'Wallet':q.customer};
            if(r.reference){receipt['Network payment reference']=r.reference;receipt['USDRM funding']=r.funding?.confirmed?'Confirmed':'Awaiting verified credit';}
            modal('Exchange order receipt',receipt);
            if(pay.value!=='USDB'&&r.state==='awaiting-funds')bankDetails(dialog,r.id,q,'Deposit instructions');
            button(dialog.querySelector('.wallet-bank-actions')||dialog,'Save receipt',()=>download(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}),'DueByte-order-'+r.id+'.json'));
          }catch(e){error.textContent=e.message;}finally{password.value='';}
        });
        button(actions,'Cancel',()=>confirmDialog.close());confirmDialog.onclose=()=>{password.value='';};
        confirmDialog.showModal();password.focus();
      }catch(e){if(ticket===seq)payout.textContent=e.message;}
      finally{submitting=false;exchange.disabled=!estimate;}
    };
    const desk=el('section');desk.id='financial-statements';desk.hidden=true;
    screen('financialOperations').append(desk);
    const directions=el('p'),controls=el('div',null,'wallet-bank-actions');
    desk.append(el('h2','Approved directions'),directions,controls);
    button(controls,'Refresh statements',()=>{
      stamp=0;window.scheduleExchangePicker();
      for(const section of desk.querySelectorAll('details.financial-statement[open]'))section.ontoggle();
    });
    const clientHistory=el('section');clientHistory.hidden=true;hub.after(clientHistory);
    const journalPanels=[];
    function bankDetails(parent,id,quote,title){
      const section=el('details'),summary=el('summary',title),content=el('div');section.append(summary,content);parent.append(section);
      let revision=0;
      section.ontoggle=()=>{
        const tick=++revision,who=current();content.replaceChildren();
        if(!section.open)return;
        const pass=field(content,'Wallet password',input('password')),status=el('p');status.setAttribute('role','status');
        const open=button(content,'View bank details',async()=>{
          const password=pass.value;pass.value='';open.disabled=true;
          try{
            const d=await client('bank-details',{order:id,quote,password});
            if(tick!==revision||who!==current()||!section.isConnected||!section.open)return;
            const record=el('dl',null,'issuer-record');
            for(const [k,v] of [['Account holder',d.holder],['Bank',d.bank],['Account number or IBAN',d.account],['Payment reference',d.reference]])record.append(el('dt',k),el('dd',v));
            content.replaceChildren(record);
          }catch(e){if(tick===revision)status.textContent=e.message;}
          finally{open.disabled=false;}
        });content.append(status);
      };
    }
    function journal(parent,title,role,direction){
      const section=el('details',null,'financial-statement'),summary=el('summary',title),content=el('div');
      parent.append(section);section.append(summary,content);journalPanels.push(section);
      const stack=[0];let epoch=0;
      async function draw(password){
        const currentPage=stack.length,ticket=++epoch,who=current();
        content.replaceChildren(el('p','Loading statement…'));
        try{
          const result=await client('statement',{role,direction,before:stack.at(-1),password});
          if(ticket!==epoch||who!==current()||!section.open)return;
          content.replaceChildren();
          if(result.unlock){
            const form=el('div',null,'wallet-bank-controls');content.append(form);
            const password=field(form,'Wallet password',input('password'));
            button(form,'Open private statement',()=>{const secret=password.value;password.value='';return draw(secret);});return;
          }
          if(!result.rows.length){content.append(el('p','No exchange orders.'));return;}
          const scroll=el('div',null,'statement-scroll'),table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
          for(const h of ['Accepted (UTC)','Amount paid in','Net amount due','Beneficiary','Status','Receipt'])head.append(el('th',h));
          for(const r of result.rows){
            const q=r.quote,[from,to]=q.direction.split('/');
            const state=({'awaiting-funds':'Awaiting funds',funded:'Funds received',settled:'Settled',refunded:'Refunded'})[r.state];
            const recipient=to==='USDB'?q.customer:q.beneficiaryRef,stamp=new Date(r.accepted_at*1000).toISOString().replace('T',' ').slice(0,19);
            const receipt={'Order':r.id,'Accepted (UTC)':stamp,'Status':state,'Input amount':money(q.inputMinor,from),
              'Net output':money(q.outputMinor,to),'Operator':q.operator,'Customer wallet':q.customer,'Beneficiary reference':recipient};
            const row=body.insertRow();
            for(const v of [stamp,receipt['Input amount'],receipt['Net output'],recipient,state])row.insertCell().textContent=v;
            if(role==='operator'&&from==='USDB')bankDetails(row.cells[3],r.id,q,'Beneficiary bank details');
            if(role==='customer'&&from!=='USDB'&&r.state==='awaiting-funds')bankDetails(row.cells[3],r.id,q,'Deposit instructions');
            button(row.insertCell(),'Open receipt',()=>{modal('Exchange order receipt',receipt);
              button(dialog.querySelector('.wallet-bank-actions'),'Save receipt',()=>download(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}),'DueByte-order-'+r.id+'.json'));});
          }
          scroll.append(table);content.append(scroll);
          const nav=el('nav',null,'history-pagination'),buttons=el('div',null,'history-page-actions');nav.setAttribute('aria-label',title+' pages');
          nav.append(el('p','Page '+currentPage),buttons);content.append(nav);
          button(buttons,'‹ Previous',()=>{stack.pop();return draw();}).disabled=currentPage===1;
          button(buttons,'Next ›',()=>{stack.push(result.next);return draw();}).disabled=!result.next;
        }catch(e){if(ticket===epoch&&who===current())content.replaceChildren(el('p',e.message));}
      }
      section.ontoggle=()=>{epoch++;stack.splice(1);if(section.open)void draw();else content.replaceChildren();};
    }
    journal(clientHistory,'Fiat exchange history','customer','all');
    journal(desk,'USDRM received for fiat payouts','operator','payout');
    journal(desk,'Fiat deposits for USDRM credit','operator','deposit');

    let directoryNetwork=null;
    function hideDesk(){
      admittedOperator=null;syncRoleTabs();desk.hidden=true;directions.textContent='';
      for(const section of desk.querySelectorAll('.financial-statement')){
        section.open=false;section.lastElementChild.replaceChildren();
      }
    }
    const oldSchedule=window.scheduleExchangePicker;
    window.scheduleExchangePicker=()=>{
      oldSchedule?.();
      const who=current(),network=lastStatus?.network;
      if(owner!==who||directoryNetwork!==network){
        directoryNetwork=network;hideDesk();
        activeCard=null;if(cardDlg.open)cardDlg.close();
        owner=who;clearBuyForm();clearTreasury();reloadLots();++request;entries=[];stamp=0;clearDetails();currencies();display();
        for(const id of ['pay','receive'])$('exchange-'+id+'-coin-address').value=who||'';
        if(confirmDialog.open)confirmDialog.close();
        desk.hidden=clientHistory.hidden=true;for(const panel of journalPanels)panel.open=false;
      }
      reloadLots(false);
      if(admittedOperator&&!operatorAccess())hideDesk();
      const interval=screen('exchange').hidden&&screen('financialOperations').hidden?60000:15000;
      if(!who||Date.now()-stamp<interval)return;
      stamp=Date.now();const ticket=++request;
      client('directory').then(data=>{
        if(ticket!==request||who!==current()||network!==lastStatus?.network)return;
        const routes=Array.isArray(data.routes)?data.routes:[];
        if(data.operator && data.operatorExpires>Date.now()/1000){
          admittedOperator={owner:who,network,expires:data.operatorExpires};syncRoleTabs();desk.hidden=false;
          const own=routes.filter(r=>r.operator===who).map(r=>directionLabel(r.direction).replace('/',' → '));
          directions.textContent=own.length?own.join(' · '):'No approved exchange directions.';
        }else hideDesk();
        clientHistory.hidden=!data.configured;
        if(JSON.stringify(entries)!==JSON.stringify(routes)){entries=routes;currencies();display();}
      }).catch(()=>{if(ticket===request){hideDesk();if(entries.length){entries=[];currencies();display();}}});
    };
    new MutationObserver(()=>window.scheduleExchangePicker?.()).observe(screen('exchange'),{attributes:true,attributeFilter:['hidden']});

  }

  (() => {
    const hub=$('exchange-hub'),pane=el('section'),operator=el('section');
    pane.id='funded-exchange';operator.id='funded-operator';
    pane.hidden=operator.hidden=true;hub.append(pane);screen('collateral').prepend(operator);
    const style=el('style');style.textContent=`
      .funded-active .indicative-directory,#funded-operator[hidden],#funded-exchange[hidden]{display:none!important}
      .funded-fields,.funded-actions{display:flex;flex-wrap:wrap;align-items:end;gap:14px;margin:14px 0}
      .funded-fields label{display:grid;gap:6px;flex:1 1 145px;min-width:0}
      .funded-fields :is(input,select){width:100%;min-height:40px;box-sizing:border-box}
      .funded-record{overflow-wrap:anywhere;line-height:1.5}
      #funded-exchange td,#funded-exchange th{text-align:left;padding:8px;overflow-wrap:anywhere}
      #funded-exchange table{table-layout:fixed;width:100%}
      #funded-exchange td button{white-space:normal;overflow-wrap:anywhere;width:100%;text-align:left}
      #funded-exchange [aria-pressed=true]{border-color:var(--accent,#fb821b)}
      #funded-confirm,#funded-receipt{max-width:min(560px,85vw)}#funded-confirm dd,#funded-receipt dd{overflow-wrap:anywhere;margin:2px 0 8px}#funded-receipt dt{color:var(--muted)}
      #funded-receipt dl{display:grid;grid-template-columns:minmax(85px,1fr) minmax(0,2fr);gap:6px 14px}
      details.funded-history{box-sizing:border-box;width:100%;padding:8px 20px 12px;border:1px solid var(--border);border-radius:4px}
      .funded-history summary{cursor:pointer;list-style-position:inside}
      .funded-history .funded-record{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:10px 0}
      .funded-history .funded-record button{margin-inline-start:auto}
      .funded-history nav.history-pagination{padding-inline:0;margin-inline:0}
      .funded-history nav.history-pagination p:not(.wait-indicator)::before{display:none}
      @media(max-width:600px){details.funded-history{padding-inline:12px}}
      #funded-confirm input{display:block;max-width:100%}
    `;document.head.append(style);
    const other=c=>c==='USDB'?'DUBYT':'USDB',places=c=>c==='USDB'?2:6;
    const value=(n,c)=>{const d=places(c),v=BigInt(n),s=10n**BigInt(d);return (v/s)+'.'+String(v%s).padStart(d,'0')+' '+symbol(c);};
    const rate=o=>{const n=BigInt(o.numerator)*10n**BigInt(places(o.pay)+8),d=BigInt(o.denominator)*10n**BigInt(places(other(o.pay)));
      const raw=(n/d).toString().padStart(9,'0');return raw.slice(0,-8)+'.'+raw.slice(-8).replace(/0+$/,'').padEnd(1,'0');};
    const addButton=(p,label,fn)=>{const b=el('button',label);b.type='button';p.append(b);b.onclick=()=>Promise.resolve().then(fn).catch(e=>report(e.message));return b;};
    function control(p,label,node){const l=el('label',label);node.setAttribute('aria-label',label);l.append(node);p.append(l);return node;}
    function section(p,title){p.append(el('h3',title));const line=el('p',null,'hint');p.append(line);return line;}
    const pilot='Closed pilot · test balances';
    const balance=section(pane,'Exchange operators'),opBalance=section(operator,'My exchange');
    const choices=el('div',null,'operator-fields');pane.append(choices);
    const qty=control(choices,'Amount to exchange',input('text','0.00'));
    qty.id='funded-exchange-amount';qty.inputMode='decimal';
    const operatorPicker=control(choices,'Exchange operator',select([]));
    const execute=addButton(choices,'Exchange',()=>review('fill'));
    const quote=el('output');quote.setAttribute('aria-live','polite');choices.append(quote);
    function drawOptions(){
      const currency=pay(), digits=places(currency);
      const parts=new RegExp('^(\\d{1,14})(?:\\.(\\d{1,'+digits+'}))?$').exec(qty.value.trim());
      const amount=parts?BigInt(parts[1]+(parts[2]||'').padEnd(digits,'0')):null;
      const now=Math.floor(Date.now()/1000);
      const offers=(view?.offers||[]).filter(o=>{
        if(o.pay!==currency||o.owner===who||o.expires<=now)return false;
        if(amount===null)return qty.value.trim()==='';
        const num=amount*BigInt(o.numerator),den=BigInt(o.denominator);
        return amount>0n && amount>=BigInt(o.min) && amount<=BigInt(o.max) && num%den===0n && num/den<=BigInt(o.remaining);
      });
      const previous=selected?.id;
      operatorPicker.replaceChildren(new Option(offers.length?'Choose an operator':'No available operator',''));
      for(const o of offers)operatorPicker.add(new Option(o.owner+' · '+rate(o)+' '+symbol(other(currency))+' / '+symbol(currency),o.id));
      selected=offers.find(o=>o.id===previous);
      operatorPicker.disabled=!offers.length;operatorPicker.value=selected?.id||'';
      operatorPicker.onchange=()=>{selected=offers.find(o=>o.id===operatorPicker.value);preview();};
      preview();
      if(!offers.length)quote.textContent='No available offer for this pair and amount.';
    }

    const opFields=el('div',null,'funded-fields');operator.append(opFields);
    const side=control(opFields,'Customer pays',select(['USDB','DUBYT']));
    const price=control(opFields,'Rate · units received per unit paid',input('text','1.00'));
    const limitLabel=el('label'),limit=input('text','0.00');opFields.append(limitLabel);
    const opTerms=()=>limitLabel.replaceChildren(document.createTextNode('Limit to reserve ('+symbol(other(side.value))+')'),limit);
    side.onchange=opTerms;opTerms();price.inputMode=limit.inputMode='decimal';
    operator.append(el('p','Offer duration: 24 hours. Only the unused limit remains reserved.','hint'));
    const publish=addButton(operator,'Sign rate and reserve limit',()=>review('offer'));
    const opRecords=el('div',null,'funded-record'),records=el('div',null,'funded-record');
    operator.append(opRecords);pane.append(records);
    const dlg=el('dialog');dlg.id='funded-confirm';document.body.append(dlg);
    const receipt=el('dialog');receipt.id='funded-receipt';receipt.setAttribute('aria-labelledby','funded-receipt-title');document.body.append(receipt);
    function showReceipt(r){
      const title=el('h3','Exchange receipt');title.id='funded-receipt-title';
      const dl=el('dl');receipt.replaceChildren(title,el('p','Settled · closed pilot'),dl);
      const rows=[['Block',String(r.height)],['Confirmed (UTC)',r.time?new Date(r.time*1000).toISOString().replace('T',' ').replace('.000Z',' UTC'):'Unavailable'],
       ['Paid',value(r.input,r.pay)],['Received',value(r.output,other(r.pay))],['Exchange rate',rate(r)+' '+symbol(other(r.pay))+' / '+symbol(r.pay)],
       ['Fee paid by sender',value(r.feeCents,'USDB')],['Sending address',r.source],['Receiving address',r.recipient],['Exchange wallet',r.operator],
       ['Order',r.order||r.digest],['Signed offer',r.offer]];
      for(const [k,v] of rows)dl.append(el('dt',k),el('dd',v));
      addButton(receipt,'Save receipt',()=>download(new Blob([JSON.stringify(Object.fromEntries(rows),null,2)],{type:'application/json'}),'DueByte-exchange-'+r.height+'.json'));
      const close=addButton(receipt,'Close',()=>receipt.close());receipt.showModal();close.focus();
    }
    function history(parent){
      const panel=el('details',null,'funded-history'),summary=el('summary','Exchange history'),items=el('div'),note=el('p');
      let seq=0,through=null;const pagers=[];
      function pager(position){
        const nav=el('nav',null,'history-pagination'),actions=el('div',null,'history-page-actions'),range=el('p');
        nav.setAttribute('aria-label','Exchange history pages, '+position);nav.append(actions,range);pagers.push({actions,range});return nav;
      }
      panel.append(summary,note,pager('top'),items,pager('bottom'));parent.append(panel);
      async function page(n){
        if(!panel.open)return;
        const token=++seq,owner=current();if(n===1)through=null;
        try{
          const data=await call('funded/history',{page:n,through});if(seq!==token||current()!==owner||!panel.open)return;
          through=data.through;items.replaceChildren();note.textContent=data.total?'':'No completed exchanges.';
          for(const r of data.rows){const line=el('div',null,'funded-record');
            line.append(el('span','Block '+r.height+' · '+value(r.input,r.pay)+' → '+value(r.output,other(r.pay))));
            addButton(line,'View receipt',()=>showReceipt(r));items.append(line);}
          const totalPages=Math.max(1,Math.ceil(data.total/5)),index=data.page;
          for(const {actions,range} of pagers){
            actions.parentElement.hidden=!data.total;actions.replaceChildren();
            range.textContent='Operations '+((index-1)*5+1)+'–'+Math.min(index*5,data.total)+' of '+data.total;
            function jump(text,to,label,cls,disabled=false){const b=addButton(actions,text,()=>page(to));b.className=cls;b.setAttribute('aria-label',label);b.disabled=disabled;return b;}
            jump('‹ Previous',index-1,'Previous history page','history-page-arrow',index===1);
            actions.append(el('span','Page '+index+' of '+totalPages,'history-page-summary'));
            let last=0;
            for(const i of [...new Set([1,index-1,index,index+1,totalPages])].filter(i=>i>=1&&i<=totalPages).sort((a,b)=>a-b)){
              if(i>last+1)actions.append(el('span','…','history-page-gap'));last=i;
              const b=jump(String(i),i,'History page '+i,'history-page-number');if(i===index)b.setAttribute('aria-current','page');}
            jump('Next ›',index+1,'Next history page','history-page-arrow',index===totalPages);
          }
        }catch(e){if(seq===token&&current()===owner)note.textContent=e.message;}
      }
      panel.ontoggle=()=>{seq++;if(panel.open)void page(1);};
      return {latest:()=>page(1),clear:()=>{seq++;panel.open=false;items.replaceChildren();note.textContent='';}};
    }
    const customerHistory=history(pane),operatorHistory=history(operator);
    let view=null,who='',selected=null,serial=0,stamp='',pending=null,busy=false;
    const pay=()=>$('exchange-pay-coin').value;
    function report(s){(dlg.open?dlg.querySelector('[role=status]'):screen('collateral').hidden?quote:opBalance).textContent=s;}
    function preview(){
      execute.disabled=true;quote.textContent=selected?'Enter the amount to exchange.':'Choose a funded offer.';
      if(!selected)return;
      const f=places(pay()),m=new RegExp('^(\\d{1,14})(?:\\.(\\d{1,'+f+'}))?$').exec(qty.value.trim());if(!m)return;
      const a=BigInt(m[1]+(m[2]||'').padEnd(f,'0')),n=a*BigInt(selected.numerator),d=BigInt(selected.denominator);
      if(a<BigInt(selected.min)||a>BigInt(selected.max)||n%d||n/d>BigInt(selected.remaining)){quote.textContent='Amount outside the available limit or price precision.';return;}
      quote.textContent='You receive '+value(n/d,other(pay()))+' · Fee '+value(view.fee,'USDB');
      execute.disabled=false;
    }
    qty.oninput=drawOptions;
    function draw(){
      publish.disabled=false;
      const line=pilot+' · Available: '+value(view.dubyt,'DUBYT')+' / '+value(view.usdb,'USDB');
      opBalance.textContent=balance.textContent=line;operator.hidden=!view.node;pane.hidden=false;hub.classList.add('funded-active');
      drawOptions();
      opRecords.replaceChildren();records.replaceChildren();
      for(const o of view.ownOffers)opRecords.append(el('p','Signed offer · '+rate(o)+' '+symbol(other(o.pay))+' / '+symbol(o.pay)+' · Reserved '+value(o.remaining,other(o.pay))+' of '+value(o.limit,other(o.pay))));
      if(view.latest){const r=view.latest,mine=r.source===who,box=r.operator===who?opRecords:records;
        if(mine||r.operator===who)box.append(el('p','Settled · block '+r.height+' · '+(mine?'Paid ':'Received ')+value(r.input,r.pay)+' · '+(mine?'Received ':'Sold ')+value(r.output,other(r.pay))+(mine?' · Fee '+value(r.feeCents,'USDB'):'')));}
    }
    async function refresh(){const owner=current(),ticket=++serial;if(!owner)return;
      const result=await call('funded/view');if(ticket!==serial||owner!==current())return;
      if(result.active){who=owner;view=result;draw();}
      else{view=selected=null;pane.hidden=operator.hidden=true;hub.classList.remove('funded-active');}}
    const old=window.updateNodeDirectory;
    window.updateNodeDirectory=(a,b)=>{
      const currentStamp=[current(),a,b,screen('exchange').hidden,screen('collateral').hidden].join('|');
      if(currentStamp!==stamp){stamp=currentStamp;
        if(who!==current()){++serial;view=selected=null;who='';hub.classList.remove('funded-active');pane.hidden=operator.hidden=true;pending=null;if(dlg.open)dlg.close();if(receipt.open)receipt.close();customerHistory.clear();operatorHistory.clear();}
        if(view)draw();
        if(current()&&(!screen('exchange').hidden||!screen('collateral').hidden))void refresh().catch(e=>{if(view){selected=null;execute.disabled=publish.disabled=true;report(e.message);}});}
      if(!view)old?.(a,b);
    };
    new MutationObserver(()=>window.scheduleExchangePicker?.()).observe(screen('collateral'),{attributes:true,attributeFilter:['hidden']});
    async function review(kind){
      if(busy||!view)return;busy=true;
      try{
        if(kind==='fill'&&$('exchange-receive-coin').value.startsWith('protected/'))return;
        const fields=kind==='offer'?{kind,pay:side.value,rate:price.value.trim(),limit:limit.value.trim()}:
          {kind,pay:pay(),offer:selected.id,amount:qty.value.trim(),source:$('exchange-pay-coin-address').value.trim(),
           recipient:$('exchange-receive-coin-address').value.trim(),order:Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')};
        const exchangeOwner=kind==='offer'?who:selected.owner;
        const res=await call('funded/review',fields);
        if(kind==='fill'&&(selected?.id!==fields.offer||pay()!==fields.pay))throw Error('The selection changed. Review the current offer.');
        pending={...res,pay:fields.pay};
        const cmd=res.command,dl=el('dl');dlg.replaceChildren(el('h3',kind==='offer'?'Sign funded offer':'Confirm exchange'),dl);
        const rows=kind==='offer'?[['Exchange wallet',exchangeOwner],['Rate',rate(cmd)+' '+symbol(other(fields.pay))+' / '+symbol(fields.pay)],['Reserve',value(cmd.limit,other(fields.pay))],['Expiry',new Date(cmd.expires*1000).toISOString()]]:
          [['Exchange wallet',exchangeOwner],['You pay',value(cmd.input,fields.pay)],['You receive',value(cmd.output,other(fields.pay))],['Fee',value(cmd.feeCents,'USDB')],['Sending address',cmd.source],['Receiving address',cmd.recipient]];
        for(const [k,v] of rows)dl.append(el('dt',k),el('dd',v));
        const password=control(dlg,'Wallet password',input('password'));password.autocomplete='current-password';
        const err=el('p');err.setAttribute('role','status');dlg.append(err);
        const buttons=el('div',null,'funded-actions');dlg.append(buttons);
        const confirm=addButton(buttons,kind==='offer'?'Sign offer':'Sign exchange',async()=>{
          if(confirm.disabled||!pending)return;confirm.disabled=true;
          try{const response=await call('funded/confirm',{...pending,password:password.value});
            view=response.view;pending=null;dlg.close();draw();
            if(kind==='fill'){showReceipt(response.record);void customerHistory.latest();void operatorHistory.latest();}}
          finally{password.value='';confirm.disabled=false;}
        });dlg.oncancel=e=>{if(confirm.disabled)e.preventDefault();};addButton(buttons,'Cancel',()=>{if(!confirm.disabled){pending=null;dlg.close();}});
        dlg.showModal();password.focus();
      }finally{busy=false;}
    }
    window.scheduleExchangePicker?.();
  })();

  function operatorForm(n){
    const section=el('section'),form=el('div',null,'wallet-bank-controls');
    section.append(el('h2','Server exchange'),el('p',n.id,'address'),el('p','Local settings. Funded trading will be available after network activation.','hint'),form);
    venueTerms(form,n);
    const rate=field(form,'Purchase rate · DUBYT per USDRM',input('text','e.g. 2.000000'));
    rate.inputMode='decimal';if(n.terms)rate.value=String(n.terms.rateMicro/1000000);
    const batch=field(form,'Target bank redemption · USDRM',input('text','e.g. 10000.00'));
    batch.inputMode='decimal';if(n.terms)batch.value=(n.terms.batchCents/100).toFixed(2);
    button(form,'Save exchange settings',async()=>{
      const value=rate.value.trim();if(!/^\d{1,7}(\.\d{1,6})?$/.test(value))throw Error('Enter a positive rate with up to six decimal places.');
      const [whole,fraction='']=value.split('.');
      await call('exchange-terms',{node:n.id,rateMicro:Number(whole)*1000000+Number(fraction.padEnd(6,'0')),
        batchCents:amount(batch),issuers:[issuer]});
      await refresh();message('Exchange settings saved on this device.');
    });
    const inbox=el('div'),connection=el('p',null,'hint');connection.setAttribute('role','status');section.append(inbox,connection);
    let listKind='inbox',cursor=0,listSerial=0,rowsFingerprint='',loading=false;
    async function loadInbox(kind,after=0){
      const serial=++listSerial;listKind=kind;cursor=after;loading=true;
      let data;
      try{data=await board(kind,{node:n.id,after});}
      catch(e){if(serial===listSerial&&section.isConnected){inbox.replaceChildren();rowsFingerprint='';connection.textContent=e.message;}return;}
      finally{if(serial===listSerial)loading=false;}
      if(serial!==listSerial||!section.isConnected)return;
      connection.textContent='';
      const snapshot=JSON.stringify([kind,after,data]);if(snapshot===rowsFingerprint)return;rowsFingerprint=snapshot;
      inbox.replaceChildren(el('h3',kind==='inbox'?'Open requests from all wallets':'Your selected offers'));
      if(!data.rows.length)inbox.append(el('p','No requests on this page.','hint'));
      for(const r of data.rows){
        const row=item(inbox,fmt(r.cents)+' USDRM');row.append(el('span',r.id,'address'));
        if(kind==='selections')row.append(el('p','Selected · '+micro(r.receiveMicro)+' DUBYT at '+micro(r.rateMicro)+' DUBYT per USDRM'));
        else if(n.terms){
          const rateMicro=n.terms.rateMicro;
          button(row,'Review offer',()=>{
            modal('Quote this request',{Request:r.id,'Seller offers':fmt(r.cents)+' USDRM','Your rate':micro(rateMicro)+' DUBYT per USDRM',
              'Seller receives':micro(BigInt(r.cents)*BigInt(rateMicro)/100n)+' DUBYT',Validity:'Up to 5 minutes',Status:'Indicative offer'});
            const nonce=crypto.randomUUID();button(actions,'Send offer',async()=>{await board('offer',{node:n.id,request:r.id,rateMicro},nonce);dialog.close();message('Offer sent. The seller can choose any responding exchange.');});
          });
        }else row.append(el('p','Save a purchase rate above to quote this request.','hint'));
      }
      if(data.next)button(inbox,'Next page',()=>loadInbox(kind,data.next));
      if(after)button(inbox,'First page',()=>loadInbox(kind));
    }
    if(state?.boardAvailable){
      section.refreshRequests=()=>{if(!loading)void loadInbox(listKind,cursor);};
      if(n.terms)button(form,'Publish saved rate for 24 hours',async()=>{
        const nonce=crypto.randomUUID();
        modal('Publish exchange rate',{'Server node':n.id,'Saved purchase rate':micro(n.terms.rateMicro)+' DUBYT per USDRM',
          'Test issuing bank':issuer,Validity:'24 hours',Status:'Any seller may select this indicative rate.'});
        button(actions,'Publish rate',async()=>{await board('publish-rate',{node:n.id,rateMicro:n.terms.rateMicro},nonce);
          dialog.close();message('Your rate is listed for 24 hours.');});
      });
      button(form,'Open shared requests',()=>loadInbox('inbox'));button(form,'Selected offers',()=>loadInbox('selections'));
      button(form,'Withdraw published rate and offers',async()=>{await board('withdraw',{node:n.id});message('Published rate and open offers withdrawn.');});
    }else form.append(el('p','Shared request board disconnected.','hint'));
    const legacy=el('details');legacy.append(el('summary','Previous rate requests and settings'));
    const currentTerms=form.firstElementChild;for(const item of [...form.children])if(item!==currentTerms)legacy.append(item);
    for(const item of [...section.children])if(item!==form&&item.tagName!=='H2'&&item.className!=='address')legacy.append(item);
    section.append(legacy);section.dataset.server=n.id;operator.append(section);
    if(management.open&&!screen('collateral').hidden)section.refreshRequests?.();
  }
  function refreshOpenExchanges(){
    if(!document.hidden&&management.open&&!management.hidden&&!screen('collateral').hidden&&!dialog.open)
      for(const section of operator.children)section.refreshRequests?.();
  }
  management.addEventListener('toggle',refreshOpenExchanges);
  new MutationObserver(refreshOpenExchanges).observe(screen('collateral'),{attributes:true,attributeFilter:['hidden']});
  setInterval(refreshOpenExchanges,30000);
  function drawExchanges(){
    const verified=current()&&lastStatus.checkedAt&&!lastStatus.error&&Date.now()-lastStatus.checkedAt<60000;
    const nodes=verified&&state?.owner===current()?state.exchanges||[]:[];
    const enabled=nodes.filter(n=>n.enabled);
    management.hidden=!enabled.length;
    const fingerprint=JSON.stringify([current(),!!state?.boardAvailable,enabled]);
    if(verified&&state?.owner===current()&&fingerprint!==providerFingerprint){
      providerFingerprint=fingerprint;operator.replaceChildren();enabled.forEach(operatorForm);
      if(!enabled.length)management.open=false;
    }
    for(const panel of $('nodes-list').querySelectorAll('[data-node]')){
      const n=nodes.find(item=>item.id===panel.dataset.node);
      let actions=panel.querySelector('.exchange-activation');
      if(!n){actions?.remove();continue;}
      if(actions?.dataset.enabled===String(n.enabled))continue;
      actions?.remove();actions=el('div',null,'exchange-activation');panel.append(actions);actions.dataset.enabled=String(n.enabled);
      if(n.enabled){
        actions.append(el('strong','Exchange enabled','exchange-status'));button(actions,'Manage exchange',()=>showOperator(n.id));
        button(actions,'Disable exchange',async()=>{
          if(state?.boardAvailable)await board('withdraw',{node:n.id});
          await call('exchange-enable',{node:n.id,enabled:false});await refresh();
        });
      }else button(actions,'Create exchange',async()=>{
        const owner=current();await board('register-venue',{node:n.id});await call('exchange-enable',{node:n.id,enabled:true});await refresh();
        if(owner===current()&&!management.hidden)showOperator(n.id);
      }).classList.add('create-exchange');
    }
  }
  const tasks=el('div',null,'bank-tasks');tasks.setAttribute('role','group');tasks.setAttribute('aria-label','Bank operation');bank.append(tasks);
  const top=el('div',null,'wallet-bank-issuer');bank.append(top);issuingBankRecord(top);
  const offer=el('a','Read the bank’s public offer');offer.target='_blank';offer.rel='noopener';top.append(offer);
  const grid=el('div',null,'wallet-bank-grid');bank.append(grid);
  function card(title){const n=el('section');grid.append(n);n.append(el('h2',title));const body=el('div',null,'wallet-bank-controls');n.append(body);return body;}
  const deposit=card('Deposit USD and receive USDRM');
  field(deposit,'Deposit currency',select(['USD']));
  deposit.append(el('p','Bank API offline. You can review a test invoice. With a connected bank, each dollar of a confirmed USD deposit credits one USDRM to this wallet.','hint'));
  const funding=field(deposit,'Amount · USD',input('text','0.00'));funding.inputMode='decimal';
  button(deposit,'Review deposit invoice',()=>review('invoice',funding));
  const account=card('My USD payout account');
  const accountHint=el('p',null,'hint');account.append(accountHint);
  const holder=field(account,'Account holder',input('text','Name on the account')),bankName=field(account,'Beneficiary bank',input('text','Bank named on your USD account')),rail=field(account,'Payment method',select(['US ACH','SWIFT / IBAN']));
  const routing=field(account,'Routing number',input('text','9 digits')),number=field(account,'Account number',input('text','Include leading zeros')),iban=field(account,'IBAN',input('text','IBAN with country code')),bic=field(account,'BIC / SWIFT',input('text','8 or 11 characters'));
  rail.onchange=()=>{routing.parentElement.hidden=number.parentElement.hidden=rail.value!=='US ACH';iban.parentElement.hidden=bic.parentElement.hidden=rail.value==='US ACH';};rail.onchange();
  button(account,'Save payout account',async()=>{await call('account',{account:{holder:holder.value,bank:bankName.value,currency:'USD',...(rail.value==='US ACH'?{rail:'US_ACH',routing:routing.value,number:number.value}:{rail:'SWIFT_IBAN',iban:iban.value,bic:bic.value})}});for(const i of [holder,bankName,routing,number,iban,bic])i.value='';await refresh();message('Payout account saved.');});
  const redeem=card('Redeem USDRM'),destination=el('p',null,'hint');redeem.append(destination);const withdrawal=field(redeem,'Amount · USDRM',input('text','0.00'));withdrawal.inputMode='decimal';button(redeem,'Review redemption application',()=>review('redeem',withdrawal));
  for(const [panel,amount] of [[deposit,funding],[redeem,withdrawal]]){
    panel.parentElement.classList.add('bank-amount-first');
    panel.prepend(amount.parentElement);
  }
  grid.insertBefore(redeem.parentElement,account.parentElement);
  const docs=card('Deposit invoices');
  let bankTask='deposit';
  function selectBankTask(value){
    bankTask=value;invalidate();
    deposit.parentElement.hidden=value!=='deposit';account.parentElement.hidden=redeem.parentElement.hidden=value!=='redeem';
    for(const b of tasks.children)b.setAttribute('aria-pressed',String(b.dataset.task===value));
    docs.previousElementSibling.textContent=value==='deposit'?'Deposit invoices':'Redemption applications';draw();
  }
  for(const [key,label] of [['deposit','Deposit USD and receive USDRM'],['redeem','Redeem USDRM']]){
    const b=button(tasks,label,()=>selectBankTask(key));b.dataset.task=key;b.setAttribute('aria-pressed',String(key==='deposit'));
  }
  account.parentElement.hidden=redeem.parentElement.hidden=true;
  button(redeem,'Exchange for DUBYT',()=>{selectTab('exchange');const pay=$('exchange-pay-coin');pay.value='USDB';pay.dispatchEvent(new Event('change'));const amount=$('exchange-hub').classList.contains('funded-active')?$('funded-exchange-amount'):$('native-exchange-amount');amount.value=withdrawal.value;amount.dispatchEvent(new Event('input'));amount.focus();});
  function assetSelector(name,title){
    const wrap=el('div',null,'wallet-bank-controls'),s=field(wrap,title,select(['DUBYT','DBUSD']));currency[name]=s;
    const native=name==='send'?$('payment'):name==='receive'?$('receive-address').closest('section'):$('wallet-activity');
    if(name==='activity')$('history-heading').closest('section').classList.add('native-payments');
    (name==='activity'?screen(name).firstElementChild:native).before(wrap);const area=el(name==='send'?'div':'section');area.hidden=true;wrap.after(area);
    s.onchange=()=>{
      invalidate();
      const dbusd=s.value==='DBUSD';screen(name).dataset.currency=s.value;
      if(name==='send')switchPayment(dbusd);
      if(name==='receive')native.querySelector('h2').textContent=dbusd?'Receive USDRM':'Receive DUBYT';
      if(name==='activity'){area.hidden=!dbusd;alignSearch(dbusd)}
      if(dbusd)void refresh();
    };
    return area;
  }
  assetSelector('send','Payment currency');
  const form=$('payment'),to=$('recipient'),payment=$('amount'),quote=el('p',null,'hint');
  const options=form.querySelector('.payment-options'),slot=el('div',null,'payment-modes');
  const dubyt=el('div'),sf=el('div',null,'wallet-bank-controls');
  for(let n=options;n;){const next=n.nextElementSibling;dubyt.append(n);n=next}
  form.append(slot);slot.append(dubyt,sf);
  sf.append(quote);quote.setAttribute('role','status');
  const reviewButton=button(sf,'Review payment',()=>review('send',payment));
  let paymentEpoch=0,activeRM=false;
  const drafts=new Map();
  function switchPayment(rm,reset=false){
    if(reset){drafts.clear();$('delayed-send').checked=$('protection').checked=false}
    else if(activeRM===rm)return;
    else drafts.set(activeRM,[to.value,payment.value]);
    activeRM=rm;paymentEpoch++;watchingPayment++;
    form.dataset.asset=rm?'USDRM':'DUBYT';
    form.dataset.epoch=String(paymentEpoch);
    if($('payment-review').open)$('payment-review').close();
    clearNativeSendReview();
    [to.value,payment.value]=drafts.get(rm)??['',''];
    form.querySelector('[for=amount]').textContent='Amount · '+form.dataset.asset;
    payment.setAttribute('aria-describedby',rm?'bank-send-status':'fee-help');
    dubyt.inert=rm;sf.inert=!rm;
    $('send').type=rm?'button':'submit';
    reviewButton.type='button';
    if(lastStatus)renderPaymentReadiness(lastStatus);
  }
  quote.id='bank-send-status';
  // A USDRM submit must never enter the native DUBYT quote path.
  form.addEventListener('submit',e=>{
    if(activeRM){e.preventDefault();e.stopImmediatePropagation();if(!reviewButton.disabled)reviewButton.click()}
  },true);
  function draftGuard(){
    const owner=current(),epoch=paymentEpoch,recipient=to.value,amount=payment.value;
    return ()=>activeRM&&owner===current()&&epoch===paymentEpoch&&recipient===to.value&&amount===payment.value;
  }
  let watchingPayment=0;
  const paymentRoute=(route,data={})=>call('company-usdb/payment-'+route,data);
  function showConfirmed(receipt){
    modal('USDRM payment receipt',{'Amount':fmt(receipt.cents)+' USDRM','Network fee':fmt(receipt.feeCents)+' USDRM',
      'Sending address':receipt.source,'Receiving address':receipt.recipient,'Payment reference':receipt.reference,
      'Block':String(receipt.height),'Time (UTC)':new Date(receipt.time*1000).toISOString().replace('T',' ').slice(0,19),'Status':'Confirmed'});
    if(activeRM)payment.value='';drafts.delete(true);void refresh();
  }
  async function trackPayment(reference){
    const owner=current(),ticket=++watchingPayment;
    modal('USDRM payment',{'Payment reference':reference,'Status':'Awaiting network confirmation'});
    button(actions,'Retry signed payment',async()=>{const result=await paymentRoute('retry',{reference});if(result.confirmed)showConfirmed(result.receipt);});
    for(let i=0;i<60;i++){
      if(ticket!==watchingPayment||current()!==owner||!dialog.open||title.textContent!=='USDRM payment')return;
      try{
        const state=await paymentRoute('status',{reference});
        if(state.confirmed&&ticket===watchingPayment&&dialog.open&&title.textContent==='USDRM payment'){showConfirmed(state.receipt);return;}
      }catch(e){if(ticket===watchingPayment&&dialog.open)error.textContent=e.message;}
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  switchPayment(false,true);
  for(const input of [payment,to])input.addEventListener('keydown',e=>{
    if(activeRM&&e.key==='Enter'&&!e.isComposing){e.preventDefault();reviewButton.click()}
  });
  const lastDirectPayment=button(sf,'Last payment',async()=>{
    const still=draftGuard(),state=await paymentRoute('status');if(!still())return;
    if(state.confirmed)showConfirmed(state.receipt);
    else if(state.reference)void trackPayment(state.reference);
    else message('No signed USDRM payments from this wallet on this device.');
  });
  async function reviewDirectPayment(){
    const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(payment.value.trim());
    const cents=m?Number(m[1])*100+Number((m[2]??'').padEnd(2,'0')):0;
    if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Enter a positive USDRM amount with up to two decimal places.');
    if (/^(?:A{43}|0+|0[xX]0+)$/.test(to.value.trim())) throw Error('A zero address does not retire units. Choose a receiving wallet.');
    const still=draftGuard(),p=await paymentRoute('review',{recipient:to.value.trim(),cents});if(!still())return;
    modal('Review USDRM payment',{'Series':p.series,'Sending address':p.source,'Receiving address':p.recipient,Amount:fmt(p.cents)+' USDRM',
      'Network fee':fmt(p.feeCents)+' USDRM','Available balance':fmt(p.availableCents)+' USDRM'});
    const password=field(confirm,'Wallet password',input('password',''));password.autocomplete='current-password';
    button(actions,'Sign and send',async()=>{
      if(!still()||current()!==p.source||!dialog.open)throw Error('Open the sending wallet again.');
      try{
        const result=await paymentRoute('submit',{...p,password:password.value});
        if(result.confirmed)showConfirmed(result.receipt);else void trackPayment(p.reference);
      }catch(e){
        const state=await paymentRoute('status',{reference:p.reference}).catch(()=>null);
        if(state?.confirmed)showConfirmed(state.receipt);
        else if(state?.reference)void trackPayment(state.reference);
        else error.textContent=e.message;
      }finally{password.value='';}
    });
  }

  assetSelector('receive','Receiving currency');
  const address=$('receive-address'),receiveCopy=$('copy-address');
  // Both assets use the same network address. Keep a single focusable copy control.
  address.closest('section').querySelector('.hint').textContent='Share your DueByte public address with the sender.';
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
      if(body?.domain!=='DUEBYTE_HOME_BANK_DOCUMENT_PREVIEW_V1'||typeof body.issuer!=='string')throw Error('Select a saved USDRM receipt.');
      const entry={issuer:body.issuer,kind:body.kind,ref:body.ref},recorded=await call('receipt',entry);
      if(packet.signature!==recorded.packet.signature||packet.publicKey!==recorded.packet.publicKey||packet.algorithm!==recorded.packet.algorithm||
         JSON.stringify(body)!==JSON.stringify(recorded.packet.body))throw Error('This file does not match the recorded signed receipt.');
      await openReceipt(entry);
    }catch(e){if(owner===current())message(e.message);}
  };
  const search=$('activity-search'),searchDrafts=new Map(),nativeSearch=search.oninput;
  const searchBox=currency.activity.closest('.wallet-bank-controls');
  searchBox.append(document.querySelector('label[for=activity-search]'),search);
  const rows=el('ul');rows.className=$('activity-feed').className;activity.append(rows);
  let bankSearch=false;
  function alignSearch(rm){
    if(bankSearch!==rm)searchDrafts.set(bankSearch,search.value);
    bankSearch=rm;search.value=searchDrafts.get(rm)||'';
    search.placeholder='Operation, amount, contract or transaction';
    searchBox.hidden=false;
    if(rm)drawHistory();else if(!lastStatus?.locked)nativeSearch?.call(search);
  }
  search.oninput=e=>bankSearch?drawHistory():nativeSearch?.call(search,e);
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
    if(kind==='send'&&lastStatus.network==='duebyte-trial-fresh-20261109-v45')return reviewDirectPayment();
    const cents=amount(i),bankName=issuer,recipient=to.value.trim(),version=state.account?.version;
    if(kind==='send'){
      const still=draftGuard(),p=await call('payment-preview',{recipient,cents});if(!still())return;
      modal('Review USDRM payment',{Sender:p.sender,Recipient:p.recipient,Amount:fmt(p.cents)+' USDRM','Available balance':'0.00 USDRM',Status:'Sending is unavailable until a bank issues USDRM.'});return;
    }
    const account=kind==='redeem'&&version?await call('redemption-preview',{version}):null;
    if(!state||state.owner!==current()||issuer!==bankName)return;
    const label=kind==='invoice'?'Deposit payment invoice':'USDRM redemption application';
    const units=kind==='invoice'?'USD':'USDRM';
    const minimum=kind==='invoice'?state.minimums.depositCents:state.minimums.redemptionCents;
    if(cents<minimum){
      modal(label,{'Issuing bank':issuer,Amount:fmt(cents)+' '+units,Minimum:fmt(minimum)+' '+units,Shortfall:fmt(minimum-cents)+' '+units});
      if(kind==='redeem')button(actions,'Exchange for DUBYT',()=>{dialog.close();selectTab('exchange');const pay=$('exchange-pay-coin');pay.value='USDB';pay.dispatchEvent(new Event('change'));const amount=$('exchange-hub').classList.contains('funded-active')?$('funded-exchange-amount'):$('native-exchange-amount');amount.value=i.value;amount.dispatchEvent(new Event('input'));amount.focus();});return;
    }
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
      modal('Test transfer receipt',{'Example ID':ref,'Issuing bank':issuer,Direction:e.direction,Amount:fmt(e.cents)+' USDRM',Sender:e.sender,Recipient:e.recipient,'Network fee':fmt(e.fee)+' USDRM',Status:'Illustration only · No transfer or block'});
      button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));return;
    }
    const b=e.packet.body;
    const copy=kind==='redeem'?await call('application',{issuer,ref}):null;
    modal(labels[kind]+' receipt',{'Issuing bank':issuer,Amount:fmt(e.cents)+' '+(kind==='invoice'?'USD':'USDRM'),'Document ID':ref,Wallet:e.owner,...(copy?{'Account holder':copy.account.holder,'Receiving bank':copy.account.bank,...(copy.account.iban?{IBAN:copy.account.iban,BIC:copy.account.bic}:{'Routing number':copy.account.routing,'Account number':copy.account.number}),Consent:copy.consent}:{}),Signed:b.at,Algorithm:e.packet.algorithm,Status:'Local draft · Not submitted to a bank'});
    if(b.offer){const link=el('a','Read the accepted public offer of '+b.issuer);link.href=b.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);}
    button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e.packet,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));
    if(['invoice','redeem'].includes(kind))button(actions,'Download printable PDF',async()=>download(await call(kind==='invoice'?'invoice-pdf':'redemption-pdf',{ref,issuer}),'DueByte-'+ref+'.pdf'));
  }
  function listRow(parent,e){
    const li=el(parent===rows?'li':'div',null,'wallet-bank-actions'),info=el('div');info.style.flex='1';
    info.append(el('strong',labels[e.kind]),el('p',(e.direction?e.direction+' · ':'')+fmt(e.cents)+' '+(e.kind==='invoice'?'USD':'USDRM')+' · '+e.issuer));li.append(info);button(li,'Open receipt',()=>openReceipt(e));parent.append(li);
  }
  // The bank preview and network transfer histories have independent data sources.
  const statement=el('div',null,'usdb-statement');
  const ledger=el('table');ledger.setAttribute('aria-label','Confirmed USDRM payments');
  const headings=['Date / time (UTC)','Operation','Counterparty address','Amount','Block','Receipt'];
  const headingRow=ledger.createTHead().insertRow();
  for(const label of headings){const th=el('th',label);th.scope='col';headingRow.append(th);}
  const networkRows=ledger.createTBody();
  statement.append(ledger);rows.before(statement);
  css.append(`
    .usdb-statement{container-type:inline-size;min-width:0;margin-block:18px 8px}
    .usdb-statement table{display:table;width:100%;border-collapse:collapse;color:var(--ink);font-variant-numeric:tabular-nums}
    .usdb-statement th,.usdb-statement td{padding:12px 14px;text-align:start;vertical-align:middle;border-bottom:1px solid var(--border)}
    .usdb-statement th{background:var(--section);color:var(--muted);font-size:.82rem;font-weight:600;white-space:nowrap}
    .usdb-statement td{background:var(--surface)}
    .usdb-statement time,.usdb-statement small{display:block;white-space:nowrap}
    .usdb-statement small{margin-top:3px;color:var(--muted)}
    .usdb-statement td:nth-child(3){width:32%;font-family:ui-monospace,monospace;font-size:.88em;overflow-wrap:anywhere}
    .usdb-statement :is(td,th):nth-child(n+4){text-align:end}
    .usdb-statement td:nth-child(4){font-weight:650;white-space:nowrap}
    .usdb-statement td.credit{color:var(--success)}
    .usdb-statement button{white-space:nowrap}
    @container(max-width:52rem){
      .usdb-statement table,.usdb-statement tbody{display:block}
      .usdb-statement thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
      .usdb-statement tr{display:grid;border-block-end:1px solid var(--border);padding-block:10px}
      .usdb-statement tr td:nth-child(n){display:grid;grid-template-columns:minmax(7rem,36%) minmax(0,1fr);align-items:center;
        gap:10px;text-align:end;width:auto;border:0;padding:6px 10px;min-width:0}
      .usdb-statement td::before{content:attr(data-label);color:var(--muted);font:500 .8rem/1.35 system-ui;text-align:start}
      .usdb-statement td button{justify-self:end}
    }`);
  const historyNote=el('p',null,'hint'),historyPages=el('div',null,'wallet-bank-actions');
  statement.after(historyNote,historyPages);
  let activityOwner=null,activityPage=1,activitySearch='',activityGeneration=0,activityBusy=false,activityTimer;
  const workingHistory=()=>lastStatus?.network==='duebyte-trial-fresh-20261109-v45';
  const historyVisible=()=>workingHistory()&&current()&&!activity.hidden&&
    document.querySelector('[data-tab="activity"]')?.getAttribute('aria-current')==='page';
  function showHistoryReceipt(r){
    modal('USDRM payment receipt',{'Amount':fmt(r.cents)+' USDRM','Network fee':fmt(r.feeCents)+' USDRM',
      'Sending address':r.source,'Receiving address':r.recipient,'Transaction hash':r.txHash,
      'Payment reference':r.reference,'Block':String(r.height),'Time (UTC)':new Date(r.time*1000).toISOString()
        .replace('T',' ').slice(0,19),'Status':'Confirmed'});
  }
  function refreshNetworkActivity(reset=false){
    const owner=current(),term=search.value.trim();
    if(reset||owner!==activityOwner||term!==activitySearch){
      activityGeneration++;activityPage=1;activityOwner=owner;activitySearch=term;
      clearTimeout(activityTimer);networkRows.replaceChildren();historyPages.replaceChildren();historyNote.textContent='';
    }
    const live=workingHistory();
    statement.hidden=!live||!networkRows.children.length;historyNote.hidden=historyPages.hidden=!live;
    if(!historyVisible()||activityBusy)return;
    clearTimeout(activityTimer);
    const ticket=activityGeneration;
    activityBusy=true;
    if(!networkRows.children.length)historyNote.textContent='Checking confirmed payments…';
    let delay=10000;
    paymentRoute('history',{search:term,page:activityPage}).then(result=>{
      if(ticket!==activityGeneration||owner!==current()||!historyVisible())return;
      if(result.owner!==owner)throw Error('Payment history belongs to another wallet.');
      networkRows.replaceChildren();historyPages.replaceChildren();activityPage=result.page;
      for(const r of result.rows){
        const sent=r.source===owner,tr=networkRows.insertRow();
        const cells=headings.map(label=>{const cell=tr.insertCell();cell.dataset.label=label;return cell;});
        const iso=new Date(r.time*1000).toISOString();
        const stamp=el('time',iso.slice(5,7)+'/'+iso.slice(8,10)+'/'+iso.slice(0,4));
        stamp.dateTime=iso;stamp.append(el('small',iso.slice(11,19)));cells[0].append(stamp);
        cells[1].append(el('span',sent?'Transfer sent':'Transfer received'));
        cells[2].append(el('span',sent?r.recipient:r.source));
        cells[3].append(el('span',(sent?'−':'+')+fmt(r.cents)+' USDRM'));cells[3].classList.toggle('credit',!sent);
        cells[4].append(el('span',String(r.height)));
        button(cells[5],'Open receipt',()=>showHistoryReceipt(r));
      }
      statement.hidden=!result.rows.length;
      historyNote.textContent=result.more?'Checking earlier payments…':result.rows.length?'':term?'No matching payments.':'No confirmed USDRM payments.';
      if(result.pages>1){
        const change=delta=>{activityPage+=delta;activityGeneration++;refreshNetworkActivity();};
        button(historyPages,'‹ Previous',()=>change(-1)).disabled=result.page===1;
        historyPages.append(el('span','Page '+result.page+' of '+result.pages));
        button(historyPages,'Next ›',()=>change(1)).disabled=result.page===result.pages;
      }
      if(result.more)delay=300;
    }).catch(()=>{
      if(ticket===activityGeneration&&owner===current()&&historyVisible())historyNote.textContent='Could not refresh payment history. Retrying…';
    }).finally(()=>{
      activityBusy=false;
      if(historyVisible())activityTimer=setTimeout(refreshNetworkActivity,ticket===activityGeneration?delay:0);
    });
  }

  function drawHistory(){refreshNetworkActivity();rows.replaceChildren();if(!state)return;const query=search.value.toLowerCase().trim();for(const e of state.history)if(!(workingHistory()&&e.kind==='example')&&[labels[e.kind],e.issuer,e.ref,fmt(e.cents),e.owner,e.recipient].join(' ').toLowerCase().includes(query))listRow(rows,e);if(!rows.children.length&&!workingHistory())rows.append(el('li',query?'No matching operations.':'No USDRM operations yet.'));}
  function draw(){
    const s=state;address.textContent=current()||'—';offer.href='/wallet-bank/offer/'+1;offer.textContent='Test issuing bank · deposit and redemption terms';
    post.hidden=reload.hidden=!s?.boardAvailable;
    boardMessage.textContent=s?.boardAvailable?'Requests are open for 24 hours. Each exchange sets its own rate.':'Shared request board disconnected. No funded offers available.';
    if(!s?.boardAvailable)customerRows.replaceChildren();
    let row=$('asset-cards').querySelector('[data-asset=DBUSD]');const native=$('asset-cards').querySelector('[data-asset=DUBYT]');
    if(!row&&native){
      row=el('tr');row.dataset.asset='DBUSD';const wrap=el('div',null,'asset-address'),cell=el('td',null,'asset-address-cell'),name=el('th','USDRM','asset-name');name.scope='row';name.title='DueByte USD ReserveMark';
      const copy=el('button','Copy','asset-copy');
      copy.type='button';
      copy.setAttribute('aria-label','Copy USDRM public address');
      copy.onclick=()=>{const owner=current();if(owner)copyAddressButton(copy,owner,$('asset-message'),'USDRM public address copied.');};
      wrap.append(el('p',null,'address'),copy);cell.append(wrap);row.append(name,el('td',null,'asset-amount'),el('td','Awaiting verified balance','asset-status'),cell);native.after(row);
    }
    receiveCopy.hidden=!current();
    if(row){row.children[1].textContent='—';row.querySelector('.asset-status').textContent='Awaiting verified balance';row.querySelector('.address').textContent=current()||'—';row.querySelector('.asset-copy').hidden=!current();}
    drawCompany();
    lastDirectPayment.hidden=lastStatus?.network!=='duebyte-trial-fresh-20261109-v45';
    quote.textContent=lastDirectPayment.hidden?'No issuing bank is connected.':row?.querySelector('.asset-status')?.textContent==='Verified by DueByte'?'Available balance · '+row.querySelector('.asset-amount').textContent+' USDRM':'Checking available USDRM.';
    const savedAccount=s?.account?s.account.bank+' · ending '+s.account.ending:null;
    accountHint.textContent=savedAccount?'Saved account: '+savedAccount+'. Enter new details to replace it.':'Save fictional account details for your redemption drafts.';
    destination.textContent='Minimum direct redemption · 500.00 USDRM. '+(savedAccount?'Payout to '+savedAccount+'.':'Save a payout account before signing.');
    docs.replaceChildren();for(const e of s?.documents||[])if(e.kind===(bankTask==='deposit'?'invoice':'redeem'))listRow(docs,e);if(!docs.children.length)docs.append(el('p','Documents you sign for '+issuer+' will appear here.','hint'));
    drawHistory();drawRewards();drawExchanges();
  }
  function drawRewards(){
    function annotate(parent,text){let p=parent.querySelector('.bank-fee-value');if(!p){p=el('span',null,'bank-fee-value');p.style.display='block';parent.append(p);}p.textContent=text;}
    for(const n of $('wallet-rewards').querySelectorAll('dl>div'))annotate(n,'0.00 USDRM');
    for(const card of $('nodes-list').querySelectorAll('[data-node]'))for(const metric of card.querySelectorAll('[data-reward]')){
      annotate(metric,'0.00 USDRM');
    }
  }
  async function refresh(){const gen=++generation,owner=current();if(!owner)return;try{const s=await call('state');if(gen===generation&&owner===current()){state=s;draw();}}catch(e){if(gen===generation&&owner===current()){state=null;draw();message(e.message);}}}
  window.walletBankStatus=()=>{syncRoleTabs();window.scheduleExchangePicker?.();const owner=current(),wallet=lastStatus?.activeWallet;if(owner!==who||bankWallet!==wallet){who=owner;bankWallet=wallet;generation++;invalidate();state=null;
    management.open=false;management.hidden=true;operator.replaceChildren();providerFingerprint='';
    for(const n of [holder,bankName,routing,number,iban,bic,withdrawal,payment,funding,search,to,sale])n.value='';

    for(const s of Object.values(currency))choose(s,'DUBYT');
    switchPayment(false,true);searchDrafts.clear();alignSearch(false);draw();if(owner)void refresh();}
    else{drawExchanges();if(owner&&!lastStatus.error&&lastStatus.checkedAt!==lastVerification)void refresh();}
    lastVerification=lastStatus?.checkedAt;};
  new MutationObserver(()=>{if(!$('asset-cards').querySelector('[data-asset=DBUSD]'))draw();}).observe($('asset-cards'),{childList:true});
  new MutationObserver(()=>{drawRewards();drawExchanges();}).observe($('nodes-list'),{childList:true});
  document.addEventListener('click',e=>{if(current()&&e.target.closest('[data-tab],[data-go]'))void refresh();});
  {
    const company='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';
    const panel=el('section',null,'wallet-bank-controls');
    panel.hidden=true;screen('networkManagement').append(panel);
    panel.append(el('h2','Financial operator admissions'));
    const status=el('p');status.setAttribute('role','status');panel.append(status);
    const form=el('div',null,'wallet-bank-controls');panel.append(form);
    const operator=field(form,'Operator wallet address',input('text'));
    const scope=field(form,'Scope',select(['Operator','Payout direction','Deposit direction']));
    const currency=field(form,'Fiat currency code',input('text','PHP'));
    const origin=field(form,'Tested payment service (HTTPS origin)',input('url','https://'));
    const action=field(form,'Decision',select(['Connect','Disconnect']));
    const expiry=field(form,'Admission valid until (UTC, inclusive)',input('date'));
    const evidence=label=>field(form,label,input('file'));
    const licence=evidence('Verified licence record'),test=evidence('Passed sandbox test report'),reason=evidence('Violation case record');
    form.insertBefore(action.parentElement,currency.parentElement);
    function visible(){
      const connecting=action.value==='Connect';
      currency.parentElement.hidden=scope.value==='Operator';
      origin.parentElement.hidden=!connecting||scope.value==='Operator';
      for(const c of [expiry,licence,test])c.parentElement.hidden=!connecting;
      reason.parentElement.hidden=connecting;
    }
    scope.onchange=action.onchange=visible;visible();
    const dialog=el('dialog',null,'wallet-bank-dialog');document.body.append(dialog);
    async function digest(control){
      const file=control.files[0];if(!file||!file.size||file.size>16*1024*1024)throw Error('Choose an evidence file up to 16 MiB.');
      const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
    }
    const manage=(name,data)=>call('financial-operators/'+name,data);
    button(form,'Review decision',async()=>{
      const connecting=action.value==='Connect', fiat=currency.value.trim().toUpperCase();
      const direction=scope.value==='Operator'?'operator':scope.value==='Payout direction'?'USDB/'+fiat:fiat+'/USDB';
      const {decision:d}=await manage('review',{operator:operator.value.trim(),direction,action:connecting?'connect':'disconnect',
        serviceOrigin:connecting&&direction!=='operator'?origin.value.trim():null,
        validUntil:connecting?Math.floor(Date.parse(expiry.value+'T00:00:00Z')/1000)+86400:0,
        licenceDigest:connecting?await digest(licence):null,testDigest:connecting?await digest(test):null,reasonDigest:connecting?null:await digest(reason)});
      const lines=el('dl',null,'issuer-record');
      for(const [k,v] of [['Operator',d.operator],['Scope',directionLabel(d.direction)],['Decision',d.action],['Expires (UTC)',d.validUntil?new Date(d.validUntil*1000).toISOString():null],
        ['Payment service',d.serviceOrigin],['Licence evidence',d.licenceDigest],['Sandbox evidence',d.testDigest],['Violation record',d.reasonDigest]])if(v)lines.append(el('dt',k),el('dd',v));
      dialog.replaceChildren(el('h2','Review operator decision'),lines);
      if(!connecting)dialog.append(el('p',direction==='operator'?'This closes all directions for new orders. Existing obligations remain on record.':'This closes this direction for new orders. Existing obligations remain on record.'));
      const password=field(dialog,'Management wallet password',input('password'));
      const feedback=el('p');feedback.setAttribute('role','status');dialog.append(feedback);
      const actions=el('div',null,'wallet-bank-actions');dialog.append(actions);
      const submit=button(actions,connecting?'Sign admission':'Sign disconnection',async()=>{
        submit.disabled=true;
        try{const result=await manage('submit',{decision:d,password:password.value});
          status.textContent=result.current?'Decision recorded · '+result.id:'This decision was already superseded.';
          dialog.close();}
        catch(e){feedback.textContent=e.message;}
        finally{password.value='';submit.disabled=false;}
      });
      button(actions,'Cancel',()=>dialog.close());dialog.onclose=()=>{password.value='';};
      dialog.showModal();password.focus();
    });
    let seq=0;
    async function update(){
      const ticket=++seq;panel.hidden=!companyAccess()||screen('networkManagement').hidden;
      if(panel.hidden){if(dialog.open)dialog.close();return;}
      form.hidden=true;
      try{const r=await manage('status',{});if(ticket!==seq||current()!==company)return;
        form.hidden=!r.configured;status.textContent=r.configured?'':'The financial operator register is not connected.';}
      catch(e){if(ticket===seq)status.textContent=e.message;}
    }
    new MutationObserver(update).observe(screen('networkManagement'),{attributes:true,attributeFilter:['hidden']});
    update();
  }

  bankSelects.forEach(enhanceWalletSelect);
  window.walletBankStatus();
})();
