import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';

// Immutable English edition. Publish a new edition under a new key, never edit
// material already signed. Keep historical editions available for verification.
const first={
 version:'DB-ESCROW-1.0',language:'en',
 statement:'I have read and accept these escrow rules and the terms shown for my role. I confirm that I am authorized to sign electronically for this wallet.',
 sections:[
 ['Stage priority','If a schedule is attached, each final award fills the listed addresses in order up to their limits. Later entries may receive nothing. Unused amounts from a final stage return to the payer. Pending stages remain held in a funded arrangement. A dispute in one stage does not reopen another. The service fee is apportioned by cumulative principal rounded down to whole base units. Each stage has its own advance and bond.'],
 ['What you sign','The payer nominates a validator. The recipient confirms that choice. The validator accepts and quotes a fee. The payer and recipient each approve that exact quote. Only five matching signatures complete the initial appointment. Check the reference, parties, asset, network, deadlines and addresses before signing. Decline if any term is wrong. Changed terms require fresh approval.'],
 ['Scope and authority','This record governs the appointment and review procedure. It does not replace your underlying contract. A wallet signature proves use of a key. Verify identities, authority to represent an organization and any required formalities separately. A private appointment carries no professional accreditation. A directory entry is limited to its stated scope.'],
 ['Funds and control','Signing here cannot authorize a transfer, allowance, lock or exchange. No funding is available here. A funded escrow would require separate authorization of the exact asset, network, contract and beneficiaries. A held amount would belong to contract accounting and could not be spent from a wallet. A validator cannot redirect principal.'],
 ['Time and evidence','The initial invitation is open for seven days. The agreed performance, evidence and review periods run consecutively from expiry of that invitation. Check the displayed UTC dates. Exchange documents privately. The validator must give reasons and evidence references for release, refund or a final partial award. A decision is not proof of payment.'],
 ['Service fee and bond','The quoted fee is separate from principal. The first installment is half rounded down to the smallest unit. The remainder is for completion. The proposed bond equals the first installment and covers an unearned advance after missed service. A returned bond is not another fee. No fee or bond is collected by this appointment.'],
 ['Objections and replacement','Acknowledging a report records receipt only. Object within the response period shown in this case. Where confirmed delivery applies the period starts after both imports. Otherwise check the signed schedule. Silence never proves performance. Both parties can nominate a replacement together. The replacement must accept and both parties must approve its fee. Former validators cannot issue new decisions.'],
 ['Disputed funds','Any separate funding terms must identify appeal authorities and deadlines, the fallback panel, costs and a final exit. A dispute can delay settlement indefinitely if no authorized decision is available. Expiry alone never pays either party. No default refund follows from silence. The recipient chooses any subsequent withdrawal independently.'],
 ['Records and privacy','Save this edition and your signed record. Wallet times are device timestamps unless separately attested. Share only with authorized participants. The record includes wallet identifiers and may include evidence references. Do not include private keys, passwords or confidential source documents. You can decline before signing. A signed entry remains in the history.']
 ]};
export function edition(){return {...structuredClone(first),digest:hash(first)}}
export function assent(action){
 const {version,digest,statement}=edition();
 return {version,digest,statement,action,accepted:true};
}
export function checkEdition(doc){assert.deepEqual(doc,edition(),'Unknown escrow rules or changed content')}
export function checkAcceptance(p,b){
 if(!p.procedure)return;
 checkEdition(p.procedure);
 assert.deepEqual(b.consent,assent(b.action),'Missing or changed escrow consent');
}
export const reappoint=a=>['Accept replacement','Approve replacement'].includes(a);
export function consentLog(packet){
 const p=packet.proposal;
 if(!p.procedure)return null;
 const all=[...packet.events,...packet.history??[]];
 const log=all.filter(e=>e.body.consent).map(({body:b})=>({
  action:b.action,role:b.actor===p.payer?'Payer':b.actor===p.draft.recipient?'Recipient':'Validator',actor:b.actor,at:b.at
 }));
 return {version:p.procedure.version,digest:p.procedure.digest,log,
  roles:new Set(log.slice(0,5).map(x=>x.role)).size,
  approved:packet.events.length===5&&packet.events.every(e=>!!e.body.consent)};
}
