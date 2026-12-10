"""Build Home 0.3.177 from the public 0.3.176 archives."""
import json
import re
import runpy
import sys
from home_single_issuer_177 import wallet_ui, wallet_api, pilot_panel
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, output = map(Path, sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
build = runpy.run_path(str(qa / 'build-settlement-151.py'))['build']
editor = qa.parents[2] / 'sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe'
pins = {('home','windows-x64'): '9b0181932aad030cc84864e8b5cef3c5542c01fb3cf9f886f2b958a0f4232fa1',
        ('home','linux-x64'): 'f39880b2488a6ac301d33bd4e8d708fe68bcce0b13717156f7527deb4a933e22'}
board = 'sunphi-network-next/checkpoint-trial/wallet-banks.js'
wallet = 'sunphi-network-next/checkpoint-trial/wallet.html'
css = 'sunphi-network-next/desktop/brand/duebyte-window.css'
old = (qa/'home-exchange-picker-176.js').read_text('utf8').rstrip()
new = (qa/'home-native-pairs-177.js').read_text('utf8').rstrip()
results = []
def once(s, a, b):
    assert s.count(a)==1,a
    return s.replace(a,b)

def move_operator(js):
    for a,b in [
        ("selectTab('exchange');management.open=true;", "selectTab('collateral');management.open=true;"),
        ("screen('exchange').prepend(management);", "screen('collateral').append(management);"),
        ("if(management.open&&!screen('exchange').hidden)", "if(management.open&&!screen('collateral').hidden)"),
        ("!management.hidden&&!screen('exchange').hidden", "!management.hidden&&!screen('collateral').hidden"),
        ("observe(screen('exchange'),{attributes:true,attributeFilter:['hidden']})", "observe(screen('collateral'),{attributes:true,attributeFilter:['hidden']})"),
        ("modal('Review exchange choice',{'Server node':o.node,'Operator wallet':o.owner,", """const source=$('exchange-pay-coin-address').value.trim(),dest=$('exchange-receive-coin-address').value.trim();
          if(source!==current())throw Error('Select the wallet that owns the USDB being offered.');
          if(dest!==current()&&dest!==o.owner)throw Error('Use your wallet or the node wallet on this offer.');
          modal('Review exchange choice',{'Sending address':source,'Receiving address':dest,'Server node':o.node,'Exchange wallet':o.owner,""")]:
        js=once(js,a,b)
    return js

def directory_ui(js):
    js=once(js,'  function operatorForm(n){',(qa/'node-exchange-directory-177.js').read_text('utf8')+'\n  function operatorForm(n){')
    js=once(js,"    const rate=field(form,'Purchase rate", "    venueTerms(form,n);\n    const rate=field(form,'Purchase rate")
    js=once(js,"section.dataset.server=n.id;operator.append(section);","""const legacy=el('details');legacy.append(el('summary','Previous rate requests and settings'));
    const currentTerms=form.firstElementChild;for(const item of [...form.children])if(item!==currentTerms)legacy.append(item);
    for(const item of [...section.children])if(item!==form&&item.tagName!=='H2'&&item.className!=='address')legacy.append(item);
    section.append(legacy);section.dataset.server=n.id;operator.append(section);""")
    js=once(js,"const owner=current();await call('exchange-enable',{node:n.id,enabled:true});", "const owner=current();await board('register-venue',{node:n.id});await call('exchange-enable',{node:n.id,enabled:true});")
    for name in ['withdrawal','i']:
        js=once(js,f"sale.value={name}.value;selectTab('exchange');sale.focus();", f"selectTab('exchange');const pay=$('exchange-pay-coin');pay.value='USDB';pay.dispatchEvent(new Event('change'));const amount=$('native-exchange-amount');amount.value={name}.value;amount.focus();")
    return js

def directory_api(s):
    s=once(s,"'offer','withdraw'].includes(kind)&&data", "'offer','withdraw','register-venue','venues','set-pair-rate'].includes(kind)&&data")
    return once(s,"      if(['inbox','selections','offer','publish-rate','withdraw'].includes(kind)){", """      if(kind==='register-venue')assert(exchanges().some(n=>n.id===data.node),'Verify the wallet link to your node first.');
      if(['inbox','selections','offer','publish-rate','withdraw','set-pair-rate'].includes(kind)){""")

extra_css="""
#exchange-hub .exchange-address-label{margin-top:12px}
#exchange-hub .exchange-choice input{box-sizing:border-box;width:100%;min-width:0;min-height:40px}
#exchange-hub .exchange-choice>div{min-width:0}
#exchange-hub.native-pairs #exchange-chooser,#usdb-board-controls [hidden]{display:none!important}
#previous-external-exchanges :is(#broker-form,#broker-retry,#broker-guidance,#purchase-form,#two-way-form,#ask-form,#series-form,#series-offer-form){display:none!important}
#exchange-hub table button.address{max-width:100%;overflow-wrap:anywhere;white-space:normal;text-align:left}
#exchange-hub table tr:has(button){cursor:pointer}
#exchange-hub table button[aria-pressed=true]{border-color:#f47b20}
#external-transfer-check,#exchange-prices,#previous-external-exchanges :is(#seller-panel,#limit-asks,#series-offer-form,#two-way-directions,#two-way-assets){display:none!important}
#usdb-board-controls>details{margin-top:16px}
#exchange-hub.pairs-ready~#broker-panel :is(label[for=broker-receive-address],#broker-receive-address,label[for=broker-refund-address],#broker-refund-address),
#exchange-hub.pairs-ready~#legacy-purchase-panel :is(label[for=purchase-refund],#purchase-refund),
#exchange-hub.pairs-ready~#two-way-panel :is(label[for=two-way-address],#two-way-address){display:none}
"""
def improve_wallet(html):
    html=native_copy(html)
    html=once(html," row('Provider',brokerSelected()?.label??v.provider);",""" row('Provider',brokerSelected()?.label??v.provider);
 if(t.from?.amount && t.to?.amount){
  const parts=v=>{const [n,f='']=String(v).split('.');return /^\\d+$/.test(n)&&/^\\d*$/.test(f)?[BigInt(n+f),10n**BigInt(f.length)]:null;};
  const a=parts(t.from.amount),b=parts(t.to.amount);
  if(a&&b&&a[0]>0n){const rate=b[0]*a[1]*100000000n/(a[0]*b[1]);if(rate>0n){const text=(rate/100000000n)+'.'+String(rate%100000000n).padStart(8,'0');row('Exchange rate','1 '+t.from.symbol+' ≈ '+text.replace(/0+$/,'').replace(/\\.$/,'')+' '+t.to.symbol);}}
 }""")
    return html

def native_copy(html):
    for a,b in [
        (' BTC and Ethereum fees are separate.',''),
        ('Buy DUBYT with Bitcoin or USDC when an offer is available.','Choose DUBYT or USDB and compare node exchange rates.'),
        ('Buy or sell DUBYT with Bitcoin or USDC on the supported test route.','Choose DUBYT or USDB and compare node exchange rates.'),
        ('Exchange DUBYT with Bitcoin, USDC, USDT or USDB when a qualified offer is available.','Choose DUBYT or USDB and compare node exchange rates.'),
        ("['DUBYT','USDC','USDT','BTC'].map(asset", "['DUBYT'].map(asset"),
        ('function drawAssets(rows){assetsRows=rows;', "function drawAssets(rows){rows=rows.filter(a=>a.asset==='DUBYT');assetsRows=rows;"),
        ("$('asset-message').textContent=r.message;", "$('asset-message').textContent='';"),
        ('<section id="external-transfer-check">','<section id="external-transfer-check" hidden inert>'),
        ('<details id="exchange-prices">','<details id="exchange-prices" hidden inert>'),
        ("if(priceBusy||!exchangePrices.open", "if(exchangePrices.hidden||priceBusy||!exchangePrices.open")]:
        html=html.replace(a,b)
    html=re.sub(r'Industry examples include JPM Coin.*?A live DueByte deposit', 'A live DueByte deposit',html,count=1)
    html=re.sub(r'<details><summary>Networks &amp; external wallets</summary>.*?</details>', '',html,count=1)
    return html
for package in json.loads((prior/'release.json').read_bytes())['releases']:
    assert package['version']=='0.3.176'
    root = Path(package['folder']) / ('resources/app' if package['platform']=='windows-x64' else '')
    js = (root/board).read_text('utf8')
    assert js.count(old)==1
    styles = (root/css).read_text('utf8')
    api='bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/wallet-banks.mjs'
    service='sunphi-network-next/checkpoint-trial/bank-deposits/exchange-board.mjs'
    panel='bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/panel.html'
    edits = {board:wallet_ui(directory_ui(move_operator(js.replace(old,new)))).encode(),
             api:wallet_api(directory_api((root/api).read_text('utf8'))).encode(),
             service:(qa.parent/'bank-deposits/exchange-board.mjs').read_bytes(),
             panel:pilot_panel((root/panel).read_text('utf8')).encode(),
             css:(''.join(line for line in styles.splitlines(True) if '.exchange-pair-field' not in line)+extra_css).encode(),
             wallet:improve_wallet((root/wallet).read_text('utf8')).replace('0.3.176','0.3.177').encode()}
    results.append(build(package,output,editor,version='0.3.177',pins=pins,wallet_patch=None,replacements=edits))
(output/'release.json').write_text(json.dumps({'version':'0.3.177','releases':results},indent=2))
