function enhanceWalletSelect(select,optionsForLifetime){
 const signal=optionsForLifetime?.signal;
 const label=document.querySelector('label[for="'+select.id+'"]'),button=document.createElement('button'),menu=document.createElement('div'),name=document.createElement('span');
 button.type='button';button.id=select.id+'-picker';button.className='theme-select';name.id=button.id+'-name';button.append(name);
 menu.id=select.id+'-options';menu.className='theme-options';menu.hidden=true;menu.setAttribute('role','listbox');
 button.setAttribute('aria-haspopup','listbox');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',menu.id);
 if(label){label.id ||= select.id+'-label';label.htmlFor=button.id;button.setAttribute('aria-labelledby',label.id+' '+name.id);menu.setAttribute('aria-labelledby',label.id);}
 select.hidden=true;select.setAttribute('aria-hidden','true');select.tabIndex=-1;select.after(button);document.body.append(menu);
 let signature='',search='',searchedAt=0,anchor=null;
 const options=()=>[...select.options],enabled=()=>[...menu.children].filter(b=>!b.disabled&&!b.hidden);
 function close(focus=false){menu.hidden=true;button.setAttribute('aria-expanded','false');if(focus&&!button.disabled)button.focus({preventScroll:true});}
 function sync(){
  const all=options(),key=JSON.stringify(all.map(o=>[o.textContent,o.value,o.disabled,o.hidden]));
  name.textContent=all[select.selectedIndex]?.textContent||'No options available';button.disabled=select.disabled||!all.some(o=>!o.disabled&&!o.hidden);
  if(button.disabled){close();return;}
  if(key!==signature){const wasOpen=!menu.hidden;close(wasOpen);signature=key;menu.replaceChildren(...all.map((o,i)=>{const item=document.createElement('button');item.type='button';item.tabIndex=-1;item.setAttribute('role','option');item.textContent=o.textContent;item.disabled=o.disabled;item.hidden=o.hidden;item.dataset.index=String(i);item.onclick=()=>{if(select.disabled||o.disabled)return;const changed=select.selectedIndex!==i;select.selectedIndex=i;sync();close(true);if(changed){select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));}};return item;}));}
  for(const item of menu.children)item.setAttribute('aria-selected',String(Number(item.dataset.index)===select.selectedIndex));
 }
 function open(last=false){
  sync();if(button.disabled)return;document.dispatchEvent(new Event('wallet-select-open'));closeWalletPicker();
  const r=button.getBoundingClientRect(),height=Math.min(272,Math.max(innerHeight-r.bottom,r.top)-16),width=Math.min(r.width,innerWidth-16);anchor=r;
  menu.style.width=width+'px';menu.style.maxHeight=Math.max(44,height)+'px';menu.style.left=Math.max(8,Math.min(r.left,innerWidth-width-8))+'px';menu.hidden=false;
  const h=menu.getBoundingClientRect().height;menu.style.top=(innerHeight-r.bottom>=h+8?r.bottom+4:Math.max(8,r.top-h-4))+'px';
  button.setAttribute('aria-expanded','true');const items=enabled();(last?items.at(-1):items.find(b=>b.getAttribute('aria-selected')==='true')||items[0])?.focus({preventScroll:true});document.activeElement?.scrollIntoView({block:'nearest'});
 }
 function typeAhead(key){const now=Date.now();search=now-searchedAt>700?key:search+key;searchedAt=now;const items=enabled(),i=items.indexOf(document.activeElement),ordered=[...items.slice(i+1),...items.slice(0,i+1)];ordered.find(b=>b.textContent.trim().toLocaleLowerCase().startsWith(search.toLocaleLowerCase()))?.focus({preventScroll:true});}
 button.onclick=()=>menu.hidden?open():close();
 button.onkeydown=e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open(e.key==='ArrowUp');}else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key!==' '){e.preventDefault();open();typeAhead(e.key);}};
 menu.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close(true);return;}if(e.key==='Tab'){close(true);return;}const items=enabled(),i=items.indexOf(document.activeElement),next=e.key==='ArrowDown'?(i+1)%items.length:e.key==='ArrowUp'?(i-1+items.length)%items.length:e.key==='Home'?0:e.key==='End'?items.length-1:null;if(next!==null){e.preventDefault();items[next]?.focus({preventScroll:true});items[next]?.scrollIntoView({block:'nearest'});}else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key!==' '){e.preventDefault();typeAhead(e.key);}};
 document.addEventListener('wallet-select-open',()=>close(),{signal});
 document.addEventListener('pointerdown',e=>{if(!button.contains(e.target)&&!menu.contains(e.target))close();},{signal});
 document.addEventListener('focusin',e=>{if(!button.contains(e.target)&&!menu.contains(e.target))close();},{signal});
 document.addEventListener('scroll',e=>{if(!menu.hidden&&!menu.contains(e.target)&&e.target!==menu){const r=button.getBoundingClientRect();if(!anchor||Math.abs(r.top-anchor.top)>1||Math.abs(r.left-anchor.left)>1)close();}},{capture:true,signal});addEventListener('resize',()=>close(),{signal});
 select.addEventListener('input',sync,{signal});select.addEventListener('change',sync,{signal});const observer=new MutationObserver(sync);observer.observe(select,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled','selected','hidden']});sync();
 signal?.addEventListener('abort',()=>{observer.disconnect();menu.remove();},{once:true});
 return sync;
}
