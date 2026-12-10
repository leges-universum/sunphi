  {
  const hub=$('exchange-hub');
  const pairField=el('label',null,'exchange-pair-field');
  pairField.append(el('span','Exchange pair'));
  const picker=el('select');
  picker.id='wallet-exchange-pair';
  pairField.htmlFor=picker.id;
  pairField.append(picker);
  hub.querySelector('h2').after(pairField);
  hub.append(customer);
  const currency=$('exchange-currency'), direction=$('exchange-direction'), external=$('exchange-external-pair');
  const boardPair='USDB/DUBYT';
  let selectedBoard=false;
  function syncExchangePicker(){
    const externalMode=!$('external-exchange-choice').hidden;
    const features=lastStatus?.features;
    const settlement=features?.settlementAsset?.symbol;
    const nativeOnly=features?.nativeSeriesOnly;
    let options,active;
    if(nativeOnly){
      options=[['market','Network exchange']];active='market';
    }else if(externalMode){
      options=Array.from(external.options,o=>[o.value,o.textContent]);
      active=external.value;
    }else{
      const choices=settlement?[settlement]:Array.from(currency.options,o=>o.value);
      options=choices.flatMap(asset=>[[asset+'/DUBYT',asset+' → DUBYT'],['DUBYT/'+asset,'DUBYT → '+asset]]);
      const asset=settlement||currency.value;
      active=direction.value==='BUY_DUBYT'?asset+'/DUBYT':'DUBYT/'+asset;
    }
    options=options.filter(([v])=>v!==boardPair&&!v.split('/').includes('XMR'));
    options.push([boardPair,'USDB → DUBYT']);
    const key=JSON.stringify(options);
    if(key!==picker.dataset.pairs){picker.replaceChildren(...options.map(([v,title])=>new Option(title,v)));picker.dataset.pairs=key;}
    if(!options.some(([v])=>v===active))selectedBoard=true;
    picker.value=selectedBoard?boardPair:active;
    picker.disabled=!selectedBoard&&(externalMode?external.disabled:!nativeOnly&&(direction.disabled||(!settlement&&currency.disabled)));
    customer.hidden=!selectedBoard;
    hub.classList.toggle('board-selected',selectedBoard);
    hub.classList.add('pairs-ready');
  }
  picker.onchange=()=>{
    selectedBoard=picker.value===boardPair;
    if(!selectedBoard&&picker.value!=='market'){
      if(!$('external-exchange-choice').hidden){
        external.value=picker.value;external.dispatchEvent(new Event('change'));
      }else{
        const [from,to]=picker.value.split('/');
        direction.value=to==='DUBYT'?'BUY_DUBYT':'SELL_DUBYT';
        if(!lastStatus?.features?.settlementAsset)currency.value=to==='DUBYT'?from:to;
        direction.dispatchEvent(new Event('change'));
      }
    }
    syncExchangePicker();
  };
  let pendingPicker=false;
  window.scheduleExchangePicker=()=>{
    if(pendingPicker)return;
    pendingPicker=true;
    queueMicrotask(()=>{pendingPicker=false;syncExchangePicker();});
  };
  syncExchangePicker();
  }
