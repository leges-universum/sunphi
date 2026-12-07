import {offerText,offer} from './offer.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
// Include the accepted edition so the printed copy remains readable offline.
export function invoicePdf(invoice,origin,terms=offerText) {
  assert.equal(invoice.offer.sha256,createHash('sha256').update(terms).digest('hex'));
  const url=new URL(invoice.offer.path,origin).href;
  const escape=text=>String(text).replace(/[()\\]/g,'\\$&');
  const lines=[];
  function line(y,size,value,bold=false) {
    lines.push(`BT /${bold?'B':'R'} ${size} Tf 52 ${y} Td (${escape(value)}) Tj ET`);
  }
  line(778,16,'DueByte',true); line(734,28,'Deposit payment invoice',true);
  line(700,12,'Bank sandbox / demonstration only. Do not send funds.');
  line(632,12,'Amount due in USD'); line(599,27,(invoice.cents/100).toFixed(2),true);
  line(537,11,'ISSUING BANK'); line(514,15,invoice.issuer);
  line(472,11,'DEMONSTRATION ACCOUNT'); line(449,15,invoice.account);
  line(407,11,'PAYMENT REFERENCE'); line(384,13,invoice.ref);
  line(342,11,'PILOT WALLET'); line(319,15,invoice.owner);
  line(261,12,'One confirmed USD credits one DBUSD from this issuer.');
  line(237,12,'The issuing bank administers deposit interest.');
  line(192,11,'SIGNED PUBLIC OFFER');
  line(172,12,invoice.issuer+' / version '+invoice.offer.version+' / '+(invoice.algorithm??'ML-DSA-44'),true);
  line(154,10,url);
  line(136,10,'Signed '+invoice.acceptedAt+' (UTC). Accepted text follows on page 2.');
  line(65,10,'DueByte Deposit Dollar  /  Closed bank pilot');
  const stream=lines.join('\n');
  lines.length=0;line(775,20,'Accepted public offer',true);
  terms.split('\n').forEach((s,i)=>line(723-i*26,11,s));
  line(472,10,'SHA-256 of the accepted UTF-8 text');line(452,9,invoice.offer.sha256);
  line(412,10,'Invoice reference');line(392,12,invoice.ref);
  line(350,10,'Signing wallet address');line(330,9,invoice.wallet);
  line(290,10,'SHA-256 of the signed acceptance record');line(270,9,invoice.proofDigest);
  const attachment=lines.join('\n'),resources='/MediaBox [0 0 595 842] /Resources << /Font << /R 4 0 R /B 5 0 R >> >>';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 8 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R '+resources+' /Annots [7 0 R] /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /Annot /Subtype /Link /Rect [50 150 544 168] /Border [0 0 0] /A << /S /URI /URI ('+escape(url)+') >> >>',
    '<< /Type /Page /Parent 2 0 R '+resources+' /Contents 9 0 R >>',
    '<< /Length '+attachment.length+' >>\nstream\n'+attachment+'\nendstream'];
  let file='%PDF-1.4\n'; const offsets=[0];
  for(const [index,obj] of objects.entries()){offsets.push(file.length);file+=(index+1)+' 0 obj\n'+obj+'\nendobj\n';}
  const start=file.length;
  file+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(file+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n','ascii');
}
