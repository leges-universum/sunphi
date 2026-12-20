// Private single-milestone rehearsal. The trusted host supplies enrollment, UTC and eligibility.
// No listener, consensus handler, production asset, card collection or remote API.
import assert from 'node:assert/strict';
import {hash,verify,exact} from '../crypto.mjs';
import {change,due,initial,roles,identity,rules} from './rules229.mjs';
import {authorize,funding,record} from './paysend230.mjs';
import {reserve,reconcile,check,offer,matrix,spendable} from './routes229.mjs';

const parties=['Payer','Recipient'],terminal=['Cancelled','Released','Refunded'];
const next=d=>d.stage==='Locked'&&d.started===null?d.startBy:d.deadline;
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
 if(['External review','Resolution required'].includes(d.stage)&&party)buttons.push('jointRelease','jointRefund');
 if(role==='Recipient'&&d.stage==='Released'){
   if(d.available)buttons.push('saveBalance');
   if(spendable(d))buttons.push('request');
 }
 return buttons;
}
const seal=(key,body)=>({body,signature:key.sign(body)});
const valid=(p,key)=>verify(p.body,p.signature,key);
function permit(key,ref,d,role){
 const v=d.revision,expires=next(d)??null;
 return {scope:'invitation229',ref,role,recipient:key,revision:v,actions:actions(d,role),expires,terms:d.terms,
   binding:hash([d.contract,d.amount,d.appointed,d.stage,d.fee,d.approvals,d.votes,d.terms])};
}
function proofData(d){
 const {ref,contract,amount,fee,terms,stage,report,votes,appointed,approvals,advance,completion,recovered,earnedBy,quote}=d;
 return {scope:'TEST/escrow-receipt/4',ref,contract,amount,fee,terms,stage,report:report??null,votes,appointed,approvals,
   advance,completion:completion??0,recovered,earnedBy,quote,rules,revision:d.settledAt??d.revision};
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
    (role==='Agent'&&d.held>0)||(role==='Standby'&&['External review','Final review','Resolution required'].includes(stage)));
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
 const data={...base,amount:d.amount,contract:d.contract,bonds,approvals,votes,advance:d.advance,completion:d.completion??0,
   recovered:d.recovered,report:d.report??null,appointed:d.appointed,quote:d.quote,procedure:d.procedure};
 if(parties.includes(role))data.proof=seal(op,proofData(d));
 if(role==='Recipient'&&stage==='Released')Object.assign(data,{available:d.available,attempts:d.attempts,saved:d.saved||0});
 return data;
}
function tx(db,fn){
 if(db.isTransaction)return fn();
 db.exec('BEGIN IMMEDIATE');
 try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}
}
export function pilot({db,op,accounts,devices={},reviews={},directory={},eligibility={},connector,utc=()=>Math.floor(Date.now()/1000)}){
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
     state.funding??=funding();
     const now=state.now=packet?state.now:Math.max(state.now,at());
     assert(now>0);
     const last=db.prepare('SELECT seq,entry FROM audit229 ORDER BY seq DESC LIMIT 1').get();
     assert(state.seq===(last?.seq??0)&&state.head===(last?hash(JSON.parse(last.entry)):null));
     const audit=(ref,data)=>{
       const entry={seq:++state.seq,previous:state.head,ref,now,data};
       db.prepare('INSERT INTO audit229 VALUES(?,?,?)').run(entry.seq,ref,JSON.stringify(entry));
       state.head=hash(entry);
     };
     function context(ids){
       const s=initial();s.day=s.time=now;s.directory=directory;s.reviews=reviews;
       for(const [r,id] of Object.entries(ids)){
         const account=accounts[id];assert(account?.role===r);
         s.profiles[r]=account.key;
         s.funds[r]=state.balances[id]??s.funds[r];
       }
       assert(new Set(Object.values(s.profiles)).size===Object.keys(ids).length);
       return s;
     }
     function save(ref,ids,s,d,data){
       if(d.stage==='Released')check(d);
       if(terminal.includes(d.stage))d.settledAt??=d.revision;
       for(const [r,id] of Object.entries(ids)){
         assert(Number.isSafeInteger(s.funds[r])&&s.funds[r]>=0);
         state.balances[id]=s.funds[r];
       }
       state.cases[ref]={ids,d};
       state.inbox[ref]=Object.fromEntries(Object.entries(ids).map(([r,id])=>[id,permit(s.profiles[r],ref,d,r)]));
       audit(ref,{data,revision:d.revision,digest:hash(d)});
     }
     for(const [ref,{ids,d}] of Object.entries(state.cases)){
       for(const [role,id] of Object.entries(ids)){
         assert(accounts[id]?.role===role&&accounts[id].key===state.inbox[ref][id].recipient);
       }
       // 229 stored a permission snapshot with no withdrawal action after Keep.
       // Refresh only the recipient's derived permit, without revising a signed case.
       if(d.stage==='Released'&&d.saved>0){
         const current=permit(accounts[ids.Recipient].key,ref,d,'Recipient');
         if(hash(state.inbox[ref][ids.Recipient])!==hash(current))state.inbox[ref][ids.Recipient]=current;
       }
       const s=context(ids),rev=d.revision;clock(s,d,now);
       if(d.revision!==rev)save(ref,ids,s,d,{source:'Clock',events:d.log.slice(rev)});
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
     const provider=owner==='Connector';
     const acct=provider?{key:connector,role:owner}:Object.hasOwn(accounts,owner)&&accounts[owner];
     assert(acct?.key&&device&&(devices[owner]??[acct.key]).includes(device)&&valid(packet,device));
     const role=acct.role,id=hash(b);
     const acknowledged=db.prepare('SELECT id FROM ack229 WHERE id=?').get(id);
     const used=()=>Object.values(state.cases).filter(c=>c.ids.Recipient===owner)
       .flatMap(c=>c.d.attempts).filter(a=>a.time>now-86400).reduce((n,a)=>n+a.quote.amount,0);
     const eligible=eligibility[owner]??{};
     const item=state.cases[ref];
     let quote=null;
     if(!acknowledged&&action!=='sync'){
       assert(/^DEMO-[A-Z0-9]{1,16}$/.test(ref));
       if(action==='create'){
         assert(!item&&role==='Payer'&&b.invite===null);
         const {ids,order}=input;
         exact(ids,roles.filter(r=>r!=='Counsel'&&(order.panel.length||!['Arbiter','Alternate'].includes(r))));
         assert(ids.Payer===owner&&Object.values(ids).every(i=>typeof i==='string'&&Object.hasOwn(accounts,i)));
         const s=context(ids);change(s,role,ref,action,order);save(ref,ids,s,s.orders[ref],packet);
       }else{
         assert(item);
         const {ids,d}=item,s=context(ids);s.orders[ref]=d;
         const wasSaved=d.saved||0;
         if(provider){
           assert(action==='event'&&d.stage==='Released');
           const a=reconcile(d,input);
           if(a&&a.quote.route==='card'&&state.funding.orders[a.id])record(state.funding,a,input,now);
         }else{
           const invite=state.inbox[ref][owner];
           assert(ids[role]===owner&&invite&&hash(invite)===hash(b.invite)&&invite.recipient===acct.key);
           assert(invite.actions.includes(action==='preview'?'request':action));
           if(action==='preview'){
             quote=offer(input.route,input.amount,now,eligible);
             assert(quote.amount<=spendable(d)&&quote.amount+used()<=matrix[quote.route].limit);
           }else if(action==='request'){
             reserve(d,input,now,used(),eligible);
             if(input.route==='card')authorize(state.funding,d.attempts.at(-1));
           }
           else {
             if(action==='renew')assert(input.panel.length===d.panel.length);
             change(s,role,ref,action,input);
           }
         }
         if(!quote){
           if(provider||action==='request'){
             s.funds.Recipient+=(d.saved||0)-wasSaved;
             d.revision++;d.log.push({role,day:now,event:action})}
           save(ref,ids,s,d,packet);
         }
       }
       if(!quote)db.prepare('INSERT INTO ack229 VALUES(?,?,?)').run(id,owner,ref);
     }
     commit();
     const cases=provider?[]:Object.entries(state.cases).filter(([,c])=>c.ids[role]===owner)
       .map(([r,c])=>view(c.d,role,state.inbox[r][owner],op));
     const balance=role==='Recipient'?cases.filter(d=>d.stage==='Released').reduce((total,d)=>{
       total.kept+=d.saved;total.released+=d.available;
       for(const a of d.attempts){total.held+=a.held;total.returned+=a.returned}
       return total;
     },{asset:'TEST',kept:0,released:0,held:0,returned:0}):null;
     if(balance)assert(balance.kept===(state.balances[owner]??0));
     return seal(op,{balance,scope:'TEST/response229',id,now,cases,quote,duplicate:!!acknowledged,
       remaining:role==='Recipient'?Math.max(0,500000-used()):0,eligible,limits:matrix});
   });
 }
 return {run,tick:()=>run(null)};
}
