// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {exact, hash, hex, integer, verify} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';
import {partnerBook as base, mandateAt, mandateAction, applyMandate, mandateTerms} from './financial-partner-mandates.mjs';
import {bookProtectedIssue, disposeNativeLot, distributeApprovedPending, disposeLot, serviceBook} from './native-node-service-income.mjs';
import {holderKey} from './working-native-exchange.mjs';
import {ownerLots} from './native-hedge-view.mjs';
import {registerDecision,recordFundStop,stopKey,sourceKey,latestSource} from './fund-sale-stop.mjs';
import {fundPolicy, executeInterim} from './interim-fund-control.mjs';
import {fundControlRecord} from './fund-control-read.mjs';

export const partnerAction='FINANCIAL_PARTNER_OPERATION_V1';
const refKey=(kind,id)=>base+kind+'/'+hex(id);
const supplyKey=series=>refKey('supply',series);
const balanceKey=(series,address)=>base+holderKey(series,address);
const ledger=(get,series)=>get(supplyKey(series))??{issued:0,paid:0};

// Preserve the original terms of each lot. Wallet balances are shared across
// mandates for the same issuer series. The pilot uses a separate namespace.
function lotStore(tx,id) {
  const path=key=>key.startsWith(serviceBook)?base+'lots/'+id+'/'+key.slice(serviceBook.length):base+key;
  return {get:key=>tx.get(path(key)),set:(key,value)=>tx.set(path(key),value)};
}
function walletMove(tx,series,owner,delta) {
  walletAddress(owner);
  const key=balanceKey(series,owner), row=tx.get(key)??{series,owner,availableCents:0,exchangeEligible:false};
  assert(row.series===series&&row.owner===owner);
  tx.set(key,{...row,availableCents:integer(row.availableCents+delta)});
}
function consume(tx,kind,ref,value) {
  const key=refKey(kind,ref); assert(!tx.get(key),'Reference already used'); tx.set(key,value);
}
function attest(m,id,kind,body,signatures,roles) {
  exact(signatures,roles);
  for(const role of roles) {
    const packet={domain:'DueByte financial evidence v1',network:m.network,series:m.series,mandate:id,kind,role,body};
    assert(verify(packet,signatures[role],m.parties[role].key),'Missing or invalid '+role+' attestation');
  }
}
function integerAmount(v) {
  assert(typeof v==='string' && /^[1-9][0-9]{0,19}$/.test(v)); return amount(v);
}
function openPurchase(s,tx,active,owner,b) {
  exact(b,['reference','asset','quantityMicro','grossCents','maxDebitUnits','quoteTime']);
  assert(['USD','USDC','USDT'].includes(b.asset));integerAmount(b.quantityMicro);integerAmount(b.maxDebitUnits);
  integer(b.grossCents,1);integer(b.quoteTime,1);
  assert(b.quoteTime<=s.money.time && s.money.time<b.quoteTime+300,'Quote expired');
  const order=hash([active.id,owner,hex(b.reference)]);
  consume(tx,'order',order,{...b,owner,mandate:active.id,opened:s.money.time});
}
function issue(s,tx,active,payload,parent) {
  const {body:b,signatures}=payload;exact(payload,['body','signatures']);
  exact(b,['order','sourceDebit','fundDay','fundPayment','delivery','settlement','eligibleCents','cashCents','reserveCents','priorOutstanding','paidAt','asOf','evidence','clearance']);
  const {id,mandate:m}=active, order=tx.get(refKey('order',b.order));
  assert(order?.mandate===id,'Wrong purchase mandate');hex(b.evidence);
  assert(integerAmount(b.sourceDebit)<=amount(order.maxDebitUnits));
  if(order.asset==='USD')assert.equal(amount(b.sourceDebit),BigInt(order.grossCents),'USD order is denominated in cents');
  const c=b.clearance;
  exact(c,['currency','final','unencumbered','segregated','sourceAsset','beneficiary','netNewFundsCents','reference','facility']);
  assert(c.currency==='USD' && c.final===true && c.unencumbered===true && c.segregated===true);
  assert(c.sourceAsset===order.asset && c.beneficiary===order.owner && c.facility===m.evidence.reserveAgreement);
  assert(integer(c.netNewFundsCents,1)>=order.grossCents);
  assert(integer(b.paidAt,order.opened)<order.quoteTime+300 && b.paidAt<=integer(b.asOf,1));
  assert(b.asOf<=s.money.time && s.money.time-b.asOf<=300,'Stale reconciliation');
  attest(m,id,'issue',b,signatures,['issuer','safeguarding','seller','protection']);
  const cents=integer(b.eligibleCents,1);assert.equal(cents,order.grossCents);
  const supply=ledger(tx.get,m.series),before=integer(supply.issued-supply.paid);
  const after=integer(before+cents);assert.equal(b.priorOutstanding,before);
  assert(after<=m.issueLimitCents && integer(b.reserveCents)>=after && integer(b.cashCents)<=b.reserveCents &&
    BigInt(b.cashCents)*100n>=BigInt(b.reserveCents)*30n,'Insufficient eligible USD cover');
  const fund=tx.get('fund-period/'+integer(b.fundDay,1)), payment=s.money.requests[hex(b.fundPayment)];
  assert(fund?.closed && payment?.status==='SETTLED' && payment.intent.sender===fund.destination &&
    payment.intent.recipient===m.inventory && payment.intent.pid===b.fundPayment);
  assert.deepEqual(payment.intent.inputs,[fund.output]);
  assert(!tx.get('reserve-sales/v1/output/'+hex(fund.output)),'Inventory allocated to a legacy reserve order');
  const inventory=refKey('used-inventory',b.fundPayment);
  const sold=amount(tx.get(inventory)?.quantity??'0')+amount(order.quantityMicro);
  assert(sold<=amount(payment.intent.value),'Insufficient released inventory');
  tx.set(inventory,{quantity:String(sold)});
  consume(tx,'issued-order',b.order,{mandate:id,series:m.series,beneficiary:order.owner,asset:order.asset,
    sourceDebit:b.sourceDebit,quantityMicro:order.quantityMicro,creditedCents:cents,settlement:b.settlement,
    reserveCredit:c.reference,evidence:b.evidence,height:s.height});
  consume(tx,'settlement',hex(b.settlement),{order:b.order});
  consume(tx,'reserve-credit',hex(c.reference),{order:b.order});
  consume(tx,'delivery',hex(b.delivery),{order:b.order});
  const p={series:m.series,exchange:m.inventory,nodeService:{returnInventory:m.inventory}};
  const lots=lotStore(tx,id);
  bookProtectedIssue(lots,p,b.order,{wallet:order.owner,quantity:order.quantityMicro,lock:b.delivery,execution:b.settlement},cents,s.height,s.money.time,s);
  const lotId=hash(b.order);
  if(lots.get(serviceBook+'lot/'+lotId).fund) {
    assert(parent,'Parent roster is unavailable');
    distributeApprovedPending(lots,p,parent.anchor,parent.get,s.height,s.money.time);
    assert(lots.get(serviceBook+'distribution/'+lotId),'Waiting for eligible working nodes on the receipt date');
  }
  tx.set(supplyKey(m.series),{...supply,issued:integer(supply.issued+cents)});
  tx.set(refKey('reserve',m.series),{mandate:id,facility:c.facility,asOf:b.asOf,reserveCents:b.reserveCents,
    cashCents:b.cashCents,outstandingCents:after,evidence:b.evidence,source:'issue'});
}
export function financialAction(s,a,owner,config,tx,signer,parent) {
  assert(signer?.algorithm==='ml-dsa-44' && signer.configHash===s.configHash && signer.key===a.signingKey);
  if(a.type===mandateAction){
    // This release implements the adopted zero allowances. The earlier mandate
    // format has no DUBYT sale budget and cannot implement a positive launch.
    if(a.mandate?.mode==='open' && tx.get('operator-ballots/'+fundPolicy)?.status==='adopted')
      throw Error('Opening financial business requires the voted sale and issuance limits');
    return applyMandate(s,a,config,tx);
  }
  exact(a,['type','signingKey','mandate','operation','payload']);assert.equal(a.type,partnerAction);
  if(a.mandate===fundPolicy && ['council-pause','council-resume'].includes(a.operation)){
    executeInterim(s,tx,config,a.payload,a.operation);return s;
  }
  const id=hex(a.mandate), row=tx.get(refKey('mandate',id)),m=row?.mandate;
  assert(m && m.network===config.chainId && s.height>=m.height,'Unavailable mandate');
  const b=a.payload;
  if(a.operation==='council-register'){registerDecision(s,tx,id,b);return s;}
  if(['council-pause','council-resume'].includes(a.operation)){
    recordFundStop(s,tx,id,b,a.operation);return s;
  }
  if(a.operation==='order'||a.operation==='issue') {
    assert(m.mode==='open' && mandateAt(tx.get,null,s.height)?.id===id,'New business closed for this mandate');
    if(a.operation==='order')openPurchase(s,tx,row,owner,b);
    else issue(s,tx,row,b,parent);
  } else if(a.operation==='exercise'||a.operation==='dispose') {
    exact(b,['lot','destination','quantity','previousUsed','minCents','reference']);
    const operation={...b,type:disposeLot,signingKey:a.signingKey,policy:id,mode:a.operation==='exercise'?'EXERCISE':'TRANSFER'};
    disposeNativeLot(s,operation,owner,{series:m.series,nodeService:{returnInventory:m.inventory}},lotStore(tx,id));
  } else if(a.operation==='transfer'||a.operation==='claim') {
    const transfer=a.operation==='transfer';
    exact(b,transfer?['reference','cents','recipient']:['reference','cents','payoutInstruction']);
    integer(b.cents,1);const ref=hash([m.series,owner,hex(b.reference)]);
    walletMove(tx,m.series,owner,-b.cents);
    if(transfer) {assert.notEqual(b.recipient,owner);walletMove(tx,m.series,b.recipient,b.cents);}
    else hex(b.payoutInstruction);
    consume(tx,transfer?'transfer':'claim',ref,{...b,series:m.series,owner,height:s.height,status:transfer?'settled':'locked'});
  } else {
    assert.equal(a.operation,'paid');const {body,signatures}=b;exact(b,['body','signatures']);
    exact(body,['claim','cents','payment','payoutInstruction','asOf','reserveCents','cashCents','evidence']);
    assert.equal(mandateAt(tx.get,m.series,s.height)?.id,id,'Use current servicing authority');
    attest(m,id,'final-usd-payout',body,signatures,['issuer','usdPayout','safeguarding']);
    const key=refKey('claim',body.claim),claim=tx.get(key);
    assert(claim?.status==='locked' && claim.series===m.series && claim.cents===body.cents && claim.payoutInstruction===body.payoutInstruction);
    consume(tx,'bank-payout',hex(body.payment),{claim:body.claim});
    tx.set(key,{...claim,status:'paid',payment:body.payment,servicedBy:id});
    const supply=ledger(tx.get,m.series),paid=integer(supply.paid+claim.cents);assert(paid<=supply.issued);
    assert(integer(body.asOf,1)<=s.money.time && s.money.time-body.asOf<=300);
    assert(integer(body.cashCents)<=integer(body.reserveCents));hex(body.evidence);
    tx.set(supplyKey(m.series),{...supply,paid});
    tx.set(refKey('reserve',m.series),{mandate:id,facility:m.evidence.reserveAgreement,asOf:body.asOf,
      reserveCents:body.reserveCents,cashCents:body.cashCents,outstandingCents:supply.issued-paid,evidence:body.evidence,source:'payout'});
  }
  return s;
}
export function financialRecord(get,id) {
  assert(typeof id==='string');
  if(id.startsWith('fund-'))return fundControlRecord(get,id);
  const [kind,ref,extra,...tail]=id.split(':');hex(ref);
  if(kind==='lots'){
    walletAddress(extra);assert(tail.length===1 && /^(0|[1-9][0-9]{0,9})$/.test(tail[0]));
    const index=ownerLots(extra),store=lotStore({get},ref),count=integer(store.get(index)?.count??0);
    const start=Number(tail[0]),end=Math.min(start+8,count),lots=[];assert(start<=count);
    for(let i=start;i<end;i++){
      const lot=hex(store.get(index+'/'+i).id),row=store.get(serviceBook+'lot/'+lot);
      assert.equal(row.delivery.wallet,extra);
      if(row.input)lots.push({lot,remainingMicro:String(amount(row.delivery.quantity)-amount(row.used)),
        availableCents:row.locked-row.released-row.retired,rateCents:row.locked,perMicro:row.delivery.quantity});
    }
    return {lots,next:end<count?end:null};
  }
  assert.equal(tail.length,0);
  if(kind==='balance'){walletAddress(extra);return get(balanceKey(ref,extra))??null;}
  if(kind==='lot'){hex(extra);return lotStore({get},ref).get(serviceBook+'lot/'+extra)??null;}
  assert.equal(extra,undefined);assert(['supply','reserve','order','claim','transfer','issued-order'].includes(kind));
  return get(refKey(kind,ref))??null;
}

