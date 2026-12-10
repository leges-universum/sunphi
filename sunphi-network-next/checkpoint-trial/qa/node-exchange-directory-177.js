  const venueCoins=['DUBYT','USDB'];
  function venueTerms(form,n){
    const panel=el('fieldset');panel.append(el('legend','Rates by currency pair'));form.prepend(panel);
    const from=field(panel,'Customer pays',select(venueCoins)),to=field(panel,'Customer receives',select(venueCoins));
    to.value='USDB';
    from.onchange=()=>{to.value=venueCoins.find(c=>c!==from.value);};
    to.onchange=()=>{from.value=venueCoins.find(c=>c!==to.value);};
    const price=field(panel,'Units received per unit paid',input('text','0.000000'));price.inputMode='decimal';
    button(panel,'Publish rate',async()=>{
      if(from.value===to.value)throw Error('Choose two different coins.');
      const v=price.value.trim();if(!/^\d{1,7}(\.\d{1,6})?$/.test(v))throw Error('Enter a positive rate with up to six decimal places.');
      const [w,f='']=v.split('.'),rateMicro=Number(w)*1000000+Number(f.padEnd(6,'0'));
      if(!rateMicro)throw Error('The rate must be positive.');
      await board('register-venue',{node:n.id});
      await board('set-pair-rate',{node:n.id,pair:from.value+'/'+to.value,rateMicro});
      message('Rate published for 24 hours.');
    });
  }
  {
    const hub=$('exchange-hub'),box=el('section'),heading=el('h3','Node exchanges');
    const status=el('p',null,'hint'),table=el('table',null,'analytics-table'),body=el('tbody');
    const quantity=field(box,'Amount to exchange',input('text','0.00'));
    quantity.id='native-exchange-amount';quantity.inputMode='decimal';
    const head=el('thead'),line=el('tr');for(const title of ['Exchange wallet','Rate'])line.append(el('th',title));
    head.append(line);table.append(head,body);status.setAttribute('role','status');
    box.append(heading,status,table);hub.append(box);
    const more=button(box,'More exchanges',()=>load(true)),refreshVenues=button(box,'Refresh exchanges',()=>load(false));
    const exchange=button(box,'Exchange',()=>{});exchange.disabled=true;exchange.hidden=true;
    let key='',pair='',owner='',serial=0,next=null,selected=null;
    function preview(){
      if(!selected)return;
      if(selected.expires<=Date.now()){void load(false);return;}
      const [from,to]=pair.split('/'),a=from==='USDB'?2:6,b=to==='USDB'?2:6;
      const match=/^(\d{1,16})(?:\.(\d{1,6}))?$/.exec(quantity.value.trim());
      let total='';
      if(match&&(match[2]||'').length<=a){
        const amount=BigInt(match[1]+(match[2]||'').padEnd(a,'0'));
        const scale=10n**BigInt(b),output=amount*BigInt(selected.rate)*scale/(10n**BigInt(a)*1000000n);
        total=' Indicative receipt: '+(output/scale)+'.'+String(output%scale).padStart(b,'0')+' '+to+'.';
      }
      status.textContent='Rate: '+micro(String(selected.rate))+' '+to+' per '+from+'.'+total+' Funded settlement awaits network activation.';
    }
    quantity.oninput=preview;
    function reset(){
      selected=null;exchange.hidden=true;exchange.disabled=true;body.replaceChildren();next=null;more.hidden=true;table.hidden=true;
    }
    async function load(append){
      const ticket=++serial;if(!append)reset();
      more.disabled=true;refreshVenues.disabled=true;
      try{
        const data=await board('venues',{pair,...(append?{after:next}:{})});
        if(ticket!==serial||current()!==owner)return;
        for(const v of data.rows){
          const row=el('tr'),address=el('td'),rate=el('td');
          const hasRate=typeof v.id==='string'&&Number.isSafeInteger(v.rate)&&v.rate>0&&v.expires>Date.now();
          rate.textContent=hasRate?micro(String(v.rate))+' '+pair.split('/')[1]+' / '+pair.split('/')[0]:'Rate not published';
          if(hasRate){
            const choose=el('button',v.owner,'address');choose.type='button';choose.setAttribute('aria-pressed','false');
            choose.onclick=()=>{
              if(v.expires<=Date.now()){void load(false);return;}
              for(const b of body.querySelectorAll('button'))b.setAttribute('aria-pressed','false');
              choose.setAttribute('aria-pressed','true');selected=v;
              preview();
              exchange.hidden=false;
            };
            row.onclick=e=>{if(e.target!==choose)choose.click();};address.append(choose);
          }else address.textContent=v.owner;
          row.append(address,rate);body.append(row);
        }
        next=data.next;more.hidden=!next;table.hidden=!body.childElementCount;
        if(!selected)status.textContent=body.childElementCount?'Choose an exchange by its address and rate.':'No registered exchanges on this page.';
      }catch{
        if(ticket!==serial)return;reset();status.textContent='The exchange directory is unavailable. Retry to check current rates.';
      }finally{if(ticket===serial){more.disabled=false;refreshVenues.disabled=false;}}
    }
    window.updateNodeDirectory=(from,to)=>{
      const visible=!screen('exchange').hidden&&current();
      if(!visible){if(key){serial++;reset();key='';}return;}
      const nextKey=JSON.stringify([current(),from,to]);
      if(nextKey===key)return;
      key=nextKey;owner=current();pair=from+'/'+to;status.textContent='Checking exchange rates…';void load(false);
    };
    new MutationObserver(()=>window.scheduleExchangePicker?.()).observe(screen('exchange'),{attributes:true,attributeFilter:['hidden']});
    window.scheduleExchangePicker?.();
  }
