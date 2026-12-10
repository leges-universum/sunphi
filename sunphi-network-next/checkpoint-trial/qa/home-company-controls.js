  const companyPanel=el('section',null,'wallet-bank-controls'),companyAddress='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';
  companyPanel.classList.add('company-issue');
  css.append('.company-issue{padding:16px}.company-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:12px 16px}.company-issue details{padding:12px 16px}.company-issue summary{cursor:pointer}.company-issue input:focus-visible{outline:1px solid var(--accent);outline-offset:1px}.company-issue .wallet-bank-actions{align-items:end;margin:12px 0}.company-issue .wallet-bank-actions label{flex:1 1 10rem}');
  companyPanel.append(el('h2','Company USDB issuance'));
  const companyStatus=el('p'),depositForm=el('details'),form=el('div',null,'company-form'),deposits=el('select');
  depositForm.append(el('summary','Declare a USD reserve deposit'),form);
  const companyInputs={};
  for(const [name,label,type] of [['holder','Account holder','text'],['bank','Reserve bank','text'],['account','USD account number or IBAN','text'],['posting','Bank posting reference','text'],['valueDate','Value date','date'],['cents','Reserved amount in USD','text']]){
    companyInputs[name]=field(form,label,input(type,''));companyInputs[name].maxLength=160;
  }
  const issueLine=el('div',null,'wallet-bank-actions'),history=el('details'),list=el('div'),pager=el('div',null,'wallet-bank-actions');
  const quantity=field(issueLine,'Amount in USDB',input('text','0.00'));
  history.append(el('summary','Issuance history'),list,pager);
  let companyView=null,companyPage=1,companyThrough=null,companyEpoch=0,companyRefreshing=false;
  const cash=c=>(c/100).toFixed(2),available=d=>d.cents-d.used;
  function parseCents(text){
    if(!/^\d{1,2}(\.\d{1,2})?$/.test(text.trim()))throw Error('Enter USD or USDB to two decimal places.');
    const [whole,frac='']=text.trim().split('.');const n=Number(whole)*100+Number(frac.padEnd(2,'0'));
    if(n<1||n>1000)throw Error('The pilot amount must be between 0.01 and 10.00.');return n;
  }
  async function companyCall(route,args={}){
    const epoch=companyEpoch,result=await call('company-usdb/'+route,args);
    if(epoch!==companyEpoch||current()!==companyAddress)throw Error('Wallet session changed.');return result;
  }
  async function refreshCompany(){
    if(companyRefreshing||!companyPanel.isConnected)return;
    const epoch=companyEpoch;companyRefreshing=true;
    try{
      const view=await companyCall('view');companyView=view;
      companyStatus.textContent='Declared reserve: '+cash(view.head.reservedCents)+' USD · Issued: '+cash(view.head.issuedCents)+' USDB · Available: '+cash(view.head.reservedCents-view.head.issuedCents)+' USD';
      deposits.replaceChildren();for(const d of view.deposits){const o=el('option',(d.details['Bank posting reference']||d.reference)+' · '+cash(available(d))+' USD');o.value=d.reference;deposits.append(o);}
      generate.disabled=!view.deposits.length;register.disabled=view.head.reservedCents>=1000;
    }catch(e){if(epoch===companyEpoch){companyStatus.textContent=e.message;companyView=null;generate.disabled=true;register.disabled=true;}}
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
    for(const row of r.rows){
      const line=el('div',null,'wallet-bank-actions');line.append(el('span',cash(row.cents)+' USDB · Block '+row.height));button(line,'View receipt',()=>showCompanyReceipt(row.reference));list.append(line);
    }
    const pages=Math.ceil(r.through/5);pager.append(el('span','Operations '+((page-1)*5+1)+'–'+Math.min(page*5,r.through)+' of '+r.through));
    button(pager,'‹ Previous',()=>companyHistory(page-1)).disabled=page===1;
    for(const i of [...new Set([1,page-1,page,page+1,pages])].filter(i=>i>0&&i<=pages).sort((a,b)=>a-b)){
      const b=button(pager,String(i),()=>companyHistory(i));if(i===page)b.setAttribute('aria-current','page');
    }
    button(pager,'Next ›',()=>companyHistory(page+1)).disabled=page===pages;
  }
  history.ontoggle=()=>{if(history.open)companyHistory().catch(e=>{if(companyPanel.isConnected)list.textContent=e.message;});};
  function signCompany(route,fields,args){
    modal(route==='declare'?'Confirm company reserve declaration':'Confirm USDB issuance',fields);
    const password=field(confirm,'Company wallet password',input('password',''));
    button(actions,route==='declare'?'Sign declaration':'Sign issuance',async()=>{
      const pass=password.value;password.value='';
      const result=await companyCall(route,{...args,password:pass});dialog.close();await refreshCompany();
      if(result.confirmed&&route==='issue'){if(history.open)await companyHistory();await showCompanyReceipt(result.ref);}
      else if(result.confirmed)companyStatus.append(' · Declaration confirmed.');
      else companyStatus.textContent='Submitted. Awaiting a verified block. Refresh to check the result.';
    });
  }
  const register=button(depositForm,'Review declaration',()=>{
    if(!companyView)throw Error('Refresh the verified reserve first.');
    const args={};for(const [name,i] of Object.entries(companyInputs)){args[name]=i.value.trim();if(!args[name])throw Error('Complete all deposit details.');}
    args.cents=parseCents(args.cents);
    signCompany('declare',{'Declaration':'I confirm that the company’s own USD have been finally credited and set aside for USDB.','Account holder':args.holder,'Reserve bank':args.bank,'USD account':args.account,'Posting reference':args.posting,'Value date':args.valueDate,'Reserve':cash(args.cents)+' USD'},args);
  });
  const generate=button(issueLine,'Generate USDB',()=>{
    const d=companyView?.deposits.find(x=>x.reference===deposits.value),cents=parseCents(quantity.value);
    if(!d||available(d)<cents)throw Error('Insufficient unused declared USD.');
    signCompany('issue',{'Amount':cash(cents)+' USDB','Issued to':companyAddress,'Reserve evidence':'Company-signed declaration','Deposit reference':d.reference},
      {deposit:d.reference,used:d.used,cents});
  });
  const source=el('label','Reserve deposit');source.append(deposits);
  const refreshBtn=el('div',null,'wallet-bank-actions');button(refreshBtn,'Refresh reserve',refreshCompany);
  companyPanel.append(companyStatus,refreshBtn,depositForm,source,issueLine,history);
  function drawCompany(){
    if(current()===companyAddress&&lastStatus.network==='duebyte-trial-fresh-20261109-v45'){
      if(!companyPanel.isConnected){bank.prepend(companyPanel);companyStatus.textContent='Checking verified reserve…';generate.disabled=true;register.disabled=true;void refreshCompany();}
    }else if(companyPanel.isConnected){
      companyEpoch++;companyPage++;companyView=null;companyRefreshing=false;companyPanel.remove();companyStatus.textContent='';
      for(const i of Object.values(companyInputs))i.value='';
      quantity.value='';deposits.replaceChildren();depositForm.open=false;history.open=false;list.replaceChildren();pager.replaceChildren();
    }
  }
