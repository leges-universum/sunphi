  {
    const company='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';
    const panel=el('section',null,'wallet-bank-controls');
    panel.hidden=true;screen('bankDeposits').append(panel);
    panel.append(el('h2','Financial operator admissions'));
    const status=el('p');status.setAttribute('role','status');panel.append(status);
    const form=el('div',null,'wallet-bank-controls');panel.append(form);
    const operator=field(form,'Operator wallet address',input('text'));
    const scope=field(form,'Scope',select(['Operator','Payout direction','Deposit direction']));
    const currency=field(form,'Fiat currency code',input('text','PHP'));
    const origin=field(form,'Tested payment service (HTTPS origin)',input('url','https://'));
    const action=field(form,'Decision',select(['Connect','Disconnect']));
    const expiry=field(form,'Admission valid until (UTC, inclusive)',input('date'));
    const evidence=label=>field(form,label,input('file'));
    const licence=evidence('Verified licence record'),test=evidence('Passed sandbox test report'),reason=evidence('Violation case record');
    function visible(){
      const connecting=action.value==='Connect';
      currency.parentElement.hidden=scope.value==='Operator';
      origin.parentElement.hidden=!connecting||scope.value==='Operator';
      for(const c of [expiry,licence,test])c.parentElement.hidden=!connecting;
      reason.parentElement.hidden=connecting;
    }
    scope.onchange=action.onchange=visible;visible();
    const dialog=el('dialog',null,'wallet-bank-dialog');document.body.append(dialog);
    async function digest(control){
      const file=control.files[0];if(!file||!file.size||file.size>16*1024*1024)throw Error('Choose an evidence file up to 16 MiB.');
      const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
    }
    const manage=(name,data)=>call('financial-operators/'+name,data);
    button(form,'Review decision',async()=>{
      const connecting=action.value==='Connect', fiat=currency.value.trim().toUpperCase();
      const direction=scope.value==='Operator'?'operator':scope.value==='Payout direction'?'USDB/'+fiat:fiat+'/USDB';
      const {decision:d}=await manage('review',{operator:operator.value.trim(),direction,action:connecting?'connect':'disconnect',
        serviceOrigin:connecting&&direction!=='operator'?origin.value.trim():null,
        validUntil:connecting?Math.floor(Date.parse(expiry.value+'T00:00:00Z')/1000)+86400:0,
        licenceDigest:connecting?await digest(licence):null,testDigest:connecting?await digest(test):null,reasonDigest:connecting?null:await digest(reason)});
      const lines=el('dl',null,'issuer-record');
      for(const [k,v] of [['Operator',d.operator],['Scope',d.direction],['Decision',d.action],['Expires (UTC)',d.validUntil?new Date(d.validUntil*1000).toISOString():null],
        ['Payment service',d.serviceOrigin],['Licence evidence',d.licenceDigest],['Sandbox evidence',d.testDigest],['Violation record',d.reasonDigest]])if(v)lines.append(el('dt',k),el('dd',v));
      dialog.replaceChildren(el('h2','Review operator decision'),lines);
      if(!connecting)dialog.append(el('p',direction==='operator'?'This closes all directions for new orders. Existing obligations remain on record.':'This closes this direction for new orders. Existing obligations remain on record.'));
      const password=field(dialog,'Management wallet password',input('password'));
      const feedback=el('p');feedback.setAttribute('role','status');dialog.append(feedback);
      const actions=el('div',null,'wallet-bank-actions');dialog.append(actions);
      const submit=button(actions,connecting?'Sign admission':'Sign disconnection',async()=>{
        submit.disabled=true;
        try{const result=await manage('submit',{decision:d,password:password.value});
          status.textContent=result.current?'Decision recorded · '+result.id:'This decision was already superseded.';
          dialog.close();}
        catch(e){feedback.textContent=e.message;}
        finally{password.value='';submit.disabled=false;}
      });
      button(actions,'Cancel',()=>dialog.close());dialog.onclose=()=>{password.value='';};
      dialog.showModal();password.focus();
    });
    let seq=0;
    async function update(){
      const ticket=++seq;panel.hidden=current()!==company||screen('bankDeposits').hidden;
      if(panel.hidden){if(dialog.open)dialog.close();return;}
      form.hidden=true;
      try{const r=await manage('status',{});if(ticket!==seq||current()!==company)return;
        form.hidden=!r.configured;status.textContent=r.configured?'':'The financial operator register is not connected.';}
      catch(e){if(ticket===seq)status.textContent=e.message;}
    }
    new MutationObserver(update).observe(screen('bankDeposits'),{attributes:true,attributeFilter:['hidden']});
    update();
  }
