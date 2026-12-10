  let watchingPayment=0;
  const paymentRoute=(route,data={})=>call('company-usdb/payment-'+route,data);
  function showConfirmed(receipt){
    modal('USDB payment receipt',{'Amount':fmt(receipt.cents)+' USDB','Network fee':fmt(receipt.feeCents)+' USDB',
      'Sending address':receipt.source,'Receiving address':receipt.recipient,'Payment reference':receipt.reference,
      'Block':String(receipt.height),'Time (UTC)':new Date(receipt.time*1000).toISOString().replace('T',' ').slice(0,19),'Status':'Confirmed'});
    payment.value='';void refresh();
  }
  async function trackPayment(reference){
    const owner=current(),ticket=++watchingPayment;
    modal('USDB payment',{'Payment reference':reference,'Status':'Awaiting network confirmation'});
    button(actions,'Retry signed payment',async()=>{const result=await paymentRoute('retry',{reference});if(result.confirmed)showConfirmed(result.receipt);});
    for(let i=0;i<60;i++){
      if(ticket!==watchingPayment||current()!==owner||!dialog.open||title.textContent!=='USDB payment')return;
      try{
        const state=await paymentRoute('status',{reference});
        if(state.confirmed&&ticket===watchingPayment&&dialog.open&&title.textContent==='USDB payment'){showConfirmed(state.receipt);return;}
      }catch(e){if(ticket===watchingPayment&&dialog.open)error.textContent=e.message;}
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  const lastDirectPayment=button(sf,'Last payment',async()=>{
    const state=await paymentRoute('status');
    if(state.confirmed)showConfirmed(state.receipt);
    else if(state.reference)void trackPayment(state.reference);
    else message('No signed USDB payments from this wallet on this device.');
  });
  async function reviewDirectPayment(){
    const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(payment.value.trim());
    const cents=m?Number(m[1])*100+Number((m[2]??'').padEnd(2,'0')):0;
    if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Enter a positive USDB amount with up to two decimal places.');
    const p=await paymentRoute('review',{recipient:to.value.trim(),cents});
    modal('Review USDB payment',{'Sending address':p.source,'Receiving address':p.recipient,Amount:fmt(p.cents)+' USDB',
      'Network fee':fmt(p.feeCents)+' USDB','Available balance':fmt(p.availableCents)+' USDB'});
    const password=field(confirm,'Wallet password',input('password',''));password.autocomplete='current-password';
    button(actions,'Sign and send',async()=>{
      if(current()!==p.source||!dialog.open)throw Error('Open the sending wallet again.');
      try{
        const result=await paymentRoute('submit',{...p,password:password.value});
        if(result.confirmed)showConfirmed(result.receipt);else void trackPayment(p.reference);
      }catch(e){
        const state=await paymentRoute('status',{reference:p.reference}).catch(()=>null);
        if(state?.confirmed)showConfirmed(state.receipt);
        else if(state?.reference)void trackPayment(state.reference);
        else error.textContent=e.message;
      }finally{password.value='';}
    });
  }
