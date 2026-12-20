// Private escrow rehearsal. The trusted host supplies enrollment, UTC and eligibility.
// No listener, consensus handler, production asset, card collection or remote API.
import assert from 'node:assert/strict';
import {hash,verify,exact} from '../crypto.mjs';
import {checkpoint,receive,confirmReturn,binding,summary,reconcileFloat,liquidity,corridors} from './control231.mjs';
import {available,frozen,exposure,monitor,settle,withdrawal,restoreChecks} from './settlement232.mjs';
import {activate,barred,partition,split} from './schedule232.mjs';
import {change,money,address,due,initial,roles,identity,rules} from './rules229.mjs';
import {authorize,funding} from './paysend230.mjs';
import {reserve,check,offer,matrix,spendable} from './routes229.mjs';

const parties=['Payer','Recipient'],terminal=['Cancelled','Released','Refunded'];
const next=d=>terminal.includes(d.stage)?null:d.stage==='Locked'&&d.started===null?d.startBy:d.proposal?.until??d.deadline;
function actions(d,role){
 const party=parties.includes(role),payer=role==='Payer',agent=role==='Agent',active=role===d.active;
 const buttons=[];
 if(party&&!d.held&&!terminal.includes(d.stage))buttons.push('cancel',...(payer?['renew']:[]));
 if(d.stage==='Nomination'&&role==='Recipient')buttons.push('nominate');
 if(agent&&['Agent invited','Standby consent','Panel consent','Review terms','Ready'].includes(d.stage))buttons.push('quote');
 if(d.stage==='Standby consent'&&role==='Standby')buttons.push('consent');
 if(d.stage==='Panel consent'&&d.panel.includes(role)&&!d.accepted.includes(role))buttons.push('acceptPanel','declinePanel');
 if(d.stage==='Review terms'&&party&&!d.approvals.includes(role))buttons.push('approve');
 if(d.stage==='Ready'&&payer)buttons.push('fund');
 if(d.stage==='Locked'&&active)buttons.push('withdraw',...(d.started===null?['start']:['release','refund']));
 if(d.stage==='Standby review'&&role==='Standby')buttons.push('take');
 if(d.stage==='Final review'&&active)buttons.push('recuse',...(d.started===null?['review']:['release','refund']));
 if(['External review','Resolution required'].includes(d.stage)&&party){
   if(d.proposal)buttons.push(d.votes[role]?'withdrawVote':d.proposal.action);
   else buttons.push('jointRelease','jointRefund',...Object.keys(d.options||{}).map(r=>'invite'+r));
 }
 if(role==='Recipient'&&d.stage==='Released'){
   if(d.available&&!frozen(d))buttons.push('saveBalance');
   if(available(d))buttons.push('request');
 }
 return buttons;
}
const seal=(key,body)=>({body,signature:key.sign(body)});
const valid=(p,key)=>verify(p.body,p.signature,key);
function permit(key,ref,d,role){
 const v=d.revision,expires=next(d)??null;
 return {scope:'invitation229',ref,role,recipient:key,revision:v,actions:actions(d,role),expires,terms:d.terms,
   binding:hash([d.contract,d.amount,d.appointed,d.stage,d.fee,d.approvals,d.votes,d.terms,d.proposal??null,d.round??0,d.options??{}])};
}
function proofData(d){
 const {ref,contract,amount,fee,terms,stage,report,votes,appointed,approvals,advance,completion,recovered,earnedBy,quote}=d;
 return {...(d.plan?{plan:d.plan,agreementTerms:d.agreementTerms}:{}),scope:'TEST/escrow-receipt/4',ref,contract,amount,fee,terms,stage,report:report??null,votes,appointed,approvals,
   ...(d.lockId?{lockId:d.lockId,settlement:d.settlement??null,proposal:d.proposal??null,replacements:d.replacements??[]}:{}),
   advance,completion:completion??0,recovered,earnedBy,quote,rules,revision:d.settledAt??d.revision};
}
export function verifyLock(receipt,pin){
 assert(valid(receipt,pin)&&receipt.body.scope==='TEST/lock-receipt/1');
 const b=receipt.body;
 assert(b.asset==='TEST'&&Number.isSafeInteger(b.principal)&&b.principal>0);
 assert(['Released','Refunded'].includes(b.spent.stage));
 return b;
}
export function verifyCase(proof,pin,current){
 assert(valid(proof,pin)&&proof.body.scope==='TEST/escrow-receipt/4');
 if(!current)return 'Authenticated snapshot';
 assert(valid(current,pin)&&current.body.scope==='TEST/escrow-receipt/4'&&proof.body.ref===current.body.ref);
 return hash(proof.body)===hash(current.body)?'Matches supplied checkpoint':'Different checkpoint';
}
function clock(s,d,now){
 // Replay each boundary in order, even if the host slept across several.
 while(next(d)!=null&&next(d)<=now){
   const r=d.revision;
   s.day=next(d);s.time=s.day;due(s,d);assert(d.revision>r);
 }
 s.time=s.day=now;due(s,d);
}
function view(d,role,invite,op){
 const {ref,stage,fee,terms,revision,active,bonds,approvals,votes}=d;
 const primary=role==='Agent'&&['Agent invited','Standby consent','Panel consent','Review terms','Ready'].includes(stage);
 const assigned=role===active&&!terminal.includes(stage);
 const former=!parties.includes(role)&&!primary&&!assigned&&role!==d.report?.by&&
   (terminal.includes(stage)||d.departed?.[role]||d.used.includes(role)||
    (role==='Agent'&&d.held>0&&stage!=='Scheduled')||(role==='Standby'&&['External review','Final review','Resolution required'].includes(stage)));
 if(assigned&&d.substitute===role&&d.started===null){
   return {ref,stage,fee,revision,active,bond:0,deadline:next(d),invite,todo:[{role,action:'review'}],substitute:role,cap:d.cap};
 }
 if(former){
   return {ref,stage:'Mandate closed',revision,fee,bond:bonds[role]||0,deadline:null,todo:[],
     invite:{actions:[]},history:d.log.filter(row=>row.role===role),
     departure:d.departed?.[role]??null,advance:d.earnedBy===role?d.advance:0,completion:0};
 }
 const todo=roles.flatMap(r=>actions(d,r).filter(a=>!['renew','cancel','withdraw','recuse','declinePanel'].includes(a)&&
   (a!=='quote'||stage==='Agent invited')).map(action=>({role:r,action})));
 const base={ref,stage,fee,terms,revision,active:active??null,deadline:next(d)??null,invite,todo};
 if(!parties.includes(role)&&!assigned&&role!==d.report?.by&&!primary)
   return {...base,bond:bonds[role]||0,procedure:d.procedure};
 const data={...base,proposal:d.proposal??null,options:d.options??{},round:d.round||1,substitute:d.substitute??null,cap:d.cap,amount:d.amount,contract:d.contract,bonds,approvals,votes,advance:d.advance,completion:d.completion??0,
   recovered:d.recovered,report:d.report??null,appointed:d.appointed,quote:d.quote,procedure:d.procedure};
 if(d.contract.schedule)data.plan=d.plan??{total:d.amount,fee:d.fee,rows:split(d,money)};
 if(parties.includes(role)){
   data.proof=seal(op,proofData(d));
   if(d.lockId)data.fundingReceipt=seal(op,{scope:'TEST/funding/1',asset:'TEST',principal:d.amount,
     lock:d.lockId,terms:d.terms,issuer:'DueByte TEST service'});
   if(d.settlement)data.lockReceipt=seal(op,{scope:'TEST/lock-receipt/1',asset:'TEST',principal:d.amount,lock:d.lockId,terms:d.terms,spent:d.settlement});
 }
 if(role==='Recipient'&&stage==='Released'){
   const reserved=frozen(d),saved=d.saved||0;
   // Legacy closed cases have no lock. Link to their signed terms without inventing a funding record.
   const withdrawalLink=d.lockId??hash(['TEST/legacy-case/1',d.ref,d.terms,d.amount]);
   Object.assign(data,{withdrawalLink,available:Math.max(0,d.available-reserved),saved:Math.min(saved,available(d)),
     disputed:reserved,shortfall:Math.max(0,reserved-spendable(d)),
     attempts:d.attempts.map(a=>({...a,receipt:withdrawal(a,withdrawalLink,op)}))});
 }
 return data;
}
function tx(db,fn){
 if(db.isTransaction)return fn();
 db.exec('BEGIN IMMEDIATE');
 try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}
}
export function pilot({db,op,accounts,devices={},reviews={},directory={},eligibility={},connector,statementKey,delays={},utc=()=>Math.floor(Date.now()/1000)}){
 db.exec('CREATE TABLE IF NOT EXISTS pilot229(singleton INTEGER PRIMARY KEY, data TEXT);'+
   'CREATE TABLE IF NOT EXISTS audit229(seq INTEGER PRIMARY KEY, ref TEXT, entry TEXT);'+
   'CREATE TABLE IF NOT EXISTS ack229(id TEXT PRIMARY KEY, owner TEXT, ref TEXT)');
 const at=()=>{const n=utc();assert(Number.isSafeInteger(n)&&n>0);return n};
 function run(packet){
   // Preserve elapsed deadlines even when the requested command rolls back.
   // Embedded hosts commit their own tick before entering the outer transaction.
   if(packet&&!db.isTransaction)run(null);
   return tx(db,()=>{
     const row=db.prepare('SELECT data FROM pilot229 WHERE singleton=1').get();
     const doc=row&&JSON.parse(row.data);
     if(doc)assert(valid(doc,op.publicKey));
     const state=doc?.body??{now:0,seq:0,head:null,balances:{},cases:{},inbox:{}};
     state.funding??=funding();state.controls??={};
     const now=state.now=packet?state.now:Math.max(state.now,at());
     assert(now>0);
     const last=db.prepare('SELECT seq,entry FROM audit229 ORDER BY seq DESC LIMIT 1').get();
     assert(state.seq===(last?.seq??0)&&state.head===(last?hash(JSON.parse(last.entry)):null));
     const audit=(ref,data)=>{
       const entry={seq:++state.seq,previous:state.head,ref,now,data};
       db.prepare('INSERT INTO audit229 VALUES(?,?,?)').run(entry.seq,ref,JSON.stringify(entry));
       state.head=hash(entry);
     };
     state.exclusions??={};state.suspended??={};
     const person=id=>({person:hash(accounts[id].verifiedPerson??accounts[id].key),address:address(accounts[id].key)});
     function context(ids,d){
       const group=d?.plan?.parent??d?.ref;
       const s=initial();s.day=s.time=now;s.directory=directory;s.reviews=reviews;s.suspended=state.suspended;
       s.exclusions=group?(state.exclusions[group]??=[]):[];
       s.people=Object.fromEntries(Object.keys(ids).map(r=>[r,person(ids[r])]));
       for(const [r,id] of Object.entries(ids)){
         const account=accounts[id];assert(account?.role===r);
         s.profiles[r]=account.key;
         s.funds[r]=state.balances[id]??s.funds[r];
       }
       assert(new Set(Object.values(s.profiles)).size===Object.keys(ids).length);
       return s;
     }
     function options(d,ids,s){
       if(d.stage!=='Resolution required')return {};
       const result={};
       for(const role of ['Arbiter','Alternate']){
         const id=ids[role]??Object.keys(accounts).find(k=>accounts[k].role===role);
         if(!id)continue;
         const check={...s,people:{[role]:person(id)},profiles:{[role]:accounts[id].key}};
         if(barred(check,d,role)||Object.values(ids).some(other=>other!==id&&person(other).person===person(id).person))continue;
         const candidate=identity(check,role);
         if(candidate)result[role]=candidate;
       }
       return result;
     }
     function save(ref,ids,s,d,data){
       d.options=options(d,ids,s);
       if(d.stage==='Released')check(d);
       if(terminal.includes(d.stage))d.settledAt??=d.revision;
       for(const [r,id] of Object.entries(ids)){
         assert(Number.isSafeInteger(s.funds[r])&&s.funds[r]>=0);
         state.balances[id]=s.funds[r];
       }
       checkpoint(state,d,ids);
       state.cases[ref]={ids,d};
       state.inbox[ref]=Object.fromEntries(Object.entries(ids).map(([r,id])=>[id,permit(s.profiles[r],ref,d,r)]));
       audit(ref,{data,revision:d.revision,digest:hash(d)});
     }
     for(const [ref,{ids,d}] of Object.entries(state.cases)){
       for(const [role,id] of Object.entries(ids)){
         assert(accounts[id]?.role===role&&accounts[id].key===state.inbox[ref][id].recipient);
       }
       // Derive permissions again after upgrades. Historical signed case snapshots remain unchanged.
       const s=context(ids,d),rev=d.revision;
       activate(s,d,state.cases);clock(s,d,now);
       for(const a of d.attempts){
         const before=hash(a);
         restoreChecks(a);monitor(a,now,delays);
         if(hash(a)!==before){d.revision++;d.log.push({day:now,role:'Clock',event:'Reconciliation check'})}
       }
       const choices=options(d,ids,s);
       if(d.proposal?.mandate&&!terminal.includes(d.stage)&&hash(choices[d.proposal.action.slice(6)]??null)!==hash(d.proposal.mandate)){
          d.proposal=null;d.votes={};d.round=(d.round||1)+1;d.revision++;
          d.log.push({role:'Clock',day:now,event:'Replacement eligibility changed'});
       }
       if(d.revision!==rev||d.held&&!d.lockId||hash(choices)!==hash(d.options??{}))
          save(ref,ids,s,d,{source:'Clock',events:d.log.slice(rev)});
       else for(const [role,id] of Object.entries(ids))state.inbox[ref][id]=permit(accounts[id].key,ref,d,role);
     }
     function commit(){
       db.prepare('INSERT OR REPLACE INTO pilot229 VALUES(1,?)').run(JSON.stringify(seal(op,state)));
     }
     if(!packet){commit();return}
     const {body:b}=packet;
     exact(b,['scope','server','owner','device','ref','action','input','invite','nonce']);
     assert(b.scope==='TEST/client229'&&b.server===op.publicKey&&/^[a-f0-9]{32}$/.test(b.nonce));
     const {owner,device,ref,action,input}=b;
     assert(typeof owner==='string'&&typeof ref==='string'&&typeof action==='string');
     const statement=owner==='Statement';
     const provider=owner==='Connector'||statement;
     if(statement)assert(statementKey&&statementKey!==connector&&statementKey!==op.publicKey&&statementKey===device&&
       !Object.values(accounts).some(a=>a.key===statementKey)&&!Object.values(devices).flat().includes(statementKey));
     const acct=provider?{key:statement?statementKey:connector,role:owner}:Object.hasOwn(accounts,owner)&&accounts[owner];
     assert(acct?.key&&device&&(provider?[acct.key]:devices[owner]??[acct.key]).includes(device)&&valid(packet,device));
     const role=acct.role,id=hash(b);
     const acknowledged=db.prepare('SELECT id FROM ack229 WHERE id=?').get(id);
     const usage=()=>summary(Object.values(state.cases).filter(c=>c.ids.Recipient===owner).flatMap(c=>c.d.attempts),now);
     const eligible={...eligibility[owner]};
     for(const route of ['cash','card'])if(state.controls[route]?.paused)eligible[route]=false;
     const item=state.cases[ref];
     function limits(q){
       const u=usage();
       assert(q.amount<=Math.min(u.attemptLeft,u.payoutLeft,liquidity(state,q.route)));
     }
     let quote=null;
     if(!acknowledged&&action!=='sync'){
       assert(/^DEMO-[A-Z0-9]{1,16}$/.test(ref));
       if(statement&&action==='balance'){
         reconcileFloat(state,input);audit(ref,packet);
       }else if(action==='create'){
         assert(!item&&role==='Payer'&&b.invite===null);
         const {ids,order}=input;
         exact(ids,roles.filter(r=>r!=='Counsel'&&(order.panel.length||!['Arbiter','Alternate'].includes(r))));
         assert(ids.Payer===owner&&Object.values(ids).every(i=>typeof i==='string'&&Object.hasOwn(accounts,i)));
         assert(new Set(Object.values(ids).map(id=>person(id).person)).size===Object.keys(ids).length);
         const s=context(ids);change(s,role,ref,action,order);save(ref,ids,s,s.orders[ref],packet);
       }else{
         assert(item);
         const {ids,d}=item,s=context(ids,d);s.orders[ref]=d;
         const wasSaved=d.saved||0;
         if(provider){
           assert(d.stage==='Released');
           if(statement){
             if(action==='settle')settle(state,d,input,now);
             else {assert(action==='matchReturn');confirmReturn(state,d,input,now)}
           }
           else {assert(action==='event');receive(state,d,input,now)}
           for(const a of d.attempts)monitor(a,now,delays);
         }else{
           const invite=state.inbox[ref][owner];
           assert(ids[role]===owner&&invite&&hash(invite)===hash(b.invite)&&invite.recipient===acct.key);
           assert(invite.actions.includes(action==='preview'?'request':action));
           if(action==='preview'){
             quote=offer(input.route,input.amount,now,eligible,binding(owner,d,input.route));limits(quote);
             assert(quote.amount<=available(d));
             quote.authorization=op.sign({scope:'TEST/quote/231',quote});
           }else if(action==='request'){
             const {authorization,...agreed}=input;
             assert(verify({scope:'TEST/quote/231',quote:agreed},authorization,op.publicKey));
             limits(agreed);assert(agreed.amount<=available(d));
             reserve(d,agreed,now,usage().attempted,eligible,binding(owner,d,agreed.route));
             const attempt=d.attempts.at(-1);
             restoreChecks(attempt);monitor(attempt,now,delays);
             if(input.route==='card')authorize(state.funding,attempt);
           }
           else {
             if(action==='renew')assert(input.panel.length===d.panel.length);
             change(s,role,ref,action,input);
             if(d.substitute&&!ids[d.substitute]){
               const r=d.substitute;
               const actor=Object.keys(accounts).find(id=>accounts[id].role===r);
               assert(actor&&!Object.values(ids).some(id=>accounts[id].key===accounts[actor].key));
               ids[r]=actor;s.funds[r]=state.balances[actor]??0;s.profiles[r]=accounts[actor].key;
             }
           }
         }
         if(!quote){
           if(provider||action==='request'){
             s.funds.Recipient+=(d.saved||0)-wasSaved;
             d.revision++;d.log.push({role,day:now,event:action})}
           if(action==='fund'&&d.contract.schedule){
             const children=partition(d,money);
             for(const part of children){
               assert(part.ref===ref||!state.cases[part.ref]);
               save(part.ref,{...ids},s,part,part.ref===ref?packet:{source:'Partition',agreement:ref});
             }
           }else save(ref,ids,s,d,packet);
         }
       }
       if(!quote)db.prepare('INSERT INTO ack229 VALUES(?,?,?)').run(id,owner,ref);
     }
     commit();
     const cases=provider?[]:Object.entries(state.cases).filter(([,c])=>c.ids[role]===owner)
       .map(([r,c])=>view(c.d,role,state.inbox[r][owner],op));
     const balance=role==='Recipient'?cases.filter(d=>d.stage==='Released').reduce((total,d)=>{
       total.kept+=d.saved;total.released+=d.available;
       for(const a of d.attempts){total.held+=a.held+exposure(a);total.returned+=a.returned}
       return total;
     },{asset:'TEST',kept:0,released:0,held:0,returned:0}):null;
     if(balance)assert(Object.values(state.cases).filter(c=>c.ids.Recipient===owner)
       .reduce((n,c)=>n+(c.d.saved||0),0)===(state.balances[owner]??0));
     // Only the two isolated provider roles may read due status lookups.
     const requests=provider?Object.entries(state.cases).flatMap(([ref,c])=>c.d.attempts
       .filter(a=>a.watch?.query).map(a=>({ref,...a.watch.query}))):[];
     return seal(op,{balance,scope:'TEST/response229',id,now,cases,quote,duplicate:!!acknowledged,requests,
       remaining:balance?usage().attemptLeft:0,totals:balance?usage():null,
       routes:balance?corridors:[],paused:balance?Object.keys(state.controls).filter(k=>state.controls[k].paused):[],
       eligible,limits:matrix});
   });
 }
 return {run,tick:()=>run(null)};
}
