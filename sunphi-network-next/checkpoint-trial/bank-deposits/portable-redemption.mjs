import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const {jsPDF}=createRequire(import.meta.url)('./jspdf.cjs');
export function redemptionPdf(data){
  const doc=new jsPDF({unit:'pt',format:'a4',compress:true});
  doc.addFileToVFS('Plex.ttf',readFileSync(new URL('./IBMPlexMono-Regular.ttf',import.meta.url)).toString('base64'));
  doc.addFont('Plex.ttf','Plex','normal');doc.setFont('Plex');doc.setProperties({title:'DBUSD redemption application'});
  let y=44;
  function line(value,size=10,space=8,link=null){
    doc.setFontSize(size);
    for(const row of doc.splitTextToSize(String(value),492)){
      if(y>786){doc.addPage();y=44;}
      doc.text(row,48,y);if(link)doc.link(48,y-size,doc.getTextWidth(row),size+2,{url:link});y+=size*1.45;
    }
    y+=space;
  }
  function field(name,value){line(name,8,1);line(value);}
  line('DueByte  /  Bank demo',12);line('DBUSD redemption application',20);line('Signed copy · Simulated funds');
  field('APPLICATION REFERENCE',data.ref);
  field('REDEMPTION AND USD PAYOUT',(data.cents/100).toFixed(2)+' DBUSD / '+(data.cents/100).toFixed(2)+' USD');
  field('ISSUING BANK',data.issuer);field('SIGNING WALLET',data.wallet);
  const a=data.account;field('ACCOUNT HOLDER',a.holder);field('RECEIVING BANK',a.bank);
  if(a.rail==='US_ACH'){field('US ACH ROUTING NUMBER',a.routing);field('USD ACCOUNT NUMBER',a.number);}
  else{field('IBAN',a.iban);field('SWIFT / BIC',a.bic);}
  field('PAYOUT STATUS',data.status);line('Acceptance of the public offer',14);line(data.consent);
  line('Public offer · '+data.offer.version,10,8,data.url);field('SIGNED IN UTC',data.acceptedAt+' / '+data.algorithm);
  doc.addPage();y=44;line('Accepted public offer',19);line(data.offerText);line(data.url,10,8,data.url);
  field('OFFER SHA-256',data.offer.sha256);field('SIGNED ACCEPTANCE SHA-256',data.proofDigest);field('APPLICATION REFERENCE',data.ref);
  return Buffer.from(doc.output('arraybuffer'));
}
