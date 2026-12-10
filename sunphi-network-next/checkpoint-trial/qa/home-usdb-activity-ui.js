  // The bank preview and network transfer histories have independent data sources.
  const statement=el('div',null,'usdb-statement');
  const ledger=el('table');ledger.setAttribute('aria-label','Confirmed USDB payments');
  const headings=['Date / time (UTC)','Operation','Counterparty address','Amount','Block','Receipt'];
  const headingRow=ledger.createTHead().insertRow();
  for(const label of headings){const th=el('th',label);th.scope='col';headingRow.append(th);}
  const networkRows=ledger.createTBody();
  statement.append(ledger);rows.before(statement);
  css.append(`
    .usdb-statement{container-type:inline-size;min-width:0;margin-block:18px 8px}
    .usdb-statement table{display:table;width:100%;border-collapse:collapse;color:var(--ink);font-variant-numeric:tabular-nums}
    .usdb-statement th,.usdb-statement td{padding:12px 14px;text-align:start;vertical-align:middle;border-bottom:1px solid var(--border)}
    .usdb-statement th{background:var(--section);color:var(--muted);font-size:.82rem;font-weight:600;white-space:nowrap}
    .usdb-statement td{background:var(--surface)}
    .usdb-statement time,.usdb-statement small{display:block;white-space:nowrap}
    .usdb-statement small{margin-top:3px;color:var(--muted)}
    .usdb-statement td:nth-child(3){width:32%;font-family:ui-monospace,monospace;font-size:.88em;overflow-wrap:anywhere}
    .usdb-statement :is(td,th):nth-child(n+4){text-align:end}
    .usdb-statement td:nth-child(4){font-weight:650;white-space:nowrap}
    .usdb-statement td.credit{color:var(--success)}
    .usdb-statement button{white-space:nowrap}
    @container(max-width:52rem){
      .usdb-statement table,.usdb-statement tbody{display:block}
      .usdb-statement thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
      .usdb-statement tr{display:grid;border-block-end:1px solid var(--border);padding-block:10px}
      .usdb-statement tr td:nth-child(n){display:grid;grid-template-columns:minmax(7rem,36%) minmax(0,1fr);align-items:center;
        gap:10px;text-align:end;width:auto;border:0;padding:6px 10px;min-width:0}
      .usdb-statement td::before{content:attr(data-label);color:var(--muted);font:500 .8rem/1.35 system-ui;text-align:start}
      .usdb-statement td button{justify-self:end}
    }`);
  const historyNote=el('p',null,'hint'),historyPages=el('div',null,'wallet-bank-actions');
  statement.after(historyNote,historyPages);
  let activityOwner=null,activityPage=1,activitySearch='',activityGeneration=0,activityBusy=false,activityTimer;
  const workingHistory=()=>lastStatus?.network==='duebyte-trial-fresh-20261109-v45';
  const historyVisible=()=>workingHistory()&&current()&&!activity.hidden&&
    document.querySelector('[data-tab="activity"]')?.getAttribute('aria-current')==='page';
  function showHistoryReceipt(r){
    modal('USDB payment receipt',{'Amount':fmt(r.cents)+' USDB','Network fee':fmt(r.feeCents)+' USDB',
      'Sending address':r.source,'Receiving address':r.recipient,'Transaction hash':r.txHash,
      'Payment reference':r.reference,'Block':String(r.height),'Time (UTC)':new Date(r.time*1000).toISOString()
        .replace('T',' ').slice(0,19),'Status':'Confirmed'});
  }
  function refreshNetworkActivity(reset=false){
    const owner=current(),term=search.value.trim();
    if(reset||owner!==activityOwner||term!==activitySearch){
      activityGeneration++;activityPage=1;activityOwner=owner;activitySearch=term;
      clearTimeout(activityTimer);networkRows.replaceChildren();historyPages.replaceChildren();historyNote.textContent='';
    }
    const live=workingHistory();
    statement.hidden=!live||!networkRows.children.length;historyNote.hidden=historyPages.hidden=!live;
    if(!historyVisible()||activityBusy)return;
    clearTimeout(activityTimer);
    const ticket=activityGeneration;
    activityBusy=true;
    if(!networkRows.children.length)historyNote.textContent='Checking confirmed payments…';
    let delay=10000;
    paymentRoute('history',{search:term,page:activityPage}).then(result=>{
      if(ticket!==activityGeneration||owner!==current()||!historyVisible())return;
      if(result.owner!==owner)throw Error('Payment history belongs to another wallet.');
      networkRows.replaceChildren();historyPages.replaceChildren();activityPage=result.page;
      for(const r of result.rows){
        const sent=r.source===owner,tr=networkRows.insertRow();
        const cells=headings.map(label=>{const cell=tr.insertCell();cell.dataset.label=label;return cell;});
        const iso=new Date(r.time*1000).toISOString();
        const stamp=el('time',iso.slice(5,7)+'/'+iso.slice(8,10)+'/'+iso.slice(0,4));
        stamp.dateTime=iso;stamp.append(el('small',iso.slice(11,19)));cells[0].append(stamp);
        cells[1].append(el('span',sent?'Transfer sent':'Transfer received'));
        cells[2].append(el('span',sent?r.recipient:r.source));
        cells[3].append(el('span',(sent?'−':'+')+fmt(r.cents)+' USDB'));cells[3].classList.toggle('credit',!sent);
        cells[4].append(el('span',String(r.height)));
        button(cells[5],'Open receipt',()=>showHistoryReceipt(r));
      }
      statement.hidden=!result.rows.length;
      historyNote.textContent=result.more?'Checking earlier payments…':result.rows.length?'':term?'No matching payments.':'No confirmed USDB payments.';
      if(result.pages>1){
        const change=delta=>{activityPage+=delta;activityGeneration++;refreshNetworkActivity();};
        button(historyPages,'‹ Previous',()=>change(-1)).disabled=result.page===1;
        historyPages.append(el('span','Page '+result.page+' of '+result.pages));
        button(historyPages,'Next ›',()=>change(1)).disabled=result.page===result.pages;
      }
      if(result.more)delay=300;
    }).catch(()=>{
      if(ticket===activityGeneration&&owner===current()&&historyVisible())historyNote.textContent='Could not refresh payment history. Retrying…';
    }).finally(()=>{
      activityBusy=false;
      if(historyVisible())activityTimer=setTimeout(refreshNetworkActivity,ticket===activityGeneration?delay:0);
    });
  }
