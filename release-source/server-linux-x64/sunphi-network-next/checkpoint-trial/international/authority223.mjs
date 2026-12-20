// The independent budget signer and checkpoint are local test controls only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {openSync,closeSync,writeFileSync,readFileSync,fsyncSync,mkdirSync,realpathSync,lstatSync,readdirSync} from 'node:fs';
import {hash,verify,exact} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';
import {contractId,limit} from './policy221.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const test=x=>typeof x==='string'&&/^TEST-[A-Z0-9]{1,12}$/.test(x);
const positive=n=>Number.isSafeInteger(n)&&n>0;
function create(path,data){
 const fd=openSync(path,'wx',0o600);
 try{writeFileSync(fd,JSON.stringify(data));fsyncSync(fd)}finally{closeSync(fd)}
}
function schema(db){
 assert(db.isTransaction);
 db.exec(`CREATE TABLE IF NOT EXISTS ix_limits(k TEXT PRIMARY KEY,rev INTEGER,doc TEXT);
 CREATE TABLE IF NOT EXISTS ix_anchor(id INTEGER PRIMARY KEY,revision INTEGER,head TEXT);
 CREATE TABLE IF NOT EXISTS ix_grants(obligation TEXT PRIMARY KEY,contractProof TEXT)`);
}
function snapshot(db,operator,issuer,n){
 const state=[operator,issuer,n];
 for(const sql of ['SELECT k,rev,doc FROM ix_limits ORDER BY k','SELECT obligation,contract,digest,terms,amount,owner,ref FROM ix_reserved ORDER BY obligation','SELECT obligation,contractProof FROM ix_grants ORDER BY obligation']){
  state.push(hash(db.prepare(sql).all().map(r=>({...r}))));
 }
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ix_dispatch'").get()){
  const rows=db.prepare('SELECT * FROM ix_dispatch ORDER BY obligation').all();
  if(rows.length)state.push(hash(rows.map(x=>({...x}))));
 }
 return hash(state);
}
export function enroll(db,dir,path,issuer,operator){
 schema(db);
 assert(hex(issuer)&&issuer!==operator);
 assert(!db.prepare('SELECT 1 FROM ix_anchor').get()&&!db.prepare('SELECT 1 FROM ix_reserved').get());
 const folder=resolve(path);
 mkdirSync(folder,{mode:0o700});
 const rel=relative(realpathSync(dir),realpathSync(folder));
 assert(isAbsolute(rel)||rel==='..'||rel.startsWith('../')||rel.startsWith('..\\'));
 const head=snapshot(db,operator,issuer,0);
 create(join(dir,'authority.json'),{folder,issuer,operator});
 create(join(folder,'0.json'),{head});
 db.prepare('INSERT INTO ix_anchor VALUES(1,0,?)').run(head);
}
export function guard(db,dir,operator){
 schema(db);
 const file=join(dir,'authority.json');
 assert(lstatSync(file).isFile());
 const config=JSON.parse(readFileSync(file,'utf8'));
 const {issuer,folder}=config;
 assert(config.operator===operator&&hex(issuer)&&lstatSync(folder).isDirectory());
 const a=db.prepare('SELECT * FROM ix_anchor WHERE id=1').get();
 assert(a&&a.head===snapshot(db,operator,issuer,a.revision),'Journal requires review');
 const name=join(folder,a.revision+'.json');
 assert(lstatSync(name).isFile()&&JSON.parse(readFileSync(name,'utf8')).head===a.head);
 assert(coverage(folder,a.revision)==='Consistent','Check the independent checkpoint');
 return {issuer,advance(){
   const n=a.revision+1,head=snapshot(db,operator,issuer,n);
   // A crash between this durable write and COMMIT must stop further reservations.
   create(join(folder,n+'.json'),{head});
   db.prepare('UPDATE ix_anchor SET revision=?,head=? WHERE id=1').run(n,head);
 }};
}
export function validateContract(b){
 exact(b,['scope','operator','payer','supplier','contract','currency','origin','country','kind','limit','stages','start','end','revision','revoked']);
 assert(b.scope==='duebyte/test-budget/v1'&&hex(b.operator)&&b.currency==='USD');
 assert([b.payer,b.supplier,b.contract].every(test)&&b.payer!==b.supplier);
 assert(['CA','US','GB'].includes(b.origin)&&/^[A-Z]{2}$/.test(b.country)&&['contractor','company'].includes(b.kind));
 assert(positive(b.limit)&&b.limit<1e9&&positive(b.start)&&positive(b.end)&&b.start<b.end&&positive(b.revision)&&typeof b.revoked==='boolean');
 assert(Array.isArray(b.stages)&&b.stages.length>0&&b.stages.length<=100);
 const ids=new Set();
 for(const s of b.stages){
  exact(s,['invoice','stage','amount','destinations']);
  assert(test(s.invoice)&&Number.isInteger(s.stage)&&s.stage>=0&&s.stage<=20&&positive(s.amount)&&s.amount<=b.limit);
  const id=s.invoice+':'+s.stage;
  assert(!ids.has(id));ids.add(id);
  assert(Array.isArray(s.destinations)&&s.destinations.length>0&&s.destinations.length<=10&&s.destinations.every(x=>typeof x==='string'&&/^TEST-[A-Z]+-(BANK|CARD)-[AB]$/.test(x)));
 }
}
function coverage(folder,n){
 const files=new Set(readdirSync(folder));
 if(files.has((n+1)+'.json'))return 'Checkpoint ahead';
 if(files.size<n+1)return 'Missing checkpoint';
 for(let i=0;i<=n;i++)if(!files.has(i+'.json')||!lstatSync(join(folder,i+'.json')).isFile())return 'Missing checkpoint';
 return files.size===n+1?'Consistent':'Unexpected checkpoint';
}
// A read-only report is never an authorisation to restore or mint a replacement checkpoint.
export function diagnose(dir,backup){
 const fail=status=>({simulation:true,consistent:false,status,action:'Stop approvals. Preserve both stores and verify independent records.'});
 let db;
 try{
  assert(lstatSync(dir).isDirectory()&&readFileSync(join(dir,'role'),'utf8')==='operator');
  const a=join(dir,'authority.json');
  assert(lstatSync(a).isFile());
  const {folder,operator,issuer}=JSON.parse(readFileSync(a));
  assert(hex(operator)&&hex(issuer)&&operator!==issuer);
  const file=backup??join(dir,'reviews.db');
  assert(lstatSync(file).isFile());
  db=new DatabaseSync(file,{readOnly:true});
  db.exec('PRAGMA query_only=ON; BEGIN');
  const anchor=db.prepare('SELECT * FROM ix_anchor WHERE id=1').get();
  if(!anchor||anchor.head!==snapshot(db,operator,issuer,anchor.revision))return fail('Journal mismatch');
  if(!lstatSync(folder).isDirectory())return fail('Missing checkpoint');
  const status=coverage(folder,anchor.revision);
  if(status!=='Consistent')return fail(status);
  if(JSON.parse(readFileSync(join(folder,anchor.revision+'.json'))).head!==anchor.head)return fail('Checkpoint mismatch');
  return {simulation:true,consistent:true,status,revision:anchor.revision,head:anchor.head,
    reservations:db.prepare('SELECT count(*) n FROM ix_reserved').get().n,
    action:'Verify the independent head and stop the prior writer before supervised recovery.'};
 }catch(e){return fail(e.code==='ENOENT'?'Missing journal or checkpoint':'Unreadable journal or checkpoint')}
 finally{db?.close()}
}
export function register(db,dir,operator,doc){
 const {issuer,advance}=guard(db,dir,operator);
 exact(doc,['body','signer','signature']);
 const b=doc.body;
 validateContract(b);
 assert(b.operator===operator&&isPQOwner(doc.signer)&&hash(doc.signer)===issuer&&verify(b,doc.signature,doc.signer));
 const id=contractId(b),last=db.prepare('SELECT rev,doc FROM ix_limits WHERE k=?').get(id);
 if(last&&hash(JSON.parse(last.doc).body)===hash(b))return;
 assert(b.revision===(last?.rev??0)+1);
 if(last)assert(!JSON.parse(last.doc).body.revoked);
 db.prepare('INSERT OR REPLACE INTO ix_limits VALUES(?,?,?)').run(id,b.revision,JSON.stringify(doc));
 advance();
}
export function approve(db,dir,operator,proof,now){
 const {issuer,advance}=guard(db,dir,operator);
 const {order:o,profile}=proof.body.request,x=o.input;
 assert(!Object.values(profile).some(key=>hash(key)===issuer));
 const found=db.prepare('SELECT doc FROM ix_limits WHERE k=?').get(contractId(x));
 assert(found,'Independent contract required');
 const doc=JSON.parse(found.doc),b=doc.body;
 assert(!b.revoked&&b.start<=o.sent&&now<b.end&&b.limit===limit(x)&&b.origin===x.origin&&b.kind===x.kind&&b.country===x.country);
 const stage=b.stages.find(s=>s.invoice===x.invoice&&s.stage===x.stage);
 assert(stage&&stage.amount===o.quote.debit&&stage.destinations.includes(o.destination.token)&&o.pricing&&x.funding==='direct');
 return obligation=>{
  db.prepare('INSERT INTO ix_grants VALUES(?,?)').run(obligation,hash(doc));
  advance();
 };
}
