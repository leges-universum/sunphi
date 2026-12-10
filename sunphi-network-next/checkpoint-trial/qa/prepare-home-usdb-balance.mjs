// Generate the changed Home files from the signed 0.3.182 package.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const [base,output]=process.argv.slice(2).map(p=>resolve(p));
const prefix='sunphi-network-next/checkpoint-trial';
assert.notEqual(base,output);
const source=readFileSync(join(base,prefix,'wallet-banks.js'));
assert.equal(createHash('sha256').update(source).digest('hex'),'6e744448f0cf42ae7711014354de5dde07fb7abe2d7ba0b44e4dc2a9fac54dfd');
let ui=source.toString();
const start=ui.indexOf('  const companyPanel='),end=ui.indexOf('return drawCompany;',start);
assert(start>0&&end>start);
ui=ui.slice(0,start)+readFileSync(join(import.meta.dirname,'home-company-controls.js'),'utf8')+'\n'+ui.slice(end);
function change(before,after){
  assert.equal(ui.split(before).length,2,before);ui=ui.replace(before,()=>after);
}
change('    drawCompany();\n    const s=state;', '    const s=state;');
assert.equal(ui.split('Deposit and receive USDB').length,3);
ui=ui.replaceAll('Deposit and receive USDB','Deposit USD and receive USDB');
change('Minimum deposit · 1,000.00 USD. Review and save a demo invoice. USDB issuance requires confirmation from a connected bank.',
  'Bank API offline. You can review a test invoice. With a connected bank, each dollar of a confirmed USD deposit credits one USDB to this wallet.');
change("if(row){row.children[1].textContent=s?'0.00':'—';",
  "if(row){row.children[1].textContent='—';row.querySelector('.asset-status').textContent='Awaiting verified balance';");
change("el('td','Awaiting bank issuance','asset-status')","el('td','Awaiting verified balance','asset-status')");
change("    quote.textContent='Available · 0.00 USDB. No issuing bank is connected.';",
  "    drawCompany();\n    quote.textContent='No issuing bank is connected.';");
mkdirSync(join(output,prefix,'research'),{recursive:true});
writeFileSync(join(output,prefix,'wallet-banks.js'),ui);
writeFileSync(join(output,prefix,'research/home-company-usdb.mjs'),readFileSync(join(import.meta.dirname,'../research/home-company-usdb.mjs')));
const verifier=readFileSync(join(base,prefix,'research/bounded-query.mjs'),'utf8');
const anchor=" else if(request.type==='company-usdb')";
assert.equal(verifier.split(anchor).length,2);
writeFileSync(join(output,prefix,'research/bounded-query.mjs'),
  "import {workingExchangeRecord} from './working-exchange-read.mjs';\n"+
  verifier.replace(anchor," else if(request.type==='native-exchange')data=workingExchangeRecord(get,request.id);\n"+anchor));
writeFileSync(join(output,prefix,'research/working-exchange-read.mjs'),readFileSync(join(import.meta.dirname,'../research/working-exchange-read.mjs')));
