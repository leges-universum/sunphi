const {parent:origin,nonce,data}=JSON.parse(atob(document.body.dataset.msg));
document.body.removeAttribute('data-msg');
if(parent!==window){
 const card=data.type==='TEST_CARD_RETURN';
 document.body.append(document.createTextNode(card?'Card processor simulation · ':'Cash pickup simulation · '));
 const b=document.createElement('button');
 b.textContent=card?'Return to Home':'Review in Home';
 b.onclick=()=>{b.disabled=true;parent.postMessage({nonce,data},origin)};
 document.body.append(b);
}
