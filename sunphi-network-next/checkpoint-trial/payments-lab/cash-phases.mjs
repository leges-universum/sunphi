// A journal consumes every signed transition. A synchronized read may skip steps.
export const extraCashSteps={
 submitted:['pending_anchor'],funds_received:['pending_anchor','refund_requested'],
 pending_anchor:['funds_received','completed','failed','refund_requested'],
 completed:['pending_anchor','refund_requested'],failed:['refund_requested'],quote_expired:['refund_requested'],
 refund_requested:['refund_mgi_pending','refund_failed'],refund_mgi_pending:['refund_mgi_success','refund_failed'],
 refund_mgi_success:['refunded','refund_failed'],refund_failed:['refund_requested']
};
export const pickupSteps=['funds_received','completed','paid_out'];
export const terminal=new Set(['paid_out','refunded','refund_failed']);
const early=['created','validated','pending_kyc','pending_commit','awaiting_funds'];
const returns=['refund_pending','refund_requested','refund_mgi_pending','refund_mgi_success','refunded','refund_failed'];
export function mayObserve(from,to){
 if(terminal.has(from))return from===to;
 if(from===to||extraCashSteps[from]?.includes(to))return true;
 if(returns.includes(from))return returns.indexOf(to)>returns.indexOf(from);
 if(returns.includes(to))return true;
 if(['failed','quote_expired'].includes(from))return false;
 if(early.includes(to))return early.includes(from)&&early.indexOf(to)>=early.indexOf(from);
 if(to==='quote_expired')return early.includes(from);
 if(to==='failed')return from!=='completed';
 return pickupSteps.includes(to)&&pickupSteps.indexOf(to)>pickupSteps.indexOf(from);
}
export function cashView(row){
 const status=row.phase;
 if(row.conflict)return {status:'review',ready:false,collected:false,canSign:false,
  awaitingConfirmation:false,refundReported:false,needsReview:true};
 return {status,ready:status==='completed',collected:status==='paid_out',
  canSign:status==='awaiting_funds'&&!!row.mgi&&!row.sent&&row.signable===1,
  awaitingConfirmation:status==='awaiting_funds'&&!!row.sent,
  refundReported:status==='refunded',needsReview:!!row.conflict||status==='refund_failed'};
}
