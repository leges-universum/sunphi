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
        field(card,received+' per 1 '+paid,price);
        const result=el('output');
        let publishing=false;
        const cursor=BigInt('0x'+n.id);
        const after=cursor>0n?{after:(cursor-1n).toString(16).padStart(64,'0')}:{};
        void board('venues',{pair:key,...after}).then(({rows})=>{
          const quote=rows.find(row=>row.node===n.id&&row.rate>0&&row.expires>Date.now());
          if(publishing||!quote)return;
          const value=String(quote.rate/1000000);
          if(!price.value)price.value=value;
          result.textContent='Current rate: '+value+' '+received+' per '+paid+'.';
        }).catch(()=>{if(!publishing)result.textContent='Current rate unavailable.';});
        button(card,'Publish '+paid+' → '+received,async()=>{
          const value=price.value.trim();
          if(!/^\d{1,7}(?:\.\d{1,6})?$/.test(value))throw Error('Enter a positive rate with up to six decimal places.');
          const [whole,fraction='']=value.split('.');
          const rateMicro=Number(whole)*1000000+Number(fraction.padEnd(6,'0'));
          if(rateMicro<=0)throw Error('The rate must be positive.');
          publishing=true;
          await board('register-venue',{node:n.id});
          await board('set-pair-rate',{node:n.id,pair:key,rateMicro});
          result.textContent='Published for 24 hours: '+value+' '+received+' per '+paid+'.';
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
      rates.replaceChildren(editor(from.value,to.value,'Customer sells '+from.value),
        editor(to.value,from.value,'Customer buys '+from.value));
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