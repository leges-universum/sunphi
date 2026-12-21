import assert from 'node:assert/strict';
export function retentionDeadline(until,now=Date.now()){
 assert(Number.isSafeInteger(until)&&until>now);
 return until;
}
export function held(record,now=Date.now()){
 return !!record?.hold&&(!Number.isSafeInteger(record.holdUntil)||record.holdUntil>now);
}
// Each custodian must attest to a copy individually. Missing evidence remains outstanding.
export function outstanding(record,now=Date.now()){
 assert(record&&Number.isSafeInteger(record.closed)&&record.closed>0);
 if(held(record,now)||record.closed+90*86400000>now)return ['retention'];
 return ['wallet','quarantine','relay','vault','offline'].filter(role=>{
  const stamp=record.disposal?.[role];
  return !Number.isSafeInteger(stamp)||stamp<Math.max(record.closed+90*86400000,record.holdUntil??0)||stamp>now;
 });
}
