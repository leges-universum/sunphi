import {reasons} from './escrow.mjs';
const utc=t=>t?new Date(t*1000).toISOString().replace('T',' ').replace('.000Z',' UTC'):'No automatic decision';
const both=t=>t?utc(t)+' · Local '+new Date(t*1000).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'long'}):utc(t);
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
export async function contracts({desk,dialog,call,bind,esc,money,val,btn,field,select,row,strip,save,$,role,profiles,back,exit}){
 let focus='',page=0,model,checked=null;
 const send=extra=>call('contract',extra);
 const labels={withdrawVote:'Withdraw my proposal',inviteArbiter:'Propose arbiter',inviteAlternate:'Propose alternate',nominate:'Confirm reviewers',consent:'Accept standby appointment',approve:'Approve these terms',fund:'Lock TEST funds',
   start:'Begin review',withdraw:'Step down',take:'Take over',cancel:'Cancel invitation',acceptPanel:'Confirm independence and accept',
   declinePanel:'Decline appointment',review:'Begin final review',recuse:'Recuse',jointRelease:'Vote for release',jointRefund:'Vote for refund',
   saveBalance:'Keep remaining balance',quote:'Quote fee',release:'Release',refund:'Refund',request:'Withdraw',renew:'Revise agreement'};
 const choice=(id,label,values)=>select(id,label,values);
 const tick=(id,text)=>'<label class="row"><input type="checkbox" id="'+id+'">'+text+'</label>';
 const file='<label>Private test document · checked on this device<input type="file" id="privateDoc"></label>';
 async function digest(salt,id='privateDoc'){
   const f=$(id).files[0];
   if(!f||!f.size||f.size>8*1024*1024||!/^[a-f0-9]{32}$/.test(salt))throw Error('Select a test file up to 8 MiB and enter its 32-character salt.');
   const b=new Uint8Array(32+f.size);b.set(new TextEncoder().encode(salt));b.set(new Uint8Array(await f.arrayBuffer()),32);
   return hex(await crypto.subtle.digest('SHA-256',b));
 }
 function editor(d){
   const c=d?.contract,r=model.reviewers;
   if(!r.Agent||!r.Standby||!profiles.includes('Recipient'))return '<p>Set up an eligible agent, standby and recipient first.</p>';
   return '<section><h2>'+(d?'Replace terms and reset both approvals':'New milestone')+'</h2>'+
    (d?'':field('ref229','Test order ID','DEMO-'+hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase()))+
    field('amount229','Principal · TEST',d?(d.amount/100).toFixed(2):'6000')+
    choice('kind229','Obligation',['Goods','Contract work','Services'])+
    field('reference','Contract reference',c?.reference||'SAMPLE-01')+field('version','Document version',c?.version||'1')+
    field('milestone','Milestone',c?.milestone||'First delivery')+field('criterion','Acceptance criterion',c?.criterion||'Signed delivery receipt matches the order')+
    choice('period230','Evidence period',['10 days','14 days','30 days','60 days','90 days','Custom date'])+
    field('evidenceBy','Evidence deadline · UTC (up to 365 days)',new Date((c?.evidenceBy??model.now+864000)*1000).toISOString())+
    choice('review230','Review days after evidence cutoff',['7','2','14'])+
    '<p id="times230" aria-live="polite"></p>'+
    field('dispute','Dispute procedure',c?.dispute||'External review followed by joint decision')+
    field('primary','Agent · verify address',r.Agent.id)+field('standby','Standby · verify address',r.Standby.id)+
    (d?'<p>Fallback · '+esc(d.appointed.Arbiter?'Independent review':'Joint decision')+'</p>':
      choice('fallback230','If the primary and standby cannot decide',['Select a fallback','Joint decision',...(r.Arbiter&&r.Alternate?['Independent review']:[])])+
      (r.Arbiter&&r.Alternate?'<p>Final reviewers · '+esc(r.Arbiter.id)+' and '+esc(r.Alternate.id)+'</p>':'<p>Set up both final reviewers to enable independent review.</p>'))+
    '<p>Joint decision requires matching votes. Independent review invites two reviewers in sequence after external review. If both are unavailable, only a joint decision can end the hold.</p>'+
    file.replace('privateDoc','draftDoc')+field('draftSalt','Share this private salt and the file off-platform before submitting',hex(crypto.getRandomValues(new Uint8Array(16))))+
    '<p>One milestone. The payer adds the fee. The first half is paid at start and the remainder on decision. The service bond covers the advance. No automatic award. If every reviewer is unavailable the funds can remain held until both parties agree.</p>'+
    row(btn('create229',d?'Replace terms':'Invite recipient',true))+'</section>';
 }
 function modal(d){
   dialog.innerHTML='<div class="stack"><h2 id="caption">Test escrow receipt · '+esc(d.ref)+'</h2>'+
    strip([['Decision',d.stage],['Principal · TEST',money(d.amount)],['Service fee',money(d.completion+d.advance)]])+
    '<p>'+esc(d.contract.reference+' · '+d.contract.milestone)+' · '+esc(d.contract.criterion)+'</p>'+
    (d.report?'<b>'+esc(d.report.by+' · '+d.report.evidence)+'</b><p>'+esc(d.report.detail.findings.map(f=>f.label).join(', ')+' '+d.report.detail.note)+'</p>':'<p>No individual report. Check the agreement status and joint votes.</p>')+
    (d.attempts||[]).map(a=>'<article><b>'+esc(a.id+' · '+a.status)+'</b><p>'+esc(a.quote.route)+' · '+money(a.quote.amount)+' TEST · Fee charged '+money(a.charged)+' · Held '+money(a.held)+' · Returned '+money(a.returned)+'</p></article>').join('')+
    row(btn('proof229','Save private escrow proof')+(d.lockReceipt?btn('lock231','Save settlement receipt'):'')+btn('print229','Print')+btn('close229','Close'))+'</div>';
   if(d.lockReceipt)$('lock231').onclick=()=>save(d.lockReceipt,d.ref+'-settlement');
   $('proof229').onclick=()=>save(d.proof,d.ref+'-escrow');$('print229').onclick=()=>window.print();
   $('close229').onclick=()=>dialog.close();dialog.showModal();
 }
 async function show(data){
   model=data;checked=null;
   const list=[...data.cases].reverse();
   const d=list.find(x=>x.ref===focus)||list[0];focus=d?.ref||'';
   const can=a=>!!d?.invite.actions.includes(a);
   const act=async(action,input={})=>show(await send({action,ref:d.ref,input,invite:d.invite}));
   const party=['Recipient','Payer'].includes(role);
   const verify=async()=>{
     if(await digest(val('salt'))!==d.contract.commitment)throw Error('The document or salt differs from the agreed version.');
   };
   let html='<section><span class="tag">CONTRACT ESCROW · TEST ONLY</span><h2>'+role+' · One milestone</h2><p>Fictional data only. Independent TEST balances. Server time '+utc(data.now)+'. Refresh to check deadlines. Exchange documents and negotiate privately.</p>'+
     row(btn('refresh229','Refresh')+btn('switch','Switch profile')+btn('legacy229','Earlier workflow'))+'</section>';
   if(data.balance)html+='<section><h2>My TEST balance</h2>'+strip([['Kept',money(data.balance.kept)],['Newly released',money(data.balance.released)],['Held',money(data.balance.held)],['Returned to date',money(data.balance.returned)]])+
      (list.length?'<p>Select an agreement below to withdraw from its released or kept funds. You can keep funds now and withdraw later.</p>':'<p>No agreements yet. Refresh after the payer invites you.</p>')+'</section>';
   if(list.length)html+='<section><h2>My agreements</h2>'+row(list.slice(page*5,page*5+5).map((x,i)=>btn('select'+i,esc(x.ref+' · '+x.stage),x===d)).join(''))+
     row((page?btn('prev229','Previous'):'')+(list.length>(page+1)*5?btn('next229','Next'):''))+'</section>';
   if(d?.history){
    html+='<section><h2>'+esc(d.ref)+' · Mandate closed</h2><p>Only your own actions and fee record are available.</p>'+
     strip([['Your advance',money(d.departure?.advance??d.advance)],['Restored from bond',money(d.departure?.restored??0)],['Bond held',money(d.bond)]])+
     d.history.map(h=>'<p>'+esc(both(h.day)+' · '+(labels[h.event]||h.event))+'</p>').join('')+'</section>';
   }else if(d){
    html+='<section><h2>'+esc(d.ref)+' · '+esc(d.stage)+'</h2>'+
      '<p>'+esc(d.todo.map(x=>x.role+' · '+labels[x.action]).join(' / ')||'No action required')+'</p><b>'+both(d.deadline)+'</b>'+
      strip([['Fee · TEST',money(d.fee)],['Advance',money(d.advance??Math.floor(d.fee/2))],['Completion',money(d.completion??0)],['Bond held',money(d.bond??Object.values(d.bonds).reduce((a,b)=>a+b,0))]])+
      '<p>50% at start, remainder on decision. Each appointed service reviewer posts half the fee. After a missed deadline or withdrawal the bond restores an advance. A change in authority alone does not forfeit it. Start within 2 days. After a missed service deadline, allow 3 days for standby and 7 for external review, then 7 per agreed final reviewer. Funds may remain held indefinitely if both parties cannot agree.</p>';
    if(d.deadline&&d.deadline>data.now&&d.deadline-data.now<=86400)
      html+='<p role="status"><b>Due within 24 hours</b> · Check the next action above.</p>';
    if(d.contract){
      const c=d.contract;
      if(d.stage==='Locked'&&c.evidenceBy>data.now&&c.evidenceBy-data.now<=86400)
        html+='<p role="status"><b>Evidence due within 24 hours.</b> Share the required documents privately.</p>';
      html+='<h3>'+money(d.amount)+' TEST · '+esc(c.kind+' · '+c.reference+' v'+c.version)+'</h3><p>'+esc(c.milestone+' · '+c.criterion)+'</p><p>Evidence due '+both(c.evidenceBy)+' · '+esc(c.dispute)+'</p>'+
        (c.reviewDays?'<p>Primary decision due '+both(c.evidenceBy+c.reviewDays*86400)+' · '+c.reviewDays+' days after evidence cutoff. Earlier decisions are possible with sufficient evidence.</p><p>Fallback · '+esc(c.fallback)+' · If all reviewers are unavailable, both parties must agree.</p>':'<p>Earlier agreement · 14 days from appointment to decide.</p>')+
        '<p>'+esc(Object.entries(d.appointed).map(([name,r])=>name+' '+r.id+' · '+r.kind).join(' / '))+'</p>'+
        '<p>Approved by '+esc(d.approvals.join(', ')||'neither party')+' · Payer total '+money(d.amount+d.fee)+' TEST · Recovered '+money(d.recovered)+'</p>'+
        '<p>'+esc(Object.entries(d.votes).map(([r,v])=>r+' · '+labels[v]).join(' / '))+'</p>';
    }
    if(can('approve')||can('release')||can('fund'))html+=file+field('salt','Private document salt');
    if(d.proposal&&party&&!['Released','Refunded'].includes(d.stage))html+='<p>Round '+d.proposal.round+' · '+esc(labels[d.proposal.action])+' · '+(d.settlement?'Closed':'Valid until '+both(d.proposal.until))+'</p>';
    if(can('jointRelease')||can('withdrawVote')||can('jointRefund')||can('inviteArbiter')||can('inviteAlternate')){
      html+='<p>Both parties must agree in the same round. Proposals expire after 7 days or at the next review, whichever comes first. Expiry never moves funds.</p>';
      for(const [r,m] of Object.entries(d.options))html+='<p>'+r+' · '+esc(m.id+' · '+m.kind)+' · Review fee up to '+money(Math.min(Math.ceil(d.fee/2),d.fee-d.advance))+' TEST from the unpaid fee.</p>';
    }
    if(d.substitute===role&&can('review'))html+='<p>Accept only if independent. Completion fee up to '+money(d.cap)+' TEST. You can recuse yourself.</p>';
    if(can('quote'))html+=choice('mode229','Fee basis',['Fixed','Percent'])+field('fee229','Fee · TEST or percent','7')+row(btn('quote229','Offer fee and post bond'));
    if(can('release'))html+=choice('outcome229','Decision',['Release','Refund'])+choice('evidence229','Evidence',['Consistent','Conflicting','Missing'])+'<div class="stack" id="codes229"></div>'+
      field('note229','Private explanation · required for Other')+tick('confirmed229','I have reviewed the evidence')+row(btn('decide229','Review decision',true));
    html+=row(d.invite.actions.filter(a=>!['request','quote','renew','release','refund'].includes(a)).map(a=>btn('a'+a,labels[a])).join('')+(d.proof?btn('receipt229','Escrow receipt'):'')+(can('renew')?btn('revise229','Revise terms'):''));
    if(d.report)html+='<p>'+esc(d.report.detail.findings.map(f=>f.label).join(', ')+' · '+d.report.detail.note)+'</p>';
    html+='</section>';
    if(d.attempts){
      html+='<section><h2>Recipient withdrawals · TEST</h2>'+strip([['Available',money(d.available+d.saved)],['Held',money(d.attempts.reduce((s,a)=>s+a.held,0))],['Attempt budget left · 24 h',money(data.remaining)],['Payout capacity · 24 h',money(data.totals.payoutLeft)],['Kept',money(d.saved)]])+
       '<details><summary>All agreements · limits and settlement</summary>'+
       strip([['Reserved',money(data.totals.reserved)],['Net settled',money(data.totals.settled)],['Fees',money(data.totals.fees)],['Returned',money(data.totals.returned)],['Pending requests',data.totals.pending]])+
       '<p>Rejected requests use the attempt budget only. Payout capacity counts open holds and gross payments in the last 24 hours. A return does not reset this limit.</p>'+
       Object.entries(data.totals.byCurrency).map(([k,t])=>'<p>'+esc(k)+' · Settled '+money(t.settled)+' · Held '+money(t.held)+' · Returned '+money(t.returned)+'</p>').join('')+'</details>'+
       (data.paused.length?'<p role="status">Balance review in progress · '+esc(data.paused.join(', '))+' paused.</p>':'')+
       '<p>Self only. Simulated limits of 10 to 5,000 TEST per request and 5,000 per rolling day across all contracts and methods. No external route is enabled.</p>';
      html+='<details><summary>Test routes and requirements</summary>'+Object.values(data.limits).map(r=>
        '<article><h3>'+esc(r.name)+' · Disabled for real funds</h3><p>'+esc([r.origin||'Origin pending',r.country||'Destination pending',r.currency||'Currency pending',r.recipient||'Recipient pending',r.owner||'Ownership pending'].join(' · '))+'</p><p>'+esc([r.asset,r.network,r.funding,r.conversion,r.onboarding].join(' · '))+'</p><p>'+esc(r.limit?money(r.minimum)+'–'+money(r.maximum)+' TEST · Daily '+money(r.limit)+' · Fee '+money(r.fee)+' · Quote '+r.lifetime+' s':'Pricing and limits unconfirmed')+'</p><p>Evidence · '+esc(r.evidence)+' · Returns · '+esc(r.returns)+'</p><p>Required · '+esc(r.missing)+(r.dependency?' · '+esc(r.dependency):'')+'</p></article>').join('')+'</details>';
      html+='<details><summary>Partner coverage study · unavailable for payment</summary><p>Hypothetical examples. All approvals, conversion terms, fees and limits are pending.</p>'+
        data.routes.map(r=>'<article><h3>'+esc(r.partner+' · '+r.purpose)+'</h3><p>'+esc([r.origin+' → '+r.destination,r.sender+' → '+r.beneficiary,r.currency,r.method,r.requires].join(' · '))+'</p><p>'+esc(r.proof+' · '+r.returns+' · Reviewed '+r.evidence.reviewed)+'</p></article>').join('')+'</details>';
      if(can('request')&&(data.eligible.card===true||data.eligible.cash===true))html+=choice('method229','Test method',['card','cash'].filter(k=>data.eligible[k]===true))+field('part229','Amount including fee · TEST')+row(btn('preview229','Check quote'))+'<div class="stack" id="price229"></div>';
      for(const [i,a] of d.attempts.entries())html+='<article><h3>'+esc(a.id+' · '+a.status)+' · '+money(a.quote.amount)+' TEST</h3><p>Fee charged '+money(a.charged)+' · Returned '+money(a.returned)+'</p>'+
       (Object.keys(a.queue||{}).length?'<p>Waiting for an earlier notification. No balance change.</p>':'')+
       (a.exceptions?.some(x=>!x.resolved)?'<p>Statement review required · '+a.exceptions.filter(x=>!x.resolved).length+' unmatched notices. No funds added for these notices.</p>':'')+
       row((a.held?[...(!a.phase?['Lost']:[]),...(a.quote.route==='card'?['Accepted','OnHold','Unverified']:[]),'Waiting','Failed','Credit']:a.status==='Credited'?['Return']:[]).map(k=>btn(k+i,'Simulate '+({Accepted:'acceptance',OnHold:'information request',Unverified:'missing statement',Lost:'lost response',Waiting:'pending',Failed:'rejection',Credit:'completion',Return:'return'}[k]))).join(''))+'</article>';
      html+='</section>';
    }
   }
   if(role==='Payer')html+='<div id="editor229" class="stack">'+editor()+'</div>';
   desk.innerHTML=html;
   bind('switch',exit);bind('legacy229',back);bind('refresh229',async()=>show(await send({})));
   list.slice(page*5,page*5+5).forEach((x,i)=>bind('select'+i,()=>{focus=x.ref;return show(model)}));
   bind('prev229',()=>{page--;focus=list[page*5].ref;return show(model)});
   bind('next229',()=>{page++;focus=list[page*5].ref;return show(model)});
   function setup(edit){
     if(!$('create229'))return;
     const cutoff=()=>Math.floor(Date.parse(val('evidenceBy'))/1000);
     function display(){
       const t=cutoff(),days=Number(val('review230'));
       const ok=/Z$/.test(val('evidenceBy'))&&t>model.now&&t<=model.now+365*86400;
       $('times230').textContent=ok?'Evidence due '+both(t)+' · Decision due '+both(t+86400*days):'Enter a future UTC timestamp ending in Z within 365 days.';
       $('create229').disabled=!ok;
     }
     if(edit){$('period230').value='Custom date';$('review230').value=String(d.contract.reviewDays||7)}
     $('period230').onchange=()=>{
       const days=parseInt(val('period230'),10);
       if(days)$('evidenceBy').value=new Date((model.now+days*86400)*1000).toISOString();
       display();
     };
     $('evidenceBy').oninput=()=>{$('period230').value='Custom date';display()};
     $('review230').onchange=display;display();
     bind('create229',async()=>{
       const fallback=edit?(d.appointed.Arbiter?'Independent review':'Joint decision'):val('fallback230');
       if(!['Joint decision','Independent review'].includes(fallback))throw Error('Select a fallback before inviting the recipient.');
       const contract={fallback,reviewDays:Number(val('review230')),commitment:await digest(val('draftSalt'),'draftDoc'),kind:val('kind229'),evidenceBy:Math.floor(Date.parse(val('evidenceBy'))/1000)};
       for(const k of ['reference','version','milestone','criterion','dispute'])contract[k]=val(k);
       const ref=edit?d.ref:val('ref229'),input={amount:val('amount229'),contract,primary:val('primary'),standby:val('standby'),panel:fallback==='Independent review'};
       const result=await send({action:edit?'renew':'create',ref,input,invite:edit?d.invite:null});
       focus=ref;page=0;return show(result);
     });
   }
   setup(false);
   bind('revise229',()=>{$('editor229').innerHTML=editor(d);$('kind229').value=d.contract.kind;setup(true);$('editor229').scrollIntoView()});
   bind('receipt229',()=>modal(d));
   for(const a of d?.invite.actions||[])bind('a'+a,async()=>{
     if(['approve','fund'].includes(a))await verify();
     await act(a,a==='acceptPanel'?{independent:true,terms:d.terms}:a==='review'&&d.substitute?{independent:true}:{});
   });
   bind('quote229',()=>act('quote',{mode:val('mode229'),value:val('fee229')}));
   if(can('release')){
     const update=()=>{
       const type=val('outcome229').toLowerCase(),evidence=val('evidence229'),late=data.now>=d.contract.evidenceBy;
       $('codes229').innerHTML=Object.entries(reasons[type]).filter(([code])=>{
         if(type==='release')return evidence==='Consistent';
         if(code==='F07')return evidence==='Conflicting';
         if(code==='F06')return late&&evidence==='Missing';
         return (code!=='F05'||late)&&evidence==='Consistent';
       }).map(([k,v])=>tick(k,esc(v))).join('')||'<p>Check the evidence status and deadline. Refresh after the cutoff.</p>';
       $('confirmed229').checked=false;
     };
     $('evidence229').onchange=$('outcome229').onchange=update;update();
     bind('decide229',async()=>{
       await verify();
       const action=val('outcome229').toLowerCase(),codes=Object.keys(reasons[action]).filter(k=>$(k)?.checked);
       if(!codes.length||!$('confirmed229').checked)throw Error('Select reasons and confirm review.');
       if(codes.some(k=>k.endsWith('99'))&&val('note229').length<12)throw Error('Explain the other reason in at least 12 characters.');
       const input={codes,confirmed:true,note:val('note229').trim(),document:d.contract.commitment,evidence:val('evidence229')};
       if(codes.some(k=>k.endsWith('99'))&&input.note.length<12)throw Error('Explain the other reason in at least 12 characters.');
       const completion=Math.min(d.fee-d.advance,d.stage==='Final review'?d.cap:d.fee);
       dialog.innerHTML='<div class="stack"><h2 id="caption">Review '+action+' · TEST</h2>'+
         '<p>'+esc(d.ref+' · '+input.evidence)+'</p><p>'+esc(codes.map(k=>reasons[action][k]).join(', ')+' '+input.note)+'</p>'+
         strip([['Principal to '+(action==='release'?'recipient':'payer'),money(d.amount)],['Advance paid',money(d.advance)],['Completion fee',money(completion)],['Bond released',money(Object.values(d.bonds).reduce((a,b)=>a+b,0))],['Unused fee to payer',money(d.fee-d.advance-completion)]])+
         row(btn('sign231','Sign decision',true)+btn('edit231','Back to report'))+'</div>';
       $('edit231').onclick=()=>dialog.close();
       bind('sign231',async()=>{dialog.close();await act(action,input)});
       dialog.showModal();
     });
   }
   bind('preview229',async()=>{
     checked=null;$('price229').replaceChildren();
     const value=val('part229');
     if(!/^\d{1,4}(\.\d{1,2})?$/.test(value))throw Error('Enter a TEST amount with up to two decimals.');
     const {quote:q}=await send({action:'preview',ref:d.ref,input:{amount:Math.round(Number(value)*100),route:val('method229')},invite:d.invite});
     checked=q;
     $('price229').innerHTML='<p>'+esc(model.limits[q.route].name)+' · '+money(q.amount)+' TEST · Fee '+money(q.fee)+' TEST · Rate '+money(q.rate)+' · Receive '+money(q.net)+' '+q.currency+' · '+esc(q.binding.destination)+' · '+esc(q.binding.agreement)+' · Remaining '+money(d.available+d.saved-q.amount)+' TEST · Valid until '+utc(q.expires)+'</p>'+row(btn('reserve229','Reserve TEST amount',true));
     $('part229').oninput=$('method229').onchange=()=>{checked=null;$('price229').replaceChildren()};
     bind('reserve229',()=>act('request',checked));
   });
   d?.attempts?.forEach((a,i)=>{for(const kind of ['Accepted','OnHold','Unverified','Lost','Waiting','Credit','Failed','Return'])bind(kind+i,()=>act('simulate',{id:a.id,kind}))});
 }
 await show(await send({}));
}
