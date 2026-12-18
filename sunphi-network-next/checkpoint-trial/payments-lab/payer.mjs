// Versioned, synthetic payer discovery. Profiles contain field names only.
import assert from 'node:assert/strict';
const names=['Cardholder match','Incoming credits','Test identity','Personal transfer purpose','Test address','Test occupation'];
const variants={
 standard:{groups:[[0,1]],outcome:'match'},
 enhanced:{groups:[[0,1,2,3],[0,1,2,4]],outcome:'match'},
 alternate:{groups:[[0,1,5],[0,1,2,4]],outcome:'match'},
 blocked:{groups:[[0,1]],outcome:'blocked'},
 mismatch:{groups:[[0,1]],outcome:'mismatch'},
 unavailable:{groups:[[0,1]],outcome:'unavailable'}
};
export function discovery(level,version,max=100000000){
 assert(Object.hasOwn(variants,level));
 const {groups,outcome}=variants[level];
 return {version,level,hosted:level!=='unavailable',outcome,min:1,max,
  groups:groups.map(group=>group.map(i=>names[i]))};
}
// Offline catalogue samples. Import only field names, never beneficiary values.
const samples={
 'partner-token':{},'partner-fields':{identifiers:[['card_number']]},
 'partner-origin':{origin:'GB'},'partner-expired':{lifetime:0},
 'partner-missing':{verification:'unknown'},'partner-gb':{origin:'GB'},'partner-no-limit':{max:null}
};
export function samplePayer(level,rule,version,now){
 assert(Object.hasOwn(samples,level)&&rule.route==='card');
 const raw={service:'card',origin:'PH',country:rule.country,currency:rule.currency,verification:'hosted-token',
  identifiers:[['card_number'],['hosted_token']],groups:[[0,1,2,5],[0,1,2,3]],min:100,max:150000,lifetime:3600,...samples[level]};
 return importPayer(raw,rule,version,now,level==='partner-gb'?'gb-demo':undefined);
}
// Preverified test fixtures. The partner payload cannot select its own sender.
const senders={'ph-demo':{country:'PH'},'gb-demo':{country:'GB',destination:'CA',currency:'CAD'}};
export function importPayer(data,rule,version,now,sender){
 const name=sender??'ph-demo';
 assert(Object.hasOwn(senders,name));
 const verified=senders[name];
 const {service,origin,country,currency,verification,identifiers,groups,min,max,lifetime}=data;
 assert.deepEqual(data,{service,origin,country,currency,verification,identifiers,groups,min,max,lifetime});
 assert(rule.route==='card'&&rule.kind==='personal'&&country===rule.country&&currency===rule.currency&&
  /^[A-Z]{2}$/.test(country)&&/^[A-Z]{3}$/.test(currency)&&/^[A-Z]{2}$/.test(origin));
 assert([min,lifetime,now,version].every(Number.isSafeInteger)&&version>0&&now>0&&lifetime>=0&&lifetime<=86400&&min>=1&&min<=100000000&&(max===null||Number.isSafeInteger(max)&&min<=max&&max<=100000000));
 const valid=(list,allowed)=>Array.isArray(list)&&list.length>0&&list.length<=8&&list.every(g=>
  Array.isArray(g)&&g.length>0&&g.length<=8&&new Set(g).size===g.length&&g.every(allowed));
 assert(valid(identifiers,v=>['hosted_token','card_number'].includes(v))&&
  valid(groups,i=>Number.isInteger(i)&&i>=0&&i<names.length));
 assert(['card','bank'].includes(service)&&['unknown','hosted-token'].includes(verification));
 const fields=groups.find(g=>g.includes(0)&&g.includes(1)&&!g.includes(5));
 const reason=service!=='card'?'Card service unavailable':origin!==verified.country?'Unsupported test sending country':
  verified.destination&&(country!==verified.destination||currency!==verified.currency)?'Sending profile does not support this destination':
  max===null?'Payout limit missing. Refresh the test catalogue.':
  verification!=='hosted-token'?'Hosted verification unavailable':
  !identifiers.some(g=>g.length===1&&g[0]==='hosted_token')?'Partner requires an unsupported card identifier':
  !fields?'Unsupported verification requirements':'';
 return {level:'partner',...(sender?{sender}:{}),version,min,max,reason,expires:now+lifetime,loaded:now,source:data};
}
export function profile(p){ 
 if(p.level==='partner'){
  assert.deepEqual(p,importPayer(p.source,{route:'card',kind:'personal',country:p.source.country,currency:p.source.currency},p.version,p.loaded,p.sender));
  const g=p.source.groups.find(g=>g.includes(0)&&g.includes(1)&&!g.includes(5));
  return {allowed:!p.reason,level:p.level,revision:p.version,fields:p.reason?[]:g.map(i=>names[i]),outcome:p.reason?'unavailable':'match'};
 }
 // Reject arbitrary properties, field values, unrecognised tiers and weakened checks.
 assert(Number.isSafeInteger(p.version)&&p.version>0&&Number.isSafeInteger(p.max)&&p.max>=1&&p.max<=100000000);
 assert.deepEqual(p,discovery(p.level,p.version,p.max));
 const fields=p.groups.find(g=>g.every(field=>names.slice(0,5).includes(field)));
 return {allowed:p.hosted&&p.outcome==='match'&&!!fields,level:p.level,revision:p.version,
  fields:p.hosted&&fields?fields:[],outcome:p.outcome};
}
export function install(desk,key,p){
 profile(p);
 const rule=desk.list().find(r=>r.k===key);
 if(p.level==='partner')assert(p.source.country===rule.country&&p.source.currency===rule.currency);
 assert(rule?.route==='card'&&rule.kind==='personal'&&p.version>(rule.checkRevision??1),'Stale payer profile');
 desk.revise(key,{payer:p,checks:p.level});
}
