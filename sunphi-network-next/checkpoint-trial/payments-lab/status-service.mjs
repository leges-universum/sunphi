import {observe} from './moneygram.mjs';
import {latest,reconcileSnapshot} from './snapshots.mjs';
// The test provider is reachable only on an ephemeral loopback port.
// It has its own journal. The caller never supplies a URL or a destination host.
import {createServer, get} from 'node:http';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';

const local='127.0.0.1';
const absent='Uncertain dispatch. Restore provider evidence.';
const conflict='Conflicting status evidence';
export const silent=new Set(['funds_received','quote_expired','refund_pending','refund_requested','refund_mgi_pending','refund_mgi_success','refund_failed']);
export function setupStatus(db){
 db.exec('CREATE TABLE IF NOT EXISTS declined(external TEXT PRIMARY KEY, body TEXT, sig TEXT)');
}
function path(q){
 assert(/^[0-9a-f]{64}$/.test(q.providerId));
 return q.route==='cash'?'/v1/transactions/'+q.providerId+'/status?sync=true':'/v2/money-transfer/transactions/ext-'+q.providerId;
}
function lookup(db,ref,cash){
 const link=cash?db.prepare('SELECT orderId,mgi FROM relay_sessions WHERE id=?').get(ref)
   :db.prepare('SELECT orderId,destination FROM channel_refs WHERE external=?').get(ref);
 const declined=db.prepare('SELECT body,sig FROM declined WHERE external=?').get(ref);
 if(!link)return declined?{declined}:{unknown:true};
 const rows=db.prepare('SELECT version,body,sig FROM events WHERE id=? ORDER BY version').all(link.orderId);
 const current=cash?db.prepare('SELECT body,sig FROM ramp_current WHERE id=?').get(link.orderId):null;
 return {link,rows,declined,current,...latest(db,link.orderId)};
}
function request(port,url,token){
 return new Promise((ok,fail)=>{
  const req=get({hostname:local,port,path:url,agent:false,headers:{authorization:'Bearer '+token}},r=>{
   let body='';
   r.setEncoding('utf8');
   r.on('error',fail);
   r.on('data',x=>{body+=x;if(body.length>4194304)req.destroy(Error(conflict))});
   r.on('end',()=>{
    if(r.statusCode===429){
      const seconds=Number(r.headers['retry-after']);
      return fail(Object.assign(Error('Operator rate limit'),{retryAfter:Number.isSafeInteger(seconds)&&seconds>0?seconds:60}));
     }
     if(r.statusCode!==200)return fail(Error(absent));
    try{ok(JSON.parse(body))}catch{fail(Error(conflict))}
   });
  });
  req.on('error',fail);
  req.setTimeout(1500,()=>req.destroy(Error(absent)));
 });
}
async function query(db,q,failures){
 const url=path(q),token=randomBytes(32).toString('hex');
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'||req.url!==url||req.headers.host!==local+':'+server.address().port||req.headers.authorization!=='Bearer '+token){
   res.writeHead(403);return res.end();
  }
  try{
   if(failures?.status===429){
    res.writeHead(429,{'Retry-After':String(failures.seconds)});res.end();return;
   }
   if(failures-->0)throw Error();
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify(lookup(db,q.providerId,q.route==='cash')));
  }catch{res.writeHead(503);res.end()}
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,local,ok)});
 try{
  for(let n=0;n<3;n++){
   try{return await request(server.address().port,url,token)}
   catch(e){if(n===2||e.retryAfter||e.message===conflict)throw e;await delay(30*2**n)}
  }
 }finally{server.close();server.closeAllConnections()}
}
function refusal(lab,o){
 return JSON.stringify({type:'SIMULATED_FINAL_NON_ACCEPTANCE',...lab.binding(o)});
}
// This is a provider-side fixture, never an inference from a timeout or an empty response.
export function declineFixture(lab,o){
 const db=lab.provider;
 assert(o.state==='reserved'&&o.q.policy&&lab.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(o.id));
 assert(lookup(db,o.q.providerId,o.q.route==='cash').unknown);
 for(const table of ['events','dispatch'])assert(!db.prepare('SELECT 1 FROM '+table+' WHERE id=?').get(o.id));
 if(o.q.route==='card')lab.desk.checkCard(o.q);
 const body=refusal(lab,o);
 db.prepare('INSERT INTO declined VALUES(?,?,?)').run(o.q.providerId,body,Buffer.from(lab.keys.provider.sign(Buffer.from(body))).toString('base64'));
}
export async function status(lab,o,failures=0){
 const result=await query(lab.provider,o.q,failures);
 const verify=r=>lab.keys.provider.verify(Buffer.from(r.body),Buffer.from(r.sig,'base64'));
 if(result.unknown)throw Error(absent);
 if(result.declined){
  assert(!result.link&&result.declined.body===refusal(lab,o)&&verify(result.declined),conflict);
  return null;
 }
 const {link}=result;
 if(result.current){
  assert(link.orderId===o.id&&link.mgi===o.q.mgiTransactionId,conflict);
  assert(observe(lab,o,result.current),conflict);
  const r=JSON.parse(result.current.body),s=result.snapshot;
  if(s){
   const x=JSON.parse(s.body);
   assert(verify(s)&&x.revision===r.stamp&&(x.status==='submitted'?'awaiting_funds':x.status)===r.payload.status,conflict);
  }
  if(!s&&!result.rows.length)throw Error('Missing earlier payment evidence');
 }
 const rows=reconcileSnapshot(lab,o,result,verify);
 assert(link.orderId===o.id&&(o.q.route==='cash'?link.mgi===o.q.mgiTransactionId:link.destination===o.q.to),conflict);
 assert(rows.length&&rows.length>=o.version,conflict);
 const binding=hash(lab.binding(o));
 for(const [i,r] of rows.entries()){
  const {version,state,operation,credit,...b}=JSON.parse(r.body);
  assert(r.version===i+1&&version===r.version&&hash(b)===binding&&verify(r),conflict);
  if(!i)assert(state==='submitted',conflict);
  if(version<=o.version)assert.equal(lab.db.prepare('SELECT body FROM history WHERE id=? AND version=?').get(o.id,version)?.body,r.body,conflict);
 }
 return rows;
}
