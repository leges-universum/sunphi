import {payer,seller,agents,parties,display,charge,reasons,rehearsal} from './escrow.mjs';
export function escrowPanel(key,onLock){
 const params=new URLSearchParams(location.hash.slice(1));
 if(params.get('panel')!=='escrow')return ()=>{};
 const theme=params.get('theme')==='graphite'?'graphite':'light';
 document.querySelector('h1').textContent='Escrow';
 document.querySelector('h1+p').textContent='Use a separate test profile. No real assets or identity documents.';
 document.documentElement.dataset.escrow=theme;
 for(const sheet of document.styleSheets)for(const rule of sheet.cssRules)
   if(rule.media?.mediaText.includes('prefers-color-scheme'))rule.media.mediaText=theme==='graphite'?'screen':'not all';
 let host;
 return locked=>{
   document.getElementById('home').hidden=true;
   if(locked){host?.remove();host=null;return}
   if(host)return;
   host=document.createElement('div');host.id='escrow225';host.dataset.theme=theme;
   document.querySelector('main').append(host);
   mount(host,key,onLock);
 };
}
async function mount(host,key,onLock){
 const root=host.attachShadow({mode:'open'}),$=id=>root.getElementById(id);
 root.innerHTML='<link rel="stylesheet" href="/escrow.css"><p id="busy" role="status">Reading test history…</p><div id="panel" hidden></div>';
 let lab,saved;
 async function request(command){
   const payload=command?{op:'escrow',command,head:saved.head}:{op:'escrow'};
   const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify(payload)});
   const data=await res.json();
   if(data.locked){host.hidden=true;onLock();throw Error()}
   if(!res.ok||!host.isConnected)throw Error();
   return data;
 }
 const run=(model,c)=>c.action==='advance'?model.advance():c.action==='create'?model.create(c.actor,c.input.amount,c.input.ref):model.act(c.actor,c.id,c.revision,c.action,c.input);
 function rebuild(){
   const m=rehearsal();
   for(const c of saved.doc?.body.commands??[])run(m,c);
   return m;
 }
 function revision(){
   $('pin').textContent='Profile · '+saved.pin;
   $('head').textContent='Revision · '+(saved.head??'No orders');
   $('save').disabled=!saved.doc;
 }
 function fail(){
   $('panel').hidden=true;
   $('busy').textContent='Could not confirm the latest test journal. Lock and reopen the profile before retrying.';
 }
 async function submit(command){
   const proposed=rebuild(),result=run(proposed,command);
   $('panel').inert=true;
   try{
     saved=await request(command);
     lab=proposed;revision();return result;
   }catch(e){fail();throw Error('Check the journal before retrying.')}
   finally{$('panel').inert=false}
 }
 try{saved=await request();lab=rebuild()}catch{fail();return}
 $('panel').innerHTML="<main class=\"stack\">\n<div class=\"row between\"><strong class=\"tag\">ESCROW · SIMULATION</strong><div class=\"row\"><small id=\"day\"></small><button id=\"advance\">Advance 1 day</button></div></div>\n<p>Try both sides of a purchase. Switch test wallets to act as each person. Only test units move. Test history is saved locally.</p>\n<div class=\"row\"><label for=\"role\">Test wallet</label><select id=\"role\" ></select><span id=\"notice\" class=\"tag\" role=\"status\"></span></div>\n<nav id=\"nav\"></nav>\n<div id=\"summary\"></div>\n<div class=\"grid\"><section id=\"content\"></section><section id=\"history\"></section></div>\n<p>Negotiations and documents stay outside DueByte. One test profile signs this simulation for all roles. No real wallet or payment service is connected.</p>\n<details><summary>Check history with Server</summary><div class=\"stack\"><p>This file contains all test orders and decision reports. Share only test data. Compare the profile and revision independently.</p><small id=\"pin\"></small><small id=\"head\"></small><div><button id=\"save\">Save signed test journal</button></div></div></details></main>\n<dialog id=\"receipt\" aria-labelledby=\"title\"></dialog>\n";
 const enrollment=document.createElement('details');
 enrollment.innerHTML='<summary>Apply to become an escrow agent</summary><div class="stack"><p>Save a signed test application for private review by the founding company. Send it separately. No documents or messages are sent by Home.</p><label>Professional role<select id="kind"><option>Notary</option><option>Financial institution</option><option>Independent reviewer</option></select></label><div><button id="apply">Save test application</button></div><small id="application" role="status"></small></div>';
 root.querySelector('main').append(enrollment);
 $('apply').onclick=async()=>{
   try{
     const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'agentApplication',kind:$('kind').value})});
     const data=await res.json();if(data.locked){onLock();return}
     if(!res.ok||!host.isConnected)throw Error();
     const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
     link.download='escrow-agent-application.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
     $('application').textContent=data.body.agent+' · Saved locally. Submission is separate.';
   }catch{$('application').textContent='Unable to save. Check the test profile.'}
 };
 $('panel').hidden=false;$('busy').textContent='';
 $('save').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(saved.doc)],{type:'application/json'}));
  link.download='duebyte-escrow-test.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 };
