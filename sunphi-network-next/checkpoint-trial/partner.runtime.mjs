// Sandbox message boundary. Never start a hosted session or send a payout.
import assert from 'node:assert/strict';
import {verify as verifyRaw} from 'node:crypto';
import {hash,verify} from './crypto.mjs';
import {atomic} from './cost-plan.mjs';
import {paysendNotice} from './payout.mjs';
function stable(v){
 if(Array.isArray(v))return '['+v.map(stable).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
 if(typeof v==='number')assert(Number.isFinite(v));
 return JSON.stringify(v);
}
function minor(s){
 assert(typeof s==='string'&&/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(s));
 const [a,b='']=s.split('.');
 return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
}
export function mapAssets(routes,assets){
 const code={1:'ETH',8453:'BASE',43114:'AVAX',137:'MATIC'};
 return routes.flatMap(r=>{
  const rows=assets.filter(x=>x.chain===code[r.chainId]&&x.symbol===r.asset&&x.decimals===r.decimals&&x.address?.toLowerCase()===r.token&&x.enabled===true&&!x.hidden);
  return rows.length===1?[{route:r.id,symbol:code[r.chainId]+'_'+r.asset,authorized:false}]:[];
 });
}
export function verifiedNotice(provider,raw,signature,key){
 assert(typeof raw==='string'&&Buffer.byteLength(raw)<=65536);
 if(provider==='paysend')return paysendNotice(raw,signature,key);
 assert(provider==='ramp'&&typeof signature==='string'&&signature.length<=256);
 const event=JSON.parse(raw),sig=Buffer.from(signature,'base64');
 assert(sig.toString('base64')===signature&&key.type==='public'&&key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails.namedCurve==='secp256k1');
 assert(verifyRaw('sha256',Buffer.from(stable(event)),key,sig));
 assert(event.mode==='OFFRAMP'&&['CREATED','RELEASED','EXPIRED'].includes(event.type));
 const {id,crypto,fiat}=event.payload;
 assert(typeof id==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(id)&&atomic(crypto.amount)>0n);
 const a=crypto.assetInfo;
 return {transaction:id,amount:crypto.amount,token:a.address.toLowerCase(),symbol:a.chain+'_'+a.symbol,decimals:a.decimals,
  currency:fiat.currencySymbol,net:String(minor(fiat.amount)),digest:hash(stable(event)),action:'Reconcile'};
}
export function confirmSession(db,envelope,key,now){
 const b=envelope.body;
 assert(verify(b,envelope.signature,key)&&b.scope==='DueByte/sandbox-session/1');
 const row=db.prepare('SELECT o.*,h.quote,h.expires FROM orders o JOIN holds h USING(invoice) WHERE invoice=?').get(b.invoice);
 const dispatch=db.prepare('SELECT * FROM dispatch WHERE invoice=?').get(b.invoice);
 assert(row&&dispatch&&dispatch.partnerKey===key&&dispatch.sent!==null&&dispatch.sent<=b.at&&b.at<row.expires);
 assert(dispatch.accepted===null||dispatch.accepted===b.at);
 assert(row&&row.status==='Reserved'&&b.quote===row.quote&&b.provider===row.provider&&b.funding===row.funding);
 assert(typeof b.partnerId==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(b.partnerId)&&row.created<=b.at&&b.at<=now);
 assert(!row.partnerId||row.partnerId===b.partnerId);
 db.exec('CREATE UNIQUE INDEX IF NOT EXISTS unique_session ON orders(provider,partnerId)');
 db.prepare('UPDATE orders SET partnerId=? WHERE invoice=?').run(b.partnerId,b.invoice);
 db.prepare('UPDATE dispatch SET accepted=? WHERE invoice=?').run(b.at,b.invoice);
 return {invoice:b.invoice,session:b.partnerId,paymentsEnabled:false};
}
export function inbox(db,provider,notice){
 const row=db.prepare('SELECT o.*,h.net,h.currency,h.symbol,h.token,h.decimals FROM orders o JOIN holds h USING(invoice) WHERE provider=? AND partnerId=?').get(provider,notice.transaction);
 assert(row);
 if(provider==='paysend')assert(row.invoice===notice.invoice);
 else for(const k of ['amount','net','currency','symbol','token','decimals'])assert.equal(row[k],notice[k]);
 db.exec('CREATE TABLE IF NOT EXISTS events(digest TEXT PRIMARY KEY, invoice TEXT, action TEXT)');
 const result=db.prepare('INSERT OR IGNORE INTO events VALUES(?,?,?)').run(notice.digest,row.invoice,notice.action);
 return {invoice:row.invoice,action:result.changes?notice.action:'Duplicate',status:row.status};
}
