import {issuerModes,checkIssuer} from './card-events.mjs';
import {cardIssue} from './card-policy.mjs';
import {selectProcessor,bindToken} from './processors.mjs';
import {examples,destinationFor} from './terms.mjs';
import assert from 'node:assert/strict';
import {FinancialOperatorRegister,decisionType,signDecision,atomic} from '../research/financial-operator-register.mjs';
import * as crypto from '../crypto.mjs';
import {stellarScope,issuer} from './vault.mjs';
import {cardService,takeCardEnrollmentURL} from '../research/payout-card.mjs';
import {createCardVerification} from './card-verification.mjs';
const {hash,verify}=crypto;
export const definitions=Object.freeze({
 mobile:{source:'USDB',target:'PHP',method:'mobile-wallet',country:'PH',origin:'https://wallet.duebyte.invalid',scale:2,fee:75,limit:25000},
 card:{source:'USDB',target:'PHP',method:'card-token',country:'PH',origin:'https://card.duebyte.invalid',scale:2,fee:100,limit:50000},
 cash:{source:'USDC',target:'PHP',method:'cash-pickup',country:'PH',origin:'https://cash.duebyte.invalid',scale:7,fee:10000000,limit:5000000000},
 exchange:{source:'USDB',target:'USDC',method:'stellar-credit',country:'PH',origin:'https://exchange.duebyte.invalid',scale:2,fee:50,limit:50000}
});
export class Registry{
 constructor(db,keys,now){
  this.db=db;this.keys=keys;this.now=now;
  this.policy={company:keys.company.publicKey,network:'duebyte-offline-test-v2',configHash:hash(['test',keys.company.publicKey,issuer])};
  this.operator=keys.operator.publicKey;
  this.base=new FinancialOperatorRegister(db,this.policy);
  db.exec('CREATE TABLE IF NOT EXISTS capabilities(id TEXT PRIMARY KEY, route TEXT, body TEXT, signature TEXT)');
  if(!this.base.latest(this.operator)){
   this.v1('operator',true);this.cardDirections();
   for(const route of Object.keys(definitions))this.toggle(route,true);
  }
  db.exec('CREATE TABLE IF NOT EXISTS places(route TEXT,country TEXT,currency TEXT,body TEXT,signature TEXT,PRIMARY KEY(route,country,currency))');
 }
 setPlace(route,country,currency,enable){
  const {operatorAdmission}=this.scope(route,true);
  destinationFor(route,country,currency);
  assert(typeof enable==='boolean');
  const body={type:'TEST_LOCATION',route,country,currency,enable,operatorAdmission,revision:crypto.hash([this.location(route,country,currency)?.body??null,enable])};
  this.db.prepare('INSERT OR REPLACE INTO places VALUES(?,?,?,?,?)').run(route,country,currency,JSON.stringify(body),this.keys.company.sign(body));
 }
 location(route,country,currency){
  const row=this.db.prepare('SELECT * FROM places WHERE route=? AND country=? AND currency=?').get(route,country,currency);
  if(!row)return null;
  const body=JSON.parse(row.body);
  assert(verify(body,row.signature,this.policy.company)&&body.type==='TEST_LOCATION'&&body.route===route&&body.country===country&&body.currency===currency);
  return {body};
 }
 available(route){
  return (examples[route]??[]).filter(d=>{
   try{this.payout(route,undefined,d.country,d.target);return true}catch{return false}
  });
 }
 cardDirections(missingOnly=false){
  for(const target of new Set(examples.card.map(row=>row.target))){
   const dir='USDB/'+target;
   if(!missingOnly||!this.base.latest(this.operator,dir))this.v1(dir,true);
  }
 }
 v1(direction,enable){
  const operator=this.operator;
  const d={type:decisionType,...this.policy,sender:this.policy.company,operator,direction,
   action:enable?'connect':'disconnect',previous:this.base.latest(operator,direction)?.id??null,
   operatorAdmission:direction==='operator'?null:this.base.latest(operator).id,
   licenceDigest:enable?hash('synthetic licence only'):null,testDigest:enable?hash('synthetic QA only'):null,
   reasonDigest:enable?null:hash('paused in lab'),serviceOrigin:enable&&direction!=='operator'?definitions.card.origin:null,
   validUntil:enable?this.now()+86400:0};
  delete d.company;
  if(enable&&direction!=='operator')d.validUntil=this.base.latest(operator).validUntil;
  return this.base.apply(d,signDecision(d,this.policy,this.keys.company),this.now());
 }
 latest(route){
  const row=this.db.prepare('SELECT * FROM capabilities WHERE route=? ORDER BY rowid DESC LIMIT 1').get(route);
  if(!row)return null;
  const body=JSON.parse(row.body);
  assert(body.route===route&&hash(body)===row.id&&verify(body,row.signature,this.policy.company),'Invalid capability signature');
  return {id:row.id,body};
 }
 scope(route,enable){
  assert(Object.hasOwn(definitions,route),'Unsupported payment method');
  const operator=this.base.latest(this.operator);
  assert(operator?.action==='connect'&&operator.validUntil>this.now(),'Operator is suspended or expired');
  return {type:'DUEBYTE_TEST_CAPABILITY_V2',route,enable,...definitions[route],...this.policy,
   ...(route==='exchange'?{}:{destinations:examples[route]}),
   environment:'simulation',operator:this.operator,operatorAdmission:operator.id,validUntil:operator.validUntil,
   fiatDirection:null,asset:['card','mobile'].includes(route)?null:stellarScope(this.keys.stellar.publicKey())};
 }
 toggle(route,enable){
  const d={...this.scope(route,enable),previous:this.latest(route)?.id??null};
  return this.apply(d,this.keys.company.sign(d));
 }
 apply(d,signature){
  return atomic(this.db,()=>{
   assert(typeof d.enable==='boolean'&&verify(d,signature,this.policy.company),'Management signature required');
   const id=hash(d),prior=this.latest(d.route)?.id??null;
   if(prior===id)return id;
   assert.deepEqual(d,{...this.scope(d.route,d.enable),previous:prior},'Stale or unsupported route');
   this.db.prepare('INSERT INTO capabilities VALUES(?,?,?,?)').run(id,d.route,JSON.stringify(d),signature);
   return id;
  });
 }
 payout(route,amount,country,currency){
  const row=this.require(route,amount);
  if(route==='exchange'){
   assert(country===undefined&&currency===undefined);
   return row;
  }
  const selected=destinationFor(route,country,currency);
  assert(row.body.destinations.some(d=>d.country===selected.country&&d.target===selected.target),'Route paused');
  const place=this.location(route,selected.country,selected.target)?.body;
  if(place)assert(place.enable&&place.operatorAdmission===row.body.operatorAdmission,'Route paused');
  const body={...row.body,country:selected.country,target:selected.target};
  if(route==='card'){
   const dir='USDB/'+selected.target;
   const revision=this.base.active(this.operator,dir,this.now());
   assert(revision&&this.base.latest(this.operator,dir).serviceOrigin===body.origin,'Refresh admission');
   body.fiatDirection=revision.directionAdmission;
  }
  const ref=[row.id,body.country,body.target,body.fiatDirection];
  if(place)ref.push(place.revision);
  return {id:hash(ref),body};
 }
 require(route,amount=undefined){
  const row=this.latest(route);
  assert(row?.body.enable,'Route paused');
  const {previous,...scope}=row.body;
  const current=this.scope(route,true);
  // Validate the previously signed set without adding a new destination.
  if(route==='card'&&scope.fiatDirection)current.fiatDirection=scope.fiatDirection;
  if(current.destinations){
   const listed=scope.destinations;
   assert(Array.isArray(listed)&&listed.every(row=>current.destinations.some(d=>hash(row)===hash(d))),'Refresh admission');
   current.destinations=listed;
  }
  assert.deepEqual(scope,current,'Refresh admission');
  if(amount!==undefined)assert(amount>BigInt(scope.fee)&&amount<=BigInt(scope.limit),'Amount outside test limits');
  return row;
 }
}
// Wire the shipped Home card client to the reference operator contract. No PAN fields.
export function simulatedCards(reg){
 const {keys,operator,policy,db}=reg;
 db.exec('CREATE TABLE IF NOT EXISTS enrollments(id TEXT PRIMARY KEY,context TEXT,mode TEXT)');
 const wallet={key:keys.customer};
 db.exec('CREATE TABLE IF NOT EXISTS card_windows(id TEXT PRIMARY KEY,expires INTEGER NOT NULL)');
 async function call(start,enrollment,country,currency){
  const current=reg.payout('card',undefined,country,currency),origin=current.body.origin,direction='USDB/'+current.body.target;
  if(start){
   const error=cardIssue(selectProcessor(reg).adapter,current.body.country,current.body.target);
   assert(!error,error);
  }
  const item={operator,direction,directionAdmission:current.body.fiatDirection,serviceOrigin:origin};
  const post=createCardVerification({operator,origin,...policy,crypto,now:reg.now,sign:keys.operator.sign,
   admitted:async(op,dir,rev)=>op===operator&&dir===direction&&reg.payout('card',undefined,country,currency).body.fiatDirection===rev,
   processor:{
    async start(context,grant){
     const id=hash([context,grant]);
     db.prepare("INSERT OR IGNORE INTO enrollments VALUES(?,?,'pending')").run(id,hash([context,current.body.country]));
     db.prepare('INSERT OR IGNORE INTO card_windows VALUES(?,?)').run(id,reg.now()+600);
     bindToken({db},id);
      return {enrollment:id,url:origin+'/enroll/'+id};
    },
    async lookup(id,context){
     const row=db.prepare('SELECT * FROM enrollments WHERE id=?').get(id);
     assert(row?.context===hash([context,current.body.country]),'Invalid card owner or direction');
     const until=db.prepare('SELECT expires FROM card_windows WHERE id=?').get(id)?.expires;
     if(!until||until<=reg.now())row.mode='expired';
     if(row.mode==='offline')throw Error('Test processor unavailable');
     return {...context,enrollment:id,checkedAt:reg.now(),status:['eligible','second','wrong-holder','purchases-only',...issuerModes].includes(row.mode)?'completed':row.mode,
      last4:row.mode==='second'?'8531':'4242',accountVerified:true,holderMatched:row.mode!=='wrong-holder',creditEligible:row.mode!=='purchases-only',methodRef:hash(['test-method',id])};
    }
   }});
  const result=await cardService({wallet,item,policy,route:start?'card-start':'card-status',q:{enrollment,password:true},
   post:(_origin,path,data)=>{assert.equal(_origin,origin);return post(path,data)},sign:keys.customer.sign,session:()=>{}});
  if(start)assert.equal(takeCardEnrollmentURL(wallet,result.launch.split('/').pop()),origin+'/enroll/'+result.enrollment);
  if(!start&&result.status==='verified')return checkIssuer(reg,enrollment,result,current.body.country,current.body.target);
  return result;
 }
 db.exec("CREATE TABLE IF NOT EXISTS saved_cards(token TEXT PRIMARY KEY,country TEXT,currency TEXT,last4 TEXT)");
 return {
  save(id,country,currency,last4){
   const row=destinationFor('card',country,currency);
   assert(/^\d{4}$/.test(last4));
   db.prepare('INSERT OR IGNORE INTO saved_cards VALUES(?,?,?,?)').run(id,row.country,row.target,last4);
  },
  list(){
   return db.prepare("SELECT token,country,currency,last4,expires FROM saved_cards JOIN card_windows ON id=token WHERE EXISTS(SELECT 1 FROM token_scope t JOIN card_adapter a USING(adapter,revision) WHERE t.token=saved_cards.token) AND expires>? ORDER BY saved_cards.rowid DESC").all(reg.now());
  },
  forget(token){
   atomic(db,()=>{
    assert.equal(db.prepare("DELETE FROM saved_cards WHERE token=?").run(token).changes,1);
    db.prepare("UPDATE enrollments SET mode='revoked' WHERE id=?").run(token);
    db.prepare("DELETE FROM card_windows WHERE id=?").run(token);
   });
  },
  start:(country,currency)=>call(true,null,country,currency),check:(id,country,currency)=>call(false,id,country,currency),set(id,mode){
  assert(['eligible','second','wrong-holder','purchases-only','offline','revoked','declined','expired',...issuerModes].includes(mode));
  assert.equal(db.prepare('UPDATE enrollments SET mode=? WHERE id=?').run(mode,id).changes,1);
 }};
}
