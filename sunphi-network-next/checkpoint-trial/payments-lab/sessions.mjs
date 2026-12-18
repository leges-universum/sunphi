// Local IPC service. Each process signs one scoped test grant. The desktop pins
// its public key from the private pipe, never from the frame or a return URL.
import {generateKeyPairSync,randomBytes,sign,verify,createPublicKey} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
const origin='https://cash.duebyte.invalid';
const expired='Screen expired. Open a new test screen.';
function scope(l,q,message,transport){
 assert(q.owner===l.keys.customer.publicKey&&q.stellar.address===l.keys.stellar.publicKey()&&q.origin===origin&&
  q.route==='cash'&&q.environment==='simulation'&&['embedded','browser'].includes(transport));
 const view=message.type==='TEST_VIEW_ONLY';
 assert(message.order===hash(q)&&(view||message.type==='RAMPS_SIGN_TRANSACTION'));
 return {origin,transport,mode:view?'view':'review',request:hash(message),wallet:q.stellar.address,
  customer:q.owner,session:q.providerId,transaction:q.mgiTransactionId,order:message.order};
}
export class SessionService{
 clear(){this.active=null}
 issue(l,q,message,transport='embedded'){
  this.clear();
  const fields=scope(l,q,message,transport);
  const grant={...fields,until:Math.min(l.now()+60,fields.mode==='view'?Infinity:q.expires),nonce:randomBytes(24).toString('hex')};
  const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--local-session'],{
   windowsHide:true,timeout:8000,maxBuffer:8192,input:JSON.stringify(grant),encoding:'utf8',
   env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
  assert(r.status===0,'Status service unavailable');
  const {key,signature}=JSON.parse(r.stdout);
  this.active={key:createPublicKey(key),grant};
  return {...message,attestation:{grant,signature}};
 }
 consume(l,q,response,transport='embedded'){
  const pin=this.active;this.clear();
  const {attestation,...message}=response;
  assert(pin&&attestation&&pin.grant.until>l.now(),expired);
  const {grant,signature}=attestation;
  assert.deepEqual(grant,pin.grant,expired);
  assert(verify(null,Buffer.from(JSON.stringify(grant)),pin.key,Buffer.from(signature,'base64')),expired);
  const {nonce,until,...fields}=grant;
  assert.deepEqual(fields,scope(l,q,message,transport),expired);
  return message;
 }
}
if(import.meta.main&&process.argv[2]==='--local-session'){
 const raw=readFileSync(0);
 assert(raw.length<4096&&JSON.parse(raw).origin===origin);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 process.stdout.write(JSON.stringify({key:publicKey.export({format:'pem',type:'spki'}),signature:sign(null,raw,privateKey).toString('base64')}));
}
