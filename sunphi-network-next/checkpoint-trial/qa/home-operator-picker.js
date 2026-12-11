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
      return (n?v.slice(0,-n)+'.'+v.slice(-n):v)+' '+c;
    }
    let entries=[],rates=[],seq=0,timer,request=0,owner=null,stamp=0,estimate=null,submitting=false;
    const clearDetails=()=>{for(const control of [holder,bankName,account])control.value='';};
    function currencies(){
      for(const [control,side] of [[pay,0],[receive,1]]){
        const values=[...new Set(['DUBYT','USDB',...entries.map(r=>r.direction.split('/')[side])])];
        const old=control.value,existing=[...control.options].map(o=>o.value);
        if(values.join('|')!==existing.join('|')){
          control.replaceChildren(...values.map(v=>new Option(v,v)));
          control.value=values.includes(old)?old:control===pay?'USDB':'DUBYT';
        }
      }
      if(pay.value===receive.value)receive.value=pay.value==='USDB'?'DUBYT':'USDB';
    }
    function display(){
      syncPayMenu();syncReceiveMenu();
      const ticket=++seq;clearTimeout(timer);estimate=null;rates=[];
      const direction=pair(),fiat=!native(pay.value)||!native(receive.value);
      hub.classList.toggle('fiat-route',fiat);
      for(const [coin,id] of [[pay,'pay'],[receive,'receive']]){
        const address=$('exchange-'+id+'-coin-address'),label=hub.querySelector('label[for="'+address.id+'"]');
        if(fiat&&!address.readOnly)address.dataset.nativeValue=address.value;
        if(!fiat&&address.readOnly){address.value=address.dataset.nativeValue??current()??'';delete address.dataset.nativeValue;}
        address.readOnly=fiat;
        if(fiat)address.value=current()||'';
        address.hidden=label.hidden=fiat&&!native(coin.value);
      }
      exchange.disabled=picker.disabled=true;
      picker.replaceChildren(new Option('No available operator',''));
      beneficiaries.hidden=true;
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
        if(rates.length===1)picker.value=rates[0].operator;
        chooseRate();
      },300);
    }
    function chooseRate(){
      clearDetails();estimate=rates.find(r=>r.operator===picker.value);
      beneficiaries.hidden=!(estimate&&pay.value==='USDB');
      exchange.disabled=!estimate||submitting;
      payout.textContent=estimate?'You receive '+money(estimate.outputMinor,receive.value):rates.length?'Choose an operator.':'No available offer for this amount.';
    }
    picker.onchange=chooseRate;quantity.oninput=display;
    const oldPay=pay.onchange,oldReceive=receive.onchange;
    pay.onchange=()=>{if(native(pay.value)&&native(receive.value))oldPay?.();else if(!native(pay.value))receive.value='USDB';
      else if(!entries.some(r=>r.direction===pair()))receive.value=pay.value==='USDB'?'DUBYT':'USDB';clearDetails();display();};
    receive.onchange=()=>{if(native(receive.value)&&native(pay.value))oldReceive?.();else if(!native(receive.value))pay.value='USDB';
      else if(!entries.some(r=>r.direction===pair()))pay.value=receive.value==='USDB'?'DUBYT':'USDB';clearDetails();display();};
    exchange.onclick=async()=>{
      const choice=estimate,ticket=seq,who=current();
      if(!choice||submitting)return;
      if(choice.expires<=Date.now()/1000){display();return;}
      submitting=true;exchange.disabled=true;
      try{
        const beneficiary={holder:holder.value.trim(),account:account.value.trim(),bank:bankName.value.trim()};
        const offer=await client('quote',{operator:choice.operator,direction:pair(),inputMinor:asMinor(quantity.value,pay.value),beneficiary});
        if(ticket!==seq||estimate!==choice||who!==current())return;
        const q=offer.quote,dl=el('dl',null,'issuer-record');
        const data=[['Operator',q.operator],['You pay',money(q.inputMinor,pay.value)],['You receive',money(q.outputMinor,receive.value)],
          ['Operator fee included in input',money(q.feeMinor,pay.value)],['Expires',new Date(q.expires*1000).toISOString()]];
        if(offer.funding)data.push(['Network fee',money(offer.funding.feeCents,'USDB')],['Beneficiary',beneficiary.holder+' · '+beneficiary.bank+' · ending '+beneficiary.account.slice(-4)]);
        for(const [k,v] of data)dl.append(el('dt',k),el('dd',v));
        confirmDialog.replaceChildren(el('h2','Review exchange'),dl);
        const password=field(confirmDialog,'Wallet password',input('password'));
        const error=el('p');error.setAttribute('role','status');confirmDialog.append(error);
        const actions=el('div',null,'wallet-bank-actions');confirmDialog.append(actions);
        button(actions,'Sign exchange',async()=>{
          if(ticket!==seq||estimate!==choice||who!==current()){confirmDialog.close();return;}
          try{
            const r=await client('accept',{operator:q.operator,direction:q.direction,offer,password:password.value});
            confirmDialog.close();clearDetails();
            const receipt={'Order':r.id,'Order status':r.state,'Paid amount requested':money(q.inputMinor,pay.value),
              'Net amount quoted':money(q.outputMinor,receive.value),'Operator':q.operator,'Wallet':q.customer};
            if(r.reference){receipt['Network payment reference']=r.reference;receipt['USDB funding']=r.funding?.confirmed?'Confirmed':'Awaiting verified credit';}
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
    const oldSchedule=window.scheduleExchangePicker;
    window.scheduleExchangePicker=()=>{
      oldSchedule?.();
      const who=current();
      if(owner!==who){
        owner=who;++request;entries=[];stamp=0;clearDetails();currencies();display();
        for(const id of ['pay','receive'])$('exchange-'+id+'-coin-address').value=who||'';
        if(confirmDialog.open)confirmDialog.close();
        desk.hidden=clientHistory.hidden=true;for(const panel of journalPanels)panel.open=false;
      }
      if(!who||screen('exchange').hidden||Date.now()-stamp<15000)return;
      stamp=Date.now();const ticket=++request;
      client('directory').then(data=>{
        if(ticket!==request||who!==current())return;
        const routes=Array.isArray(data.routes)?data.routes:[];
        desk.hidden=!data.operator;clientHistory.hidden=!data.configured;
        if(JSON.stringify(entries)!==JSON.stringify(routes)){entries=routes;currencies();display();}
      }).catch(()=>{if(ticket===request&&entries.length){entries=[];currencies();display();}});
    };
    new MutationObserver(()=>window.scheduleExchangePicker?.()).observe(screen('exchange'),{attributes:true,attributeFilter:['hidden']});
