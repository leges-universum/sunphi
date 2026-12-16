// Loaded by an explicitly enabled test Home only.
'use strict';
(()=>{
{
  const bankTab=document.createElement('button');
  bankTab.type='button';bankTab.dataset.tab='bankDeposits';bankTab.textContent='Bank deposits';
  screens.bankDeposits=['Bank deposits','USD issuance, payments and redemption on the pilot ledger.'];
  document.querySelector('[data-tab="loans"]').before(bankTab);
  const section=document.createElement('div');section.dataset.screen='bankDeposits';section.className='screen';section.hidden=true;
  document.querySelector('[data-screen="loans"]').before(section);
  bankTab.onclick=()=>{
    selectTab('bankDeposits');
    if(!section.firstChild){
      const panel=document.createElement('iframe');panel.src='/bank-deposits/';panel.title='Bank deposits sandbox';
      panel.style.cssText='display:block;width:100%;height:78vh;border:0';section.append(panel);
    }
  };
}

// Native asset controls are installed only on the isolated pilot Home.
{
  const root='/bank-deposits/';
  const table=document.getElementById('asset-cards');
  const screen=name=>document.querySelector('[data-screen="'+name+'"]');
  const make=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
  function selector(id,caption){
    const label=make('label',caption),select=make('select');
    select.id=id;label.htmlFor=id;select.append(new Option('DUBYT','DUBYT'),new Option('USDRM','DBUSD'));
    const group=make('div');group.className='pilot-selector';group.append(label,select);return {group,select};
  }
  const css=make('style');
  css.textContent='.pilot-selector{display:grid;gap:6px;margin:8px 0 16px;max-width:23rem}.pilot-selector select{width:100%}.pilot-toolbar{padding:12px 16px}.pilot-toolbar .pilot-selector{margin:0}.pilot-form{display:grid;gap:8px}.pilot-form input{width:100%}.pilot-form button{justify-self:start}';
  css.append('#dbusd-service-rewards{padding:16px;margin-top:12px;border:1px solid var(--border)}#dbusd-service-rewards .node-rewards p{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;margin:0}#dbusd-service-rewards .node-rewards strong{margin-left:auto}');
  document.head.append(css);
  const format=n=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const rewardBox=document.getElementById('wallet-rewards');
  const overviewMetrics=[...rewardBox.querySelectorAll('dl>div')];
  rewardBox.querySelector('dl').setAttribute('aria-label','Node rewards by currency');
  for(const [index,label] of ['Accrued','Awaiting payment','Paid'].entries()){
    overviewMetrics[index].querySelector('dt').textContent=label;
    overviewMetrics[index].append(make('dd'));
  }
  const nodeList=document.getElementById('nodes-list'),serviceCard=make('section');
  serviceCard.id='dbusd-service-rewards';serviceCard.hidden=true;nodeList.after(serviceCard);
  serviceCard.append(make('h3','Pilot service node'),make('p','Transaction rewards for this node across its payout wallets.'));
  const serviceMetrics=make('div');serviceMetrics.className='node-rewards';serviceCard.append(serviceMetrics);
  for(const [key,label] of [['earned','Rewards earned'],['paid','Rewards paid'],['pending','Awaiting payment']]){
    const line=make('p',label);line.dataset.reward=key;line.className='hint';line.append(make('strong'));serviceMetrics.append(line);
  }
  function nodeRewardRows(card,fees,node,native){
    for(const row of card.querySelectorAll('[data-reward]')){
      const key=row.dataset.reward;
      let extra=row.nextElementSibling;
      if(extra?.dataset.dbusd!==key){
        extra=make('p',row.firstChild.textContent);extra.className=row.className;extra.dataset.dbusd=key;
        extra.append(make('strong'));row.after(extra);
      }
      if(card===serviceCard){
        const amount=native?.available?moneyText(native,key==='earned'?'accrued':key):null;
        row.querySelector('strong').textContent=(amount??'—')+' DUBYT';
      }else if(!row.querySelector('.amount-unit')&&!row.querySelector('strong').textContent.includes('DUBYT')){
        row.querySelector('strong').append(' DUBYT');
      }
      extra.querySelector('strong').textContent=(fees?format(fees.node===node?fees[key]:0):'—')+' USDRM';
    }
  }
  function renderRewardCards(s){
    const fees=s?.rewards?.bankFees,cards=[...nodeList.querySelectorAll('section[data-node]')];
    serviceCard.hidden=!fees||s.locked||s.owner!==fees.wallet||cards.some(card=>card.dataset.node===fees.node);
    for(const card of cards)nodeRewardRows(card,fees,card.dataset.node);
    if(!serviceCard.hidden)nodeRewardRows(serviceCard,fees,fees.node,s.rewards);
  }
  new MutationObserver(()=>renderRewardCards(lastStatus)).observe(nodeList,{childList:true});
  window.renderBankRewards=s=>{
    const r=s.rewards;
    for(const [index,key] of ['earned','pending','paid'].entries()){
      const [dubyt,dbusd]=overviewMetrics[index].querySelectorAll('dd');
      dubyt.textContent=(r?.available?moneyText(r,key==='earned'?'accrued':key):'—')+' DUBYT';
      dbusd.textContent=(r?.bankFees?format(r.bankFees[key]):'—')+' USDRM';
    }
    if(r?.bankFees&&!r.available)rewardBox.querySelector('.hint').textContent='DUBYT rewards are awaiting a verified statement. USDRM fees are credited when a pilot payment is recorded.';
    renderRewardCards(s);
  };
  if(lastStatus)window.renderBankRewards(lastStatus);
  let data=null,owner=null,epoch=0,review=null,historyRevision=0,previous=[],cursor=null,next=null;
  const pilotState=async(route='state',options={})=>{
    const r=await fetch(root+route,options),v=await r.json();if(!r.ok)throw Error(v.error||'Pilot unavailable.');return v;
  };
  const current=()=>lastStatus?.locked===false?lastStatus.owner:null;
  function addRow(){
    const dubyt=table.querySelector('[data-asset=DUBYT]');if(!dubyt)return;
    let row=table.querySelector('[data-asset=DBUSD]');
    if(!row){row=make('tr');row.dataset.asset='DBUSD';const name=make('th','USDRM');name.scope='row';name.className='asset-name';
      name.append(Object.assign(make('span','DueByte · Demo Clearing Bank'),{className:'asset-network'}));
      row.append(name,make('td'),make('td'),make('td'));row.children[1].className='asset-amount';dubyt.after(row);}
    const values=data&&owner===current()?[format(data.balances[data.wallet]),'Pilot ledger',owner]:['—','Unavailable','—'];
    values.forEach((v,i)=>{if(row.children[i+1].textContent!==v)row.children[i+1].textContent=v;});
  }
  new MutationObserver(addRow).observe(table,{childList:true});
  const nativeForm=document.getElementById('payment'),send=selector('send-coin','Payment currency');
  nativeForm.before(send.group);
  const form=make('form');form.className='pilot-form';form.hidden=true;
  form.innerHTML='<label for="dbusd-to">Recipient DueByte address</label><input id="dbusd-to" required autocomplete="off" spellcheck="false"><label for="dbusd-amount">Amount · USDRM</label><input id="dbusd-amount" required inputmode="decimal"><p class="hint" id="dbusd-quote"></p><button class="primary">Review payment</button><p role="status" id="dbusd-send-state"></p>';
  nativeForm.after(form);
  const quote=form.querySelector('#dbusd-quote'),msg=form.querySelector('[role=status]'),submit=form.querySelector('button');
  function cancelReview(){review=null;submit.textContent='Review payment';msg.textContent='';quote.textContent=data?'Available: '+format(data.balances[data.wallet])+' USDRM · Network fee: '+format(data.fee)+' USDRM':'';}
  form.oninput=cancelReview;
  send.select.onchange=()=>{nativeForm.hidden=send.select.value==='DBUSD';form.hidden=!nativeForm.hidden;cancelReview();if(!form.hidden)void refresh();};
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;
    const address=form.querySelector('#dbusd-to').value.trim(),value=form.querySelector('#dbusd-amount').value.trim();
    try{
      if(!data||current()!==owner)throw Error('Wait for the pilot wallet balance.');
      if(!/^\d+(?:\.\d{1,2})?$/.test(value))throw Error('Enter an amount with up to two decimal places.');
      const [whole,part='']=value.split('.'),cents=Number(whole)*100+Number(part.padEnd(2,'0'));
      if(!Number.isSafeInteger(cents)||cents<=0||cents>100000000)throw Error('Amount outside the pilot limit.');
      if(!Object.values(data.addresses).includes(address)||address===owner)throw Error('Enter another registered pilot wallet address.');
      if(cents+data.fee>data.balances[data.wallet]&&!review)throw Error('Insufficient available USDRM.');
      const command={owner:data.wallet,address,cents},fingerprint=JSON.stringify(command),storageKey='dbusd-send/'+data.network+'/'+owner;
      if(review!==fingerprint){review=fingerprint;quote.textContent='Send '+format(cents)+' USDRM · Fee '+format(data.fee)+' USDRM · Total debit '+format(cents+data.fee)+' USDRM';submit.textContent='Confirm payment';return;}
      submit.disabled=true;const old=JSON.parse(sessionStorage.getItem(storageKey)||'null');
      const ref=old?.fingerprint===fingerprint?old.ref:crypto.randomUUID();sessionStorage.setItem(storageKey,JSON.stringify({ref,fingerprint}));
      await pilotState('send',{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({...command,ref})});
      sessionStorage.removeItem(storageKey);if(current()!==owner)return;
      form.reset();cancelReview();await refresh();msg.textContent='Payment recorded · '+ref;
    }catch(error){msg.textContent=error.message;}finally{submit.disabled=false;}
  };
  const receive=selector('receive-coin','Receiving currency'),receiveCard=document.getElementById('receive-address').closest('section');
  receiveCard.querySelector('h2').after(receive.group);
  const receiveHint=make('p','Receive USDRM issued by Demo Clearing Bank at this DueByte address.');receiveHint.className='hint';receiveHint.hidden=true;receive.group.after(receiveHint);
  receive.select.onchange=()=>{receiveCard.querySelector('h2').textContent='Receive '+receive.select.selectedOptions[0].textContent;receiveHint.hidden=receive.select.value!=='DBUSD';};
  const activity=screen('activity'),coin=selector('activity-coin','Activity currency');
  document.getElementById('wallet-activity').querySelector('h2').after(coin.group);
  const opener=make('details'),summary=make('summary','Open a signed invoice receipt');
  const fileLabel=make('label','Receipt file'),input=make('input'),fileResult=make('div');
  input.type='file';input.accept='.json,application/json';input.id='dbusd-receipt-file';fileLabel.htmlFor=input.id;fileResult.setAttribute('role','status');
  opener.append(summary,fileLabel,input,fileResult);coin.group.after(opener);opener.hidden=true;
  let entries=[],boundOwner=null;
  function rowFor(e) {
    const who=data.wallet,payment=e.kind==='transfer',reward=payment && who==='Service node' && who!==e.owner && who!==e.recipient;
    const direction=payment?(reward?'Earned':e.owner===who?'Sent':'Received'):({issue:'Received',reserve:'Reserved',redeemed:'Redeemed'})[e.kind];
    const type=payment?(reward?'Node reward':'Payment'):({issue:'Bank deposit',reserve:'Redemption request',redeemed:'Bank payout'})[e.kind];
    const principal=format(reward?e.fee:e.cents),fields={'Pilot ledger entry':e.seq,'Issuing bank':data.issuer};
    if(e.block)fields['DueByte block']=e.block;
    if(payment){fields.Sender=data.addresses[e.owner];fields.Recipient=data.addresses[e.recipient];}
    if(reward){fields['Reward wallet']=data.addresses[who];fields['Payment amount']=format(e.cents)+' USDRM';}
    if(payment && who==='Service node'){
      fields['Node fee earned · DUBYT']='0 DUBYT';fields['Node fee earned · USDRM']=format(e.fee)+' USDRM';
    }
    if(!payment)fields.Wallet=data.addresses[e.owner];
    const row={asset:'DBUSD',network:e.scope,seq:e.seq,id:e.ref,type,result:'Confirmed',summary:direction+' · '+principal+' USDRM',fields};
    if(payment && !reward)row.payment={pid:e.ref,status:'SETTLED',direction,sender:fields.Sender,recipient:fields.Recipient,value:e.cents,fee:e.fee,display:{value:principal,fee:format(e.fee)}};
    return row;
  }
  function clearHistory(){historyRevision++;entries=[];boundOwner=null;next=null;fileResult.textContent='';bankActivitySource.loading=false;bankActivitySource.error='';bankActivitySource.more=false;}
  async function loadHistory(append=false){
    const who=current(),revision=++historyRevision;
    if(coin.select.value!=='DBUSD'||!who||!data||data.addresses[data.wallet]!==who)return;
    const before=append?next:null;
    bankActivitySource.loading=true;drawActivity();
    try{
      const v=await pilotState('history?'+(before?'before='+before:''));
      if(revision!==historyRevision||who!==current()||v.wallet!==data.wallet)return;
      const page=v.rows.map(rowFor);
      entries=append?entries.concat(page):page;boundOwner=who;next=v.next;
      bankActivitySource.more=next!==null;bankActivitySource.error='';
    }catch(error){if(revision===historyRevision)bankActivitySource.error=error.message;}
    finally{if(revision===historyRevision){bankActivitySource.loading=false;drawActivity();}}
  }
  bankActivitySource={
    rows:who=>who===boundOwner?entries:[],loading:false,more:false,error:'',
    loadMore:()=>loadHistory(true),
    async save(row){
      const who=current();
      try{const archive=await pilotState('receipts/'+row.seq);if(current()===who)downloadInstruction(archive,'DueByte-USDRM-'+row.seq+'-'+row.id+'.json');}
      catch(error){document.getElementById('notice').textContent=error.message;}
    }
  };
  input.onchange=async()=>{
    const file=input.files[0],who=current();input.value='';fileResult.textContent='';
    if(!file)return;
    try{
      if(file.size>24000)throw Error('The signed receipt exceeds the file size limit.');
      const archive=JSON.parse(await file.text());
      const result=await pilotState('verify-receipt',{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({archive})});
      if(who!==current()||coin.select.value!=='DBUSD')return;
      fileResult.textContent=result.entry?'Signed receipt matched to this wallet’s pilot ledger.':'Offer acceptance verified. Bank credit is pending.';
      if(result.entry)showActivityReceipt(rowFor(result.entry));
    }catch(error){if(current()===who)fileResult.textContent=error.message;}
  };
  activity.dataset.coin=coin.select.value;
  coin.select.onchange=()=>{
    if(activityDialog.open)activityDialog.close();
    clearHistory();activityPage=0;document.getElementById('activity-search').value='';
    activity.dataset.coin=coin.select.value;opener.hidden=coin.select.value!=='DBUSD';
    drawActivity();if(!opener.hidden)void refresh();
  };
  async function refresh(){
    const generation=++epoch,who=current();
    if(owner!==who){
      if(activityDialog.open && activityReceipt?.asset==='DBUSD')activityDialog.close();
      owner=who;data=null;form.reset();cancelReview();clearHistory();addRow();
      const oldFrame=document.querySelector('iframe[title="Bank deposits sandbox"]');
      if(oldFrame){if(who && !screen('bankDeposits').hidden)oldFrame.src='/bank-deposits/';else oldFrame.remove();}
    }
    if(!who)return;
    try{const result=await pilotState();if(generation!==epoch||who!==current())return;data=result.addresses[result.wallet]===who?result:null;}
    catch{if(generation!==epoch)return;data=null;}
    addRow();if(!review&&!form.hidden)quote.textContent=data?'Available: '+format(data.balances[data.wallet])+' USDRM · Network fee: '+format(data.fee)+' USDRM':'Pilot balance unavailable.';
    if(!activity.hidden&&coin.select.value==='DBUSD')await loadHistory();
  }
  new MutationObserver(()=>{if(owner!==current())void refresh();}).observe(document.getElementById('owner'),{childList:true,subtree:true});
  document.addEventListener('click',e=>{if(e.target.closest('[data-tab],[data-go]'))void refresh();});
  window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===document.querySelector('iframe[title="Bank deposits sandbox"]')?.contentWindow&&e.data==='dbusd-updated')void refresh();});
  clearHistory();void refresh();
}
})();
