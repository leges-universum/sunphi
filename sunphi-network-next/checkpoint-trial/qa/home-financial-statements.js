    const desk=el('section');desk.id='financial-statements';desk.hidden=true;
    desk.append(el('h2','Payment operator accounts'));hub.after(desk);
    const clientHistory=el('section');clientHistory.hidden=true;hub.after(clientHistory);
    const journalPanels=[];
    function bankDetails(parent,id,quote,title){
      const section=el('details'),summary=el('summary',title),content=el('div');section.append(summary,content);parent.append(section);
      let revision=0;
      section.ontoggle=()=>{
        const tick=++revision,who=current();content.replaceChildren();
        if(!section.open)return;
        const pass=field(content,'Wallet password',input('password')),status=el('p');status.setAttribute('role','status');
        const open=button(content,'View bank details',async()=>{
          const password=pass.value;pass.value='';open.disabled=true;
          try{
            const d=await client('bank-details',{order:id,quote,password});
            if(tick!==revision||who!==current()||!section.isConnected||!section.open)return;
            const record=el('dl',null,'issuer-record');
            for(const [k,v] of [['Account holder',d.holder],['Bank',d.bank],['Account number or IBAN',d.account],['Payment reference',d.reference]])record.append(el('dt',k),el('dd',v));
            content.replaceChildren(record);
          }catch(e){if(tick===revision)status.textContent=e.message;}
          finally{open.disabled=false;}
        });content.append(status);
      };
    }
    function journal(parent,title,role,direction){
      const section=el('details',null,'financial-statement'),summary=el('summary',title),content=el('div');
      parent.append(section);section.append(summary,content);journalPanels.push(section);
      const stack=[0];let epoch=0;
      async function draw(password){
        const currentPage=stack.length,ticket=++epoch,who=current();
        content.replaceChildren(el('p','Loading statement…'));
        try{
          const result=await client('statement',{role,direction,before:stack.at(-1),password});
          if(ticket!==epoch||who!==current()||!section.open)return;
          content.replaceChildren();
          if(result.unlock){
            const form=el('div',null,'wallet-bank-controls');content.append(form);
            const password=field(form,'Wallet password',input('password'));
            button(form,'Open private statement',()=>{const secret=password.value;password.value='';return draw(secret);});return;
          }
          if(!result.rows.length){content.append(el('p','No exchange orders.'));return;}
          const scroll=el('div',null,'statement-scroll'),table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
          for(const h of ['Accepted (UTC)','Amount paid in','Net amount due','Beneficiary','Status','Receipt'])head.append(el('th',h));
          for(const r of result.rows){
            const q=r.quote,[from,to]=q.direction.split('/');
            const state=({'awaiting-funds':'Awaiting funds',funded:'Funds received',settled:'Settled',refunded:'Refunded'})[r.state];
            const recipient=to==='USDB'?q.customer:q.beneficiaryRef,stamp=new Date(r.accepted_at*1000).toISOString().replace('T',' ').slice(0,19);
            const receipt={'Order':r.id,'Accepted (UTC)':stamp,'Status':state,'Input amount':money(q.inputMinor,from),
              'Net output':money(q.outputMinor,to),'Operator':q.operator,'Customer wallet':q.customer,'Beneficiary reference':recipient};
            const row=body.insertRow();
            for(const v of [stamp,receipt['Input amount'],receipt['Net output'],recipient,state])row.insertCell().textContent=v;
            if(role==='operator'&&from==='USDB')bankDetails(row.cells[3],r.id,q,'Beneficiary bank details');
            if(role==='customer'&&from!=='USDB'&&r.state==='awaiting-funds')bankDetails(row.cells[3],r.id,q,'Deposit instructions');
            button(row.insertCell(),'Open receipt',()=>{modal('Exchange order receipt',receipt);
              button(dialog.querySelector('.wallet-bank-actions'),'Save receipt',()=>download(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}),'DueByte-order-'+r.id+'.json'));});
          }
          scroll.append(table);content.append(scroll);
          const nav=el('nav',null,'history-pagination'),buttons=el('div',null,'history-page-actions');nav.setAttribute('aria-label',title+' pages');
          nav.append(el('p','Page '+currentPage),buttons);content.append(nav);
          button(buttons,'‹ Previous',()=>{stack.pop();return draw();}).disabled=currentPage===1;
          button(buttons,'Next ›',()=>{stack.push(result.next);return draw();}).disabled=!result.next;
        }catch(e){if(ticket===epoch&&who===current())content.replaceChildren(el('p',e.message));}
      }
      section.ontoggle=()=>{epoch++;stack.splice(1);if(section.open)void draw();else content.replaceChildren();};
    }
    journal(clientHistory,'Fiat exchange history','customer','all');
    journal(desk,'USDB received for fiat payouts','operator','payout');
    journal(desk,'Fiat deposits for USDB credit','operator','deposit');
