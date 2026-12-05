"""Build Home only, over the released Windows and Linux 0.3.154 packages."""
import argparse
import json
import re
from pathlib import Path
import runpy

qa = Path(__file__).resolve().parent
repo = qa.parents[2]
build = runpy.run_path(str(qa / 'build-settlement-151.py'))['build']
parser = argparse.ArgumentParser(description=__doc__)
for arg in ('prior', 'output', 'rcedit'):
    parser.add_argument(arg, type=Path)
args = parser.parse_args()
pins = {('home', 'windows-x64'): '9ce0bc99f5b572a70cbe3f007708f86213fb122eef3104b8c35d8de52e4306aa',
        ('home', 'linux-x64'): '3deccd1cfd407201d957d8768e58100ead572d54d246572ea26ef36d5c6a03d4'}
prior = json.loads(args.prior.read_bytes())
assert prior['version'] == '0.3.154'
args.output.mkdir(parents=True)
results = []
t = 'sunphi-network-next/checkpoint-trial/'
for previous in prior['releases']:
    if previous['edition'] != 'home':
        continue
    oldroot = Path(previous['folder'])
    if previous['platform'] == 'windows-x64':
        oldroot /= 'resources/app'
    def local(n):
        return (repo/n).read_text(encoding='utf8')
    def original(n):
        return (oldroot/n).read_text(encoding='utf8')
    def replace_once(text, old, new):
        assert text.count(old) == 1, old
        return text.replace(old,new)
    updates = {t+n:local(t+n) for n in ['consumer-ui.js','consumer-cli.mjs','node-management.mjs','node-management.html']}
    # Keep prior edition-specific footer, language settings, binaries and branding.
    html = original(t+'consumer.html')
    panel = local(t+'consumer.html').split('<section id="storage-panel"',1)[1].split('</section></section>',1)[0]
    assert html.count('</section></section>\n<section id="network-panel">') == 1
    updates[t+'consumer.html'] = html.replace('</section></section>\n<section id="network-panel">','</section>\n<section id="storage-panel"'+panel+'</section></section>\n<section id="network-panel">').replace('0.3.154','0.3.155')
    updates[t+'consumer-main.mjs'] = local(t+'consumer-main.mjs').replace("app.commandLine.appendSwitch('lang','en-US');\n",'')
    css = 'sunphi-network-next/desktop/node.css'
    styles = '\n'.join(line for line in local(css).splitlines() if '#storage-' in line)
    assert '#storage-readings meter' in styles
    updates[css] = original(css)+'\n'+styles+'\n'
    wallet = original(t+'wallet.html')
    working = local(t+'wallet.html')
    for start, end in [('.host-resources{','</style></head>'), ('function renderHostResources(', 'function renderMyNodes(')]:
        block = working[working.index(start):working.index(end,working.index(start))]
        wallet = replace_once(wallet,end,block+end)
    wallet = replace_once(wallet,'showServerVersion(line);panel.append(line);','showServerVersion(line);panel.append(line,renderHostResources(n.hostResources));')
    wallet = replace_once(wallet,"pad(get('Date'))+'.'+pad(get('Month')+1)+'.'+get('FullYear')",
                          "pad(get('Month')+1)+'/'+pad(get('Date'))+'/'+get('FullYear')")
    wallet = replace_once(wallet,"new Date(seconds*1000).toLocaleString('en-GB',{timeZone:'UTC'})+' UTC'","checkTime(seconds*1000).utc")
    # These are visible wallet timestamps. Signed data and HTML datetime values stay in their wire format.
    wallet = re.sub(r"new Date\(([\w.*]+)\)\.toISOString\(\)\.slice\(0,10\)",r"checkTime(\1).utc.slice(0,10)",wallet)
    wallet = re.sub(r"new Date\(([\w.*]+)\)\.toISOString\(\)\.replace\('T',' '\)\.slice\(0,19\)\+' UTC'",r"checkTime(\1).utc",wallet)
    wallet = re.sub(r"new Date\(([\w.*]+)\)\.toISOString\(\)",r"checkTime(\1).utc",wallet)
    wallet = re.sub(r"new Date\(([\w.*]+)\)\.toLocaleString\(\)",r"checkTime(\1).local",wallet)
    updates[t+'wallet.html'] = wallet.replace('0.3.154','0.3.155')
    backend = original(t+'wallet-server.mjs')
    backend = "import {createWalletResourceView} from './wallet-host-resources.mjs';\n"+backend
    backend = replace_once(backend,'function status(){','const withHostResources=createWalletResourceView();\nfunction status(){')
    updates[t+'wallet-server.mjs'] = replace_once(backend,'nodesSnapshot:presentation?.nodes??null','nodesSnapshot:wallet&&owner&&view&&presentation?.owner===owner?withHostResources(presentation.nodes):null')
    extra = {t+n:repo/t/n for n in ['home-storage.mjs','storage-display.mjs','owner-storage-sync.mjs','wallet-host-resources.mjs']}
    extra['OWNER-STORAGE.txt'] = repo/t/'owner-storage-guide.txt'
    pack = build(previous,args.output,args.rcedit,False,version='0.3.155',pins=pins,wallet_patch=None,
                 replacements={n:v.encode() for n,v in updates.items()},new_files=extra)
    results.append(pack)
    print(pack['platform'],pack['sha256'],flush=True)
assert len(results)==2
(args.output/'release.json').write_text(json.dumps({'version':'0.3.155','releases':results},indent=2),encoding='utf8')
