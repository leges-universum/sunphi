  const companyPanel=el('section',null,'wallet-bank-controls'),companyAddress='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';
  companyPanel.classList.add('company-issue');
  css.append('.company-issue{padding:16px}.company-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:12px 16px}.company-issue details{padding:12px 16px}.company-issue summary{cursor:pointer}.company-issue input:focus-visible{outline:1px solid var(--accent);outline-offset:1px}.company-issue .wallet-bank-actions{align-items:end;margin:12px 0}.company-issue .wallet-bank-actions label{flex:1 1 10rem}');
  companyPanel.append(el('h2','Credit USDB from company reserves'));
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
  const amountLabel=el('label','Amount to credit'),quantity=el('output'),digits=el('span'),unit=el('span','USDB','credit-unit');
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
      issueHint.textContent='Confirmed deposit: '+cash(funding.cents)+' USD'+(funding.used?' · Previously issued: '+cash(funding.used)+' USDB':'')+'.';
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
      companyStatus.textContent='Declared reserve: '+cash(view.head.reservedCents)+' USD · Issued: '+cash(view.head.issuedCents)+' USDB';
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
    const fields=await companyCall('receipt',{ref});modal('USDB issuance receipt',fields);
    button(actions,'Save PDF',async()=>download(await companyCall('pdf',{ref}),'DueByte-USDB-'+ref+'.pdf'));
  }
  async function companyHistory(page=1){
    const pageEpoch=++companyPage;const r=await companyCall('history',{page,through:page===1?null:companyThrough});
    if(!history.open||pageEpoch!==companyPage)return;
    companyThrough=r.through;list.replaceChildren();pager.replaceChildren();
    if(!r.through){list.textContent='No issuance records.';return;}
    const table=el('table',null,'issuance-table'),thead=el('thead'),header=el('tr'),body=el('tbody');
    const columns=['Posted (UTC)','Entry no.','Block','Credit (USDB)','Receipt'];
    table.setAttribute('aria-label','Confirmed USDB credits');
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
    modal(route==='declare'?'Confirm company reserve declaration':'Confirm USDB credit',fields);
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
    signCompany('declare',{'Declaration':'I confirm that the company’s own USD have been finally credited and set aside for USDB.','Account holder':args.holder,'Reserve bank':args.bank,'USD account':args.account,'Posting reference':args.posting,'Value date':dateText.value,'Reserve':cash(args.cents)+' USD','USDB to credit':cash(args.cents)+' USDB'},args);
  }
  function reviewIssue(){
    const d=funding,cents=available(d);
    signCompany('issue',{'Amount':cash(cents)+' USDB','Issued to':companyAddress,'Reserve evidence':'Company-signed declaration',...d.details,'Deposit reference':d.reference},
      {deposit:d.reference,used:d.used,cents});
  }
  const generate=button(issueLine,'Credit USDB',()=>{if(funding)reviewIssue();else reviewDeclaration();});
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
      if(opening){bank.prepend(companyPanel);companyStatus.textContent='Checking verified reserve…';generate.disabled=true;}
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
