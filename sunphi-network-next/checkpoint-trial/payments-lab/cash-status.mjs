import assert from 'node:assert/strict';

// Synthetic cash-out envelopes only. A hold or unknown source requires status reconciliation.
const names={
 api:{funds_received:'funds_received',completed:'completed',paid_out:'paid_out',refunded:'refunded'},
 stellar:{pending_user_transfer_complete:'completed',completed:'paid_out',refunded:'refunded'}
};
export function cashState(source,direction,status){
 assert(direction==='cash-out'&&typeof status==='string'&&typeof source==='string'&&
  Object.hasOwn(names,source)&&Object.hasOwn(names[source],status),'Reconcile cash status');
 return names[source][status];
}
export function wireEvent(route,event){
 if(route!=='cash')return event;
 const {state,...rest}=event;
 const status=Object.entries(names.stellar).find(([,v])=>v===state)?.[0];
 if(status)return {...rest,direction:'cash-out',source:'stellar',status};
 if(state==='funds_received')return {...rest,direction:'cash-out',source:'api',status:state};
 return event;
}
