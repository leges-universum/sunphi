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
export function profile(p){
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
 assert(rule?.route==='card'&&rule.kind==='personal'&&p.version>(rule.checkRevision??1),'Stale payer profile');
 desk.revise(key,{payer:p,checks:p.level});
}
