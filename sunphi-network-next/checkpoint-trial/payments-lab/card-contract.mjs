// Private payer contract rehearsal. No request leaves the synthetic provider database.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {profile} from './payer.mjs';
import {fiatDigits,fitsPayout} from './amounts.mjs';
const issue='Check the original card payout first';
// Funding is quoted independently of the customer debit. A separate synthetic
// FX fixture may specify funding minor units per beneficiary minor unit.
export function fundingLeg(q,fx){
 const f=q.funding;
 assert(f.adapter===q.processor.adapter&&f.scale===fiatDigits(f.currency),issue);
 if(!fx){
  assert(f.currency===q.target,issue);
  return {currency:f.currency,pool:f.id,amount:q.output,scale:f.scale};
 }
 assert(fx.source===q.target&&fx.target===f.currency&&f.currency!==q.target&&
  [fx.numerator,fx.denominator].every(v=>Number.isSafeInteger(v)&&v>0),issue);
 const d=BigInt(fx.denominator),n=(BigInt(q.output)*BigInt(fx.numerator)+d-1n)/d;
 assert(n>0n&&n<=100000000n,issue);
 return {currency:f.currency,pool:f.id,amount:String(n),scale:f.scale,fx};
}
export function payerQuote(q,method='hosted-token'){
 const rule=q.policy,c=q.processor;
 const verified=rule.payer?profile(rule.payer):{allowed:true,fields:q.verification.fields};
 assert(q.environment==='simulation'&&q.route==='card'&&verified.allowed&&
  method==='hosted-token'&&q.card.facts&&q.card.facts.expires>=q.expires,issue);
 assert(fitsPayout(q.target,q.output,rule)&&verified.fields.length&&
  q.card.methodRef&&c.beneficiary===hash([q.owner,q.card.methodRef])&&
  q.verification.fields.every(field=>verified.fields.includes(field)),issue);
 const token=hash([c.adapter,q.card.methodRef]);
 const payer={...(rule.payer?.sender?{sender:rule.payer.sender,origin:rule.payer.source.origin}:{}),country:q.country,currency:q.target,version:rule.revision,operator:rule.operator,
  fields:verified.fields,method,beneficiary:hash([q.owner,token])};
 const amounts={customer:{asset:'USDRM',debit:q.input,fee:q.fee},
  funding:fundingLeg(q,q.fundingFX),
  beneficiary:{currency:q.target,amount:q.output}};
 return {external_id:q.providerId,quotation_id:hash([payer,amounts,q.providerId,q.expires]),payer,amounts,expires:q.expires};
}
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS card_instructions(external TEXT PRIMARY KEY,quotation TEXT UNIQUE,review TEXT UNIQUE,phase TEXT,paid INTEGER,returned INTEGER,ver INTEGER)");
}
function get(db,q){
 init(db);
 const r=db.prepare('SELECT * FROM card_instructions WHERE external=?').get(q.providerId);
 assert(r&&r.review===hash(q)&&r.quotation===q.cardPlan.quotation_id,issue);
 return r;
}
export function createInstruction(db,q){
 init(db);
 assert.deepEqual(payerQuote(q),q.cardPlan,issue);
 db.prepare("INSERT OR IGNORE INTO card_instructions VALUES(?,?,?,'created',0,0,0)").run(q.providerId,q.cardPlan.quotation_id,hash(q));
 return get(db,q);
}
export function confirmInstruction(db,q){
 const row=get(db,q);
 assert(row.phase!=='cancelled',issue);
 if(row.phase!=='created')return row;
 db.prepare("UPDATE card_instructions SET phase='confirmed' WHERE external=? AND phase='created'").run(q.providerId);
 return get(db,q);
}
export function cancelInstruction(db,q){
 const row=get(db,q);
 assert(['created','cancelled'].includes(row.phase),issue);
 db.prepare("UPDATE card_instructions SET phase='cancelled' WHERE external=?").run(q.providerId);
}
export function checkFunding(q,line){
 const leg=fundingLeg(q,q.fundingFX);
 assert.deepEqual(leg,q.cardPlan.amounts.funding,issue);
 assert.deepEqual(line,leg,issue);
}
export function recordSettlement(db,q,event,line){
 const r=get(db,q);
 assert(!['created','cancelled'].includes(r.phase)&&event.version===r.ver+1&&event.providerId===r.external,issue);
 checkFunding(q,line.funding);
 assert(line.currency===q.target&&line.amount===q.output&&
  line.returned>=r.returned&&line.returned<=line.paid&&line.paid<=Number(q.output),issue);
 db.prepare('UPDATE card_instructions SET phase=?,paid=?,returned=?,ver=? WHERE external=?').run(event.state,line.paid,line.returned,event.version,r.external);
}
export function inspectInstruction(db,q,phase){
 const row=get(db,q);
 assert(row.phase===phase,issue);
 const line=JSON.parse(db.prepare("SELECT entry FROM statement WHERE id=? AND ver=?").get(hash(q),row.ver).entry);
 checkFunding(q,line.funding);
 assert(line.external===row.external&&line.currency===q.target&&line.amount===q.output&&line.state===phase&&
  line.paid===row.paid&&line.returned===row.returned,issue);
 return row;
}
