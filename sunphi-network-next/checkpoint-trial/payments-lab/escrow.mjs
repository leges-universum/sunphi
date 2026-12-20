// Pure local rehearsal. Caller identities and the clock are simulated. No real wallet or ledger.
export const payer='TEST-PAYER', seller='TEST-SELLER';
export const agents=['TEST-AGENT-01','TEST-AGENT-02'];
export const parties=[payer,seller];
const terminal=['Released','Refunded','Cancelled','Declined','Expired'];
// Stable codes and label snapshots keep old decisions readable when the catalogue changes.
export const reasons={
  release:{
    R01:'Delivery confirmed',
    R02:'Work or services accepted',
    R03:'Agreed milestone reached',
    R04:'Documentary conditions met',
    R05:'Discrepancies resolved',
    R06:'Release authorized by mutual agreement',
    R07:'Release required by a binding decision',
    R99:'Other contractual basis for release'
  },
  refund:{
    F01:'Delivery obligation unmet',
    F02:'Work or services incomplete',
    F03:'Agreed milestone unmet',
    F04:'Material nonconformity with agreed terms',
    F05:'Binding deadline missed',
    F06:'Required evidence missing at deadline',
    F07:'Material document discrepancy unresolved',
    F08:'Contract cancelled under agreed terms',
    F09:'Refund authorized by mutual agreement',
    F10:'Refund required by a binding decision',
    F99:'Other contractual basis for refund'
  }
};
for(const group of Object.values(reasons))Object.freeze(group);
Object.freeze(reasons);
export function decisionReport(d,actor,action,input,day){
  requireThat(d.stage==='Locked'&&d.started!==null&&d.agent===actor&&['release','refund'].includes(action),'Agent decision required.');
  const {codes,note='',confirmed}=input;
  requireThat(Array.isArray(codes)&&codes.length>0,'Select at least one reason for this decision.');
  const group=reasons[action];
  requireThat(codes.length<=Object.keys(group).length && new Set(codes).size===codes.length &&
    codes.every(code=>typeof code==='string'&&Object.hasOwn(group,code)),'Invalid or duplicate decision reason.');
  requireThat(typeof note==='string'&&note.length<=360&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(note),'Use up to 360 plain text characters.');
  const detail=note.trim().normalize('NFC');
  requireThat(detail.length<=360,'Use up to 360 plain text characters.');
  if(codes.some(code=>code.endsWith('99')))requireThat(/[\p{L}\p{N}]/u.test(detail),'Explain the other contractual basis.');
  requireThat(confirmed===true,'Confirm your assessment before deciding.');
  return {schema:'duebyte/test-escrow-decision/v1',order:d.id,reference:d.ref,revision:d.revision,agent:actor,recovered:String(d.recovered),
    day,action,principal:String(d.principal),fee:String(d.fee),advance:String(d.paid),completion:String(d.fee-d.paid),unit:'TEST',precision:6,
    beneficiary:action==='release'?seller:payer,confirmed:true,
    findings:[...codes].sort().map(code=>({code,label:group[code]})),note:detail};
}
function requireThat(ok,message){if(!ok)throw new Error(message)}
export function units(value,places=6){
  requireThat(typeof value==='string' && /^(0|[1-9]\d{0,8})(\.\d+)?$/.test(value),'Enter a positive decimal amount.');
  const [whole,fraction='']=value.split('.');
  requireThat(fraction.length<=places,'Use up to '+places+' decimal places.');
  return BigInt(whole+fraction.padEnd(places,'0'));
}
export function display(n){
  return (n/1000000n).toLocaleString('en-US')+'.'+(n%1000000n).toString().padStart(6,'0').replace(/(\d{2,}?)0+$/,'$1');
}
export function charge(principal,mode,value){
  requireThat(['Fixed','Percent'].includes(mode),'Invalid fee type.');
  const rate=units(value,mode==='Percent'?2:6);
  const fee=mode==='Fixed'?rate:(principal*rate+5000n)/10000n;
  requireThat(fee>=2n && fee<=principal,'Fee must be at least 0.000002 TEST and cannot exceed the principal.');
  return fee;
}
export function rehearsal(){
  let day=0,serial=0;
  const deals=new Map(),balances=new Map([[payer,100000000000n],[seller,0n]]);
  const available=who=>balances.get(who)??(parties.includes(who)?0n:10000000000n);
  function unbond(d){
    if(d.bond)balances.set(d.agent,available(d.agent)+d.bond);
    d.bond=0n;
  }
  function replace(d){
    if(d.agent){
      if(d.paid){
        requireThat(d.bond===d.paid,'Invalid guarantee.');
        d.locked+=d.bond;
        d.recovered+=d.bond;
        d.bond=d.paid=0n;
      }else unbond(d);
      d.former.push(d.agent);
    }
    Object.assign(d,{agent:null,choice:{},votes:{},accepted:[],started:null,stage:'Joint decision',deadline:null});
  }
  function begin(d){
    d.stage='Locked';d.deadline=day+14;d.startBy=day+2;
  }
  function record(d,actor,event){
    d.revision++;
    d.log.push({day,actor,event});
    deals.set(d.id,d);
    return structuredClone(d);
  }
  function create(actor,amount,ref){
    requireThat(actor===payer,'Only the test payer can create an order.');
    requireThat(typeof ref==='string' && /^DEMO-[A-Z0-9]{1,16}$/.test(ref),'Use a unique DEMO- reference with letters or digits.');
    const principal=units(amount);
    requireThat(principal>0n && principal<=available(payer),'Check the amount and available balance.');
    requireThat(![...deals.values()].some(d=>d.ref===ref),'Reference already used.');
    return record({id:++serial,ref,principal,bond:0n,recovered:0n,former:[],fee:0n,paid:0n,started:null,locked:0n,revision:0,log:[],choice:{},agent:null,
      accepted:[],votes:{},stage:'Choosing agent',deadline:day+7},actor,'Order created');
  }
  function act(actor,id,revision,action,input={}){
    const original=deals.get(id);
    requireThat(original && original.revision===revision,'Reopen the latest order.');
    const d=structuredClone(original),party=parties.includes(actor);
    requireThat(!terminal.includes(d.stage),'Order closed.');
    const at=name=>d.stage===name;
    let event;
    if(action==='cancel' && party && !d.locked){
      unbond(d);d.stage='Cancelled';event='Cancelled before funding';
    }else if(action==='choose' && party && (at('Choosing agent')||at('Joint decision'))){
      const a=input.address;
      requireThat(typeof a==='string' && /^TEST-(AGENT-[A-Z0-9]{2,16}|REG-[A-F0-9]{16})$/.test(a),'Use a test address such as TEST-AGENT-03.');
      requireThat(!d.former.includes(a),'Choose a different agent.');
      d.votes={};d.choice[actor]=a;event='Nominated '+a;
      if(parties.every(p=>d.choice[p]===a)){
        d.agent=a;d.stage='Agent invited';if(d.locked)d.deadline=day+7;event+=' · invitation issued';
      }
    }else if(action==='decline' && actor===d.agent && at('Agent invited')){
      if(d.locked)replace(d);else d.stage='Declined';event='Agent declined';
    }else if(action==='quote' && actor===d.agent && (at('Agent invited')||at('Review terms'))){
      const fee=charge(d.principal,input.mode,input.value);
      requireThat(!d.locked||fee===d.fee,'The replacement must accept the reserved fee.');
      const balance=available(actor)+d.bond;
      requireThat(balance>=fee/2n,'Insufficient test balance for the guarantee.');
      d.bond=fee/2n;
      balances.set(actor,balance-d.bond);
      d.fee=fee;
      d.mode=input.mode;d.value=input.value;d.accepted=[];d.stage='Review terms';
      event='Accepted appointment · '+display(d.fee)+' TEST fee · new approvals required';
    }else if(action==='approve' && party && at('Review terms')){
      requireThat(!d.accepted.includes(actor),'Terms already approved.');
      d.accepted.push(actor);event='Approved fee and rules';
      if(d.accepted.length===2){
        if(d.locked)begin(d);else d.stage='Ready to fund';
      }
    }else if(action==='fund' && actor===payer && at('Ready to fund')){
      d.locked=d.principal+d.fee;
      requireThat(available(payer)>=d.locked,'Insufficient available funds including the fee.');
      balances.set(payer,available(payer)-d.locked);
      begin(d);event='Principal and fee locked';
    }else if(action==='withdraw' && actor===d.agent && at('Locked')){
      event=d.paid?'Agent withdrew · advance restored from bond':'Agent withdrew before starting';
      replace(d);
    }else if(action==='start' && actor===d.agent && at('Locked') && d.started===null){
      d.started=day;d.paid=d.fee/2n;
      d.locked-=d.paid;
      balances.set(actor,available(actor)+d.paid);
      event='Review started · advance paid '+display(d.paid)+' TEST';
    }else if(['release','refund'].includes(action) && d.locked>0n){
      const joint=at('Joint decision');
      requireThat(joint?party:at('Locked')&&actor===d.agent,'Decision not authorized.');
      if(!joint)d.report=decisionReport(d,actor,action,input,day);
      if(joint){
        d.choice={};d.votes[actor]=action;
        if(!parties.every(p=>d.votes[p]===action))return record(d,actor,'Proposed '+action);
      }
      const to=action==='release'?seller:payer;
      balances.set(to,available(to)+d.principal);
      const feeTo=joint?payer:d.agent;
      balances.set(feeTo,available(feeTo)+d.fee-d.paid);
      if(!joint){d.paid=d.fee;unbond(d);}
      d.locked=0n;d.stage=action==='release'?'Released':'Refunded';
      event=d.stage+' · '+(joint?'joint decision, unpaid fee returned':'agent fee paid in full');
    }else throw new Error('Action unavailable for this role or stage.');
    return record(d,actor,event);
  }
  function advance(){
    day++;
    for(const d of deals.values()){
      const cutoff=d.stage==='Locked'&&d.started===null?d.startBy:d.deadline;
      if(terminal.includes(d.stage)||d.stage==='Joint decision'||day<cutoff)continue;
      const event=d.locked?(d.paid?'Decision overdue · advance restored from bond':'Appointment expired · no fee paid'):'Funding window closed';
      if(d.locked)replace(d);else{unbond(d);d.stage='Expired'}
      record(d,'Test clock',event);
    }
  }
  function view(actor){
    const visible=[...deals.values()].reverse().filter(d=>parties.includes(actor)||d.agent===actor);
    const pending=visible.filter(d=>d.agent===actor&&['Agent invited','Locked'].includes(d.stage)).length;
    return structuredClone({day,available:available(actor),deals:visible,pending,
      bonded:visible.reduce((sum,d)=>sum+(actor===d.agent?d.bond:0n),0n),reviewDesk:!parties.includes(actor)&&visible.length>0,
      held:visible.reduce((sum,d)=>sum+(d.locked?(actor===seller?d.principal:actor===payer?d.locked:d.fee-d.paid):0n),0n)});
  }
  return {create,act,view,advance};
}