export function auditFinancialBook(records) {
  const liabilities=new Map(), supplies=new Map();
  function add(series,cents) {hex(series);liabilities.set(series,integer((liabilities.get(series)??0)+integer(cents)));}
  for(const [key,row] of records) {
    if(!key.startsWith(base))continue;
    const path=key.slice(base.length), [kind,id]=path.split('/');
    if(kind==='fund-output'){
      const period=records.get('fund-period/'+integer(row.day,1));
      assert(period?.closed && period.output===hex(id));
    }else if(kind==='fund-council-block'){
      assert(row.sourceHeight===Number(id)&&row.decisionId===hash(row.packet.decision));
      if(row.ballotId)assert(records.get('operator-ballots/'+hex(row.ballotId))?.status==='adopted');
      else assert(records.get(base+'fund-council-id/'+row.decisionId)?.height===row.sourceHeight);
    }else if(key===latestSource||kind==='fund-council-id'){
      assert(records.get(sourceKey(row.height))?.decisionId===(key===latestSource?row.decisionId:id));
    }else if(key===stopKey||kind==='fund-sale-decision'){
      assert(row.paused===(row.decision.operation==='pause')&&row.decisionId===hash(row.decision)&&row.fund===row.decision.fund);
      if(row.sourceHeight!==undefined)assert(records.get(sourceKey(row.sourceHeight))?.decisionId===row.decisionId);
      assert.deepEqual(records.get(base+'fund-sale-decision/'+row.decisionId),row);
    } else if(kind==='programme'||kind==='service') {
      if(kind==='service')hex(id);
      const next=records.get(refKey('mandate',row.next));
      assert(next?.mandate.height===integer(row.height,1));
      if(kind==='service')assert.equal(next.mandate.series,id);
      if(row.prior!==null)assert(records.has(refKey('mandate',row.prior)));
    } else if(kind==='mandate') {
      mandateTerms(row.mandate);assert(id===row.id && id===hash(row.mandate));
    } else if(kind==='supply') {
      assert(integer(row.paid)<=integer(row.issued));supplies.set(hex(id),row.issued-row.paid);
    } else if(kind==='reserve') {
      const supply=records.get(supplyKey(hex(id)));assert(supply);
      assert.equal(row.outstandingCents,supply.issued-supply.paid);assert(integer(row.cashCents)<=integer(row.reserveCents));
    } else if(kind==='claim') {
      assert(['locked','paid'].includes(row.status));if(row.status==='locked') add(row.series,row.cents);
    } else if(kind==='usdb') {
      assert.equal(key,balanceKey(row.series,row.owner));add(row.series,row.availableCents);
    } else if(kind==='lots') {
      const m=records.get(refKey('mandate',id));assert(m);
      if(path.split('/')[2]==='lot'){
        assert.equal(row.series,m.mandate.series);assert.equal(row.fund+row.locked,row.issued);
        assert(integer(row.released)+integer(row.retired)<=row.locked);
        if(row.fund)assert(records.has(base+'lots/'+id+'/distribution/'+hash(row.posting)));
        add(row.series,row.locked-row.released);
      }
    } else assert(['order','issued-order','settlement','reserve-credit','delivery','used-inventory','transfer','bank-payout'].includes(kind));
  }
  for(const series of new Set([...supplies.keys(),...liabilities.keys()]))
    assert.equal(supplies.get(series),liabilities.get(series)??0,'Unbalanced future USDB series');
}
