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
      return (n?v.slice(0,-n)+'.'+v.slice(-n):v)+' '+c;
    }
    let entries=[],rates=[],seq=0,timer,request=0,owner=null,stamp=0,estimate=null,submitting=false;
    const clearDetails=()=>{for(const control of [holder,bankName,account])control.value='';};
    function currencies(){
      for(const [control,side] of [[pay,0],[receive,1]]){
        const values=side===0?[...new Set(['DUBYT','USDB',...entries.map(r=>r.direction.split('/')[0])])]:
          [...new Set([...(native(pay.value)?['DUBYT','USDB']:[]),...entries.filter(r=>r.direction.split('/')[0]===pay.value).map(r=>r.direction.split('/')[1])])];
        const old=control.value,existing=[...control.options].map(o=>o.value);
        if(values.join('|')!==existing.join('|')){
          control.replaceChildren(...values.map(v=>new Option(v,v)));
          control.value=values.includes(old)?old:values[0]||'';
        }
      }
      if(pay.value===receive.value)receive.value=pay.value==='USDB'?'DUBYT':'USDB';
    }
    function display(){
      currencies();syncPayMenu();syncReceiveMenu();
      const ticket=++seq;clearTimeout(timer);estimate=null;rates=[];
      const direction=pair(),fiat=!native(pay.value)||!native(receive.value);
      hub.classList.toggle('fiat-route',fiat);
      for(const [coin,id] of [[pay,'pay'],[receive,'receive']]){
        const address=$('exchange-'+id+'-coin-address'),label=hub.querySelector('label[for="'+address.id+'"]');
        label.dataset.nativeLabel??=label.textContent;label.textContent=label.dataset.nativeLabel;
        if(fiat&&!address.readOnly)address.dataset.nativeValue=address.value;
        if(!fiat&&address.readOnly){address.value=address.dataset.nativeValue??current()??'';delete address.dataset.nativeValue;}
        address.readOnly=fiat;
        if(fiat)address.value=current()||'';
        address.hidden=label.hidden=false;
        if(fiat&&!native(coin.value)){label.textContent=pay.value==='USDB'?'Operator wallet receiving USDB':'Operator wallet';address.value='';}
      }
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
    receive.onchange=()=>{if(native(receive.value)&&native(pay.value))oldReceive?.();else if(!native(receive.value))pay.value='USDB';
      else if(!entries.some(r=>r.direction===pair()))pay.value=receive.value==='USDB'?'DUBYT':'USDB';clearDetails();display();};
    exchange.onclick=async()=>{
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
        activeCard=null;if(cardDlg.open)cardDlg.close();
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
