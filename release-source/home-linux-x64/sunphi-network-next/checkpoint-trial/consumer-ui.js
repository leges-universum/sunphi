import {consumerDashboard,consumerHistory,consumerConnectionProgress,NetworkActivity} from './consumer-view.mjs';
import {localDateTime} from './storage-display.mjs';
import {BOUNDED_HOME} from './home-verification.mjs';
import {recoveryPresentation} from './home-recovery.mjs';
const publicNetworkName=value=>value==='duebyte-trial-fresh-20261109-v45'?'DueByte Post-Quantum':value;
const $=id=>document.getElementById(id),api=window.sunphiNode;let busy=false,polling=false,current={},feedback='',stateRevision=0;
const setText=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text;};
const updateBusy=phase=>['checking','cleaning','downloading','extracting','verifying','installing'].includes(phase);
const updateMessage=update=>`${update?.message??'Reading update settings…'}${update?.phase==='retrying'&&Number.isFinite(update.retryInSeconds)?` Automatic retry in ${Math.floor(update.retryInSeconds/60)}:${String(update.retryInSeconds%60).padStart(2,'0')}.`:''}`;
let dismissedUpdate=null,previousUpdatePhase='idle';
function showUpdateProgress(){if(!$('update-dialog').open)$('update-dialog').showModal();}
function hideUpdateProgress(){dismissedUpdate=current.updates?.available??'checking';$('update-dialog').close();}
function renderUpdateProgress(update){
 const phase=update?.phase??'idle',active=updateBusy(phase)||phase==='retrying',version=update?.available;
 if(phase==='checking'&&previousUpdatePhase!=='checking')dismissedUpdate=null;
 if(['cleaning','downloading','extracting','verifying','installing'].includes(phase)&&dismissedUpdate!==version&&dismissedUpdate!=='checking')showUpdateProgress();
 previousUpdatePhase=phase;
 const titles={checking:'Checking for updates',cleaning:'Preparing storage',retrying:'Update will retry automatically',downloading:'Downloading DueByte Home',extracting:'Preparing DueByte Home',verifying:'Verifying DueByte Home',installing:'Installing DueByte Home',ready:'DueByte Home is ready',current:'You’re up to date',available:'Update available',waiting:'Update scheduled',failed:'Update paused',unavailable:'Check could not finish'};
 setText('update-dialog-title',titles[phase]??'Software updates');
 setText('update-dialog-version',(titles[phase]?.includes('DueByte Home')?'':'DueByte Home ')+(version?`${update?.current??'—'} → ${version}`:(update?.current??'—')));
 setText('update-dialog-message',updateMessage(update));
 $('update-dialog').dataset.busy=String(active);
 $('update-dialog-progress').hidden=!active;
 $('update-dialog-progress').setAttribute('aria-label',titles[phase]??'Update in progress');
 const step=phase==='checking'?0:phase==='installing'?2:1;
 for(const [i,item]of [...$('update-dialog-steps').children].entries()){item.classList.toggle('active',active&&i===step);item.classList.toggle('complete',active&&i<step);if(active&&i===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');}
 $('update-dialog-steps').hidden=!active;
 setText('update-dialog-close',active?'Continue in background':'Close');
 $('update-progress').hidden=!update||['idle','current'].includes(phase);
}
// Reuse the wallet's solid coin; set facet geometry through CSSOM under the CSP.
for(let facet=0;facet<32;facet++){const rim=document.createElement('i');rim.className='duebyte-coin-rim';rim.style.setProperty('--facet',String(facet));$('connection-coin').firstElementChild.append(rim);}
const localActivity=new NetworkActivity();let chartRevision=-1,activityShown=false,paintedSamples=false;
const {drawChart,formatValue,sampleTime}=globalThis.DueBytePlots;
function renderActivity(s){
 localActivity.observe(s);const activity=s.nodeActivity&&consumerDashboard(s).connected?s.nodeActivity:localActivity;activityShown=activityShown||activity.visible||consumerDashboard(s).active;
 $('network-activity').hidden=!activityShown;
 $('activity-empty').hidden=false;
 if(!activity.visible){const view=consumerDashboard(s);setText('activity-empty',view.networkConnected?'Verifying saved history. Live measurements resume when the node is up to date.':paintedSamples?'Measurements paused. The charts show the last verified samples.':'Waiting for current network data before measuring activity.');if(view.networkConnected){setText('rate-value','Paused');setText('interval-value','Paused');setText('traffic-value','Paused');}return;}
 setText('activity-empty',activity.points.length?'Live measurements · refreshed every 15 seconds.':paintedSamples?'Collecting fresh samples. Previous measurements remain visible.':'Collecting live samples. The first reading takes about 15 seconds.');
 if(!activity.points.length&&paintedSamples)return;
 if(chartRevision===activity.revision)return;chartRevision=activity.revision;
 const latest=activity.points.at(-1);paintedSamples=!!latest;
 setText('rate-value',latest?formatValue(latest.rate)+' blocks/min':'—');
 setText('interval-value',Number.isFinite(latest?.average)?formatValue(latest.average)+' blocks/min':activity.points.length+' / 5 intervals');
 drawChart($('rate-chart'),activity.points,['rate'],'blocks/min','Block production rate');
 drawChart($('interval-chart'),activity.points,['average'],'blocks/min','Average block rate over five intervals');
 setText('traffic-value',latest?`${formatValue(latest.incoming)} ↓ / ${formatValue(latest.outgoing)} ↑ KiB/s`:'—');
 drawChart($('traffic-chart'),activity.points,['incoming','outgoing'],'KiB/s','This node’s measured traffic');
 setText('traffic-note',s.homeVerification===BOUNDED_HOME?'Incoming and outgoing verification HTTP traffic on this device.':s.rpc?.traffic?'Incoming / outgoing rates on this device only. Wallet traffic and tunnel overhead are excluded.':'Traffic readings are unavailable. Reconnect the node to refresh its counters.');
 setText('activity-range',latest?`${sampleTime(activity.points[0].at)}–${sampleTime(latest.at)} · Local time. Catch-up excluded.`:'History synchronisation is excluded.');
}
let rewardWalletVersion='',rewardSelectionDirty=false;
function addListingTools(wallet,label,list){
 const row=document.createElement('div'),actions=document.createElement('div');
 row.className='wallet-line';actions.className='wallet-line-actions';
 if(!wallet.rewardsSelected&&current.rewardWallets.length>1){
  const op='hide',title='Remove from list';
  const b=document.createElement('button');b.type='button';b.title=title;
  b.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 3l10 10M13 3L3 13"/></svg>';
  b.dataset.listAction=op;b.setAttribute('aria-label',title+' · '+wallet.name);
  b.onclick=()=>{
   if(busy||rewardSelectionDirty)return;
    const dialog=$('remove-list-dialog');
    $('remove-list-name').textContent=wallet.name;
    $('confirm-remove-list').onclick=()=>{
      dialog.close();
      if(!busy&&!rewardSelectionDirty)void run('wallet-list',{op,id:wallet.id});
    };
    dialog.showModal();
  };
  actions.append(b);
 }
 row.append(label,actions);list.append(row);
}
$('cancel-remove-list').onclick=()=>$('remove-list-dialog').close();
$('remove-list-dialog').onclose=()=>{$('confirm-remove-list').onclick=null;$('remove-list-name').textContent=''};
$('show-listed-wallets').onclick=()=>void run('wallet-list',{op:'show-all'});

function rewardSelectionSummary(){
 const rows=[...$('reward-wallet-list').querySelectorAll('.reward-wallet-row')],count=rows.filter(row=>row.querySelector('input').checked).length;
 for(const row of rows){const checked=row.querySelector('input').checked;row.classList.toggle('selected',checked);row.querySelector('.reward-share').textContent=checked?(count===1?'100%':count===2?'50%':count===4?'25%':`1/${count}`):'—';}
 setText('reward-selection-summary',count?`${count} wallet${count===1?'':'s'} selected${count>1?' · equal shares':''}`:rows.length?'Select at least one wallet.':'Your first wallet will be selected automatically.');
 for(const b of document.querySelectorAll('[data-list-action],#show-listed-wallets'))b.disabled=busy||!current.walletReady||rewardSelectionDirty;
 $('show-listed-wallets').hidden=!(current.hiddenWalletCount>0);
 $('save-reward-wallets').disabled=busy||!current.walletReady||!rewardSelectionDirty||count===0;
}
function renderRewardWallets(s){
 const wallets=s.rewardWallets??[],version=JSON.stringify(wallets),r=s.rewards;
 setText('reward-status',r?.message??(wallets.length?'Saved reward wallets are shown below. Waiting for verified network accounting.':'Earnings stay with this node until you create a wallet.'));
 setText('node-earnings',r?.available?`Earned ${r.display?.accrued??((r.unitScale??'1')==='1'?r.accrued:'—')} ΦX · Awaiting payment ${r.display?.pending??((r.unitScale??'1')==='1'?r.pending:'—')} · Paid ${r.display?.paid??((r.unitScale??'1')==='1'?r.paid:'—')}`:'Waiting for verified reward accounting.');
 if(version!==rewardWalletVersion&&!rewardSelectionDirty){rewardWalletVersion=version;const list=$('reward-wallet-list');list.replaceChildren();for(const wallet of wallets){
  const label=document.createElement('label');label.className='reward-wallet-row';const box=document.createElement('input');box.type='checkbox';box.value=wallet.id;box.checked=wallet.rewardsSelected;box.disabled=!wallet.rewardsReady;box.setAttribute('aria-label',`Pay rewards to ${wallet.name}`);box.onchange=()=>{rewardSelectionDirty=true;rewardSelectionSummary();};
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.classList.add('reward-wallet-icon');const path=document.createElementNS(icon.namespaceURI,'path');path.setAttribute('d','M20 8V5H5a3 3 0 0 0 0 6h15v9H5a3 3 0 0 1-3-3V8 M20 11h-5v5h7v-5h-2Z');icon.append(path);
  const copy=document.createElement('span');copy.className='reward-wallet-copy';const name=document.createElement('strong');name.textContent=wallet.name;const address=document.createElement('span');address.textContent=wallet.rewardsReady?`${wallet.owner.slice(0,7)}…${wallet.owner.slice(-5)}`:'Open once to enable rewards';copy.append(name,address);const share=document.createElement('span');share.className='reward-share';label.append(box,icon,copy,share);addListingTools(wallet,label,list);
 }if(!wallets.length){const empty=document.createElement('p');empty.className='reward-empty';empty.textContent='Create a wallet to receive all earnings saved by this node.';list.append(empty);}}
 $('save-reward-wallets').hidden=wallets.length<2;rewardSelectionSummary();
}
function render(s){current=s;const v=consumerDashboard(s);setText('status',v.title);setText('message',v.message);$('indicator').className=v.networkConnected?'connected':v.working?'working':'';
 renderRewardWallets(s);
 renderActivity(s);
 const connectionProgress=consumerConnectionProgress(s);
 setText('history-state',v.health);setText('action-title',v.waiting&&!v.networkConnected&&!v.transitionPending&&!connectionProgress?.snapshot?'Connecting — please wait':v.actionTitle);setText('action-message',v.actionMessage);
 const showGeneration=v.waiting||v.connected;
 $('next-action').classList.toggle('waiting-notice',showGeneration);
 $('connection-coin').hidden=false;$('connection-coin').dataset.animated=String(showGeneration);
 $('connection-generation').hidden=!showGeneration;$('action-message').hidden=showGeneration;
 const history=s.rpc&&s.rpc.chain===s.network&&String(s.rpc.votingPower)==='0'&&!s.statusUnavailable&&!s.error?s.rpc:null;
 const verifiedHistory=consumerHistory(s);
 $('connection-generation').firstChild.textContent=connectionProgress?.label??'Verified generation ';
 setText('connection-height',connectionProgress?.value??'—');
 const recovery=v.active&&!v.connected&&!s.statusUnavailable?recoveryPresentation(s.recoveryProgress):null;
 $('recovery-progress').hidden=!recovery;
 if(recovery){setText('status',recovery.title);setText('action-title',recovery.title);setText('recovery-detail',recovery.detail);$('connection-generation').hidden=true;$('action-message').hidden=true;setText('message','Your computer is checking recent network history. Verified progress is saved automatically.');}
 const date=verifiedHistory?new Date(verifiedHistory.time):null,valid=!!date;
 setText('history-time',valid?localDateTime(date):'—');
 if(valid)$('history-time').dateTime=date.toISOString();else $('history-time').removeAttribute('datetime');
 $('history-time').title=valid?'Time of the latest verified generation, shown in your local time zone.':'';
 for(const stage of ['setup','review','connect']){$('step-'+stage).classList.toggle('active',stage===v.stage);}
 $('connect').hidden=v.active;$('connect').disabled=busy||s.configured===false||s.statusUnavailable;$('connect').textContent=v.button;$('stop').hidden=!v.active;$('stop').disabled=busy||s.progress==='stopping';
 $('wallet').disabled=busy||!s.walletReady||s.statusUnavailable;$('reference-box').hidden=!s.deviceId;$('reference').value=s.deviceId??'';
 $('node-height').textContent=verifiedHistory?.height??'—';$('node-peers').textContent=history?.peers>0?'Connected':history?.peers===0?'Disconnected':'—';$('technical').textContent=(publicNetworkName(s.network)??'')+(s.homeVerification===BOUNDED_HOME?' · Recent-history verifier · Full archives on servers':' · Non-voting node');$('log').textContent=s.statusError||s.error||'';
 $('notice').textContent=feedback;$('notice').hidden=!feedback;$('auto').checked=!!s.autoStart;$('auto').disabled=busy||s.autoStartAvailable===false;
 const update=s.updates;setText('update-status',updateMessage(update));setText('update-version',update?.available?'DueByte Home '+update.available+' available':'DueByte Home · '+(update?.current??'—'));$('automatic-updates').checked=update?.automatic!==false;$('automatic-updates').disabled=busy||!update;$('check-updates').disabled=busy||!update||updateBusy(update.phase);renderUpdateProgress(update);
}
async function refresh(){if(polling||busy)return;polling=true;const revision=stateRevision;try{const r=await api.request('status');if(revision!==stateRevision)return;if(!r.ok)throw Error(r.error);render({...r.value,statusUnavailable:false,statusError:null});}catch(e){if(revision===stateRevision)render({...current,statusUnavailable:true,statusError:e.message});}finally{polling=false;}}
async function run(action,args={}){if(busy)return;if(action==='wallet'){ $('wallet').disabled=true;try{const r=await api.request(action,args);if(!r.ok)throw Error(r.error);}catch(e){feedback=e.message;await refresh();}finally{$('wallet').disabled=false;}return;}busy=true;stateRevision++;feedback='';if(action==='connect')current={...current,progress:'connecting',rpc:null,error:null,statusUnavailable:false};if(action==='auto-start')current={...current,autoStart:args.enabled};render(current);try{const r=await api.request(action,args);if(!r.ok)throw Error(r.error);if(r.value)current={...current,...r.value};}catch(e){feedback=e.message;}finally{busy=false;render(current);await refresh();}}
$('connect').onclick=()=>run('connect');$('stop').onclick=()=>run('stop');$('wallet').onclick=()=>run('wallet');$('copy').onclick=()=>run('copy-request');$('auto').onchange=()=>run('auto-start',{enabled:$('auto').checked});
$('automatic-updates').onchange=()=>run('automatic-updates',{enabled:$('automatic-updates').checked});$('check-updates').onclick=()=>{dismissedUpdate=null;current={...current,updates:{...current.updates,phase:'checking',message:'Checking the signed release catalog…'}};render(current);showUpdateProgress();void run('check-updates');};
$('update-progress').onclick=showUpdateProgress;$('update-dialog-close').onclick=hideUpdateProgress;$('update-dialog').addEventListener('cancel',e=>{e.preventDefault();hideUpdateProgress();});
$('save-reward-wallets').onclick=async()=>{const ids=[...$('reward-wallet-list').querySelectorAll('input:checked')].map(e=>e.value);await run('reward-wallets',{ids});if(!feedback){rewardSelectionDirty=false;rewardWalletVersion='';await refresh();}};
$('theme').onclick=()=>{const light=document.documentElement.dataset.theme!=='light';document.documentElement.dataset.theme=light?'light':'dark';const label=light?'Switch to dark theme':'Switch to light theme';$('theme').setAttribute('aria-label',label);$('theme').title=label;};
void refresh();setInterval(refresh,1500);
new ResizeObserver(()=>{chartRevision=-1;renderActivity(current);}).observe($('network-activity'));
