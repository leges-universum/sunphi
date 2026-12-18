// Settlement evidence for the offline test operator. All amounts use atomic units.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {units} from './vault.mjs';

export function setup(db,provider){
 db.exec(`CREATE TABLE IF NOT EXISTS credits(orderId TEXT PRIMARY KEY,tx TEXT,op INTEGER,UNIQUE(tx,op));
  CREATE TABLE IF NOT EXISTS reversals(orderId TEXT,revision INTEGER,reference TEXT UNIQUE,amount TEXT,retained TEXT,PRIMARY KEY(orderId,revision));
  CREATE TABLE IF NOT EXISTS deposits(orderId TEXT PRIMARY KEY,tx TEXT UNIQUE,started INTEGER);
  CREATE TABLE IF NOT EXISTS mobile(id TEXT PRIMARY KEY,owner TEXT,expires INTEGER,active INTEGER);`);
 provider.exec(`CREATE TABLE IF NOT EXISTS ledger_fixture(tx TEXT,op INTEGER,result TEXT,PRIMARY KEY(tx,op));
  CREATE TABLE IF NOT EXISTS channel_refs(external TEXT PRIMARY KEY,orderId TEXT UNIQUE,destination TEXT);
  CREATE TABLE IF NOT EXISTS relay_sessions(id TEXT PRIMARY KEY,mgi TEXT UNIQUE,orderId TEXT UNIQUE,widget TEXT,signer TEXT);
  CREATE TABLE IF NOT EXISTS notices(id TEXT,version INTEGER,header TEXT,raw BLOB,arrived INTEGER,PRIMARY KEY(id,version));
  CREATE TABLE IF NOT EXISTS confirmed(id TEXT,version INTEGER,digest TEXT,PRIMARY KEY(id,version));`);
}
export function recordCredit(provider,order,tx,op=0){
 const {q,id}=order;
 const result={tx,op,order:id,network:q.stellar.network,issuer:q.stellar.issuer,asset:'USDC',
  recipient:q.to,amount:q.output,success:true,type:'payment'};
 provider.prepare('INSERT INTO ledger_fixture VALUES(?,?,?)').run(tx,op,JSON.stringify(result));
 return {tx,op};
}
export function verifyCredit(db,provider,order,ref){
 const {q,id}=order;
 assert(ref&&/^[a-f0-9]{64}$/.test(ref.tx)&&Number.isSafeInteger(ref.op)&&ref.op>=0,'Invalid operation');
 const row=provider.prepare('SELECT result FROM ledger_fixture WHERE tx=? AND op=?').get(ref.tx,ref.op);
 assert(row,'Missing ledger evidence');
 assert.deepEqual(JSON.parse(row.result),{tx:ref.tx,op:ref.op,order:id,network:q.stellar.network,
  issuer:q.stellar.issuer,asset:'USDC',recipient:q.to,amount:q.output,success:true,type:'payment'},'Wrong Stellar credit');
 db.prepare('INSERT INTO credits VALUES(?,?,?)').run(id,ref.tx,ref.op);
}
export function totals(db,id){
 const rows=db.prepare('SELECT amount,retained FROM reversals WHERE orderId=? ORDER BY revision').all(id);
 return {paid:rows.reduce((a,r)=>a+BigInt(r.amount),0n),held:BigInt(rows.at(-1)?.retained??0),count:rows.length};
}
export function reversal(provider,o,state,params,reference){
 const {q,id}=o,scale=q.route==='cash'?7:2;
 const previous=provider.prepare('SELECT body FROM events WHERE id=? ORDER BY version').all(id)
  .map(x=>JSON.parse(x.body)).filter(x=>['partial_return','returned','refunded'].includes(x.state));
 const debit=BigInt(q.input);
 const paid=previous.reduce((v,x)=>v+(x.credit?BigInt(x.credit.amount):debit/2n),0n);
 const retained=params.retained?units(params.retained,scale):BigInt(previous.at(-1)?.credit?.retained??0);
 assert(retained<=BigInt(q.fee)&&(!previous.length||retained===BigInt(previous.at(-1).credit?.retained??0)),'Invalid retained fee');
 const left=debit-paid-retained;
 const part=state==='partial_return';
 const amount=params.amount!==undefined?units(params.amount,scale):part?left/2n:left;
 assert(amount>0n&&(part?amount<left:amount===left),'Check the remaining return amount');
 return {reference,asset:q.source,amount:String(amount),retained:String(retained)};
}
export function applyReturn(db,o,version,state,credit){
 const {paid,held,count}=totals(db,o.id),debit=BigInt(o.q.input);
 // A previously signed V2 fixture has only the historic half-return convention.
 if(!credit&&o.q.format!==3){
  credit={reference:hash([o.id,version]),asset:o.q.source,amount:String(state==='partial_return'?debit/2n:debit-paid),retained:'0'};
 }
 assert(credit&&credit.asset===o.q.source&&/^[a-f0-9]{64}$/.test(credit.reference));
 assert(/^[1-9]\d*$/.test(credit.amount)&&/^(0|[1-9]\d*)$/.test(credit.retained));
 const amount=BigInt(credit.amount),fee=BigInt(credit.retained);
 assert(fee<=BigInt(o.q.fee)&&(!count||held===fee));
 assert(state==='partial_return'?paid+amount+fee<debit:paid+amount+fee===debit);
 db.prepare('INSERT INTO reversals VALUES(?,?,?,?,?)').run(o.id,version,credit.reference,credit.amount,credit.retained);
 return amount;
}
