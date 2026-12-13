export function mountFundControl({role,panel,read,lookup,relay,setFundLocked}){
  const box=document.createElement('section');
  box.className='fund-control';
  box.innerHTML='<header><h2>Stabilization Fund</h2><strong role="status"></strong></header><div class="fund-current"></div><div class="fund-pending"></div><footer><button type="button" data-op="pause" disabled>Pause fund sales</button><button type="button" data-op="resume" disabled>Resume fund sales</button></footer><p class="fund-error" role="alert"></p>';
  panel.prepend(box);
  const status=box.querySelector('[role=status]'),actions=box.querySelector('footer');
  actions.hidden=role!=='company';
  const search=document.createElement('form');search.className='fund-search';
  search.innerHTML='<label for="fund-block-number">Council decision block</label><div><input id="fund-block-number" type="text" inputmode="numeric" pattern="[1-9][0-9]*" required><button type="submit">Find block</button></div><output aria-live="polite"></output>';
  box.querySelector('.fund-pending').before(search);search.hidden=role!=='company';
  const input=search.querySelector('input'),feedback=search.querySelector('output');
  let key='',ticket=0,searchVersion=0,busy=false,pending=null,state=null;
  function detail(target,title,record){
    const node=box.querySelector(target);
    node.replaceChildren();node.hidden=!record;
    if(!record)return;
    const h=document.createElement('h3');h.textContent=title;node.append(h);
    const dl=document.createElement('dl');node.append(dl);
    function row(label,value,href){
      const dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=label;
      if(href){const a=document.createElement('a');a.href=href;a.textContent=value;dd.append(a);}
      else dd.textContent=value;
      dl.append(dt,dd);
    }
    row('Action',record.decision.operation==='pause'?'Pause fund sales':'Resume fund sales');
    row('Decision',record.decision.text);row('Reason',record.decision.reason);
    if(record.sourceHeight)row('Decision block','Block '+record.sourceHeight,'/blocks/'+record.sourceHeight);
    if(record.blockDigest)row('Block record hash',record.blockDigest);
    if(record.approvalsCount)row('Council approvals',String(record.approvalsCount));
    if(record.height){
      row('Effective block','Block '+record.height,'/blocks/'+record.height);
      row('Council record','View signed decision','/decisions/'+record.decisionId);
    }
    if(record.decision.previous)row('Previous decision','View preceding decision','/decisions/'+record.decision.previous);
  }
  function eligible(){return pending&&state&&pending.decisionId===state.latest?.decisionId&&pending.decision.previous===(state.stop?.decisionId??null)&&state.stop?.decisionId!==pending.decisionId&&pending.available;}
  function buttons(){for(const b of actions.querySelectorAll('button'))b.disabled=busy||!eligible()||pending.decision.operation!==b.dataset.op;}
  const error=box.querySelector('.fund-error');
  function clearSearch(){searchVersion++;pending=null;detail('.fund-pending','',null);feedback.textContent='';buttons();}
  input.oninput=clearSearch;
  search.onsubmit=async e=>{
    e.preventDefault();clearSearch();const version=searchVersion;
    feedback.textContent='Checking block on two nodes…';
    try{
      const record=await lookup(input.value.trim());if(version!==searchVersion)return;
      if(!record.decision){feedback.textContent='Block '+record.sourceHeight+' contains no Stabilization Fund decision. Block record hash: '+record.blockDigest;return;}
      pending=record;detail('.fund-pending','Council decision in this block',record);
      feedback.textContent='Two nodes verified the block.'+(record.available?'':' This decision is unavailable for execution.');
      buttons();
    }catch{if(version===searchVersion)feedback.textContent='Block unavailable or not confirmed by both nodes.';}
  };
  async function refresh(){
    const seq=++ticket;
    try{
      const view=await read();if(seq!==ticket)return;
      const k=JSON.stringify(view);state=view;
      if(k!==key){
        const locked=Boolean(view.stop?.paused);status.textContent=locked?'Fund outflows blocked':'Fund sales open';
        box.dataset.state=locked?'paused':'open';
        detail('.fund-current','Effective Council decision',view.stop);
        if(role==='fund')setFundLocked(locked);
        key=k;
      }
      buttons();
    }catch{if(seq!==ticket)return;state=null;key='';buttons();status.textContent='Status unavailable';box.dataset.state='unknown';if(role==='fund')setFundLocked(true);}
  }
  for(const b of actions.querySelectorAll('button'))b.onclick=async()=>{
    if(b.disabled||!pending||b.dataset.op!==pending.decision.operation)return;
    const {sourceHeight,decisionId}=pending;busy=true;buttons();error.textContent='';
    try{await relay({sourceHeight,decisionId});clearSearch();feedback.textContent='Execution confirmed by both nodes.';}catch{clearSearch();error.textContent='Submission could not be confirmed. Check the effective Council decision.';}
    finally{busy=false;await refresh();}
  };
  if(role==='fund')setFundLocked(true);
  const initial=new URLSearchParams(location.search).get('block');
  if(role==='company'&&initial&&/^[1-9]\d{0,15}$/.test(initial)){input.value=initial;search.requestSubmit();}
  void refresh();return refresh;
}
