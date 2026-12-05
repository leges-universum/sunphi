let previousStorage='';
const usDay=new Intl.DateTimeFormat('en-US',{month:'2-digit',day:'2-digit',year:'numeric'});
const localClock=new Intl.DateTimeFormat('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export const localDateTime=value=>usDay.format(value)+' '+localClock.format(value);
export function renderStorage(storage){
 const container=document.getElementById('storage-readings'), gib=1024**3, now=Date.now();
 const fragment=document.createDocumentFragment();
 const rows=[['This computer',storage?.local],...(storage?.servers??[]).map(s=>[s.name,s])];
 const fresh=r=>Number.isFinite(r?.at)&&r.at<=now+60_000&&now-r.at<=45*60_000;
 const signature=JSON.stringify(rows.map(([name,r])=>[name,r,fresh(r)]));
 if(signature===previousStorage)return;
 previousStorage=signature;
 const issues=rows.flatMap(([name,r])=>{
  if(!fresh(r)||r?.unavailable)return r?.at?[name+' reading unavailable']:[];
  if(!Number.isFinite(r.free)||!(r.total>0))return [];
  const flags=[];
  if(r.free<8*gib)flags.push((r.free<2*gib?'critical: ':'')+(r.free/gib).toFixed(2)+' GiB free');
  if(r.cleanup && r.cleanup!=='ok')flags.push('cleanup '+r.cleanup);
  return flags.length?[name+' — '+flags.join(', ')]:[];
 });
 let banner=document.getElementById('storage-alert');
 if(!banner){
  banner=document.createElement('aside');banner.id='storage-alert';banner.setAttribute('role','status');
  const main=container.closest('main');if(main)main.prepend(banner);
 }
 const issueText=issues.join(' · ');
 if(banner.dataset.summary!==issueText){
  banner.dataset.summary=issueText;banner.hidden=!issueText;banner.replaceChildren();
  if(issueText){
   const message=document.createElement('p');message.textContent='Storage warning · '+issueText;
   const button=document.createElement('button');button.type='button';button.textContent='View disk space';
   button.onclick=()=>container.scrollIntoView({block:'start'});
   banner.append(message,button);
  }
 }
 for(const [name,r] of rows){
  const box=document.createElement('div'), title=document.createElement('h3'), info=document.createElement('p');
  title.textContent=name;box.append(title);fragment.append(box);
  if(!r||!Number.isFinite(r.free)||!(r.total>0)||r.free<0||r.free>r.total||!fresh(r)||r.unavailable){
   info.textContent=r?.at?'Reading unavailable. Last observation: '+localDateTime(r.at):'Waiting for a disk reading.';
   box.append(info);continue;
  }
  const bar=document.createElement('meter');bar.min=0;bar.max=r.total;bar.value=r.free;bar.low=Math.min(8*gib,r.total);bar.optimum=r.total;
  bar.setAttribute('aria-label',name+' free disk space');
  const details=[(r.free/gib).toFixed(2)+' GiB free of '+(r.total/gib).toFixed(1)+' GiB'];
  if(r.free<8*gib)details.push(r.free<2*gib?'Critical disk space (below 2 GiB)':'Low disk space (below 8 GiB)');
  if(r.cleanup && r.cleanup!=='ok')details.push('Cleanup: '+r.cleanup);
  info.textContent=details.join(' · ');box.append(info,bar);
  const forecast=document.createElement('p');forecast.className='fine';
  if(r.rate>0){
   const days=r.free/r.rate, eta=r.at+days*86400000;
   forecast.textContent='Recent net use: '+(r.rate/gib).toFixed(2)+' GiB/day. '+(days<=365?'Estimated full around '+usDay.format(eta)+' at this rate.':'More than one year at this rate.');
  }else if(r.rate===0||r.rate<0&&Number.isFinite(r.rate))forecast.textContent='Free space is stable or growing over the measured period.';
  else forecast.textContent='Forecast available after 48 hours of continuous readings.';
  if(r.historyRate>0){
   forecast.textContent+=' Recent retained network history: '+(r.historyRate/gib).toFixed(2)+' GiB/day.';
   if(r.rate==null)forecast.textContent+=' History alone would use this space in about '+(r.free/r.historyRate).toFixed(1)+' days. Other writes and cleanups change this estimate.';
  }
  if(r.free<8*gib)box.className=r.free<2*gib?'storage-critical':'storage-warning';
  box.append(forecast);
 }
 container.replaceChildren(fragment);
}
