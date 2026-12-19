export const labels={quote_expired:'Quote expired',pending_anchor:'Additional review',refund_requested:'Refund requested',refund_mgi_pending:'Refund in progress',refund_mgi_success:'Waiting for wallet credit',reserved:'Awaiting reconciliation',submitted:'Submitted',funds_received:'Funds received',completed:'Ready for pickup',paid_out:'Cash collected',processing:'Processing',credited:'Credited to card',delivered:'USDC received',refund_pending:'Refund pending',refund_failed:'Refund failed',refunded:'Refunded',returned:'Returned',partial_return:'Partial return',disputed:'Disputed',failed:'Failed',cancelled:'Cancelled',resolved:'Resolved'};
const titles={mobile:'Mobile wallet receipt',card:'Card payout receipt',cash:'Cash pickup receipt',exchange:'Conversion receipt'};
const names=new Intl.DisplayNames(['en'],{type:'region'});
export function receiptFor(o){
 const received=!o.needsReview&&!o.track?.reported&&['paid_out','credited','delivered'].includes(o.state);
 const status=o.needsReview?'Status needs review':o.track?.label||(o.route==='card'&&o.state==='failed'?'Card payout declined':null)||(o.observation?'Verification pending':o.cardHeld?'Awaiting card confirmation':o.ledger?.result==='failed'?'Stellar payment failed':
  o.ledger?.result==='expired'?'Expired before inclusion':o.depositSubmitted?'Awaiting confirmation':o.route==='mobile'&&o.state==='credited'?'Credited to wallet':labels[o.state]||'Unknown status');
 const note=o.state==='completed'&&o.needsReview?'Status unavailable. Check again before travelling for pickup.':o.state==='refund_failed'?'Refund needs attention. Contact support about this order. No return has been confirmed.':o.needsReview?'Check the original request. Do not travel for pickup or send again.':o.track?.reported?'Operator report only. Check the original statement before treating this as a payment or refund.':
  o.track?.label&&o.state==='failed'?'Payout unsuccessful. Check the original order for return status.':o.track?.label?'Credit is not confirmed. Check this order. Do not send again.':o.observation?'Check the original order. Do not send again.':o.state==='delivered'&&o.plan?'USDC credited. Cash pickup is a separate transaction.':o.ledger?.result==='failed'?'USDC released. Only the simulated network fee was charged.':
  o.ledger?.result==='expired'?'USDC released. No network fee was charged.':
  o.cardHeld?'Confirm or cancel this test payout in Activity.':
  o.state==='completed'?'Cash has not been collected. No usable pickup code exists.':
  o.state==='reserved'?'Reconciliation is pending. Do not repeat this instruction.':
  received?'Test funds only. No real money moved.':'The amount shown is from the original quote. No real money moved.';
 const rows=[
  ['Source amount',o.debit],['Support reference',o.state==='refund_failed'?o.id.slice(0,12):null],
  ['Last verified',o.verifiedAt?new Date(o.verifiedAt*1000).toISOString():null],
  ['Operator funding',o.operatorAmount],['Funding rate',o.operatorRate],['Operator return',o.operatorReturn],
  ['Original credit',o.originalPaid],['Remaining payout',o.afterReturn],
  ['Card details',o.cardInfo],['Operator status code',o.track?.code],
  ['Information request',o.track?.info?.label],['Request deadline',o.track?.info?new Date(o.track.info.due*1000).toISOString():null],
  ['Payout fee included',o.payoutFee],['Rounding',o.rounding],
  ['Service fee included',o.fee],['MoneyGram share',o.mgiFee],['Partner share',o.partnerFee],
  ['Next step',o.track?.guidance],['Open requests',o.track?.informationCount?String(o.track.informationCount):null],
  ['Exchange rate','1 '+o.debit.split(' ')[1]+' = '+o.rate+' '+o.currency],
  ['Network fee (extra)',o.route==='cash'?o.networkFee:'None'],
  ['Payout country',o.country&&names.of(o.country)],
  ['Destination card',o.route==='card'?o.to:null],
  ['Company',o.company?.company],['Credit',o.company?.credit.slice(0,12)],['Wallet',o.route==='mobile'?o.to:null],['Fee retained',o.retained],['Region',o.region],['Returned so far',o.returned],['Awaiting return',o.outstanding],
  ['Order reference',o.id.slice(0,12)]
 ].filter(([,value])=>value);
 const references=o.needsReview?[["Order ID",o.id]]:[
  ['Order ID',o.id],['Transfer ID',o.transfer],['Refund transfer ID',o.refundTx],['Provider ID',o.providerId],
  ['Transaction ID',o.mgiTransactionId],['Conversion',o.conversion?.slice(0,12)],['Stellar destination',!['mobile','card'].includes(o.route)?o.to:null]
 ].filter(([,value])=>value);
 return {title:titles[o.route],caption:received?'Amount received':'Quoted amount',net:o.net,status,note,rows,references};
}
