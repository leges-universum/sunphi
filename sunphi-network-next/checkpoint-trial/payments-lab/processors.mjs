// Offline contracts use synthetic tokens only. No network or card data entry.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
export const processors={
 local:{name:'Domestic demo',country:'PH',domestic:true,limit:1500000,step:100},
 global:{name:'International demo',country:'PH',domestic:false,limit:100000000,step:1}
};
export function initCards(l){
 l.provider.exec('CREATE TABLE IF NOT EXISTS card_wire(ref TEXT PRIMARY KEY,adapter TEXT,review TEXT,request TEXT)');
 l.db.exec("CREATE TABLE IF NOT EXISTS card_adapter(slot INTEGER PRIMARY KEY,adapter TEXT,revision INTEGER);INSERT OR IGNORE INTO card_adapter VALUES(1,'global',1);CREATE TABLE IF NOT EXISTS token_scope(token TEXT PRIMARY KEY,adapter TEXT,revision INTEGER)");
}
export function selectProcessor(l,key){
 if(key!==undefined){
  assert(Object.hasOwn(processors,key));
  l.db.prepare('UPDATE card_adapter SET adapter=?,revision=revision+1 WHERE slot=1 AND adapter<>?').run(key,key);
 }
 return {...l.db.prepare('SELECT adapter,revision FROM card_adapter WHERE slot=1').get()};
}
export function bindToken(l,id){
 const {adapter,revision}=selectProcessor(l);
 l.db.prepare('INSERT OR IGNORE INTO token_scope VALUES(?,?,?)').run(id,adapter,revision);
}
export function contract(l,q){
 const {adapter,revision}=selectProcessor(l),r=processors[adapter];
 const scope=l.db.prepare('SELECT * FROM token_scope WHERE token=?').get(q.card.enrollment);
 assert(scope?.adapter===adapter&&scope.revision===revision&&q.cardUntil>l.now(),'Verify your test card again');
 const cross=q.country!==r.country;
 assert(!r.domestic||(!cross&&q.target==='PHP'),'Provider route unavailable');
 assert(BigInt(q.output)<=r.limit&&BigInt(q.output)%BigInt(r.step)===0n,'Check payout limits and increment');
 assert(q.source==='USDB'&&/^[a-f0-9]{64}$/.test(q.card.methodRef)&&q.owner===l.keys.customer.publicKey);
 return {adapter,revision,name:r.name,scope:cross?'Cross-border':'Domestic',currency:q.target,scale:2,
  expires:q.expires,beneficiary:hash([q.owner,q.card.methodRef]),net:q.output,fee:q.fee,debit:q.input,asset:'USDRM'};
}
function message(q){
 const c=q.processor;
 const token=hash([c.adapter,q.card.methodRef]);
 return c.adapter==='local'?{reference:q.providerId,token,pesos:String(BigInt(c.net)/100n),expiry:c.expires}
  :{external_id:q.providerId,recipient:token,currency:c.currency,amount:c.net,scale:c.scale,expires_at:c.expires};
}
export function wire(db,q,create=false){
 if(!q.processor)return;
 const request=JSON.stringify(message(q)),review=hash(q);
 if(create)db.prepare('INSERT OR IGNORE INTO card_wire VALUES(?,?,?,?)').run(q.providerId,q.processor.adapter,review,request);
 const row=db.prepare('SELECT * FROM card_wire WHERE ref=?').get(q.providerId);
 assert(row&&row.adapter===q.processor.adapter&&row.review===review&&row.request===request,'Card request changed');
}