let who=payer,id=0,page=0;
const names={[payer]:'Payer',[seller]:'Recipient'};
const nameOf=a=>names[a]||a;
const listed=()=>[...agents,...saved.directory.map(row=>row.agent)];
const choice=a=>agents.includes(a)?'Sample · '+a:a.startsWith('TEST-REG-')?'Registry · '+a:'By address · '+a;
const button=(a,label,primary=false)=>'<button type="button" data-act="'+a+'" class="'+(primary?'primary':'')+'">'+label+'</button>';
const fields=items=>'<div class="strip">'+items.map(([label,value])=>'<div><small>'+label+'</small><b>'+value+'</b></div>').join('')+'</div>';
const roles=new Set([payer,seller,...agents]);

const fmt=n=>display(n)+' TEST';
const rules='<p>The payer locks the price plus the fee. The agent posts a separate bond equal to the advance, starts within 2 test days and decides within 14 days of funding or replacement. Half the fee is paid on start, the remainder with the report. A missed deadline or withdrawal restores any advance from the bond. Both parties can then replace the agent at the same fee or agree on a final outcome.</p>';
function split(d){
  if(!d.fee||(!d.agent&&!d.report))return '';
  const advance=d.fee/2n;
  return '<p>Start of review · '+fmt(advance)+(d.started!==null?' paid':'')+'<br>Decision and report · '+fmt(d.fee-advance)+(d.report?' paid':'')+'</p>';
}
const totals=d=>fields([['Principal',fmt(d.principal)],['Agent fee',d.fee?fmt(d.fee):'Pending'],[d.locked||['Released','Refunded'].includes(d.stage)?'Funded total':'Total to fund',d.fee?fmt(d.principal+d.fee):'Pending']]);
function reportText(d){
  const r=d.report;
  if(!r)return '<p>Both parties agreed on this outcome after the appointment ended. No agent decision.</p>';
  const safe=r.note.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return '<div class="report"><h3>Decision report · '+(r.action==='release'?'Release':'Refund')+'</h3>'+
    '<small>'+r.reference+' · '+r.agent+' · Day '+r.day+' · v1</small>'+
    '<ul>'+r.findings.map(f=>'<li>'+f.code+' · '+f.label+'</li>').join('')+'</ul>'+
    (safe?'<div class="note" dir="auto">'+safe+'</div>':'')+
    '<small>Agent confirmed review against the agreed terms.</small></div>';
}
function editor(d){
  const select=$('decision');
  function update(){
    $('alert').textContent='';
    const action=select.value;
    $('findings').innerHTML=action?
      '<fieldset><legend>Reasons for '+action+' · choose all that apply</legend>'+
      Object.entries(reasons[action]).map(([code,label])=>'<label class="check"><input type="checkbox" name="finding" value="'+code+'"><span>'+label+'</span></label>').join('')+
      '</fieldset><label><span>Explanation <small id="required">· optional</small></span><textarea rows="3" id="note" maxlength="360" placeholder="Briefly state the relevant fact and agreed condition."></textarea></label>'+
      '<small>Visible to both parties. Keep names, account details, negotiations and documents outside the report. <span id="count">0</span>/360</small>'+
      '<label class="check"><input type="checkbox" id="checked"><span>I reviewed the evidence against the agreed terms. This decision is final.</span></label>'+
      '<div>'+button(action,(action==='release'?'Release to recipient':'Return to payer')+' · '+fmt(d.principal),true)+'</div>':'';
    $('findings').oninput=e=>{
      $('alert').textContent='';
      if(e.target.id!=='checked')$('checked').checked=false;
      $('count').textContent=$('note').value.length;
      $('required').textContent=root.querySelector('input[name=finding][value$="99"]:checked')?'· required':'· optional';
    };
  }
  select.onchange=update;update();
}
function outcome(d){
  if(!['Released','Refunded'].includes(d.stage))return '';
  const recipient=d.stage==='Released'?seller:payer;
  return '<p>Principal · '+fmt(d.principal)+' → '+recipient+(d.paid?'<br>Fee paid · '+fmt(d.paid)+' → '+d.agent:'<br>No agent fee retained')+
    (d.fee>d.paid?'<br>Unused fee · '+fmt(d.fee-d.paid)+' → '+payer:'')+'</p>'+reportText(d);
}
const isParty=()=>parties.includes(who);
function render(){
  const v=lab.view(who),all=v.deals,d=all.find(t=>t.id===id);
  $('day').textContent='Test day '+v.day;
  $('role').innerHTML=[...roles].map(a=>'<option value="'+a+'">'+(names[a]?names[a]+' · '+a:choice(a))+'</option>').join('');
  $('role').value=who;
  $('notice').textContent=v.pending?v.pending+' pending · '+(all.some(t=>t.stage==='Agent invited')?'New invitation':'Review needed'):'';
  $('nav').innerHTML='<span>Wallet</span>'+(v.reviewDesk?'<span class="active">Agent desk</span>':isParty()?'<span class="active">Escrow agreements</span>':'');
  $('summary').innerHTML='<section>'+fields([['Available',fmt(v.available)],[who===seller?'Incoming · locked':who===payer?'In escrow':'Pending fees',fmt(v.held)],isParty()?['Wallet address',who]:['Your posted bonds',fmt(v.bonded)]])+'</section>';
  let html='';
  const btn=button;
  if(!d){
    if(who===payer){
      let i=1;while(all.some(t=>t.ref==='DEMO-'+i))i++;
      html='<h2>New agreement</h2><p>Send to '+seller+'. Agree the contract and its reference privately before continuing.</p><label>Test contract reference<input id="ref" maxlength="21" value="DEMO-'+i+'"></label><label>Amount · TEST<input inputmode="decimal" id="amount" value="1000"></label><div>'+btn('create','Create agreement',true)+'</div><small>Choose a trusted agent next. No funds will move yet.</small>';
    }else html='<h2>No agreement selected</h2><p>'+(isParty()?'Choose an order from history. Start as the payer to create one.':'An invitation appears here only after both parties select this address.')+'</p>';
  }else{
    const stage=d.stage,accepted=d.accepted.includes(who);
    const n=['Choosing agent','Agent invited','Review terms','Ready to fund','Locked','Joint decision'].indexOf(stage);
    html='<div class="row between"><h2>'+d.ref+'</h2><strong class="tag">'+stage+'</strong></div>';
    if(n>=0)html+='<div class="steps">'+['Select','Quote','Approve','Fund','Decide'].map((a,i)=>'<span class="'+(i<n?'done':i===n?'now':'')+'">'+a+'</span>').join('')+'</div>';
    html+='<p>'+payer+' → '+seller+(d.agent?' · '+choice(d.agent):'')+'</p>'+totals(d);
    if(n>=0&&n<4&&!d.locked)html+='<small>Fund before day '+d.deadline+'. Either party can cancel before funding.</small>';
    if(d.fee)html+='<div><b>'+(d.mode==='Percent'?d.value+'% of the principal':'Fixed fee')+'</b> · '+fmt(d.fee)+'</div>'+split(d)+rules;
    if(n===0||n===5){
      html+='<h3>Choose the same agent in both wallets</h3><p>Payer · '+(d.choice[payer]||'No choice')+'<br>Recipient · '+(d.choice[seller]||'No choice')+'</p>';
      if(d.choice[payer]&&d.choice[seller])html+='<p class="error">Different addresses. No invitation sent.</p>';
      html+='<label>Test directory<select id="agent">'+listed().filter(a=>!d.former.includes(a)).map(a=>'<option value="'+a+'">'+choice(a)+'</option>').join('')+'<option value="manual">Enter another test address</option></select></label><label id="manual" hidden>Agent wallet<input id="address" placeholder="TEST-AGENT-03" maxlength="27"></label><div>'+btn('choose','Confirm agent',true)+'</div><small>Switch to the other wallet to confirm the same agent.</small>';
    }
    if(n===1&&isParty())html+='<p>The agent has been invited. Switch to '+d.agent+' to respond.</p>';
    if((n===1||n===2)&&who===d.agent){
      html+='<h3>'+(n===1?'Both parties invited you':'Revise your quote')+'</h3><label>Fee type<select id="mode"><option>Percent</option><option>Fixed</option></select></label><label>Fee · percent or TEST<input id="rate" value="1" inputmode="decimal"></label><b id="preview"></b>'+(n===1?rules:'<p>Changing the quote clears both approvals.</p>')+'<div class="row">'+btn('quote',n===1?'Accept and quote':'Replace quote',true)+(n===1?btn('decline','Decline'):'')+'</div>';
    }
    if(n===2||n===3){
      html+='<p>'+parties.map(p=>nameOf(p)+' · '+(d.accepted.includes(p)?'Approved':'Pending')).join(' &nbsp; / &nbsp; ')+'</p>';
      if(n===2&&isParty()&&!accepted)html+='<div>'+btn('approve','Approve terms',true)+'</div>';
      if(n===3)html+=who===payer?'<div>'+btn('fund','Lock '+fmt(d.principal+d.fee),true)+'</div>':'<p>Waiting for the payer to fund the agreement.</p>';
    }
    if(d.former.length)html+='<p>Previous agents · '+d.former.join(', ')+'<br>Recovered from bonds · '+fmt(d.recovered)+'</p>';
    if(d.bond)html+='<p>Agent guarantee held · '+fmt(d.bond)+'</p>';
    if(d.locked&&(n===1||n===2))html+='<p>Replacement approval required before day '+d.deadline+'. No additional funding.</p>';
    if(n===4&&d.started===null)html+='<p>Start review before day '+d.startBy+'.</p>';
    if(n===4)html+='<h3>Locked until a decision</h3><p>The recipient cannot spend this amount. The agent checks documents outside DueByte and decides before day '+d.deadline+'.</p>';
    if(n===5)html+='<h3>Choose a replacement or agree on a joint decision</h3><p>'+parties.map(p=>nameOf(p)+' · '+(d.votes[p]||'No decision')).join(' / ')+'</p>';
    if(n===4&&who===d.agent&&d.started===null){
      html+='<p>Start only when ready to review. Your advance is paid immediately.</p><div>'+btn('start','Start review · receive '+fmt(d.fee/2n),true)+'</div>';
    }
    if(n===4&&who===d.agent&&d.started!==null){
      html+='<h3>Decision report</h3><p>If evidence is inconclusive, leave the order locked. Changing the decision clears this draft.</p><label>Decision<select id="decision"><option value="">Awaiting review</option><option value="release">Release to recipient</option><option value="refund">Return to payer</option></select></label><div class="stack" id="findings"></div>';
    }
    if(n===4&&who===d.agent)html+='<details><summary>Unable to complete review?</summary><p>This ends your authority. Your bond covers any advance already paid.</p>'+btn('withdraw','Withdraw from this agreement')+'</details>';
    if(n===5&&isParty()){
      html+='<label class="check"><input type="checkbox" id="checked">'+(n===4?'I checked the agreed evidence outside DueByte.':'I understand that matching decisions are final.')+'</label><div class="row">'+btn('release','Release to recipient',true)+btn('refund','Return to payer')+'</div>';
    }
    if(n<0)html+=outcome(d)+'<h3 class="good">'+d.log.at(-1).event+'</h3>';
    html+='<div class="row">'+btn('receipt','View receipt')+(n>=0&&n<4&&!d.locked&&isParty()?btn('cancel','Cancel agreement'):'')+'</div>';
  }
  $('content').innerHTML=html+'<div id="alert" role="alert" class="error"></div>';
  if($('decision'))editor(d);
  if($('agent')){$('agent').onchange=()=>{$('manual').hidden=$('agent').value!=='manual'};$('agent').onchange()}
  if($('rate')){
    if(d.locked){$('mode').value=d.mode;$('rate').value=d.value;$('mode').disabled=$('rate').disabled=true}
    const preview=()=>{try{const fee=charge(d.principal,$('mode').value,$('rate').value);$('preview').textContent='Your fee · '+fmt(fee)+' · Your bond · '+fmt(fee/2n)}catch(e){$('preview').textContent=e.message}};
    $('rate').oninput=$('mode').onchange=preview;preview();
  }
  const last=Math.max(0,Math.ceil(all.length/5)-1);page=Math.min(page,last);
  $('history').innerHTML='<div class="row between"><h2>History</h2>'+(who===payer?btn('new','New agreement'):'')+'</div>'+
    (all.length?all.slice(page*5,page*5+5).map(t=>'<button class="item" aria-current="'+(id===t.id)+'" data-open="'+t.id+'"><b>'+t.ref+' · '+fmt(t.principal)+'</b><small>'+t.stage+'</small></button>').join(''):'<p>No agreements in this wallet.</p>')+
    (last?'<div class="row">'+(page?btn('prev','Previous'):'')+'Page '+(page+1)+' of '+(last+1)+(page<last?btn('next','Next'):'')+'</div>':'');
  const act=async e=>{
    const a=e.target.closest('button')?.dataset.act;if(!a)return;
    try{
      if(a==='receipt'){
        const dialog=$('receipt');
        dialog.innerHTML='<article><div class="row between"><h2 id="title">Escrow receipt · '+d.ref+'</h2><b class="tag">SIMULATION</b></div><p>'+payer+' → '+seller+' · '+(d.agent||(d.former.length?'No active agent':'No agent yet'))+'</p>'+totals(d)+split(d)+outcome(d)+'<b>'+d.stage+' · held '+fmt(d.locked)+'</b><ul class="log">'+d.log.map(l=>'<li><time>Day '+l.day+' · '+nameOf(l.actor)+'</time><br>'+l.event+'</li>').join('')+'</ul><div class="row"><button id="print">Print / Save PDF</button><button id="close">Close</button></div></article>';
        $('close').onclick=()=>dialog.close();$('print').onclick=()=>window.print();dialog.showModal();return;
      }
      if(a==='create'){id=(await submit({actor:who,action:a,input:{amount:$('amount').value,ref:$('ref').value}})).id;page=0}
      else if(a==='new'){id=0;page=0}
      else if(a==='prev'||a==='next')page+=a==='next'?1:-1;
      else{
        if(['release','refund'].includes(a)&&!$('checked').checked)throw new Error('Confirm the statement above before deciding.');
        const data=a==='choose'?{address:$('agent').value==='manual'?$('address').value:$('agent').value}:a==='quote'?{mode:$('mode').value,value:$('rate').value}:{};
        if(['release','refund'].includes(a)&&who===d.agent){
          data.codes=Array.from(root.querySelectorAll('input[name=finding]:checked'),el=>el.value);
          data.note=$('note').value;
          data.confirmed=$('checked').checked;
        }
        const result=await submit({actor:who,id:d.id,revision:d.revision,action:a,input:data});
        if(result.agent)roles.add(result.agent);
      }
      render();
    }catch(e){if(!$('alert'))return;$('alert').textContent=e.message;$('alert').scrollIntoView({block:'nearest'})}
  };
  $('history').onclick=e=>{const open=e.target.closest('button')?.dataset.open;if(open){id=Number(open);render()}else act(e)};
  $('content').onclick=act;
}
$('role').onchange=()=>{who=$('role').value;page=0;const all=lab.view(who).deals;id=all.find(d=>d.id===id)?.id||all[0]?.id||0;render()};

 for(const order of lab.view(payer).deals){
   if(order.agent)roles.add(order.agent);
   for(const a of order.former)roles.add(a);
 }
 $('advance').onclick=async()=>{try{await submit({actor:'Test clock',action:'advance'});render()}catch{fail()}};
 id=lab.view(payer).deals[0]?.id??0;
 revision();render();
}
