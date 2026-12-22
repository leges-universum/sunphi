// A private receipt belongs only to its external payee. No account secrets or provider session.
import assert from 'node:assert/strict';
import {hash,verify} from './crypto.mjs';
import {issue,open,seal} from './statement-recovery.mjs';
import {receipts,ownership,authorize} from './receipt-book.mjs';
import {atomic} from './cost-plan.mjs';
import {routes} from './routes.mjs';
export function payeeProof(receipt,wallet,nonce,expires){
 assert(typeof wallet==='string'&&wallet.length>=12&&/^[a-f0-9]{64}$/.test(nonce)&&Number.isSafeInteger(expires));
 const challenge={scope:'DueByte/collect-receipt/1',owner:hash(wallet),nonce,expires,amount:'0'};
 return {...ownership(receipt,challenge),domain:{...ownership(receipt,challenge).domain,name:'DueByte private receipt'}};
}
import {verifyTypedData} from './ethers-v6.mjs';
export function exportPayee(plan,statement,reader,request,passphrase,now){
 const {receiptId,wallet,nonce,expires,signature}=request;
 const r=receipts(plan,statement,reader.publicKey).find(r=>r.id===receiptId);
 assert(r&&expires>now&&expires<=now+120000);
 const p=payeeProof(r,wallet,nonce,expires);
 assert(verifyTypedData(p.domain,p.types,p.message,signature).toLowerCase()===r.beneficiary);
 return seal(issue({scope:'DueByte/payee-receipt/1',owner:hash(wallet),receipt:r,block:statement.body.block,height:statement.body.height},reader),passphrase);
}
export function recoverPayee(archive,passphrase,wallet,key){
 const env=open(archive,passphrase),b=env.body;
 assert(verify(b,env.signature,key)&&b.scope==='DueByte/payee-receipt/1'&&b.owner===hash(wallet));
 const r=b.receipt;
 assert(r.id===hash([r.chainId,r.tx,r.log])&&routes.some(x=>x.id===r.route&&x.lab===r.chainId&&x.decimals===r.decimals&&x.asset===r.asset));
 assert(atomic(r.amount)>0n);
 return env;
}
export function checkBalance(proof,receipt,q,trust,now){
 const b=proof.body;
 assert(trust.balance&&trust.balance!==trust.partner&&verify(b,proof.signature,trust.balance));
 assert(b.scope==='DueByte/spendable/sandbox/1'&&b.owner===receipt.beneficiary&&b.route===receipt.route&&b.token===receipt.token);
 assert(b.chain===receipt.chainId&&b.order===hash(q)&&b.account===hash([receipt.chainId,receipt.token,receipt.beneficiary]));
 assert(b.issued<=now&&now<b.expires&&b.expires-b.issued<=30000&&b.issued>=q.issued);
 assert(atomic(b.height)>0n&&/^0x[0-9a-f]{64}$/.test(b.block)&&BigInt(b.block)>0n);
 assert(atomic(b.available)>=atomic(q.amount));
 return b;
}
export function lockBalance(db,b,q,route){
 db.exec('CREATE TABLE IF NOT EXISTS holds(invoice TEXT PRIMARY KEY,account TEXT, height TEXT, block TEXT, available TEXT, currency TEXT, net TEXT, corridor TEXT, quote TEXT UNIQUE, symbol TEXT, token TEXT,decimals INTEGER,expires INTEGER)');
 const existing=db.prepare('SELECT h.*,o.amount,o.status FROM holds h JOIN orders o ON h.invoice=o.invoice WHERE h.account=?').all(b.account);
 let locked=0n;
 for(const h of existing){
  assert(atomic(h.height)<=atomic(b.height));
  if(h.height===b.height)assert(h.block===b.block&&h.available===b.available);
  if(['Reserved','Pending','OnHold'].includes(h.status)||h.status==='Paid'&&h.height===b.height)locked+=atomic(h.amount);
 }
 assert(locked+atomic(q.amount)<=atomic(b.available),'Refresh the available balance after pending withdrawals');
 db.prepare('INSERT INTO holds VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(q.invoice,b.account,b.height,b.block,b.available,route.currency,String(atomic(q.fiatMinor)-atomic(q.feeMinor)),q.corridor,hash(q),route.symbol??null,route.token,route.decimals,q.expires);
}
