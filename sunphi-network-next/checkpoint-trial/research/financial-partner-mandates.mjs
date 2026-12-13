// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {canonical, exact, hash, hex, integer, publicKey} from '../crypto.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';

export const partnerBook = 'financial-partners/v1/';
export const mandateAction = 'RECORD_FINANCIAL_PARTNER_MANDATE_V1';
export const roles = ['issuer', 'safeguarding', 'usdPayout', 'seller', 'protection', 'venue', 'liquidity'];
export const framework = {
  title: 'Financial partner mandates for future DueByte series',
  text: "For the future series only, the following rules replace the management-company sale and reserve roles in decision 26ee3ce7c211cf65c445f88f1d62a2b921d3f404cc3569969bb7e69871e68025 upon activation. Design and isolated qualification may proceed before activation. Its licensed issuer shall accept a direct claim of every lawful holder for USD 1 per USDB, including balances below wire minima. Identify the legal seller of released Stabilization Fund lots and the obligor on the protected purchase. The seller directs final eligible net proceeds to the issuer for the disclosed beneficiaries. Customer orders, assets and settlement go directly to approved counterparties.\n\nThe issuer safeguards the full reserve with an identified institution under enforceable segregation, withdrawal, insolvency and continuity terms. Admit only assets lawful for the series. Require liquid USD, independent reconciliation and final, unique evidence under the issuer's mandate. Unsettled, frozen, encumbered and already allocated funds provide zero capacity. Cap supply by eligible net USD after fees, haircuts, prior allocations and unpaid claims. Read-only balance observations alone cannot authorize minting. Stop new issuance on a shortfall while preserving claims. Exchange inventory and operating funds are separate.\n\nValidators issue once against matched buyer, delivery and issuer-authorized reserve evidence. Allocate 95% to the purchase lot and 5% through the Stabilization Fund under the adopted working-node rule. The entire issue remains covered. Bind quantity, beneficiary, source, fixed exercise rate net of the 5% allocation and return address to each purchase. An ordinary transfer ends protection only for the transferred quantity. Partial exercise atomically returns DUBYT to the lot's fixed fund inventory and releases existing USDB. Preserve remaining rights. Retired rights confer no new mint capacity.\n\nThe issuer provides direct USD redemption at par without a redemption fee, independent of the venue and technology operator. A secondary trade at a quoted price may incur a venue fee. Lock units once, pay once and retire once against final payout evidence. Reconcile uncertain payments and emergency claims before resuming transfers. The technology operator maintains software, read-only reporting and verifiable relays. It cannot control funds, orders, withdrawals, issuer credentials or their replacements, including through upgrades. Users own their payment keys. No technology-company mint, override, recovery or co-signature is required.\n\nExisting pilot claims, reserves and history remain binding. Activation requires a separate vote naming the series, parties, permissions, contracts, limits, recovery plan, tested implementation and future activation height. Adoption alone appoints no issuer and authorizes no financial transaction.\n\nUse the existing network ballot procedure for each partner appointment, replacement, suspension and activation. Nominations confer no authority. Record original purchase terms, segregate liabilities by legal issuer and require a distinct series for any successor issuer. Appointment confers no governance seat. Any future council requires its own network decision."
};
const key = id => partnerBook + 'mandate/' + hex(id);
const activeKey = partnerBook + 'programme';
const servicingKey = series => partnerBook + 'service/' + hex(series);
const digestFields = ['terms','reserveAgreement','redemptionTerms','continuityPlan','legalOpinion','acceptanceTests','implementationDigest'];
function label(value) {
  assert(typeof value === 'string' && value.length <= 100 && value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value), 'Invalid public identifier');
}
export function mandateTerms(m) {
  const fields=['network','series','seriesReference','predecessor','servicePredecessor','mode','height','parties','scope','evidence','inventory','issueLimitCents'];
  if(Object.hasOwn(m,'fundControl')){
    fields.push('fundControl');
    const c=m.fundControl;exact(c,['fund','members','quorum','trigger','from','until']);
    walletAddress(c.fund);label(c.trigger);integer(c.from,1);integer(c.until,c.from+1);
    assert(Array.isArray(c.members)&&c.members.length>=2&&c.members.length<=16);
    assert.equal(new Set(c.members).size,c.members.length);c.members.forEach(publicKey);
    assert(integer(c.quorum,2)<=c.members.length);
  }
  exact(m,fields);
  label(m.network); label(m.seriesReference); label(m.scope);
  for (const field of ['predecessor','servicePredecessor']) if (m[field] !== null) hex(m[field]);
  assert(['open','suspend','service'].includes(m.mode));
  integer(m.height,1); integer(m.issueLimitCents,1); exact(m.parties,roles); exact(m.evidence,digestFields);
  for (const field of digestFields) hex(m.evidence[field]);
  for (const role of roles) {
    const party=m.parties[role];
    if (party===null) { assert(['venue','liquidity'].includes(role)); continue; }
    exact(party,['entity','registration','mandate','key']);
    label(party.entity); label(party.registration); hex(party.mandate); publicKey(party.key);
  }
  assert.notEqual(m.parties.issuer.key,m.parties.safeguarding.key,'Independent reserve evidence required');
  assert.notEqual(m.parties.usdPayout.key,m.parties.issuer.key,'Independent payout evidence required');
  assert.equal(m.series,hash(['DueByte financial series v1',m.network,m.parties.issuer.registration,m.seriesReference]));
  publicKey(m.inventory.startsWith('dbq1_')?m.inventory.slice(5):m.inventory);
  const text=canonical(m);
  assert(Buffer.byteLength(text)<=5800,'Mandate exceeds ballot text limit');
  return {title:'DueByte financial mandate: '+m.mode+' at block '+m.height,text};
}
function adopted(tx,ref,terms) {
  exact(ref,['id','page']); hex(ref.id); integer(ref.page);
  const row=tx.get('operator-ballots/'+ref.id);
  assert(row?.id===ref.id && row.status==='adopted' && row.proposal.title===terms.title &&
    row.proposal.text===terms.text && row.proposal.implementationHash===hash([terms.title,terms.text]),'Exact adopted ballot required');
  const page=tx.get('operator-ballots/'+hash(['DUEBYTE_VOTING_HISTORY_PAGE_V1',ref.page]));
  const closure=page?.find(entry=>entry.id===ref.id && entry.result==='adopted');
  assert(closure,'Missing adopted archive entry'); return integer(closure.height,1);
}
export function mandateAt(get,series,height) {
  const head=get(series===null?activeKey:servicingKey(series));
  if (!head) return null;
  const id=height>=head.height?head.next:head.prior;
  return id?get(key(id)):null;
}
export function applyMandate(s,a,config,tx) {
  exact(a,['type','signingKey','framework','vote','mandate']); assert.equal(a.type,mandateAction);
  const m=a.mandate, terms=mandateTerms(m), id=hash(m);
  assert.equal(config.chainId,m.network);
  const foundation=adopted(tx,a.framework,framework), appointment=adopted(tx,a.vote,terms);
  assert(foundation<appointment && appointment<s.height && s.height<m.height,'Record after adoption and before effective height');
  assert(!tx.get(key(id)),'Already registered');
  function schedule(pointer,expected) {
    const prior=tx.get(pointer);
    assert(!prior||prior.height<=s.height,'A scheduled decision already exists');
    assert.equal(expected,prior?.next??null,'Superseded mandate');
    tx.set(pointer,{prior:expected,next:id,height:m.height});
  }
  const current=mandateAt(tx.get,null,s.height);
  const service=mandateAt(tx.get,m.series,s.height);
  if (m.mode==='service') {
    assert(service && current?.mandate.series!==m.series,'Only legacy series can use service-only succession');
    assert.equal(m.predecessor,current?.id??null);
  } else {
    if(m.mode==='suspend') assert(current?.mandate.series===m.series,'Unknown active series');
    if(current?.mandate.series!==m.series) assert(!service,'Closed series cannot reopen');
    schedule(activeKey,m.predecessor);
  }
  schedule(servicingKey(m.series),m.servicePredecessor);
  tx.set(key(id),{id,mandate:m,framework:a.framework,vote:a.vote}); return s;
}
export function partnerQuery(get,id,height) {
  if(id==='current') return mandateAt(get,null,height);
  if(id.startsWith('mandate-')) return get(key(id.slice(8)))??null;
  if(id.startsWith('service-')) return mandateAt(get,hex(id.slice(8)),height);
  if(id.startsWith('scheduled-')) {
    const target=id.slice(10);
    return get(target==='current'?activeKey:servicingKey(hex(target)))??null;
  }
  assert.fail('Unknown mandate query');
}
