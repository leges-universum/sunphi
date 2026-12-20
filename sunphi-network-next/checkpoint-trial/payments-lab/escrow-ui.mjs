import {reasons,rehearsal,display,payer} from './escrow.mjs';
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
   const res=await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json','X-Lab':key},body:JSON.stringify({op:'trade226',ticket:u?.ticket,task,...extra})});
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
   desk.innerHTML='<section class="intro"><span class="tag">PRIVATE REHEARSAL</span><h2>Open a participant profile</h2><p>Each participant has a separate test password and signing key on this computer. Set up the payer, recipient, agent and standby before creating the first order. Use fictional data only.</p>'+
    select('role','Participant',data.roles)+'<label>Participant password<input id="participant" type="password" autocomplete="off" placeholder="At least 12 characters"></label>'+
    row(btn('open','Open profile',true))+(data.legacy?'<details><summary>Previous single-profile history</summary><p>Read-only simulation. These records have one signer.</p>'+btn('legacy','Save original journal')+'<div id="prior"></div></details>':'')+'</section>';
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
   const identity=agents.map(a=>'<div><b>'+a.role+'</b><p>'+esc(a.id||'Create profile')+'</p><small>'+esc(a.authority?.kind??'Unavailable')+(a.authority?.generation?' · Admission '+a.authority.generation:'')+'</small></div>').join('');
   const task=o=>{
     if(o.stage==='Nomination'&&role==='Recipient')return 'Confirm appointments';
     if(o.stage==='Agent invited'&&role==='Agent')return 'Respond to invitation';
     if(o.stage==='Standby consent'&&role==='Standby')return 'Review standby fee';
     if(o.stage==='Review terms'&&party&&!o.approvals.includes(role))return 'Approve terms';
     if(o.stage==='Ready'&&role==='Payer')return 'Review funding';
     if(o.stage==='Reappoint'&&role==='Payer')return 'Renew nominations';
     if(o.stage==='Standby review'&&role==='Standby')return 'Review handover';
     if(o.stage==='Locked'&&o.active===role)return o.started===null?'Start review':'Submit report';
     if(['External review','Resolution required'].includes(o.stage)&&party)return 'Resolve case';
     if(o.attempts?.at(-1)?.status==='Verification pending')return 'Check original delivery';
     return '';
   };
   const pending=orders.filter(task);
   const header='<div class="row between"><div><span class="tag">ESCROW · TEST DAY '+u.day+'</span><h2>'+role+'</h2></div>'+
     row((role==='Payer'?btn('advance','Advance 1 day'):'')+btn('refresh','Refresh')+btn('switch','Switch profile'))+'</div>'+
     (role==='Counsel'?'':'<div class="row between"><span class="meta">Available test balance · '+money(u.balance)+' TEST'+(role==='Recipient'?' plus individual order claims':'')+'</span>'+
       (pending.length?btn('inbox',pending.length+' pending · '+task(pending[0])+' · '+pending[0].ref):'<small>No pending actions</small>')+'</div>');
   let body='';
   if(role==='Counsel'){
     body='<section><h2>Private review</h2><p>Sign only after independent review. Return to the management wallet for admission. No documents are uploaded.</p>'+
       (u.cleared.map((a,i)=>'<article>'+esc(a.agent)+' · '+esc(a.kind)+'<small>'+a.decision+'</small>'+btn('sign'+i,'Attest to this test review')+'</article>').join('')||'<p>No pending clearances.</p>')+'</section>';
   }else{
     body='<section><div class="pair">'+identity+'</div><p>Direct appointments use unregistered test identities. Both participants must accept the selected agents and fee.</p>'+
       (isAgent?'<details><summary>Apply for registration</summary>'+select('kind','Service',['Notary','Financial institution','Independent reviewer'])+row(btn('application','Save signed application'))+'</details>':'')+
       (role==='Payer'?'<details '+(!d?'open':'')+'><summary>New agreement</summary><div class="stack"><div class="pair">'+field('reference','Order reference','DEMO-'+(orders.length+1))+field('amount','Principal · TEST','123')+select('route','Required delivery',['wallet','card','cash','unknown'])+'</div><p>Wallet only requires no external route. All payout options are examples. Unverified routes block funding.</p>'+
       (u.space&&u.existing.length>=4&&u.existing.includes('Recipient')&&agents.every(a=>a.authority)?row(btn('create','Propose agreement',true)):'<p>Check participant setup, agent eligibility and free space. Close open cases before creating more.</p>')+'</div></details>':'')+'</section>';
     const start=page*5;
     const history='<section><h2>History · '+orders.length+'</h2>'+orders.slice(start,start+5).map(o=>'<button class="item" id="h'+o.ref+'" aria-current="'+(ref===o.ref)+'"><b>'+o.ref+'</b><small>'+(task(o)||state(o))+' · '+money(o.amount)+' TEST</small></button>').join('')+
       row((page?btn('prev','Previous'):'')+'<small>Page '+(page+1)+' of '+Math.max(1,Math.ceil(orders.length/5))+'</small>'+(start+5<orders.length?btn('next','Next'):''))+'</section>';
     body+='<div class="grid"><section id="content">'+(d?'<h2>'+ref+' · '+state(d)+'</h2>'+strip([['Principal · TEST',money(d.amount)],['Fee',money(d.fee)],['Held',money(d.held)]])+
       '<p>Required route · '+d.route+' · Revision '+d.revision+'</p><p>Start within 2 days. Decide within 14 days. Standby has 3 days to take over. External review after that, with joint settlement. No automatic award.</p>'+
       '<p>Half at start and the remainder at completion. A standby accepts the remaining fee if the advance was earned. A service default restores the advance from the bond.</p>'+
       (d.deadline!==null?'<p class="aside">Due on test day '+(d.stage==='Locked'&&d.started===null?d.startBy:d.deadline)+'</p>':'')+
       (d.cause?'<p>'+esc(d.cause)+' · Recovered '+money(d.recovered)+' TEST</p>':'')+
       (d.caseId?'<p>Private case '+d.caseId+' · Agree on the outcome outside DueByte.</p>':'')+
       '<div class="stack" id="actions"></div>'+row(btn('receiptBtn','Order receipt')+(d.attempts?.length?btn('deliveryBtn','Delivery receipt'):'')):'<h2>No invitations or orders</h2><p>Refresh after the other participants sign.</p>')+'</section>'+history+'</div>';
     if(role==='Payer')body+='<details><summary>Verify with Server</summary><div class="stack"><p>Private test journal. Report notes and passwords stay on this computer.</p><small>Profile · '+u.pin+'</small><small>Revision · '+u.head+'</small>'+row(btn('export','Save signed journal'))+'</div></details>';
   }
   desk.innerHTML=header+body;
   bind('switch',async()=>login(await call('logout')));
   bind('refresh',async()=>{u=await call('read');render()});
   bind('advance',()=>act('advance',{},''));
   bind('application',async()=>save((await call('application',{kind:val('kind')})).file,'test-application'));
   bind('export',async()=>save((await call('archive')).doc,'escrow-226'));
   u.cleared.forEach((a,i)=>bind('sign'+i,()=>act('attest',{agent:a.agent,commitment:a.decision,confirmed:true},'')));
   const proposal=(amount,route)=>({amount,route,primary:agents[0].id,standby:agents[1].id,procedure:'External review and joint settlement'});
   bind('create',()=>act('create',proposal(val('amount'),val('route')),val('reference')));
   bind('inbox',()=>{ref=pending[0].ref;page=Math.floor(orders.indexOf(pending[0])/5);render();$('content').scrollIntoView({block:'nearest'})});
   const go=p=>{page=p;ref=orders[p*5].ref;render()};
   bind('prev',()=>go(page-1));bind('next',()=>go(page+1));
   for(const o of orders)bind('h'+o.ref,()=>{ref=o.ref;render()});
   if(!d)return;
   const box=$('actions');
   const add=html=>box.insertAdjacentHTML('beforeend',html);
   const step=(code,label,input=()=>({}))=>{add(row(btn(code,label,true)));bind(code,()=>act(code,input()))};
   const at=x=>d.stage===x;
   if(role==='Recipient'&&at('Nomination'))step('nominate','Confirm both agents');
   if(role==='Payer'&&at('Reappoint'))step('renew','Propose current appointments',()=>proposal((d.amount/100).toFixed(2),d.route));
   if(role==='Agent'&&['Agent invited','Standby consent','Review terms','Ready'].includes(d.stage)){
     add('<div class="pair">'+select('mode','Fee type',['Fixed','Percent'])+field('fee','Fee or percentage','7')+'</div>');
     step('quote',d.fee?'Revise fee and reset approvals':'Quote fee and reserve bond',()=>({mode:val('mode'),value:val('fee')}));
   }
   if(role==='Standby'&&at('Standby consent'))step('consent','Accept standby terms and reserve bond');
   if(party&&at('Review terms')&&!d.approvals.includes(role))step('approve','Approve fee and terms');
   if(at('Ready')&&role==='Payer'){
     if(d.canFund)step('fund','Reserve '+money(d.amount+d.fee)+' TEST');
     else add('<p class="error">Required route unavailable for this amount. Funding blocked.</p>');
   }
   if(at('Standby review')&&role==='Standby')step('take','Accept handover');
   if(at('Locked')&&role===d.active){
     if(d.started===null)step('start','Start review');
     else add('<div id="decision"></div>');
     step('withdraw','Withdraw from review');
   }
   if(party&&['External review','Resolution required'].includes(d.stage)){
     add('<p>Both parties must agree. Current votes · '+esc(Object.values(d.votes).join(' / ')||'None')+'</p>');
     step('jointRelease','Propose release');step('jointRefund','Propose refund');
   }
   if(party&&!d.held&&!['Released','Refunded','Cancelled'].includes(d.stage))step('cancel','Cancel unfunded order');
   if(at('Released')&&role==='Recipient')payout(d,add);
   if(d.stage==='Reappoint')add('<p class="aside">Appointment changed. Review the new admission and obtain both approvals again.</p>');
   if(d.stage==='Locked'&&role===d.active)add('<p>Reserved bond · '+money(d.bonds[role])+' TEST</p>');
   if(!box.children.length)add('<p>'+(['Released','Refunded','Cancelled'].includes(d.stage)?'Agreement closed.':'Waiting for another participant.')+'</p>');
   if($('decision'))decision();
   bind('receiptBtn',()=>receipt(d,false));bind('deliveryBtn',()=>receipt(d,true));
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
   const a=d.attempts.at(-1);
   add('<h3>Delivery · separate from release</h3><p>Available · '+money(d.available)+' TEST. Provider access is disabled. Rates and fees are examples.</p>');
   for(const opt of d.options){
     const rule=u.routes[opt.key];
     add('<article><b>'+rule.method+'</b><p>'+rule.origin+' → '+rule.destination+' · '+rule.beneficiary+' · '+rule.network+' · '+rule.fundedBy+'</p><small>Fee '+money(rule.fee)+' TEST · Rate '+money(rule.rate)+' · Limits '+money(rule.minimum)+'–'+money(rule.maximum)+' TEST · '+rule.proof+' · '+rule.returns+' · '+rule.asOf+'</small>'+
       row(btn(opt.key,'Simulate '+money(Math.round((d.available-rule.fee)*rule.rate/100))+' '+rule.currency))+'</article>');
     bind(opt.key,()=>act('request',{route:opt.key,terms:opt.terms}));
   }
   if(!a)return;
   add('<p class="aside">'+a.id+' · '+a.status+'</p>');
   const results=a.status==='Credited'?['Returned']:['Submitted','Verification pending','Available for pickup'].includes(a.status)?
     (a.route==='card'?['Timeout','Credited','Failed']:['Available','Timeout','Collected','Failed']):[];
   if(!results.length)return;
   add(select('result','Simulate status or statement',results)+(a.paid?field('returnAmount','Return · TEST',money(a.paid).replaceAll(',','')):'')+row(btn('check','Check original reference')));
   bind('check',()=>{
     const result=val('result'),revision=a.evidence.length+1,rule=u.routes[a.route],returned=result==='Returned';
     if(returned&&!/^\d+(\.\d{1,2})?$/.test(val('returnAmount')))throw Error('Use up to two decimal places.');
     const amount=returned?Math.round(Number(val('returnAmount'))*100):result==='Failed'?a.reserved:['Credited','Collected'].includes(result)?a.reserved-a.fee:0;
     const row=returned||['Credited','Collected'].includes(result)?{reference:a.id,currency:rule.currency,credited:a.local,returned:returned?Math.round((a.returned+amount)*rule.rate/100):0}:null;
     return act('statement',{id:a.id,account:a.account,event:'EV-'+a.id+'-'+revision,revision,result,amount,row});
   });
 }
 function receipt(d,delivery){
   const report=d.detail;
   const title=(delivery?'Delivery':'Escrow')+' receipt · '+d.ref;
   const lines=delivery?d.attempts.flatMap(a=>[a.id+' · '+a.status+' · '+a.route,'Reserved '+money(a.reserved)+' · Fee charged '+money(a.charged)+' · Delivered equivalent '+money(a.paid)+' · Returned '+money(a.returned)+' TEST',
     ...a.evidence.map(e=>'Day '+e.day+' · Revision '+e.revision+' · '+e.result+' · '+money(e.amount)+' TEST')]):
     ['Principal '+money(d.amount)+' TEST · '+d.stage,'Fee '+money(d.fee)+' · Advance '+money(d.advance)+' · Completion '+money(d.completion||0)+' · Held '+money(d.held),
      ...Object.entries(d.appointed).map(([r,a])=>r+' · '+a.id+' · '+a.kind+' · '+a.generation),
      ...(report?[...report.findings.map(f=>f.label),report.note,'Report · '+d.report.digest]:[]),
      ...d.log.filter(l=>!['request','statement'].includes(l.event)).map(l=>'Day '+l.day+' · '+l.role+' · '+l.event)];
   dialog.innerHTML='<article><span class="tag">SIMULATION · NO REAL PAYMENT</span><h2 id="caption">'+title+'</h2><ul class="log">'+lines.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'+row(btn('save','Save receipt')+btn('print','Print')+btn('close','Close'))+'</article>';
   bind('close',()=>dialog.close());bind('print',()=>window.print());
   bind('save',()=>save({simulation:true,title,lines,report:delivery?undefined:report},d.ref+(delivery?'-delivery':'-order')));
   dialog.showModal();
 }
 await run(async()=>login(await call('profiles')));
}
