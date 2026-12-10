"""Apply the single-bank document layout to both maintained Home clients."""

def replace(source, old, new):
    if source.count(old) != 1:
        raise ValueError(old)
    return source.replace(old, new)


def wallet_ui(source):
    source = replace(source, "const names=['Demo Bank 1','Demo Bank 2','Demo Bank 3'];",
                     "const issuer='Demo Bank 1';")
    source = replace(source, 'who=null,issuer=names[0],generation', 'who=null,generation')
    source = replace(source, 'const currency={},bankSelectors=[];', 'const currency={};')
    start = source.index('  function bankSelector(')
    end = source.index('  async function call', start)
    source = source[:start] + """  function issuingBankRecord(parent){
    const heading=el('h2','USDB issuing bank');
    heading.id='usdb-bank-record-title';
    const record=el('dl',null,'issuer-record');
    record.setAttribute('aria-labelledby',heading.id);
    for(const [label,value] of [
      ['Registered bank name','Not designated'],
      ['Reserve currency','USD'],
      ['Deposit and redemption','Handled by the same issuing bank'],
      ['Bank API','Not connected'],
      ['Document environment','Test · '+issuer]
    ])record.append(el('dt',label),el('dd',value));
    parent.append(heading,record);
  }
""" + source[end:]
    source = replace(source, 'bankSelector(top);','issuingBankRecord(top);')
    source = replace(source,'    issuer=names[0];for(const s of bankSelectors)choose(s,issuer);','')
    source = replace(source,"(names.indexOf(issuer)+1)","1")
    source = replace(source,'||!names.includes(body.issuer)',"||typeof body.issuer!=='string'")
    source = replace(source,'Choose a demo bank to prepare documents. All drafts stay on this device.',
                     'USD deposits and USDB redemption. Test documents are stored on this device.')
    start = source.index("    const issuers=el('fieldset')")
    end = source.index("    button(form,'Save exchange settings'",start)
    source = source[:start] + source[end:]
    source = replace(source,'issuers:names.filter((_,i)=>options[i].checked)','issuers:[issuer]')
    source = replace(source,"'Accepted issuers · '+o.issuers.join(', ')","'Bank terms recorded with this offer'")
    source = replace(source,"'Accepted issuers':n.terms.issuers.join(', ')", "'Test issuing bank':issuer")
    source = replace(source,"'Receiving bank',input('text','Bank name')", "'Beneficiary bank',input('text','Bank named on your USD account')")
    source = replace(source,"'Read the public offer of '+issuer;", "'Test issuing bank · deposit and redemption terms';")
    source = replace(source,"if(e.issuer===issuer&&e.kind===", "if(e.kind===")
    source = source.replace('Review the reserve differences by issuer.', 'Review the reserve account discrepancy.')
    return replace(source, '    .wallet-bank-issuer a{', '''    .wallet-bank-issuer h2,.issuer-record,.issuer-record dd{margin:0}
    .issuer-record{display:grid;grid-template-columns:minmax(8rem,32%) minmax(0,1fr);font-size:14px;line-height:1.5}
    .issuer-record dt,.issuer-record dd{border-bottom:1px solid var(--border);padding:8px 0;overflow-wrap:anywhere}
    .issuer-record dt{color:var(--muted);padding-right:16px}
    .wallet-bank-issuer a{''')


def wallet_api(source):
    source = replace(source,'Choose a demonstration bank.', 'Unknown issuing bank identifier.')
    source = replace(source,'the selected bank’s public offer.', 'the issuing bank’s public offer.')
    source = replace(source, "const {text,offer}=bankTerms(issuer);", """const historicalRead=['receipt','application','invoice-pdf','redemption-pdf'].includes(route);
    if(!historicalRead)assert.equal(issuer,banks[0],'This operation requires the designated USDB issuing bank.');
    const {text,offer}=bankTerms(issuer);""")
    source = replace(source,'{owner,offer,banks,','{owner,offer,banks:[banks[0]],')
    source = replace(source,'history:samples,','history:samples.filter(sample=>sample.issuer===issuer),')
    source = replace(source,'WHERE owner=? AND issuer=? ORDER BY seq DESC\').all(owner,issuer)',
                     'WHERE owner=? ORDER BY seq DESC\').all(owner)')
    source = replace(source, 'issuers.length&&issuers.length<=banks.length&&new Set(issuers).size===issuers.length&&issuers.every(b=>banks.includes(b))',
                     'issuers.length===1&&issuers[0]===banks[0]')
    source = replace(source,'Select the accepted issuing banks.', 'USDB requires its designated issuing bank.')
    source = replace(source, 'data.issuers=node.terms.issuers;', """assert(node.terms.issuers.length===1&&node.terms.issuers[0]===banks[0],'Save current USDB bank terms before publishing.');
          data.issuers=[banks[0]];""")
    return source


def pilot_panel(source):
    source = replace(source, '<small>Issuing bank</small>', '<small>Issuing bank · test environment</small>')
    source = replace(source, '<label for="bank">Bank</label><select id="bank"><option>Demo Clearing Bank</option></select>',
                     '<input type="hidden" id="bank" value="Demo Clearing Bank">')
    return replace(source,'the selected bank’s public offer.', 'the issuing bank’s public offer.')
