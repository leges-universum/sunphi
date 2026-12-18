// A journal consumes every signed transition. A synchronized read may skip steps.
export const extraCashSteps={
 submitted:['pending_anchor'],funds_received:['pending_anchor','refund_requested'],
 pending_anchor:['funds_received','completed','failed','refund_requested'],
 completed:['pending_anchor','refund_requested'],failed:['refund_requested'],quote_expired:['refund_requested'],
 refund_requested:['refund_mgi_pending','refund_failed'],refund_mgi_pending:['refund_mgi_success','refund_failed'],
 refund_mgi_success:['refunded','refund_failed'],refund_failed:['refund_requested']
};
export const pickupSteps=['funds_received','completed','paid_out'];
export const terminal=new Set(['paid_out','refunded']);
const early=['created','validated','pending_kyc','pending_commit','awaiting_funds'];
const returns=['refund_pending','refund_requested','refund_mgi_pending','refund_mgi_success','refunded','refund_failed'];
export function mayObserve(from,to){
 if(to==='pending_anchor'&&early.includes(from))return true;
 if(terminal.has(from))return from===to;
 if(from===to||extraCashSteps[from]?.includes(to))return true;
 // A failed refund can resume on the original transfer. Never reopen pickup or signing.
 if(from==='refund_failed')return returns.includes(to);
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
 const proof={revision:row.revision,verified:row.verified,pending:!!row.pending};
 if(row.conflict||row.pending)return {...proof,status:'review',ready:false,collected:false,canSign:false,
  awaitingConfirmation:false,refundReported:false,needsReview:true};
 return {...proof,status,ready:status==='completed',collected:status==='paid_out',
  canSign:status==='awaiting_funds'&&!!row.mgi&&!row.sent&&row.signable===1,
  awaitingConfirmation:status==='awaiting_funds'&&!!row.sent,
  refundReported:status==='refunded',needsReview:!!row.conflict||status==='refund_failed'};
}
