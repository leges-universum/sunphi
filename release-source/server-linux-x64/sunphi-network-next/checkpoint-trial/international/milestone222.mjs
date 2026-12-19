// Sun·Phi research fixture. All parties use disposable identities, never live accounts.
import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';
import {inspect,scope} from './evidence.mjs';
import {obligationId} from './policy221.mjs';
import {reconcile} from './reconcile.mjs';

export function validate(pack,pins){
 exact(pack,['receipt','records','statement']);
 exact(pins,['profile','buyer','supplier']);
 const status=inspect(pack.receipt,pins.profile);
 const {order,profile}=pack.receipt.body.request;
 const x=order.input;
 assert(order.scope===scope&&x.accepted&&x.stage>0&&x.supplier!==x.payer);
 assert([pins.buyer,pins.supplier].every(k=>isPQOwner(k)&&!Object.values(profile).includes(k)));
 assert.notEqual(pins.buyer,pins.supplier);
 const {records}=pack;
 assert(Array.isArray(records)&&records.length>=2&&records.length<=3);
 let previous=null;
 for(const [i,r] of records.entries()){
  exact(r,['body','signature']);
  const {body}=r;
  exact(body,['scope','order','obligation','action','previous','evidence']);
  assert(body.scope==='sun-phi/test-milestone/v1'&&body.order===status.orderDigest);
  assert(body.obligation===obligationId(x)&&body.previous===previous);
  assert(body.action===['Delivered','Accepted','Disputed'][i]);
  assert(typeof body.evidence==='string'&&/^[a-f0-9]{64}$/.test(body.evidence));
  assert(verify(body,r.signature,i===0?pins.supplier:pins.buyer));
  previous=hash(body);
 }
 const {state}=pack.receipt.body;
 const disputed=records.length===3;
 const line=reconcile([{order,state,review:disputed}],pack.statement).lines[0];
 return {digest:hash(pack),obligation:obligationId(x),order:status.orderDigest,
   disputed,returned:state.returned,phase:state.phase,result:line.result,simulation:true,bankCreditVerified:false};
}

export function remember(db,pack,pins){
 const result=validate(pack,pins);
 db.exec('CREATE TABLE IF NOT EXISTS ix_local_digest(digest TEXT PRIMARY KEY,obligation TEXT,instruction TEXT,hold INTEGER)');
 const hold=result.result!=='Matched'||result.returned>0||result.phase!=='Credited';
 db.prepare('INSERT OR IGNORE INTO ix_local_digest VALUES(?,?,?,?)').run(result.digest,result.obligation,result.order,+hold);
 const prior=db.prepare('SELECT count(distinct instruction) AS attempts,max(hold) AS uncertain FROM ix_local_digest WHERE obligation=?').get(result.obligation);
 return {...result,duplicate:prior.attempts>1,review:!!prior.uncertain||prior.attempts>1};
}
