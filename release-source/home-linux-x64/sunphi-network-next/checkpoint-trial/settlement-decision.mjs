// Read only from a verified ledger view. Approval alone never authorizes an order.
export const exchangeTopic='5cafe96fd0920b14e94a88ecfc0295004e74f866d20a36d02c0ac24cdec4c840';
export const exchangeWording='c2eae30f68d17e6b5e98f4e06befce914f1e80137e9a8aee643c91ce6e3879f6';
const network='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c';
export const adoptedRecord='24cdb90ee6e3e648b5589c51287decaaa374ec00409f4063e34ec29c09dd9e84';
export function operationalApproval(state,get,hash){
 return state.height>=384171&&exchangeApproved(state,get,hash)&&hash(get('operator-ballots/'+exchangeTopic))===adoptedRecord;
}
export function exchangeApproved(state,get,hash){
 if(state.configHash!==network||!Number.isSafeInteger(state.height)||state.height<=384085)return false;
 const row=get('operator-ballots/'+exchangeTopic);
 if(row?.status!=='adopted'||row.id!==exchangeTopic||row.filed!==384085||
    !Number.isSafeInteger(row.openHeight)||row.openHeight<row.filed||row.openHeight>state.height||
    row.weightBasis!=='FULL_CONFIRMED_NODE_STAKE_V1'||row.closurePolicy?.rule!=='STRICT_MAJORITY_OF_OPENING_WEIGHT_V1')return false;
 const p=row.proposal,original=row.original;
 if(!p||!original||Object.hasOwn(p,'slate')||Object.hasOwn(p,'change')||
    p.implementationHash!==exchangeWording||typeof p.title!=='string'||typeof p.text!=='string'||
    p.title!==original.title||p.text!==original.text||hash([p.title,p.text])!==exchangeWording)return false;
 const head=get('operator-ballots/head');
 return Array.isArray(head?.live)&&!head.live.includes(exchangeTopic)&&
  Array.isArray(head.community)&&!head.community.includes(exchangeTopic);
}
