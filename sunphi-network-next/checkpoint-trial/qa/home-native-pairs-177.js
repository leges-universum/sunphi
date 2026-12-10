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
    asset.onchange=()=>{availability.textContent='No connected exchange currently accepts '+asset.value+' sell orders on the DueByte network.';};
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
