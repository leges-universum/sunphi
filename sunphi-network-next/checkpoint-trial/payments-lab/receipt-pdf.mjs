import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {receiptFor} from './receipt.mjs';

// Reuse the offline PDF writer shipped with Home. All fields come from the local journal.
export function receiptPdf(order){
 const {jsPDF}=createRequire(import.meta.url)('../../../bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/jspdf.cjs');
 const doc=new jsPDF({unit:'pt',format:'a4',compress:true,putOnlyUsedFonts:true});
 const r=receiptFor(order);
 doc.setProperties({title:'SIMULATION - '+r.title,author:'DueByte Home'});
 const ink='#172B3B', muted='#46596A';
 function text(value,x,y,size=11,color=ink,font='normal',align='left'){
  doc.setFont('helvetica',font).setTextColor(color).setFontSize(size);
  doc.text(String(value),x,y,{align});
 }
 const line=y=>doc.setDrawColor('#D4DFE5').line(44,y,551,y);
 doc.addImage(readFileSync(new URL('./letterhead.png',import.meta.url)),'PNG',29,20,170,170*180/564);
 text('SIMULATION  /  TEST FUNDS ONLY',551,51,10,'#845417','bold','right');
 line(82);
 text(r.title,44,119,22,ink,'bold');
 text('Prepared '+new Date().toISOString().slice(0,19).replace('T',' ')+' UTC',551,118,9,muted,'normal','right');
 doc.setFillColor('#EDF3F6').rect(44,139,507,78,'F');
 text(r.caption,60,163,11,muted);
 text(r.net,60,197,23,ink,'bold');
 doc.setFont('helvetica','bold').setFontSize(11);
 const statusLines=doc.splitTextToSize(r.status,238);
 statusLines.forEach((s,i)=>text(s,534,184+(i-(statusLines.length-1)/2)*14,11,ink,'bold','right'));
 text(r.note,44,240,10,muted);
 // Fit a linked pickup, its province and partial returns above the simulation disclaimer.
 doc.setFont('courier','normal').setFontSize(9.6);
 const references=r.references.map(([k,v])=>[k,doc.splitTextToSize(v,505)]);
 const height=references.reduce((sum,[,lines])=>sum+22+14*lines.length,0);
 const rowHeight=Math.min(30,Math.floor((758-274-12-height)/r.rows.length));
 let y=274;
 for(const [k,v] of r.rows){
  text(k,44,y,11,muted);
  text(v.replace('••••','****'),551,y,11,ink,'bold','right');
  line(y+10);y+=rowHeight;
 }
 y+=12;
 text('Test references',44,y,13,ink,'bold');
 for(const [k,lines] of references){
  y+=22;text(k,44,y,9,muted);
  doc.setFont('courier','normal').setFontSize(9.6).setTextColor(ink);
  for(const s of lines){y+=14;doc.text(s,44,y)}
 }
 line(774);
 text('SIMULATION ONLY  /  No payment or cash collection is authorised by this document.',44,795,10,muted,'bold');
 return Buffer.from(doc.output('arraybuffer'));
}
