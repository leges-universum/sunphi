// Isolated Home session adapter. Only the two synthetic wallet views are exposed.
import {mountFundControl} from './fund-stop-wallet.js';
const role=location.pathname.slice(1);
const theme=document.querySelector('#theme');
theme.onclick=()=>{
  const page=document.documentElement,next=page.dataset.theme==='light'?'graphite':'light';
  page.dataset.theme=next;theme.setAttribute('aria-label','Switch to '+(next==='light'?'dark':'light')+' theme');
};
const screen=document.querySelector('[data-screen="'+(role==='company'?'networkManagement':'send')+'"]');
document.querySelector('#entry-layout').hidden=true;
document.querySelector('#funds').hidden=false;
for(const p of document.querySelectorAll('[data-screen]'))p.hidden=p!==screen;
for(const element of document.querySelectorAll('nav,#workspace-tools'))element.hidden=true;
if(role==='company')for(const child of screen.children)child.hidden=true;
document.querySelector('#screen-title').textContent=role==='company'?'Management company wallet':'Stabilization Fund wallet';
document.querySelector('#screen-help').textContent='Local qualification network · Test assets';
const read=async()=>{const r=await fetch('/'+role+'/status');if(!r.ok)throw Error('Read failed');return r.json();};
const lookup=async height=>{const r=await fetch('/company/block/'+encodeURIComponent(height));if(!r.ok)throw Error('Lookup failed');return r.json();};
const relay=async reference=>{const r=await fetch('/company/relay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(reference)});if(!r.ok)throw Error('Relay failed');};
const refresh=mountFundControl({role,panel:screen,read,lookup,relay,setFundLocked:locked=>{
  const form=document.querySelector('#payment');
  form.inert=locked;
  for(const el of form.elements)el.disabled=locked;
}});
setInterval(refresh,1500);
