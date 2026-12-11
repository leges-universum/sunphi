"""Build the wallet navigation update from the published 0.3.188 archives."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "b9f7458726c0c3c8d0efa30756db2e29ff31a60ff876c55a5e27e37c83020d47",
    ("home", "linux-x64"): "055f9833d9410937a809ee8db72ffa4a3ec9f1a177e52ffb3dbfc4cf30ce4f75",
}


def replace(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)


def wallet_changes(root):
    html = (root / "wallet.html").read_text("utf8")
    html = replace(html, '<button data-tab="network">Network</button>', '')
    html = replace(html, "network:['Network analytics','Inspect the latest verified snapshot. These figures are not live market prices or speed estimates.'],", '')
    start = html.index("screens.loans=")
    end = html.index("const loanScreen=", start)
    html = html[:start] + html[end:]
    html = replace(html, "loanTab.querySelector('.nav-icon').textContent='◇';", '')
    # Corporate authorizations and counterparty verification still belong to the wallet.
    start = html.index('<section id="corporate-account"')
    end = html.index('<section id="reserve-statement"', start)
    corporate = html[start:end]
    html = html[:start] + html[end:]
    security = '<div class="screen screen-grid" data-screen="security" hidden>'
    html = replace(html, security, security + '\n' + corporate)
    roles = [('networkManagement', 'Network management', 'Manage operator admissions and the company reserve.'),
             ('financialOperations', 'Operator desk', 'Review fiat payouts, deposits and approved exchange directions.')]
    for key, label, help_text in roles:
        anchor = '<button data-tab="security">'
        html = replace(html, anchor, f'<button data-tab="{key}" hidden>{label}</button>' + anchor)
        html = replace(html, security, f'<div class="screen screen-grid" data-screen="{key}" hidden></div>\n' + security)
        html = replace(html, 'const screens={', f"const screens={{{key}:['{label}','{help_text}'],")
    start = html.index('<div class="screen" data-screen="network" hidden>')
    end = html.index('<div class="screen" data-screen="exchange"', start)
    analytics = html[start:end].split('\n', 1)[1].rstrip().removesuffix('</div>')
    html = html[:start] + html[end:]
    summary = """<section><h2>Network overview</h2>
<dl id="company-network-counts" class="issuer-record"></dl>
<details><summary>Monitored servers and replica locations</summary>
<div class="statement-scroll"><table class="analytics-table"><thead><tr><th>Server ID</th><th>Replica location on record</th><th>Server observation</th><th>Last report (UTC)</th></tr></thead><tbody id="company-fleet"></tbody></table></div></details></section>"""
    html = replace(html, 'data-screen="networkManagement" hidden></div>',
                   'data-screen="networkManagement" hidden>' + summary + analytics + '</div>')
    html = replace(html, """!document.querySelector('[data-screen="network"]').hidden""",
                   """companyAccess()&&!document.querySelector('[data-screen="networkManagement"]').hidden""")
    html = replace(html, 'function renderAnalytics(s){historySample(s);', '''function renderCompanyOverview(s){
 const list=$('company-network-counts'),body=$('company-fleet'),info=s.companyOverview;
 if(!info||s.locked){list.replaceChildren();body.replaceChildren();return;}
 const stamp=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' '),now=Date.now();
 const rows=info.servers||[],state=r=>r.state==='unreachable'?'No response':now-r.checkedAt>=900000?'Stale report':'Responding';
 const reporting=rows.filter(r=>state(r)==='Responding').length;
 const facts=[['Monitored servers reporting within 15 minutes',info.servers?reporting+' of '+rows.length:'Unavailable'],
   ['Registered home nodes',info.registeredHomes??'Unavailable'],['Validators with voting power',info.validators??'Unavailable'],
   ['Wallets currently online','Wallet sessions are not counted by the network.']];
 const key=JSON.stringify([facts,rows]);if(list.dataset.snapshot===key&&list.childElementCount)return;list.dataset.snapshot=key;
 list.replaceChildren();for(const [k,v] of facts)list.append(element('dt',k),element('dd',String(v)));
 body.replaceChildren();
 for(const r of rows){const tr=document.createElement('tr'),id=element('td',r.id);id.style.overflowWrap='anywhere';
   tr.append(id,element('td',r.location||'Unreported'),element('td',state(r)),element('td',stamp(r.checkedAt)));body.append(tr);}
 if(!rows.length){const tr=body.insertRow(),cell=tr.insertCell();cell.colSpan=4;cell.textContent='No server observations available.';}
}
function renderAnalytics(s){renderCompanyOverview(s);historySample(s);''')
    html = replace(html, "network:'<circle", "financialOperations:'<rect x=\"3\" y=\"5\" width=\"18\" height=\"15\" rx=\"2\"/><path d=\"M3 10h18m-14 5h5\"/>',networkManagement:'<circle")
    html = replace(html, 'function selectTab(name){if(!screens[name]', """let admittedOperator=null;
