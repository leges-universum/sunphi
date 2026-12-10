// Banking controls in the ordinary Home wallet. Amounts are simulated USD cents.
(()=>{
  const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
  const screen=name=>document.querySelector('[data-screen="'+name+'"]');
  const fmt=c=>(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const issuer='Demo Bank 1';
  const css=el('style');css.textContent=`
    .wallet-bank-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:12px 0 20px}
    .wallet-bank-controls>button{justify-self:start;max-width:100%;white-space:normal}
    .wallet-bank-controls label{display:grid;gap:6px}
    .wallet-bank-controls select,.wallet-bank-controls input{width:100%}
    .wallet-bank-controls input::placeholder{color:var(--muted);font-weight:400;opacity:1}
    .wallet-bank-actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
    .bank-receive-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px}
    .bank-receive-row>p{margin:0;max-width:100%}
    .bank-receive-row>.address{overflow-wrap:anywhere}
    .exchange-check{display:flex;align-items:center;gap:10px;margin:12px 0}
    .exchange-check input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;margin:0}
    .exchange-check+small{display:block;color:var(--muted)}
    .exchange-activation,.bank-tasks{display:flex;gap:10px 14px;align-items:center;flex-wrap:wrap;margin:12px 0}
    .exchange-activation .create-exchange,.bank-tasks button[aria-pressed=true]{border-color:var(--accent);font-weight:600}
    .exchange-activation .exchange-status{color:var(--success)}
    .exchange-management>summary{cursor:pointer;padding:12px 0;font-weight:600}
    .exchange-management[hidden],.wallet-bank-grid>section[hidden]{display:none!important}
    .wallet-bank-issuer,.wallet-bank-grid>section{padding:16px;border:1px solid var(--border);border-radius:4px;background:var(--surface)}
    .wallet-bank-issuer{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:0 0 16px}
    .wallet-bank-issuer h2,.issuer-record,.issuer-record dd{margin:0}
    .issuer-record{display:grid;grid-template-columns:minmax(8rem,32%) minmax(0,1fr);font-size:14px;line-height:1.5}
    .issuer-record dt,.issuer-record dd{border-bottom:1px solid var(--border);padding:8px 0;overflow-wrap:anywhere}
    .issuer-record dt{color:var(--muted);padding-right:16px}
    .wallet-bank-issuer a{justify-self:start}
    .wallet-bank-issuer a,.wallet-bank-dialog a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
    .wallet-bank-issuer a:hover,.wallet-bank-dialog a:hover{color:var(--accent)}
    .wallet-bank-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
    .wallet-bank-grid>section{margin:0}
    html:root body:not(.consumer) .wallet-bank-grid>section>h2{margin:0 0 12px;font-weight:550}
    [data-screen=bankDeposits],dialog.wallet-bank-dialog{font-weight:400}
    html:root body [data-screen=bankDeposits] :is(label,input,button),html:root body .wallet-bank-dialog :is(label,input,button,a){font-weight:400}
    .wallet-bank-grid .wallet-bank-controls{margin:0}
    .wallet-bank-grid .wallet-bank-controls>p{margin:0}
    .bank-select-field{display:grid;gap:6px;min-width:0}
    .bank-select-field .theme-select,.wallet-bank-grid label>input{margin:0}
    .wallet-bank-grid label[hidden]{display:none}
    .wallet-bank-dialog .bank-document{width:100%;table-layout:fixed;border-collapse:collapse;margin:16px 0;color:var(--ink);font-size:13px;line-height:1.5}
    .bank-document th,.bank-document td{padding:10px 12px;border:1px solid var(--dialog-line);vertical-align:top;text-align:left;overflow-wrap:anywhere}
    .bank-document th{width:36%;background:var(--dialog-label);color:var(--muted);font-weight:400}
    .bank-document td{background:var(--dialog-value);font-weight:400}
    .bank-document .document-amount{text-align:right;font-variant-numeric:tabular-nums}
    .bank-document .document-total{font-weight:600}
    .bank-document .document-id{font-family:ui-monospace,Consolas,monospace;font-size:.92em}
    .wallet-bank-dialog .wallet-bank-controls:empty,.wallet-bank-dialog [role=status]:empty{display:none}
    .wallet-bank-dialog label.bank-consent{display:flex;align-items:center;gap:10px}
    .wallet-bank-dialog label.bank-consent input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;margin:0}
    @media(max-width:540px){
      .wallet-bank-dialog .bank-document{display:block;font-size:12px;border:1px solid var(--dialog-line)}
      .bank-document tbody{display:block}
      .bank-document tr{display:grid;grid-template-columns:minmax(7.5rem,36%) minmax(0,1fr)}
      .bank-document tr+tr{border-top:1px solid var(--dialog-line)}
      .bank-document th,.bank-document td{width:auto;min-width:0;padding:7px 8px;border:0}
      .bank-document tr:not(.document-wide) th{border-right:1px solid var(--dialog-line)}
      .bank-document .document-wide{grid-template-columns:minmax(0,1fr)}
      .bank-document .document-wide th{padding-bottom:0;background:var(--dialog-value)}
      .bank-document .document-wide td{padding-top:3px}
    }
  `;
  document.head.append(css);
  css.append('[data-screen="activity"][data-currency="DBUSD"] #wallet-activity,[data-screen="activity"][data-currency="DBUSD"] .native-payments{display:none!important}');
  function select(values){const s=el('select');for(const v of values)s.add(new Option(v==='DBUSD'?'USDB':v,v));return s;}
  function input(type='text',placeholder=''){const n=el('input');n.type=type;n.autocomplete='off';if(placeholder)n.placeholder=placeholder;return n;}
  const bankSelects=[];
  function field(parent,label,control){
    const l=el('label',label);
    if(control.tagName==='SELECT'){
      control.id='wallet-bank-select-'+bankSelects.length;l.htmlFor=control.id;
      const group=el('div',null,'bank-select-field');group.append(l,control);parent.append(group);bankSelects.push(control);
    }else{l.append(control);parent.append(l);}
    return control;
  }
  function choose(control,value){
    if(control.value===value)return;
    control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function button(parent,label,fn){
    const b=el('button',label);b.type='button';parent.append(b);
    b.onclick=async()=>{if(b.disabled)return;b.disabled=true;const who=current();try{await fn();}catch(e){if(who===current())message(e.message);}finally{b.disabled=false;}};return b;
  }
  const current=()=>lastStatus?.locked===false?lastStatus.owner:null;
  let state=null,who=null,generation=0,pending=null;
  const currency={};
  function message(text){(dialog.open?error:$('notice')).textContent=text;}
  function issuingBankRecord(parent){
    const heading=el('h2','USDB issuing bank');
    heading.id='usdb-bank-record-title';
    const record=el('dl',null,'issuer-record');
    record.setAttribute('aria-labelledby',heading.id);
    for(const [label,value] of [
      ['Registered bank name','Not designated'],
      ['Reserve currency','USD'],
      ['Deposit and redemption','Handled by the same issuing bank'],
      ['Bank API','Not connected'],
      ['Document environment','Test · '+issuer]
    ])record.append(el('dt',label),el('dd',value));
    parent.append(heading,record);
  }
  async function call(route,fields={}){
    const requested=current();if(!requested)throw Error('Open your wallet first.');
    const bankContext=route==='payment-preview'||route.startsWith('exchange-')?{}:{issuer};
    const r=await fetch('/wallet-bank/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Duebyte-Token':token},body:JSON.stringify({owner:requested,...bankContext,...fields})});
    if(!r.ok){let error;try{error=(await r.json()).error;}catch{}throw Error(error||'Bank operation unavailable.');}
    if(requested!==current())throw Error('The open wallet changed.');
    return r.headers.get('content-type')?.includes('application/pdf')?r.blob():r.json();
  }
  const tab=document.querySelector('[data-tab="loans"]');
  tab.replaceChildren(tab.querySelector('.nav-icon'),document.createTextNode('Bank deposits'));tab.dataset.tab='bankDeposits';
  screens.bankDeposits=['Bank deposits','USD deposits and USDB redemption. Test documents are stored on this device.'];
  const bank=el('div',null,'screen');bank.hidden=true;bank.dataset.screen='bankDeposits';screen('loans').before(bank);tab.onclick=()=>selectTab('bankDeposits');
  const management=el('details',null,'exchange-management'),operator=el('div');
  management.hidden=true;management.append(el('summary','Manage my exchange'),operator);
  function showOperator(node){
    selectTab('collateral');management.open=true;
    const destination=Array.from(operator.children).find(s=>s.dataset.server===node)||management;
    destination.scrollIntoView({block:'start'});management.querySelector('summary').focus({preventScroll:true});
  }
  const customer=el('div');customer.id='usdb-board-controls';
  const sellForm=el('div',null,'wallet-bank-controls');customer.append(sellForm);
  const sale=field(sellForm,'Total to spend · USDB',input('text','0.00'));sale.inputMode='decimal';
  sellForm.append(el('p','Request a rate from all server exchanges. Compare the DUBYT amounts and choose an exchange yourself. Requests and selections on this board are indicative.','hint'));
  const boardMessage=el('p',null,'hint');sellForm.append(boardMessage);
  const customerRows=el('div');customer.append(customerRows);
  const board=(kind,data={},nonce=crypto.randomUUID())=>call('board-'+kind,{data,nonce});
  const micro=text=>{
    const v=BigInt(text);return (v/1000000n).toString()+'.'+(v%1000000n).toString().padStart(6,'0');
  };
  const utc=ms=>new Date(ms).toISOString().slice(11,19)+' UTC';
  const post=button(sellForm,'Review exchange request',()=>{
    const cents=amount(sale);
    modal('Exchange request',{Amount:fmt(cents)+' USDB',Visibility:'All verified server exchanges',Validity:'24 hours',Status:'Request for rates · No funds reserved'});
    const key='dbusd-board-post/'+current();
    button(actions,'Publish request',async()=>{
      const prior=JSON.parse(sessionStorage.getItem(key)||'null');
      const nonce=prior?.cents===cents?prior.nonce:crypto.randomUUID();sessionStorage.setItem(key,JSON.stringify({cents,nonce}));
      await board('post',{cents},nonce);sessionStorage.removeItem(key);dialog.close();sale.value='';await myRequests();message('Request published. Open Compare offers to choose an exchange.');
    });
  });
  const reload=button(sellForm,'My requests',()=>myRequests());
  function item(parent,title){
    const row=el('div',null,'wallet-bank-controls');row.append(el('strong',title));parent.append(row);return row;
  }
  async function myRequests(after=0){
    const data=await board('mine',{after});customerRows.replaceChildren(el('h3','My exchange requests'));
    if(!data.rows.length)customerRows.append(el('p','No requests on this page.','hint'));
    for(const r of data.rows){
      const row=item(customerRows,fmt(r.cents)+' USDB · '+r.status);
      row.append(el('span',r.id,'address'));
      button(row,r.status==='selected'?'View selection':'Compare offers',()=>showOffers(r));
      if(r.status==='open')button(row,'Cancel request',async()=>{await board('cancel',{request:r.id});await myRequests();});
    }
    if(data.next)button(customerRows,'Next requests',()=>myRequests(data.next));
    if(after)button(customerRows,'First page',()=>myRequests());
  }
  async function showOffers(r,after=0,directory=false){
    const data=await board(directory?'directory':'offers',{request:r.id,after});
    customerRows.replaceChildren(el('h3',(directory?'Published exchange rates for ':'Offers for ')+fmt(r.cents)+' USDB'));
    if(!data.rows.length)customerRows.append(el('p',directory?'No exchanges have a current published rate.':'No individual offers yet. Browse published rates to choose an exchange now.','hint'));
    if(directory||data.status==='open')button(customerRows,directory?'Individual offers':'Browse all exchange rates',()=>showOffers(r,0,!directory));
    for(const o of data.rows){
      const row=item(customerRows,'You receive '+micro(o.receiveMicro)+' DUBYT');
      row.append(el('span','Server '+o.node,'address'),el('span','Operator '+o.owner,'address'),
        el('span','Rate · '+micro(o.rateMicro)+' DUBYT per USDB'),el('span','Bank terms recorded with this offer'));
      if(data.choice===o.id)row.append(el('strong','Selected by you · No funds transferred'));
      else if(directory||data.status==='open'){
        row.append(el('span','Offer expires at '+utc(o.expires)));
        button(row,'Choose this exchange',()=>{
          const source=$('exchange-pay-coin-address').value.trim(),dest=$('exchange-receive-coin-address').value.trim();
          if(source!==current())throw Error('Select the wallet that owns the USDB being offered.');
          if(dest!==current()&&dest!==o.owner)throw Error('Use your wallet or the node wallet on this offer.');
          modal('Review exchange choice',{'Sending address':source,'Receiving address':dest,'Server node':o.node,'Exchange wallet':o.owner,'You sell':fmt(r.cents)+' USDB',
            'Exchange rate':micro(o.rateMicro)+' DUBYT per USDB','You receive':micro(o.receiveMicro)+' DUBYT',Status:'Indicative selection · No funds transferred'});
          const nonce=crypto.randomUUID();
          button(actions,'Confirm choice',async()=>{await board(directory?'choose-rate':'choose',directory?{request:r.id,offer:o.id}:{offer:o.id},nonce);dialog.close();await showOffers(r);});
        });
      }
    }
    if(data.next)button(customerRows,'Next offers',()=>showOffers(r,data.next,directory));
    button(customerRows,'Refresh offers',()=>showOffers(r,0,directory));button(customerRows,'Back to requests',()=>myRequests());
  }
  screen('collateral').append(management);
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

  let providerFingerprint='',lastVerification=null;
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

  function operatorForm(n){
    const section=el('section'),form=el('div',null,'wallet-bank-controls');
    section.append(el('h2','Server exchange'),el('p',n.id,'address'),el('p','Local settings. Funded trading will be available after network activation.','hint'),form);
    venueTerms(form,n);
    const rate=field(form,'Purchase rate · DUBYT per USDB',input('text','e.g. 2.000000'));
    rate.inputMode='decimal';if(n.terms)rate.value=String(n.terms.rateMicro/1000000);
    const batch=field(form,'Target bank redemption · USDB',input('text','e.g. 10000.00'));
    batch.inputMode='decimal';if(n.terms)batch.value=(n.terms.batchCents/100).toFixed(2);
    button(form,'Save exchange settings',async()=>{
      const value=rate.value.trim();if(!/^\d{1,7}(\.\d{1,6})?$/.test(value))throw Error('Enter a positive rate with up to six decimal places.');
      const [whole,fraction='']=value.split('.');
      await call('exchange-terms',{node:n.id,rateMicro:Number(whole)*1000000+Number(fraction.padEnd(6,'0')),
        batchCents:amount(batch),issuers:[issuer]});
      await refresh();message('Exchange settings saved on this device.');
    });
    const inbox=el('div'),connection=el('p',null,'hint');connection.setAttribute('role','status');section.append(inbox,connection);
    let listKind='inbox',cursor=0,listSerial=0,rowsFingerprint='',loading=false;
    async function loadInbox(kind,after=0){
      const serial=++listSerial;listKind=kind;cursor=after;loading=true;
      let data;
      try{data=await board(kind,{node:n.id,after});}
      catch(e){if(serial===listSerial&&section.isConnected){inbox.replaceChildren();rowsFingerprint='';connection.textContent=e.message;}return;}
      finally{if(serial===listSerial)loading=false;}
      if(serial!==listSerial||!section.isConnected)return;
      connection.textContent='';
      const snapshot=JSON.stringify([kind,after,data]);if(snapshot===rowsFingerprint)return;rowsFingerprint=snapshot;
      inbox.replaceChildren(el('h3',kind==='inbox'?'Open requests from all wallets':'Your selected offers'));
      if(!data.rows.length)inbox.append(el('p','No requests on this page.','hint'));
      for(const r of data.rows){
        const row=item(inbox,fmt(r.cents)+' USDB');row.append(el('span',r.id,'address'));
        if(kind==='selections')row.append(el('p','Selected · '+micro(r.receiveMicro)+' DUBYT at '+micro(r.rateMicro)+' DUBYT per USDB'));
        else if(n.terms){
          const rateMicro=n.terms.rateMicro;
          button(row,'Review offer',()=>{
            modal('Quote this request',{Request:r.id,'Seller offers':fmt(r.cents)+' USDB','Your rate':micro(rateMicro)+' DUBYT per USDB',
              'Seller receives':micro(BigInt(r.cents)*BigInt(rateMicro)/100n)+' DUBYT',Validity:'Up to 5 minutes',Status:'Indicative offer'});
            const nonce=crypto.randomUUID();button(actions,'Send offer',async()=>{await board('offer',{node:n.id,request:r.id,rateMicro},nonce);dialog.close();message('Offer sent. The seller can choose any responding exchange.');});
          });
        }else row.append(el('p','Save a purchase rate above to quote this request.','hint'));
      }
      if(data.next)button(inbox,'Next page',()=>loadInbox(kind,data.next));
      if(after)button(inbox,'First page',()=>loadInbox(kind));
    }
    if(state?.boardAvailable){
      section.refreshRequests=()=>{if(!loading)void loadInbox(listKind,cursor);};
      if(n.terms)button(form,'Publish saved rate for 24 hours',async()=>{
        const nonce=crypto.randomUUID();
        modal('Publish exchange rate',{'Server node':n.id,'Saved purchase rate':micro(n.terms.rateMicro)+' DUBYT per USDB',
          'Test issuing bank':issuer,Validity:'24 hours',Status:'Any seller may select this indicative rate.'});
        button(actions,'Publish rate',async()=>{await board('publish-rate',{node:n.id,rateMicro:n.terms.rateMicro},nonce);
          dialog.close();message('Your rate is listed for 24 hours.');});
      });
      button(form,'Open shared requests',()=>loadInbox('inbox'));button(form,'Selected offers',()=>loadInbox('selections'));
      button(form,'Withdraw published rate and offers',async()=>{await board('withdraw',{node:n.id});message('Published rate and open offers withdrawn.');});
    }else form.append(el('p','Shared request board disconnected.','hint'));
    const legacy=el('details');legacy.append(el('summary','Previous rate requests and settings'));
    const currentTerms=form.firstElementChild;for(const item of [...form.children])if(item!==currentTerms)legacy.append(item);
    for(const item of [...section.children])if(item!==form&&item.tagName!=='H2'&&item.className!=='address')legacy.append(item);
    section.append(legacy);section.dataset.server=n.id;operator.append(section);
    if(management.open&&!screen('collateral').hidden)section.refreshRequests?.();
  }
  function refreshOpenExchanges(){
    if(!document.hidden&&management.open&&!management.hidden&&!screen('collateral').hidden&&!dialog.open)
      for(const section of operator.children)section.refreshRequests?.();
  }
  management.addEventListener('toggle',refreshOpenExchanges);
  new MutationObserver(refreshOpenExchanges).observe(screen('collateral'),{attributes:true,attributeFilter:['hidden']});
  setInterval(refreshOpenExchanges,30000);
  function drawExchanges(){
    const verified=current()&&lastStatus.checkedAt&&!lastStatus.error&&Date.now()-lastStatus.checkedAt<60000;
    const nodes=verified&&state?.owner===current()?state.exchanges||[]:[];
    const enabled=nodes.filter(n=>n.enabled);
    management.hidden=!enabled.length;
    const fingerprint=JSON.stringify([current(),!!state?.boardAvailable,enabled]);
    if(verified&&state?.owner===current()&&fingerprint!==providerFingerprint){
      providerFingerprint=fingerprint;operator.replaceChildren();enabled.forEach(operatorForm);
      if(!enabled.length)management.open=false;
    }
    for(const panel of $('nodes-list').querySelectorAll('[data-node]')){
      const n=nodes.find(item=>item.id===panel.dataset.node);
      let actions=panel.querySelector('.exchange-activation');
      if(!n){actions?.remove();continue;}
      if(actions?.dataset.enabled===String(n.enabled))continue;
      actions?.remove();actions=el('div',null,'exchange-activation');panel.append(actions);actions.dataset.enabled=String(n.enabled);
      if(n.enabled){
        actions.append(el('strong','Exchange enabled','exchange-status'));button(actions,'Manage exchange',()=>showOperator(n.id));
        button(actions,'Disable exchange',async()=>{
          if(state?.boardAvailable)await board('withdraw',{node:n.id});
          await call('exchange-enable',{node:n.id,enabled:false});await refresh();
        });
      }else button(actions,'Create exchange',async()=>{
        const owner=current();await board('register-venue',{node:n.id});await call('exchange-enable',{node:n.id,enabled:true});await refresh();
        if(owner===current()&&!management.hidden)showOperator(n.id);
      }).classList.add('create-exchange');
    }
  }
  const tasks=el('div',null,'bank-tasks');tasks.setAttribute('role','group');tasks.setAttribute('aria-label','Bank operation');bank.append(tasks);
  const top=el('div',null,'wallet-bank-issuer');bank.append(top);issuingBankRecord(top);
  const offer=el('a','Read the bank’s public offer');offer.target='_blank';offer.rel='noopener';top.append(offer);
  const grid=el('div',null,'wallet-bank-grid');bank.append(grid);
  function card(title){const n=el('section');grid.append(n);n.append(el('h2',title));const body=el('div',null,'wallet-bank-controls');n.append(body);return body;}
  const deposit=card('Deposit and receive USDB');
  field(deposit,'Deposit currency',select(['USD']));
  deposit.append(el('p','Minimum deposit · 1,000.00 USD. Review and save a demo invoice. USDB issuance requires confirmation from a connected bank.','hint'));
  const funding=field(deposit,'Amount · USD',input('text','0.00'));funding.inputMode='decimal';
  button(deposit,'Review deposit invoice',()=>review('invoice',funding));
  const account=card('My USD payout account');
  const accountHint=el('p',null,'hint');account.append(accountHint);
  const holder=field(account,'Account holder',input('text','Name on the account')),bankName=field(account,'Beneficiary bank',input('text','Bank named on your USD account')),rail=field(account,'Payment method',select(['US ACH','SWIFT / IBAN']));
  const routing=field(account,'Routing number',input('text','9 digits')),number=field(account,'Account number',input('text','Include leading zeros')),iban=field(account,'IBAN',input('text','IBAN with country code')),bic=field(account,'BIC / SWIFT',input('text','8 or 11 characters'));
  rail.onchange=()=>{routing.parentElement.hidden=number.parentElement.hidden=rail.value!=='US ACH';iban.parentElement.hidden=bic.parentElement.hidden=rail.value==='US ACH';};rail.onchange();
  button(account,'Save payout account',async()=>{await call('account',{account:{holder:holder.value,bank:bankName.value,currency:'USD',...(rail.value==='US ACH'?{rail:'US_ACH',routing:routing.value,number:number.value}:{rail:'SWIFT_IBAN',iban:iban.value,bic:bic.value})}});for(const i of [holder,bankName,routing,number,iban,bic])i.value='';await refresh();message('Payout account saved.');});
  const redeem=card('Redeem USDB'),destination=el('p',null,'hint');redeem.append(destination);const withdrawal=field(redeem,'Amount · USDB',input('text','0.00'));withdrawal.inputMode='decimal';button(redeem,'Review redemption application',()=>review('redeem',withdrawal));
  const docs=card('Deposit invoices');
  let bankTask='deposit';
  function selectBankTask(value){
    bankTask=value;invalidate();
    deposit.parentElement.hidden=value!=='deposit';account.parentElement.hidden=redeem.parentElement.hidden=value!=='redeem';
    for(const b of tasks.children)b.setAttribute('aria-pressed',String(b.dataset.task===value));
    docs.previousElementSibling.textContent=value==='deposit'?'Deposit invoices':'Redemption applications';draw();
  }
  for(const [key,label] of [['deposit','Deposit and receive USDB'],['redeem','Redeem USDB']]){
    const b=button(tasks,label,()=>selectBankTask(key));b.dataset.task=key;b.setAttribute('aria-pressed',String(key==='deposit'));
  }
  account.parentElement.hidden=redeem.parentElement.hidden=true;
  button(redeem,'Exchange for DUBYT',()=>{selectTab('exchange');const pay=$('exchange-pay-coin');pay.value='USDB';pay.dispatchEvent(new Event('change'));const amount=$('native-exchange-amount');amount.value=withdrawal.value;amount.focus();});
  function assetSelector(name,title){
    const wrap=el('div',null,'wallet-bank-controls'),s=field(wrap,title,select(['DUBYT','DBUSD']));currency[name]=s;
    const native=name==='send'?$('payment'):name==='receive'?$('receive-address').closest('section'):$('wallet-activity');
    if(name==='activity')$('history-heading').closest('section').classList.add('native-payments');
    (name==='activity'?screen(name).firstElementChild:native).before(wrap);const area=el(name==='send'?'div':'section');area.hidden=true;wrap.after(area);
    s.onchange=()=>{invalidate();const dbusd=s.value==='DBUSD';screen(name).dataset.currency=s.value;if(name!=='activity')native.hidden=dbusd;area.hidden=!dbusd;if(dbusd)void refresh();};
    return area;
  }
  const send=assetSelector('send','Payment currency');const sf=el('div',null,'wallet-bank-controls');send.append(sf);
  const to=field(sf,'Recipient public address',input('text','DueByte wallet address')),payment=field(sf,'Amount · USDB',input('text','0.00')),quote=el('p',null,'hint');payment.inputMode='decimal';sf.append(quote);button(sf,'Review payment',()=>review('send',payment));
  const receive=assetSelector('receive','Receiving currency');
  const receiveRow=el('div',null,'bank-receive-row');
  const address=el('p',null,'address');
  const receiveCopy=el('button','Copy address');
  receiveCopy.type='button';
  receiveCopy.onclick=copyPublicAddress;
  receiveRow.append(el('p','Your DueByte receiving address. USDB transfers will be available when an issuing bank connects.'),address,receiveCopy);
  receive.append(el('h2','Receive USDB'),receiveRow);
  const activity=assetSelector('activity','Activity currency');activity.append(el('h2','Wallet activity'));
  const saved=el('details'),savedTitle=el('summary','Open a saved bank receipt');saved.append(savedTitle);activity.append(saved);
  const receiptFile=field(saved,'Receipt file',input('file'));receiptFile.accept='.json,application/json';
  receiptFile.onchange=async()=>{
    const file=receiptFile.files[0],owner=current();receiptFile.value='';if(!file)return;
    try{
      if(file.size>32000)throw Error('Receipt exceeds the file size limit.');
      const packet=JSON.parse(await file.text()),body=packet.body;
      if(owner!==current())return;
      if(packet.example===true){
        const recorded=await call('receipt',{issuer:packet.issuer,kind:'example',ref:packet.ref});
        if(JSON.stringify(packet)!==JSON.stringify(recorded))throw Error('This file does not match an example receipt.');
        return openReceipt(recorded);
      }
      if(body?.domain!=='DUEBYTE_HOME_BANK_DOCUMENT_PREVIEW_V1'||typeof body.issuer!=='string')throw Error('Select a saved USDB receipt.');
      const entry={issuer:body.issuer,kind:body.kind,ref:body.ref},recorded=await call('receipt',entry);
      if(packet.signature!==recorded.packet.signature||packet.publicKey!==recorded.packet.publicKey||packet.algorithm!==recorded.packet.algorithm||
         JSON.stringify(body)!==JSON.stringify(recorded.packet.body))throw Error('This file does not match the recorded signed receipt.');
      await openReceipt(entry);
    }catch(e){if(owner===current())message(e.message);}
  };
  const filterBox=el('div',null,'wallet-bank-controls');activity.append(filterBox);const search=field(filterBox,'Search activity',input());search.placeholder='Operation, amount, bank or transaction';const rows=el('ul');rows.className=$('activity-feed').className;activity.append(rows);search.oninput=drawHistory;
  const dialog=el('dialog',null,'wallet-bank-dialog');document.body.append(dialog);
  const title=el('h2'),table=el('table',null,'bank-document'),detail=table.createTBody();
  title.id='bank-document-title';dialog.setAttribute('aria-labelledby',title.id);table.setAttribute('aria-labelledby',title.id);
  const confirm=el('div',null,'wallet-bank-controls'),actions=el('div',null,'wallet-bank-actions'),error=el('p');
  error.setAttribute('role','status');dialog.append(title,table,confirm,error,actions);
  function invalidate(){if(dialog.open)dialog.close();pending=null;}
  dialog.onclose=()=>{confirm.replaceChildren();detail.replaceChildren();actions.replaceChildren();pending=null;};
  function modal(label,fields){
    title.textContent=label;detail.replaceChildren();confirm.replaceChildren();actions.replaceChildren();error.textContent='';
    for(const [key,v] of Object.entries(fields)){
      const row=detail.insertRow(),label=el('th',key),value=el('td',v);
      label.scope='row';
      if(['Amount','Network fee','Available balance'].includes(key))value.classList.add('document-amount');
      if(key==='Amount')value.classList.add('document-total');
      if(['Wallet','Document ID','Example ID','IBAN','BIC','Routing number','Account number'].includes(key))value.classList.add('document-id');
      if(['Wallet','Status','Document ID','Consent'].includes(key)||String(v).length>28)row.classList.add('document-wide');
      row.append(label,value);
    }
    button(actions,'Close',()=>dialog.close());if(!dialog.open)dialog.showModal();
  }
  function amount(i){assertReady();if(!/^\d{1,7}(\.\d{1,2})?$/.test(i.value.trim()))throw Error('Enter a positive amount with up to two decimal places.');const [whole,fraction='']=i.value.trim().split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!cents||cents>100000000)throw Error('Enter an amount from 0.01 to 1,000,000.00.');return cents;}
  function assertReady(){if(!state||state.owner!==current()||state.offer.issuer!==issuer)throw Error('Wait for this wallet’s bank data.');}
  function download(blob,name){const a=el('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);}
  async function review(kind,i){
    const cents=amount(i),bankName=issuer,recipient=to.value.trim(),version=state.account?.version;
    if(kind==='send'){
      const p=await call('payment-preview',{recipient,cents});
      modal('Review USDB payment',{Sender:p.sender,Recipient:p.recipient,Amount:fmt(p.cents)+' USDB','Available balance':'0.00 USDB',Status:'Sending is unavailable until a bank issues USDB.'});return;
    }
    const account=kind==='redeem'&&version?await call('redemption-preview',{version}):null;
    if(!state||state.owner!==current()||issuer!==bankName)return;
    const label=kind==='invoice'?'Deposit payment invoice':'USDB redemption application';
    const units=kind==='invoice'?'USD':'USDB';
    const minimum=kind==='invoice'?state.minimums.depositCents:state.minimums.redemptionCents;
    if(cents<minimum){
      modal(label,{'Issuing bank':issuer,Amount:fmt(cents)+' '+units,Minimum:fmt(minimum)+' '+units,Shortfall:fmt(minimum-cents)+' '+units});
      if(kind==='redeem')button(actions,'Exchange for DUBYT',()=>{dialog.close();selectTab('exchange');const pay=$('exchange-pay-coin');pay.value='USDB';pay.dispatchEvent(new Event('change'));const amount=$('native-exchange-amount');amount.value=i.value;amount.focus();});return;
    }
    if(issuer!==bankName)return;
    modal(label,{'Issuing bank':issuer,Amount:fmt(cents)+' '+units,Wallet:current(),...(account?{'Account holder':account.holder,'Receiving bank':account.bank,...(account.iban?{IBAN:account.iban,BIC:account.bic}:{'Routing number':account.routing,'Account number':account.number})}:kind==='redeem'?{'USD payout account':'No payout account saved'}:{}),Status:'Local draft · Not submitted to a bank'});
    if(kind==='redeem'&&!version){button(actions,'Set payout account',()=>{dialog.close();holder.focus();});return;}
    let accepted,password;
    if(kind!=='send'){const link=el('a','Read the public offer of '+issuer);link.href=state.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);accepted=input('checkbox');const consent=el('label',null,'bank-consent');consent.append(accepted,document.createTextNode('I accept the public offer of '+issuer+'.'));confirm.append(consent);password=field(confirm,'Current wallet password',input('password','Enter wallet password'));}
    const fingerprint=JSON.stringify([current(),issuer,kind,cents,kind==='send'?recipient:null,kind==='redeem'?version:null]);
    const retryKey='wallet-bank-retry/'+current()+'/'+kind,old=JSON.parse(sessionStorage.getItem(retryKey)||'null');
    const ref=old?.fingerprint===fingerprint?old.ref:crypto.randomUUID();pending=ref;
    button(actions,kind==='invoice'?'Sign and save demo invoice':'Sign and save local draft',async()=>{
      assertReady();if(pending!==ref||issuer!==bankName)throw Error('Review the operation again.');
      if(accepted&&!accepted.checked)throw Error('Accept the offer before signing.');
      sessionStorage.setItem(retryKey,JSON.stringify({ref,fingerprint}));
      await call(kind,{ref,cents,recipient,version,accepted:!!accepted?.checked,password:password?.value,offer:state.offer.sha256});
      if(password)password.value='';sessionStorage.removeItem(retryKey);i.value='';await refresh();await openReceipt({kind,issuer:bankName,ref});
    });
  }
  const labels={invoice:'Deposit invoice',example:'Test transfer',redeem:'Redemption application'};
  async function openReceipt(entry){
    const {issuer,kind,ref}=entry;const e=await call('receipt',{issuer,kind,ref});
    if(kind==='example'){
      modal('Test transfer receipt',{'Example ID':ref,'Issuing bank':issuer,Direction:e.direction,Amount:fmt(e.cents)+' USDB',Sender:e.sender,Recipient:e.recipient,'Network fee':fmt(e.fee)+' USDB',Status:'Illustration only · No transfer or block'});
      button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));return;
    }
    const b=e.packet.body;
    const copy=kind==='redeem'?await call('application',{issuer,ref}):null;
    modal(labels[kind]+' receipt',{'Issuing bank':issuer,Amount:fmt(e.cents)+' '+(kind==='invoice'?'USD':'USDB'),'Document ID':ref,Wallet:e.owner,...(copy?{'Account holder':copy.account.holder,'Receiving bank':copy.account.bank,...(copy.account.iban?{IBAN:copy.account.iban,BIC:copy.account.bic}:{'Routing number':copy.account.routing,'Account number':copy.account.number}),Consent:copy.consent}:{}),Signed:b.at,Algorithm:e.packet.algorithm,Status:'Local draft · Not submitted to a bank'});
    if(b.offer){const link=el('a','Read the accepted public offer of '+b.issuer);link.href=b.offer.path;link.target='_blank';link.rel='noopener';confirm.append(link);}
    button(actions,'Save receipt',()=>download(new Blob([JSON.stringify(e.packet,null,2)],{type:'application/json'}),'DueByte-'+ref+'.json'));
    if(['invoice','redeem'].includes(kind))button(actions,'Download printable PDF',async()=>download(await call(kind==='invoice'?'invoice-pdf':'redemption-pdf',{ref,issuer}),'DueByte-'+ref+'.pdf'));
  }
  function listRow(parent,e){
    const li=el(parent===rows?'li':'div',null,'wallet-bank-actions'),info=el('div');info.style.flex='1';
    info.append(el('strong',labels[e.kind]),el('p',(e.direction?e.direction+' · ':'')+fmt(e.cents)+' '+(e.kind==='invoice'?'USD':'USDB')+' · '+e.issuer));li.append(info);button(li,'Open receipt',()=>openReceipt(e));parent.append(li);
  }
  function drawHistory(){rows.replaceChildren();if(!state)return;const query=search.value.toLowerCase().trim();for(const e of state.history)if([labels[e.kind],e.issuer,e.ref,fmt(e.cents),e.owner,e.recipient].join(' ').toLowerCase().includes(query))listRow(rows,e);if(!rows.children.length)rows.append(el('li',query?'No matching operations.':'No USDB operations yet.'));}
  function draw(){
    const s=state;address.textContent=current()||'—';offer.href='/wallet-bank/offer/'+1;offer.textContent='Test issuing bank · deposit and redemption terms';
    post.hidden=reload.hidden=!s?.boardAvailable;
    boardMessage.textContent=s?.boardAvailable?'Requests are open for 24 hours. Each exchange sets its own rate.':'Shared request board disconnected. No funded offers available.';
    if(!s?.boardAvailable)customerRows.replaceChildren();
    let row=$('asset-cards').querySelector('[data-asset=DBUSD]');const native=$('asset-cards').querySelector('[data-asset=DUBYT]');
    if(!row&&native){
      row=el('tr');row.dataset.asset='DBUSD';const wrap=el('div',null,'asset-address'),cell=el('td',null,'asset-address-cell'),name=el('th','USDB','asset-name');name.scope='row';
      const copy=el('button','Copy','asset-copy');
      copy.type='button';
      copy.setAttribute('aria-label','Copy USDB public address');
      copy.onclick=()=>{const owner=current();if(owner)copyAddressButton(copy,owner,$('asset-message'),'USDB public address copied.');};
      wrap.append(el('p',null,'address'),copy);cell.append(wrap);row.append(name,el('td',null,'asset-amount'),el('td','Awaiting bank issuance','asset-status'),cell);native.after(row);
    }
    receiveCopy.hidden=!current();
    if(row){row.children[1].textContent=s?'0.00':'—';row.querySelector('.address').textContent=current()||'—';row.querySelector('.asset-copy').hidden=!current();}
    quote.textContent='Available · 0.00 USDB. No issuing bank is connected.';
    const savedAccount=s?.account?s.account.bank+' · ending '+s.account.ending:null;
    accountHint.textContent=savedAccount?'Saved account: '+savedAccount+'. Enter new details to replace it.':'Save fictional account details for your redemption drafts.';
    destination.textContent='Minimum direct redemption · 500.00 USDB. '+(savedAccount?'Payout to '+savedAccount+'.':'Save a payout account before signing.');
    docs.replaceChildren();for(const e of s?.documents||[])if(e.kind===(bankTask==='deposit'?'invoice':'redeem'))listRow(docs,e);if(!docs.children.length)docs.append(el('p','Documents you sign for '+issuer+' will appear here.','hint'));
    drawHistory();drawRewards();drawExchanges();
  }
  function drawRewards(){
    function annotate(parent,text){let p=parent.querySelector('.bank-fee-value');if(!p){p=el('span',null,'bank-fee-value');p.style.display='block';parent.append(p);}p.textContent=text;}
    for(const n of $('wallet-rewards').querySelectorAll('dl>div'))annotate(n,'0.00 USDB');
    for(const card of $('nodes-list').querySelectorAll('[data-node]'))for(const metric of card.querySelectorAll('[data-reward]')){
      annotate(metric,'0.00 USDB');
    }
  }
  async function refresh(){const gen=++generation,owner=current();if(!owner)return;try{const s=await call('state');if(gen===generation&&owner===current()){state=s;draw();}}catch(e){if(gen===generation&&owner===current()){state=null;draw();message(e.message);}}}
  window.walletBankStatus=()=>{const owner=current();if(owner!==who){who=owner;generation++;invalidate();state=null;
    management.open=false;management.hidden=true;operator.replaceChildren();providerFingerprint='';
    for(const n of [holder,bankName,routing,number,iban,bic,withdrawal,payment,funding,search,to,sale])n.value='';

    for(const s of Object.values(currency))choose(s,'DUBYT');draw();if(owner)void refresh();}
    else{drawExchanges();if(owner&&!lastStatus.error&&lastStatus.checkedAt!==lastVerification)void refresh();}
    lastVerification=lastStatus?.checkedAt;};
  new MutationObserver(()=>{if(!$('asset-cards').querySelector('[data-asset=DBUSD]'))draw();}).observe($('asset-cards'),{childList:true});
  new MutationObserver(()=>{drawRewards();drawExchanges();}).observe($('nodes-list'),{childList:true});
  document.addEventListener('click',e=>{if(current()&&e.target.closest('[data-tab],[data-go]'))void refresh();});
  bankSelects.forEach(enhanceWalletSelect);
  window.walletBankStatus();
})();
