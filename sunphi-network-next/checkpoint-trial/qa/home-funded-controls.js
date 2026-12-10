  (() => {
    const hub=$('exchange-hub'),pane=el('section'),operator=el('section');
    pane.id='funded-exchange';operator.id='funded-operator';
    pane.hidden=operator.hidden=true;hub.append(pane);screen('collateral').prepend(operator);
    const style=el('style');style.textContent=`
      .funded-active .indicative-directory,#funded-operator[hidden],#funded-exchange[hidden]{display:none!important}
      .funded-fields,.funded-actions{display:flex;flex-wrap:wrap;align-items:end;gap:14px;margin:14px 0}
      .funded-fields label{display:grid;gap:6px;flex:1 1 145px;min-width:0}
      .funded-fields :is(input,select){width:100%;min-height:40px;box-sizing:border-box}
      .funded-record{overflow-wrap:anywhere;line-height:1.5}
      #funded-exchange td,#funded-exchange th{text-align:left;padding:8px;overflow-wrap:anywhere}
      #funded-exchange table{table-layout:fixed;width:100%}
      #funded-exchange td button{white-space:normal;overflow-wrap:anywhere;width:100%;text-align:left}
      #funded-exchange [aria-pressed=true]{border-color:var(--accent,#fb821b)}
      #funded-confirm,#funded-receipt{max-width:min(560px,85vw)}#funded-confirm dd,#funded-receipt dd{overflow-wrap:anywhere;margin:2px 0 8px}#funded-receipt dt{color:var(--muted)}
      #funded-receipt dl{display:grid;grid-template-columns:minmax(85px,1fr) minmax(0,2fr);gap:6px 14px}
      details.funded-history{box-sizing:border-box;width:100%;padding:8px 20px 12px;border:1px solid var(--border);border-radius:4px}
      .funded-history summary{cursor:pointer;list-style-position:inside}
      .funded-history .funded-record{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:10px 0}
      .funded-history .funded-record button{margin-inline-start:auto}
      .funded-history nav.history-pagination{padding-inline:0;margin-inline:0}
      .funded-history nav.history-pagination p:not(.wait-indicator)::before{display:none}
      @media(max-width:600px){details.funded-history{padding-inline:12px}}
      #funded-confirm input{display:block;max-width:100%}
    `;document.head.append(style);
    const other=c=>c==='USDB'?'DUBYT':'USDB',places=c=>c==='USDB'?2:6;
    const value=(n,c)=>{const d=places(c),v=BigInt(n),s=10n**BigInt(d);return (v/s)+'.'+String(v%s).padStart(d,'0')+' '+c;};
    const rate=o=>{const n=BigInt(o.numerator)*10n**BigInt(places(o.pay)+8),d=BigInt(o.denominator)*10n**BigInt(places(other(o.pay)));
      const raw=(n/d).toString().padStart(9,'0');return raw.slice(0,-8)+'.'+raw.slice(-8).replace(/0+$/,'').padEnd(1,'0');};
    const addButton=(p,label,fn)=>{const b=el('button',label);b.type='button';p.append(b);b.onclick=()=>Promise.resolve().then(fn).catch(e=>report(e.message));return b;};
    function control(p,label,node){const l=el('label',label);node.setAttribute('aria-label',label);l.append(node);p.append(l);return node;}
    function section(p,title){p.append(el('h3',title));const line=el('p',null,'hint');p.append(line);return line;}
    const pilot='Closed pilot · test balances';
    const balance=section(pane,'Funded node exchanges'),opBalance=section(operator,'My exchange');
    const offerTable=el('table'),thead=el('thead'),titles=el('tr'),tbody=el('tbody');
    for(const title of ['Exchange wallet','Rate','Available'])titles.append(el('th',title));
    thead.append(titles);offerTable.append(thead,tbody);pane.append(offerTable);
    const choices=el('div',null,'funded-fields');pane.append(choices);
    const qty=control(choices,'Amount to exchange',input('text','0.00'));qty.inputMode='decimal';
    const quote=el('p');pane.append(quote);
    const actions=el('div',null,'funded-actions');pane.append(actions);
    const execute=addButton(actions,'Exchange',()=>review('fill'));addButton(actions,'Refresh offers',()=>refresh());
    const opFields=el('div',null,'funded-fields');operator.append(opFields);
    const side=control(opFields,'Customer pays',select(['USDB','DUBYT']));
    const price=control(opFields,'Rate · units received per unit paid',input('text','1.00'));
    const limitLabel=el('label'),limit=input('text','0.00');opFields.append(limitLabel);
    const opTerms=()=>limitLabel.replaceChildren(document.createTextNode('Limit to reserve ('+other(side.value)+')'),limit);
    side.onchange=opTerms;opTerms();price.inputMode=limit.inputMode='decimal';
    operator.append(el('p','Offer duration: 24 hours. Only the unused limit remains reserved.','hint'));
    const publish=addButton(operator,'Sign rate and reserve limit',()=>review('offer'));
    const opRecords=el('div',null,'funded-record'),records=el('div',null,'funded-record');
    operator.append(opRecords);pane.append(records);
    const dlg=el('dialog');dlg.id='funded-confirm';document.body.append(dlg);
    const receipt=el('dialog');receipt.id='funded-receipt';receipt.setAttribute('aria-labelledby','funded-receipt-title');document.body.append(receipt);
    function showReceipt(r){
      const title=el('h3','Exchange receipt');title.id='funded-receipt-title';
      const dl=el('dl');receipt.replaceChildren(title,el('p','Settled · closed pilot'),dl);
      const rows=[['Block',String(r.height)],['Confirmed (UTC)',r.time?new Date(r.time*1000).toISOString().replace('T',' ').replace('.000Z',' UTC'):'Unavailable'],
       ['Paid',value(r.input,r.pay)],['Received',value(r.output,other(r.pay))],['Exchange rate',rate(r)+' '+other(r.pay)+' / '+r.pay],
       ['Fee paid by sender',value(r.feeCents,'USDB')],['Sending address',r.source],['Receiving address',r.recipient],['Exchange wallet',r.operator],
       ['Order',r.order||r.digest],['Signed offer',r.offer]];
      for(const [k,v] of rows)dl.append(el('dt',k),el('dd',v));
      const close=addButton(receipt,'Close',()=>receipt.close());receipt.showModal();close.focus();
    }
    function history(parent){
      const panel=el('details',null,'funded-history'),summary=el('summary','Exchange history'),items=el('div'),note=el('p');
      let seq=0,through=null;const pagers=[];
      function pager(position){
        const nav=el('nav',null,'history-pagination'),actions=el('div',null,'history-page-actions'),range=el('p');
        nav.setAttribute('aria-label','Exchange history pages, '+position);nav.append(actions,range);pagers.push({actions,range});return nav;
      }
      panel.append(summary,note,pager('top'),items,pager('bottom'));parent.append(panel);
      async function page(n){
        if(!panel.open)return;
        const token=++seq,owner=current();if(n===1)through=null;
        try{
          const data=await call('funded/history',{page:n,through});if(seq!==token||current()!==owner||!panel.open)return;
          through=data.through;items.replaceChildren();note.textContent=data.total?'':'No completed exchanges.';
          for(const r of data.rows){const line=el('div',null,'funded-record');
            line.append(el('span','Block '+r.height+' · '+value(r.input,r.pay)+' → '+value(r.output,other(r.pay))));
            addButton(line,'View receipt',()=>showReceipt(r));items.append(line);}
          const totalPages=Math.max(1,Math.ceil(data.total/5)),index=data.page;
          for(const {actions,range} of pagers){
            actions.parentElement.hidden=!data.total;actions.replaceChildren();
            range.textContent='Operations '+((index-1)*5+1)+'–'+Math.min(index*5,data.total)+' of '+data.total;
            function jump(text,to,label,cls,disabled=false){const b=addButton(actions,text,()=>page(to));b.className=cls;b.setAttribute('aria-label',label);b.disabled=disabled;return b;}
            jump('‹ Previous',index-1,'Previous history page','history-page-arrow',index===1);
            actions.append(el('span','Page '+index+' of '+totalPages,'history-page-summary'));
            let last=0;
            for(const i of [...new Set([1,index-1,index,index+1,totalPages])].filter(i=>i>=1&&i<=totalPages).sort((a,b)=>a-b)){
              if(i>last+1)actions.append(el('span','…','history-page-gap'));last=i;
              const b=jump(String(i),i,'History page '+i,'history-page-number');if(i===index)b.setAttribute('aria-current','page');}
            jump('Next ›',index+1,'Next history page','history-page-arrow',index===totalPages);
          }
        }catch(e){if(seq===token&&current()===owner)note.textContent=e.message;}
      }
      panel.ontoggle=()=>{seq++;if(panel.open)void page(1);};
      return {latest:()=>page(1),clear:()=>{seq++;panel.open=false;items.replaceChildren();note.textContent='';}};
    }
    const customerHistory=history(pane),operatorHistory=history(operator);
    let view=null,who='',selected=null,serial=0,stamp='',pending=null,busy=false;
    const pay=()=>$('exchange-pay-coin').value;
    function report(s){(dlg.open?dlg.querySelector('[role=status]'):screen('collateral').hidden?quote:opBalance).textContent=s;}
    function preview(){
      execute.disabled=true;quote.textContent=selected?'Enter the amount to exchange.':'Choose a funded offer.';
      if(!selected)return;
      const f=places(pay()),m=new RegExp('^(\\d{1,14})(?:\\.(\\d{1,'+f+'}))?$').exec(qty.value.trim());if(!m)return;
      const a=BigInt(m[1]+(m[2]||'').padEnd(f,'0')),n=a*BigInt(selected.numerator),d=BigInt(selected.denominator);
      if(a<BigInt(selected.min)||a>BigInt(selected.max)||n%d||n/d>BigInt(selected.remaining)){quote.textContent='Amount outside the available limit or price precision.';return;}
      quote.textContent='You receive '+value(n/d,other(pay()))+' · Fee '+value(view.fee,'USDB');
      execute.disabled=false;
    }
    qty.oninput=preview;
    function draw(){
      publish.disabled=false;
      const line=pilot+' · Available: '+value(view.dubyt,'DUBYT')+' / '+value(view.usdb,'USDB');
      opBalance.textContent=balance.textContent=line;operator.hidden=!view.node;pane.hidden=false;hub.classList.add('funded-active');
      const offers=view.offers.filter(o=>o.pay===pay()&&o.owner!==who);
      selected=offers.find(o=>o.id===selected?.id);tbody.replaceChildren();
      for(const o of offers){const tr=el('tr'),td=el('td'),b=addButton(td,o.owner,()=>{selected=o;draw();});
        b.setAttribute('aria-pressed',String(selected?.id===o.id));tr.onclick=e=>{if(e.target!==b)b.click();};
        tr.append(td,el('td',rate(o)+' '+other(o.pay)+' / '+o.pay),el('td',value(o.remaining,other(o.pay))));tbody.append(tr);}
      offerTable.hidden=!offers.length;preview();if(!offers.length)quote.textContent='No funded offers for this pair.';
      opRecords.replaceChildren();records.replaceChildren();
      for(const o of view.ownOffers)opRecords.append(el('p','Signed offer · '+rate(o)+' '+other(o.pay)+' / '+o.pay+' · Reserved '+value(o.remaining,other(o.pay))+' of '+value(o.limit,other(o.pay))));
      if(view.latest){const r=view.latest,mine=r.source===who,box=r.operator===who?opRecords:records;
        if(mine||r.operator===who)box.append(el('p','Settled · block '+r.height+' · '+(mine?'Paid ':'Received ')+value(r.input,r.pay)+' · '+(mine?'Received ':'Sold ')+value(r.output,other(r.pay))+(mine?' · Fee '+value(r.feeCents,'USDB'):'')));}
    }
    async function refresh(){const owner=current(),ticket=++serial;if(!owner)return;
      const result=await call('funded/view');if(ticket!==serial||owner!==current())return;
      if(result.active){who=owner;view=result;draw();}
      else{view=selected=null;pane.hidden=operator.hidden=true;hub.classList.remove('funded-active');}}
    const old=window.updateNodeDirectory;
    window.updateNodeDirectory=(a,b)=>{
      const currentStamp=[current(),a,b,screen('exchange').hidden,screen('collateral').hidden].join('|');
      if(currentStamp!==stamp){stamp=currentStamp;
        if(who!==current()){++serial;view=selected=null;who='';hub.classList.remove('funded-active');pane.hidden=operator.hidden=true;pending=null;if(dlg.open)dlg.close();if(receipt.open)receipt.close();customerHistory.clear();operatorHistory.clear();}
        if(view)draw();
        if(current()&&(!screen('exchange').hidden||!screen('collateral').hidden))void refresh().catch(e=>{if(view){selected=null;execute.disabled=publish.disabled=true;report(e.message);}});}
      if(!view)old?.(a,b);
    };
    new MutationObserver(()=>window.scheduleExchangePicker?.()).observe(screen('collateral'),{attributes:true,attributeFilter:['hidden']});
    async function review(kind){
      if(busy||!view)return;busy=true;
      try{
        const fields=kind==='offer'?{kind,pay:side.value,rate:price.value.trim(),limit:limit.value.trim()}:
          {kind,pay:pay(),offer:selected.id,amount:qty.value.trim(),source:$('exchange-pay-coin-address').value.trim(),
           recipient:$('exchange-receive-coin-address').value.trim(),order:Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')};
        const exchangeOwner=kind==='offer'?who:selected.owner;
        const res=await call('funded/review',fields);
        if(kind==='fill'&&(selected?.id!==fields.offer||pay()!==fields.pay))throw Error('The selection changed. Review the current offer.');
        pending={...res,pay:fields.pay};
        const cmd=res.command,dl=el('dl');dlg.replaceChildren(el('h3',kind==='offer'?'Sign funded offer':'Confirm exchange'),dl);
        const rows=kind==='offer'?[['Exchange wallet',exchangeOwner],['Rate',rate(cmd)+' '+other(fields.pay)+' / '+fields.pay],['Reserve',value(cmd.limit,other(fields.pay))],['Expiry',new Date(cmd.expires*1000).toISOString()]]:
          [['Exchange wallet',exchangeOwner],['You pay',value(cmd.input,fields.pay)],['You receive',value(cmd.output,other(fields.pay))],['Fee',value(cmd.feeCents,'USDB')],['Sending address',cmd.source],['Receiving address',cmd.recipient]];
        for(const [k,v] of rows)dl.append(el('dt',k),el('dd',v));
        const password=control(dlg,'Wallet password',input('password'));password.autocomplete='current-password';
        const err=el('p');err.setAttribute('role','status');dlg.append(err);
        const buttons=el('div',null,'funded-actions');dlg.append(buttons);
        const confirm=addButton(buttons,kind==='offer'?'Sign offer':'Sign exchange',async()=>{
          if(confirm.disabled||!pending)return;confirm.disabled=true;
          try{const response=await call('funded/confirm',{...pending,password:password.value});
            view=response.view;pending=null;dlg.close();draw();
            if(kind==='fill'){showReceipt(response.record);void customerHistory.latest();void operatorHistory.latest();}}
          finally{password.value='';confirm.disabled=false;}
        });dlg.oncancel=e=>{if(confirm.disabled)e.preventDefault();};addButton(buttons,'Cancel',()=>{if(!confirm.disabled){pending=null;dlg.close();}});
        dlg.showModal();password.focus();
      }finally{busy=false;}
    }
    window.scheduleExchangePicker?.();
  })();
