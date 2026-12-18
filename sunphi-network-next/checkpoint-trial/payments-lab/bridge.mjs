export function validateTicket(ticket){
 const url=new URL(ticket.url);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password||
    !/^\/screen\/[a-f0-9]{64}$/.test(url.pathname)||url.search||url.hash||!/^[a-f0-9]{64}$/.test(ticket.nonce))
  throw Error('Invalid test screen');
 return url.origin;
}
export function listen(frame,ticket,callback){
 const origin=new URL(ticket.url).origin;
 let active=true;
 const handler=event=>{
  if(!active)return;
  if(event.source!==frame.contentWindow||event.origin!==origin||event.data?.nonce!==ticket.nonce)return;
  clear();callback(event.data.data);
 };
 function clear(){active=false;window.removeEventListener('message',handler)}
 window.addEventListener('message',handler);
 frame.src=ticket.url;
 return clear;
}
