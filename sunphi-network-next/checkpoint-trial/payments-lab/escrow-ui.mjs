import {contracts} from './contracts-ui.mjs';
import {reasons,rehearsal,display,payer} from './escrow.mjs';
export function escrowPanel(key,onLock){
 const params=new URLSearchParams(location.hash.slice(1));
 if(params.get('panel')!=='escrow')return ()=>{};
 let theme,host;
 const media=[];
 for(const sheet of document.styleSheets)for(const rule of sheet.cssRules)
   if(rule.media?.mediaText.includes('prefers-color-scheme'))media.push(rule.media);
 function setTheme(value){
   theme=value==='graphite'?'graphite':'light';
   document.documentElement.dataset.escrow=theme;
   if(host)host.dataset.theme=theme;
   for(const rule of media)rule.mediaText=theme==='graphite'?'screen':'not all';
 }
 setTheme(params.get('theme'));
 document.querySelector('h1').textContent='Escrow';
 document.querySelector('h1+p').textContent='Use a separate test profile. No real assets or identity documents.';
 return Object.assign(locked=>{
   document.getElementById('home').hidden=true;
   if(locked){host?.remove();host=null;return}
   if(host)return;
   host=document.createElement('div');host.id='escrow225';host.dataset.theme=theme;
   document.querySelector('main').append(host);
   mount(host,key,onLock);
 },{theme:setTheme});
}
async function mount(host,key,onLock){
 const root=host.shadowRoot||host.attachShadow({mode:'open'}),$=id=>root.getElementById(id);
 root.innerHTML='<link rel="stylesheet" href="/escrow.css"><div id="trade"><p role="alert" id="notice" class="error"></p><main id="desk" class="stack"></main><dialog id="receipt" aria-labelledby="caption"></dialog></div>';
 const desk=$('desk'),dialog=$('receipt');
 const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const money=n=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const val=id=>$(id).value.trim();
 const btn=(id,label,primary=false)=>'<button type="button" id="'+id+'" class="'+(primary?'primary':'')+'">'+label+'</button>';
 const field=(id,label,value='')=>'<label>'+label+'<input id="'+id+'" value="'+esc(value)+'" autocomplete="off"></label>';
 const select=(id,label,values)=>'<label>'+label+'<select id="'+id+'">'+values.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select></label>';
 const row=html=>'<div class="row">'+html+'</div>';
 const strip=items=>'<div class="strip">'+items.map(([name,value])=>'<div><small>'+name+'</small><b>'+esc(value)+'</b></div>').join('')+'</div>';
 const save=(file,name)=>{
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:'application/json'}));
   link.download=name+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
 };
 let u,ref='',page=0,busy=false;
 async function call(task,extra={}){
   const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'trade227',ticket:u?.ticket,task,...extra})});
   const data=await res.json();
   if(data.locked||!host.isConnected){dialog.close();host.remove();onLock();throw Error()}
   if(!res.ok)throw Error('Could not confirm this step. Check the profile, terms and latest revision. Refresh before retrying.');
   return data;
 }
 const notice=message=>{$('notice').textContent=message;if(message)$('notice').scrollIntoView({block:'nearest'})};
 async function run(fn){
   if(busy)return;
   busy=true;desk.inert=true;notice('');
   try{await fn()}catch(e){notice(e.message||'Reopen the test profile.')}
   finally{busy=false;desk.inert=false}
 }
 function bind(id,fn){if($(id))$(id).onclick=()=>run(fn)}
 function login(data){
   u=null;ref='';page=0;dialog.close();dialog.replaceChildren();
   desk.innerHTML='<section class="intro"><span class="tag">PRIVATE REHEARSAL</span><h2>Open a participant profile</h2><p>Each participant has a separate test password and signing key on this computer. Set up the payer, recipient, agent and standby before creating the first order. Arbiter and Alternate are optional. Use fictional data only.</p>'+
    select('role','Participant',data.roles)+'<label>Participant password<input id="participant" type="password" autocomplete="off" placeholder="At least 12 characters"></label>'+
    row(btn('open','Open profile',true)+(data.previous?btn('previous','Earlier agreements'):''))+(data.legacy?'<details><summary>Previous single-profile history</summary><p>Read-only simulation. These records have one signer.</p>'+btn('legacy','Save original journal')+'<div id="prior"></div></details>':'')+'</section>';
   bind('previous',async()=>{
     const prior=await import('./previous226.mjs');
     await prior.mount(root,key,onLock,()=>mount(host,key,onLock));
   });
   const refresh=()=>$('open').textContent=data.existing.includes(val('role'))?'Open profile':'Create test profile';
   $('role').onchange=refresh;refresh();
   $('participant').onkeydown=e=>{if(e.key==='Enter')$('open').click()};
   bind('open',async()=>{
     const role=val('role'),password=$('participant').value;$('participant').value='';
     if(password.length<12)throw Error('Use at least 12 characters.');
     u=await call('login',{role,password,create:!data.existing.includes(role)});render();
   });
   bind('legacy',async()=>{
     const r=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'escrow'})});
     const data=await r.json();if(!data.doc)throw Error('No verified previous history.');
     $('prior').textContent='Profile '+data.pin+' · Revision '+data.head;const model=rehearsal();
     for(const c of data.doc.body.commands){
       if(c.action==='advance')model.advance();
       else if(c.action==='create')model.create(c.actor,c.input.amount,c.input.ref);
       else model.act(c.actor,c.id,c.revision,c.action,c.input);
     }
     for(const d of model.view(payer).deals){
       const line=document.createElement('p');
       line.textContent=d.ref+' · '+d.stage+' · '+display(d.principal)+' TEST · '+(d.report?.findings.map(f=>f.label).join(', ')??'');
       $('prior').append(line);
     }
     save(data.doc,'escrow-225');
   });
 }
 async function act(action,input={},id=ref){
   u=await call('act',{action,ref:id,head:u.head,input});
   if(action==='create'&&!u.stale){ref=id;page=0}
   render();
   if(u.stale)notice('The order or registry changed. Review the latest terms before signing again.');
 }
 const state=d=>d.stage==='Locked'?(d.started===null?'Awaiting '+d.active.toLowerCase():'Under review'):d.stage;
 function render(){
   const {role,orders,agents}=u,party=['Payer','Recipient'].includes(role),isAgent=['Agent','Standby'].includes(role);
   const d=orders.find(x=>x.ref===ref)??orders[0];ref=d?.ref??'';
   const identity=agents.filter((a,i)=>i<2||a.id).map(a=>'<div><b>'+a.role+'</b><p>'+esc(a.id||'Create profile')+'</p><small>'+esc(a.authority?.kind??'Unavailable')+(a.authority?.generation?' · Admission '+a.authority.generation:'')+'</small></div>').join('');
   const task=o=>o.message;
   const pending=orders.filter(task);
   const header='<div class="row between"><div><span class="tag">ESCROW · TEST DAY '+u.day+'</span><h2>'+role+'</h2></div>'+
     row(btn('milestones','Contract escrow',true)+(role==='Payer'?btn('advance','Advance 1 day · legacy test'):'')+btn('refresh','Refresh')+btn('switch','Switch profile'))+'</div>'+
     (role==='Counsel'?'':'<div class="row between"><span class="meta">Available test balance · '+money(u.balance)+' TEST'+(role==='Recipient'?' plus order balances':'')+'</span>'+
       (pending.length?btn('inbox',pending.length+' pending · '+task(pending[0])+' · '+pending[0].ref):'<small>No pending actions</small>')+'</div>');
   let body='';
   if(role==='Counsel'){
     body='<section><h2>Private review</h2><p>Sign only after independent review. Return to the management wallet for admission. No documents are uploaded.</p>'+
       (u.cleared.map((a,i)=>'<article>'+esc(a.agent)+' · '+esc(a.kind)+'<small>'+a.decision+'</small>'+btn('sign'+i,'Attest to this test review')+'</article>').join('')||'<p>No pending clearances.</p>')+'</section>';
   }else{
     body='<section><div class="pair">'+identity+'</div><p>Direct appointments use unregistered test identities. Both participants must accept the selected agents and fee.</p>'+
       (isAgent?'<details><summary>Apply for registration</summary>'+select('kind','Service',['Notary','Financial institution','Independent reviewer'])+row(btn('application','Save signed application'))+'</details>':'')+
       (role==='Payer'?'<details '+(!d?'open':'')+'><summary>New agreement</summary><div class="stack"><div class="pair">'+field('reference','Order reference','DEMO-'+(orders.length+1))+field('amount','Principal · TEST','123')+select('resolution','If both reviewers are unavailable',['Joint settlement','Joint settlement then arbitration'])+'</div><p>The recipient controls the released asset. Withdrawal is optional. Arbitration requires two independent profiles before approval.</p>'+
       (u.space&&u.existing.length>=4&&u.existing.includes('Recipient')&&agents.slice(0,2).every(a=>a.authority)?row(btn('create','Propose agreement',true)):'<p>Check participant setup, agent eligibility and free space. Close open cases before creating more.</p>')+'</div></details>':'')+'</section>';
     const start=page*5;
     const history='<section><h2>History · '+orders.length+'</h2>'+orders.slice(start,start+5).map(o=>'<button class="item" id="h'+o.ref+'" aria-current="'+(ref===o.ref)+'"><b>'+o.ref+'</b><small>'+(task(o)||state(o))+' · '+money(o.amount)+' TEST</small></button>').join('')+
       row((page?btn('prev','Previous'):'')+'<small>Page '+(page+1)+' of '+Math.max(1,Math.ceil(orders.length/5))+'</small>'+(start+5<orders.length?btn('next','Next'):''))+'</section>';
     body+='<div class="grid"><section id="content">'+(d?'<h2>'+ref+' · '+state(d)+'</h2>'+strip([['Principal · TEST',money(d.amount)],['Fee',money(d.fee)],['Held',money(d.held)]])+
       '<p>Recipient controls withdrawal · Revision '+d.revision+'</p><p>Start within 2 days. Decide within 14 days. Standby has 3 days to take over. Allow 7 days for joint settlement. No automatic award.</p>'+
       (d.panel.length?'<p class="aside">Final review · '+esc(d.appointed.Arbiter.id)+' then '+esc(d.appointed.Alternate.id)+' · 7 days each. A conflict requires recusal. Final fee up to '+money(d.cap)+' TEST from the remaining fee.</p>':'<p>Joint settlement only if both reviewers are unavailable.</p>')+
       '<p>Half at start and the remainder at completion. A standby accepts the remaining fee if the advance was earned. A service default restores the advance from the bond.</p>'+
       (d.deadline!==null?'<p class="aside">Due on test day '+(d.stage==='Locked'&&d.started===null?d.startBy:d.deadline)+'</p>':'')+
       (d.cause?'<p>'+esc(d.cause)+' · Recovered '+money(d.recovered)+' TEST</p>':'')+
       (d.caseId?'<p>Private case '+d.caseId+' · Agree on the outcome outside DueByte.</p>':'')+
       '<div class="stack" id="actions"></div>'+(party||d.report?.by===role?row(btn('receiptBtn','Order receipt')+(d.caseId?btn('caseBtn','Case record'):'')+(d.attempts?.length?btn('deliveryBtn','Delivery receipt'):'')):''):'<h2>No invitations or orders</h2><p>Refresh after the other participants sign.</p>')+'</section>'+history+'</div>';
     if(role==='Recipient')body+='<details><summary>Verify with Server</summary><div class="stack"><p>Private journal for all test orders, including withdrawal details. Keep it private. Notes and passwords are excluded.</p><small>Profile · '+u.pin+'</small><small>Revision · '+u.head+'</small>'+row(btn('export','Save signed journal'))+'</div></details>';
   }
   desk.innerHTML=header+body;
   bind('milestones',()=>contracts({desk,dialog,call,bind,esc,money,val,btn,field,select,row,strip,save,$,role,profiles:u.existing,back:render,exit:async()=>login(await call('logout'))}));
   bind('switch',async()=>login(await call('logout')));
   bind('refresh',async()=>{u=await call('read');render()});
   bind('advance',()=>act('advance',{},''));
   bind('application',async()=>save((await call('application',{kind:val('kind')})).file,'test-application'));
   bind('export',async()=>save((await call('archive')).doc,'escrow-227'));
   u.cleared.forEach((a,i)=>bind('sign'+i,()=>act('attest',{agent:a.agent,commitment:a.decision,confirmed:true},'')));
   const proposal=(amount,panel)=>{
     if(panel&&!agents.slice(2).every(a=>a.authority))throw Error('Set up eligible Arbiter and Alternate profiles first.');
     return {amount,panel:panel?agents.slice(2).map(a=>a.id):[],primary:agents[0].id,standby:agents[1].id,procedure:'Recipient controls withdrawal'};
   };
   bind('create',()=>act('create',proposal(val('amount'),$('resolution').selectedIndex===1),val('reference')));
   bind('inbox',()=>{ref=pending[0].ref;page=Math.floor(orders.indexOf(pending[0])/5);render();$('content').scrollIntoView({block:'nearest'})});
   const go=p=>{page=p;ref=orders[p*5].ref;render()};
   bind('prev',()=>go(page-1));bind('next',()=>go(page+1));
   for(const o of orders)bind('h'+o.ref,()=>{ref=o.ref;render()});
   if(!d)return;
   const box=$('actions');
   const add=html=>box.insertAdjacentHTML('beforeend',html);
   const step=(code,label,input=()=>({}))=>{add(row(btn(code,label,true)));bind(code,()=>act(code,input()))};
   const at=x=>d.stage===x;
   if(role==='Recipient'&&at('Nomination'))step('nominate','Confirm appointments');
   if(role==='Payer'&&at('Reappoint'))step('renew','Propose current appointments',()=>proposal((d.amount/100).toFixed(2),d.panel.length));
   if(role==='Agent'&&['Agent invited','Standby consent','Panel consent','Review terms','Ready'].includes(d.stage)){
     add('<div class="pair">'+select('mode','Fee type',['Fixed','Percent'])+field('fee','Fee or percentage','7')+'</div>');
     step('quote',d.fee?'Revise fee and reset approvals':'Quote fee and reserve bond',()=>({mode:val('mode'),value:val('fee')}));
   }
   if(role==='Standby'&&at('Standby consent'))step('consent','Accept standby terms and reserve bond');
   if(at('Panel consent')&&d.panel.includes(role)&&!d.accepted.includes(role)){
     add('<label class="check"><input type="checkbox" id="independent">I have no conflict of interest and accept the deadline and fee cap.</label>');
     step('acceptPanel','Accept appointment',()=>{
       if(!$('independent').checked)throw Error('Confirm independence or decline.');
       return {terms:d.terms,independent:true};
     });
     step('declinePanel','Decline and cancel proposal');
   }
   if(at('Final review')&&d.active===role){
     if(d.started===null)step('review','Begin final review');
     else add('<div id="decision"></div>');
     step('recuse','Recuse from this case');
   }
   if(party&&at('Review terms')&&!d.approvals.includes(role))step('approve','Approve fee and terms');
   if(at('Ready')&&role==='Payer'){
     step('fund','Reserve '+money(d.amount+d.fee)+' TEST');
   }
   if(at('Standby review')&&role==='Standby')step('take','Accept handover');
   if(at('Locked')&&role===d.active){
     if(d.started===null)step('start','Start review');
     else add('<div id="decision"></div>');
     step('withdraw','Withdraw from review');
   }
   if(party&&['External review','Resolution required'].includes(d.stage)){
     add('<p>Both parties must agree. Current votes · '+esc(Object.entries(d.votes).map(([r,v])=>r+' · '+(v==='jointRelease'?'Release':'Refund')).join(' / ')||'None')+'</p>');
     step('jointRelease','Propose release');step('jointRefund','Propose refund');
   }
   if(party&&!d.held&&!['Released','Refunded','Cancelled'].includes(d.stage))step('cancel','Cancel unfunded order');
   if(at('Released')&&role==='Recipient')payout(d,add);
   if(d.stage==='Reappoint')add('<p class="aside">Appointment changed. Review the new admission and obtain both approvals again.</p>');
   if(at('Resolution required')&&party)add('<p class="aside">No final reviewer remains. The balance stays held until both parties agree. Save the case record for private review.</p>');
   if(d.stage==='Locked'&&role===d.active)add('<p>Reserved bond · '+money(d.bonds[role])+' TEST</p>');
   if(!box.children.length)add('<p>'+(['Released','Refunded','Cancelled'].includes(d.stage)?'Agreement closed.':'Waiting for another participant.')+'</p>');
   if($('decision'))decision();
   bind('receiptBtn',()=>receipt(d,'order'));bind('deliveryBtn',()=>receipt(d,'delivery'));bind('caseBtn',()=>receipt(d,'case'));
 }
 function decision(){
   const area=$('decision');
   area.innerHTML='<div class="stack">'+select('outcome','Decision',['Release','Refund'])+'<fieldset id="codes"></fieldset><label>Explanation · required for Other<textarea id="note" maxlength="360" rows="3"></textarea></label><label class="check"><input type="checkbox" id="confirm">I verified the evidence outside DueByte.</label>'+row(btn('submit','Sign decision',true))+'</div>';
   function reset(){
     $('codes').innerHTML='<legend>Decision reasons</legend>'+Object.entries(reasons[val('outcome').toLowerCase()]).map(([k,v])=>'<label class="check"><input type="checkbox" value="'+k+'">'+esc(v)+'</label>').join('');
     $('note').value='';$('confirm').checked=false;
   }
   reset();$('outcome').onchange=reset;
   bind('submit',()=>{
     const codes=[...$('codes').querySelectorAll(':checked')].map(el=>el.value);
     if(!codes.length||!$('confirm').checked)throw Error('Select the reasons and confirm your review.');
     if(codes.some(k=>k.endsWith('99'))&&!val('note'))throw Error('Explain the other reason.');
     return act(val('outcome').toLowerCase(),{codes,note:val('note'),confirmed:true});
   });
 }
 function payout(d,add){
   const t=d.totals;
   add('<h3>Your released balance</h3>'+strip([['Available',money(t.available)],['In flight',money(t.held)],['Delivered',money(t.paid)],['Fees',money(t.fees)],['Returns to date',money(t.returned)],['Moved to wallet',money(t.balance)]])+
     '<p>All amounts in TEST. Returns are already included in your balance or later withdrawals. Keep the balance here, transfer it to your test wallet or choose a withdrawal.</p>');
   if(d.available){
     add(row(btn('keep','Move '+money(d.available)+' TEST to my wallet')));
     bind('keep',()=>act('saveBalance'));
     if(!d.options.length)add('<p>No withdrawal quote for this balance. It remains yours.</p>');
   }
   if(d.options.length)add('<h3>Optional withdrawal</h3><p>Rates and fees are examples. No provider is connected.</p>');
   for(const opt of d.options){
     const rule=u.routes[opt.route];
     add('<article><b>'+rule.method+'</b><p>'+rule.origin+' → '+rule.destination+' · '+rule.beneficiary+' · '+rule.network+' · '+rule.fundedBy+'</p><small>Fee '+money(rule.fee)+' TEST · Rate '+money(rule.rate)+' · Limits '+money(rule.minimum)+'–'+money(rule.maximum)+' TEST · '+rule.proof+' · '+rule.returns+' · '+rule.asOf+' · Quote valid through test day '+(opt.expires-1)+'</small>'+
       row(btn(opt.route,'Simulate '+money(Math.round((d.available-rule.fee)*rule.rate/100))+' '+rule.currency))+'</article>');
     bind(opt.route,()=>act('request',opt));
   }
   if(!d.attempts.length)return;
   const attempts=[...d.attempts].reverse();
   add(select('attempt','Withdrawal history',attempts.map(x=>x.id+' · '+x.status))+'<div class="stack" id="updates"></div>');
   function show(){
   const a=attempts[$('attempt').selectedIndex];
   const add=html=>$('updates').insertAdjacentHTML('beforeend',html);
   $('updates').replaceChildren();
   const method=u.routes[a.route];
   add('<article><b>'+method.method+'</b><p>Reserved '+money(a.reserved)+' TEST · Fee charged '+money(a.charged)+' TEST</p>'+
     '<p>Net delivered '+money(a.paid)+' TEST · '+money(a.paid*method.rate/100)+' '+method.currency+'</p>'+
     '<small>Returned '+money(a.returned)+' TEST · '+a.evidence.length+' updates</small></article>');
   const results=a.status==='Credited'?['Returned']:['Submitted','Verification pending','Documents requested','Cancellation pending','Available for pickup'].includes(a.status)?
     (a.route==='card'?['Timeout','Credited','Failed']:['Available','Timeout','Documents','Collected','Cancel','Cancelled']):[];
   if(!results.length)return;
   add(select('result','Simulate status or statement',results)+(a.paid?field('returnAmount','Return · TEST',money(a.paid).replaceAll(',','')):'')+row(btn('check','Check original reference')));
   bind('check',()=>{
     const result=val('result'),revision=a.evidence.length+1,rule=u.routes[a.route],returned=result==='Returned';
     if(returned&&!/^\d+(\.\d{1,2})?$/.test(val('returnAmount')))throw Error('Use up to two decimal places.');
     const amount=returned?Math.round(Number(val('returnAmount'))*100):result==='Failed'?a.reserved:['Credited','Collected'].includes(result)?a.reserved-a.fee:0;
     const row=returned||['Credited','Collected'].includes(result)?{reference:a.id,currency:rule.currency,credited:a.local,returned:returned?Math.round((a.returned+amount)*rule.rate/100):0}:null;
     const base={reference:a.id,event:'EV-'+a.id+'-'+revision,revision,amount:result==='Cancelled'?a.reserved:amount,row};
     const fields=a.route==='card'?{requestStatus:result==='Timeout'?'Timeout':'Finished',
       taskStatus:result==='Timeout'?null:result==='Failed'?'Error':'Success',operation:returned?'Return':'Credit'}:
       {transactionStatus:({Available:'AVAILABLE',Timeout:'TIMEOUT',Documents:'DOCUMENTS_REQUIRED',Collected:'RECEIVED',Cancel:'REJECTED',Cancelled:'REFUNDED'})[result]};
     return act('provider',{...base,...fields});
   });
   }
   $('attempt').onchange=show;show();
 }
 async function receipt(d,kind){
   const file=await call('receipt',{kind,ref:d.ref,revision:d.revision});
   const {title,lines}=file;
   dialog.innerHTML='<article><span class="tag">SIMULATION · NO REAL PAYMENT</span><h2 id="caption">'+title+'</h2><ul class="log">'+lines.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'+row(btn('save','Save receipt')+btn('print','Print')+btn('close','Close'))+'</article>';
   bind('close',()=>dialog.close());bind('print',()=>window.print());
   bind('save',()=>save(file,d.ref+'-'+kind));
   dialog.showModal();
 }
 await run(async()=>login(await call('profiles')));
}
