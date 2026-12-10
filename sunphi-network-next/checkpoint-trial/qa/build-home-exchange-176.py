"""Apply the Home exchange and header changes to the verified 174 packages."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
trial = "sunphi-network-next/checkpoint-trial/"
brand = "sunphi-network-next/desktop/brand/duebyte-window.css"
prior, out = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
version = "0.3.176"
pins = {
    ("home","windows-x64"): "92366e31a09bbcff3d1818707cb0304d0effc6bc048f1a13c3cdff004c8701cc",
    ("home","linux-x64"): "65c697be63747404fc2986b855068b7141b567a0cd07e472248c40368600f835",
}

def sub(s, old, new):
    if s.count(old) != 1:
        raise ValueError("Unexpected source at "+old[:80])
    return s.replace(old,new,1)

def wallet(s):
    s=sub(s,'<span class="tag">DueByte network</span>','')
    s=sub(s,'<option value="XMR">Monero · XMR</option>','')
    s=s.replace("USDT or Monero","USDT or USDB")
    s=s.replace(",XMR:'Monero · XMR'","")
    s=sub(s,"asset==='XMR'?'Monero network · Network fees are paid in XMR.':","")
    s=sub(s,"asset==='XMR'?'Monero exchange is not available yet. An approved provider and payment route are required. No payment is requested.':","")
    for name in ['renderExchangeChoice','renderBrokerChoice']:
        s=sub(s,'function '+name+'(){','function '+name+'(){\n window.scheduleExchangePicker?.();')
    # The existing route controls still own quotes, order context and provider state.
    s=sub(s,'<section id="exchange-chooser" aria-labelledby="exchange-choice-title">\n<h2 id="exchange-choice-title">Choose your exchange</h2>',
        '<section id="exchange-hub" aria-labelledby="exchange-choice-title">\n<h2 id="exchange-choice-title">Choose your exchange</h2>\n<div id="exchange-chooser">')
    s=sub(s,'<p id="exchange-unavailable" role="status" aria-live="polite" hidden></p>','<p id="exchange-unavailable" role="status" aria-live="polite" hidden></p></div>')
    if 'pairs=provider.routes.map' in s:
        s=sub(s,"pairs=provider.routes.map","pairs=provider.routes.filter(r=>r.from!=='XMR'&&r.to!=='XMR').map")
    return s

def board(s):
    s=sub(s,"const customer=el('section');customer.append(el('h2','Exchange USDB for DUBYT'));",
          "const customer=el('div');customer.id='usdb-board-controls';")
    return sub(s,"screen('exchange').prepend(management,customer);",
        "screen('exchange').prepend(management);\n"+(qa/'home-exchange-picker-176.js').read_text(encoding='utf8'))

def styles(s):
    anchor='header .pq-signature-label svg{'
    return sub(s,anchor,(qa/'home-exchange-picker-176.css').read_text(encoding='utf8')+'\n'+anchor)

if '--workspace' in sys.argv:
    for f,change in [(qa.parent/'wallet.html',wallet),(qa.parent/'bank-deposits/wallet-banks-ui.js',board),(qa.parents[2]/brand,styles)]:
        old=f.read_bytes()
        src=old.decode().replace('\r\n','\n')
        if 'exchange-hub' in src or 'scheduleExchangePicker' in src: continue
        text=change(src)
        if b'\r\n' in old: text=text.replace('\n','\r\n')
        f.write_bytes(text.encode())
else:
    build=runpy.run_path(str(qa/'build-settlement-151.py'))['build']
    editor=qa.parents[2]/'sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe'
    results=[]
    for pkg in json.loads((prior/'release.json').read_bytes())['releases']:
        assert pkg['version']=='0.3.174'
        root=Path(pkg['folder'])/('resources/app' if pkg['platform']=='windows-x64' else '')
        edits={}
        for name,change in [(trial+'wallet.html',wallet),(trial+'wallet-banks.js',board),(brand,styles)]:
            data=change((root/name).read_text(encoding='utf8'))
            if name.endswith('wallet.html'): data=data.replace('0.3.174',version)
            edits[name]=data.encode('utf8')
        results.append(build(pkg,out,editor,version=version,pins=pins,wallet_patch=None,replacements=edits))
    (out/'release.json').write_text(json.dumps({'version':version,'releases':results},indent=2),encoding='utf8')
