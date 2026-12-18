let previousStorage='';
const usDay=new Intl.DateTimeFormat('en-US',{month:'2-digit',day:'2-digit',year:'numeric'});
const localClock=new Intl.DateTimeFormat('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export const localDateTime=value=>usDay.format(value)+' '+localClock.format(value);
export function renderStorage(storage){
 const container=document.getElementById('storage-readings'), gib=1024**3, now=Date.now();
 const fragment=document.createDocumentFragment();
 const rows=[['This computer',storage?.local],...(storage?.servers??[]).map(s=>[s.name,s])];
 const guide=document.getElementById('storage-owner-guide');
 if(guide)guide.hidden=rows.length===1;
 const fresh=r=>Number.isFinite(r?.at)&&r.at<=now+60_000&&now-r.at<=45*60_000;
 const signature=JSON.stringify(rows.map(([name,r])=>[name,r,fresh(r)]));
 if(signature===previousStorage)return;
 previousStorage=signature;
 for(const [name,r] of rows){
  const box=document.createElement('div'), title=document.createElement('h3'), info=document.createElement('p');
  const columns=document.createElement('div'), usage=document.createElement('div'), guidance=document.createElement('div');
  columns.className='storage-columns';
  usage.className='storage-usage';guidance.className='storage-guidance';
  title.textContent=name;box.append(title);fragment.append(box);
  if(!r||!Number.isFinite(r.free)||!Number.isFinite(r.total)||!(r.total>0)||r.free<0||r.free>r.total||!fresh(r)||r.unavailable){
   info.textContent=r?.at?'Reading unavailable. Last observation: '+localDateTime(r.at):'Waiting for a disk reading.';
   box.append(info);continue;
  }
  columns.append(usage,guidance);box.append(columns);
  const used=r.total-r.free;
  const usedLabel=(100*used/r.total).toFixed(1)+'% used';
  const bar=document.createElement('meter');
  bar.min=0;bar.max=r.total;bar.value=used;
  bar.low=Math.max(0,r.total-8*gib);bar.high=Math.max(0,r.total-2*gib);bar.optimum=0;
  bar.setAttribute('aria-label',name+' disk space used');
  bar.setAttribute('aria-valuetext',usedLabel);
  const details=[(r.free/gib).toFixed(2)+' GiB free of '+(r.total/gib).toFixed(1)+' GiB',usedLabel];
  if(r.free<8*gib)details.push(r.free<2*gib?'Critical disk space (below 2 GiB)':'Low disk space (below 8 GiB)');
  if(r.cleanup && r.cleanup!=='ok')details.push('Cleanup: '+r.cleanup);
  info.textContent=details.join(' · ');usage.append(info,bar);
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
  const actions=[];
  if(r.free<8*gib)actions.push(r.free<2*gib?'Make more disk space available now.':'Plan for more disk space.');
  if(r.cleanup && r.cleanup!=='ok')actions.push('Check the last cleanup report.');
  if(actions.length){
   const advice=document.createElement('p');advice.textContent=actions.join(' ');guidance.append(advice);
  }
  guidance.append(forecast);
 }
 container.replaceChildren(fragment);
}