function companyAccess(){return lastStatus?.locked===false && lastStatus.network==='duebyte-trial-fresh-20261109-v45' &&
  lastStatus.owner==='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es';}
function operatorAccess(){return lastStatus?.locked===false && !!admittedOperator && admittedOperator.owner===lastStatus.owner &&
  admittedOperator.network===lastStatus.network && admittedOperator.expires>Date.now()/1000;}
function syncRoleTabs(){
  for(const [name,allowed] of [['networkManagement',companyAccess()],['financialOperations',operatorAccess()]]){
    const tab=document.querySelector('nav [data-tab="'+name+'"]');tab.hidden=!allowed;
    if(!allowed && tab.hasAttribute('aria-current'))selectTab('overview');
  }
}
function selectTab(name){if((name==='networkManagement'&&!companyAccess())||(name==='financialOperations'&&!operatorAccess())||!screens[name]""")
    html = html.replace('0.3.188', '0.3.189')

    banks = (root / "wallet-banks.js").read_text("utf8")
    start = banks.index("  const tab=document.querySelector('[data-tab=\"loans\"]');")
    end = banks.index("  const drawCompany=", start)
    # Receipt and balance code still shares form helpers with the bank demo.
    # Keep those draft controls outside the document until a real bank is integrated.
    banks = banks[:start] + "  const bank=document.createDocumentFragment();\n" + banks[end:]
    banks = replace(banks, "bank.prepend(companyPanel)", "screen('networkManagement').append(companyPanel)")
    assert banks.count("screen('bankDeposits')") == 3
    banks = banks.replace("screen('bankDeposits')", "screen('networkManagement')")
    banks = replace(banks, "panel.hidden=current()!==company||", "panel.hidden=!companyAccess()||")
    banks = replace(banks, "window.walletBankStatus=()=>{const owner=current();", "window.walletBankStatus=()=>{syncRoleTabs();window.scheduleExchangePicker?.();const owner=current();")
    banks = replace(banks, "desk.append(el('h2','Payment operator accounts'));hub.after(desk);", """screen('financialOperations').append(desk);
    const directions=el('p'),controls=el('div',null,'wallet-bank-actions');
    desk.append(el('h2','Approved directions'),directions,controls);
    const reload=button(controls,'Refresh statements',()=>{
      stamp=0;window.scheduleExchangePicker();
      for(const section of desk.querySelectorAll('details.financial-statement[open]'))section.ontoggle();
    });""")
    banks = replace(banks, "const oldSchedule=window.scheduleExchangePicker;", """let directoryNetwork=null;
    function hideDesk(){
      admittedOperator=null;syncRoleTabs();desk.hidden=true;directions.textContent='';
      for(const section of desk.querySelectorAll('.financial-statement')){
        section.open=false;section.lastElementChild.replaceChildren();
      }
    }
    const oldSchedule=window.scheduleExchangePicker;""")
    banks = replace(banks, "const who=current();\n      if(owner!==who){", """const who=current(),network=lastStatus?.network;
      if(owner!==who||directoryNetwork!==network){
        directoryNetwork=network;hideDesk();""")
    banks = replace(banks, "if(!who||screen('exchange').hidden||Date.now()-stamp<15000)return;", """if(admittedOperator&&!operatorAccess())hideDesk();
      const interval=screen('exchange').hidden&&screen('financialOperations').hidden?60000:15000;
      if(!who||Date.now()-stamp<interval)return;""")
    banks = replace(banks, "if(ticket!==request||who!==current())return;", "if(ticket!==request||who!==current()||network!==lastStatus?.network)return;")
    banks = replace(banks, "desk.hidden=!data.operator;clientHistory.hidden=!data.configured;", """if(data.operator && data.operatorExpires>Date.now()/1000){
          admittedOperator={owner:who,network,expires:data.operatorExpires};syncRoleTabs();desk.hidden=false;
          const own=routes.filter(r=>r.operator===who).map(r=>r.direction.replace('/',' → '));
          directions.textContent=own.length?own.join(' · '):'No approved exchange directions.';
        }else hideDesk();
        clientHistory.hidden=!data.configured;""")
    banks = replace(banks, "if(ticket===request&&entries.length){entries=[];currencies();display();}", "if(ticket===request){hideDesk();if(entries.length){entries=[];currencies();display();}}")
    banks = replace(banks, "const reload=button(controls,", "button(controls,")
    client = (root / 'research/financial-operator-client.mjs').read_text('utf8')
    client = replace(client, "return {configured:true,routes,operator:!!head.operator};", """const admission=head.operator;
    let operatorExpires=0;
    if(admission?.action==='connect' && admission.validUntil>now()){
      let after=0;
      do {
        const page=await post(registry,'/v1/history',{operator:owner,after});session();
        const proof=page.rows.find(row=>row.id===admission.id);
        if(proof){
          const d=proof.decision;checkDecision(d,p);
          assert(d.operator===owner && d.direction==='operator' && d.action==='connect' &&
            hash(d)===admission.id && verify(d,proof.signature,p.company),'Invalid operator admission.');
          operatorExpires=d.validUntil;break;
        }
        if(page.next===null)break;
        assert(Number.isSafeInteger(page.next)&&page.next>0&&(!after||page.next<after));
        after=page.next;
      }while(after);
    }
    return {configured:true,routes,operator:operatorExpires>now(),operatorExpires};""")
    server = (root / 'wallet-server.mjs').read_text('utf8')
    server = replace(server, 'let analyticsRead=null,analyticsCache=null;', """import {reservePolicy as dashboardPolicy} from './research/first-investor-reserve.mjs';
// Documented consensus replica placements, independent of the update monitor's service host.
const placements=new Map([
 ['043bb868101c4e81fc42ab986ff9cccb0bbc5ee0a29fd1e9ccb2f9cf6b488c6e','Helsinki, Finland (2026-12-11)'],
 ['f1f3841c8c80d398e67b4d07e903061564c9fe58791daf02f36c0953efbc0efd','Nuremberg, Germany (2026-12-11)']
]);
let fleetRows=null,fleetCheck=0,fleetPending=null;
async function readCompanyFleet(){
 const res=await fetch(new URL('/server-versions',connection.rpc),{redirect:'error',signal:AbortSignal.timeout(3500)});
 assert(res.ok);const parts=[];let size=0;
 for await(const part of res.body){size+=part.length;assert(size<=262144);parts.push(part);}
 const data=JSON.parse(Buffer.concat(parts)),rows=[];
 for(const [id,r] of Object.entries(data)){
   if(!/^[a-f0-9]{64}$/.test(id)||!Number.isSafeInteger(r?.checkedAt)||r.checkedAt<=0||r.checkedAt>Date.now()+30000)continue;
   if(!['current','available','updating','waiting','paused','needs-review','waiting-quorum','check-failed','unreachable'].includes(r.state))continue;
   rows.push({id,location:placements.get(id)||null,state:r.state,checkedAt:r.checkedAt});
 }
 return rows.length?rows.sort((a,b)=>a.id.localeCompare(b.id)):null;
}
function companyOverview(snapshot){
 if(!fleetPending&&Date.now()-fleetCheck>=60000){
   fleetCheck=Date.now();
   fleetPending=readCompanyFleet().then(rows=>{fleetRows=rows;},()=>{fleetRows=null;}).finally(()=>{fleetPending=null;});
 }
 const roster=snapshot.state.authority?.bondedAdmission?.activeValidators;
 const homes=snapshot.state.rewards?.homeRegistry?.count;
 return {servers:fleetRows,validators:Array.isArray(roster)?roster.filter(v=>v.power>0).length:null,
   registeredHomes:Number.isSafeInteger(homes)&&homes>=0?homes:null};
}
let analyticsRead=null,analyticsCache=null;""")
    server = replace(server, "if(wallet&&bounded&&view&&req.headers['x-duebyte-analytics']==='1'){",
                     """if(wallet&&view&&owner===dashboardPolicy.company&&hash(config)===dashboardPolicy.configHash&&req.headers['x-duebyte-analytics']==='1'){
   snapshot.companyOverview=companyOverview(view);
   if(bounded){""")
    server = replace(server, 'snapshot.analytics=await networkPresentation(view,owner);',
                     'snapshot.analytics=await networkPresentation(view,owner);}')
    return {prefix + "wallet.html": html.encode(), prefix + "wallet-banks.js": banks.encode(),
            prefix + 'wallet-server.mjs': server.encode(),
            prefix + 'research/financial-operator-client.mjs': client.encode()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
    editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    packages = []
    for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
        assert pkg["version"] == "0.3.188"
        root = Path(pkg["folder"]) / ("resources/app" if pkg["platform"] == "windows-x64" else "") / prefix
        packages.append(build(pkg, out, editor, copy=prior.drive != out.drive, version="0.3.189",
                              pins=pins, wallet_patch=None, replacements=wallet_changes(root)))
    (out / "release.json").write_text(json.dumps({"version": "0.3.189", "releases": packages}, indent=2))
