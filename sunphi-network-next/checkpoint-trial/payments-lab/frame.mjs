const {parent:origin,nonce,data}=JSON.parse(atob(document.body.dataset.msg));
document.body.removeAttribute('data-msg');
const host=parent!==window?parent:window.opener;
if(host&&data.type==='TEST_RFI_RETURN'){
 const b=document.createElement('button');
 document.body.append(document.createTextNode('Partner simulation · Request '+data.request.slice(0,12)+'. No documents or personal data are required. '));
 b.textContent='Simulate submission';
 b.onclick=()=>{b.disabled=true;host.postMessage({nonce,data},origin)};
 document.body.append(b);
}else if(host){
 const card=data.type==='TEST_CARD_RETURN';
 document.body.append(document.createTextNode(card?'Card processor simulation · ':'Cash pickup simulation · '));
 const view=data.type==='TEST_VIEW_ONLY';
 if(view){
  const status={submitted:'Deposit pending confirmation. Do not send again',refund_requested:'Refund requested',refund_mgi_pending:'Refund processing',refund_mgi_success:'Checking wallet credit',refund_failed:'Refund needs review',completed:'Ready for pickup',paid_out:'Cash collected'}[data.state]||data.state.replaceAll('_',' ');
  document.body.append(document.createTextNode('View only · '+status+' · '+(data.reference||'No pickup reference')+' '));
 }else if(!card&&data.session){
  const s=data.session;
  document.body.append(document.createTextNode(s.amount+' USDC → '+s.destinationCurrency+' · '+(s.destinationSubdivision||s.destinationCountry)+' · Test identity only '));
 }else if(card)document.body.append(document.createTextNode('Test card selection · '+data.currency+' · '+(data.alternate?'Choose a card':'Eligibility test')+' '));
 if(card)document.body.append(document.createTextNode(data.spec.fields.join(' · ')+' · Synthetic profile only '));
 let selected=data;
 if(card&&data.alternate){
  const {alternate,...primary}=data;
  const choices=[primary,alternate],select=document.createElement('select');
  select.setAttribute('aria-label','Test card');
  select.replaceChildren(...choices.map((c,i)=>new Option(c.choice==='second'?'Card B':'Card A',String(i))));
  selected=primary;
  select.onchange=()=>{selected=choices[select.selectedIndex]};
  document.body.append(select,document.createTextNode(' '));
 }
 if(!card&&!view&&data.type==='RAMPS_SIGN_TRANSACTION'){
  const result=document.createElement('select');
  result.setAttribute('aria-label','Test screen outcome');
  result.replaceChildren(new Option('Continue','ok'),new Option('Camera access denied','camera'),new Option('Cancel request','cancel'));
  result.onchange=()=>{
   selected=result.value==='ok'?data:{type:'RAMPS_SIGN_ERROR',order:data.order,code:result.value};
   b.textContent=result.value==='ok'?'Review in Home':'Return without approval';
  };
  document.body.append(result,document.createTextNode(' '));
 }
 const b=document.createElement('button');
 b.textContent=view?'Return to activity':card?'Select and check eligibility':'Review in Home';
 b.onclick=()=>{b.disabled=true;host.postMessage({nonce,data:selected},origin)};
 document.body.append(b);
}
