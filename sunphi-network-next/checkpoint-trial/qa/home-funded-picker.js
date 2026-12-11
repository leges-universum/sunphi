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
      for(const o of offers)operatorPicker.add(new Option(o.owner+' · '+rate(o)+' '+other(currency)+' / '+currency,o.id));
      selected=offers.find(o=>o.id===previous);
      operatorPicker.disabled=!offers.length;operatorPicker.value=selected?.id||'';
      operatorPicker.onchange=()=>{selected=offers.find(o=>o.id===operatorPicker.value);preview();};
      preview();
      if(!offers.length)quote.textContent='No available offer for this pair and amount.';
    }
