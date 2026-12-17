export function listen(frame,ticket,callback){
 const origin=new URL(ticket.url).origin;
 const handler=event=>{
  if(event.source!==frame.contentWindow||event.origin!==origin||event.data?.nonce!==ticket.nonce)return;
  clear();callback(event.data.data);
 };
 function clear(){window.removeEventListener('message',handler)}
 window.addEventListener('message',handler);
 frame.src=ticket.url;
 return clear;
}
