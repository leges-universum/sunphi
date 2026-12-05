"""Build the disk disclosure over the verified Home 0.3.155 packages."""
import argparse
import json
from pathlib import Path
import runpy

qa = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
for name in ('prior', 'output', 'rcedit'):
    parser.add_argument(name, type=Path)
args = parser.parse_args()
prior = json.loads(args.prior.read_bytes())
assert prior['version'] == '0.3.155'
pins = {('home', 'windows-x64'): 'f616e35211967c7fd9fdb7b034201dc0b7d0d4a00d6473f7f46390fcd2ec40f9',
        ('home', 'linux-x64'): 'cef119ff53ed0e43126e9da79dc68d8decea3bba7c81396a324cfb23f70c379b'}
build = runpy.run_path(str(qa/'build-settlement-151.py'))['build']
args.output.mkdir(parents=True)
results = []
prefix = 'sunphi-network-next/checkpoint-trial/'
for package in prior['releases']:
    assert package['edition'] == 'home'
    root = Path(package['folder'])
    if package['platform'] == 'windows-x64':
        root /= 'resources/app'
    name = 'consumer.html'
    original = (root/prefix/name).read_text(encoding='utf8')
    working = (qa.parent/name).read_text(encoding='utf8')
    old_start = '<section id="storage-panel"'
    new_start = '<details id="storage-panel"'
    after_connection = '<pre id="log" aria-label="Node operation log"></pre></details>\n'
    assert original.count(old_start) == working.count(new_start) == 1
    assert original.count(after_connection) == working.count(after_connection) == 1
    old_left = original.index(old_start)
    old_right = original.index('</section></section>',old_left) + len('</section>')
    new_left = working.index(after_connection) + len(after_connection)
    assert working.startswith(new_start, new_left)
    new_panel = working[new_left:working.index('\n</div>',new_left)]
    consumer = (original[:old_left] + original[old_right:]).replace(after_connection, after_connection+new_panel+'\n')
    updates = {prefix+name:consumer.replace('0.3.155','0.3.156').encode()}
    css_path = 'sunphi-network-next/desktop/node.css'
    css = (root/css_path).read_text(encoding='utf8')
    assert '.node-dashboard #details{' in css and css.count('#storage-panel { margin-block: 1.5rem; }') == 1
    css = css.replace('.node-dashboard #details','.node-dashboard :is(#details, #storage-panel)')
    start = '#storage-panel { margin-block: 1.5rem; }'
    end = '#storage-readings h3, #storage-readings p'
    working_css = (qa.parent.parent/'desktop/node.css').read_text(encoding='utf8')
    storage_rules = working_css[working_css.index('#storage-readings > div'):working_css.index(end)]
    updates[css_path] = (css[:css.index(start)] + storage_rules + css[css.index(end):]).encode()
    name = 'wallet.html'
    wallet = (root/prefix/name).read_text(encoding='utf8')
    working_lines = (qa.parent/name).read_text(encoding='utf8').splitlines()
    for before,marker in [
        ('.nodes-overview>.panel-body{padding:20px 24px}', '.nodes-overview>.panel-body,'),
        ('<section class="panel"><h2>Connect a server to this wallet</h2>','<section class="panel server-connect">'),
        ('<p id="server-receive-status" role="status" aria-live="polite"></p>','<p id="server-receive-status"')
    ]:
        assert wallet.count(before) == 1
        replacement, = (line for line in working_lines if line.startswith(marker))
        wallet = wallet.replace(before,replacement)
    updates[prefix+name] = wallet.replace('0.3.155','0.3.156').encode()
    for name in ('node-management.html','storage-display.mjs'):
        updates[prefix+name]=(qa.parent/name).read_text(encoding='utf8').encode()
    results.append(build(package,args.output,args.rcedit,version='0.3.156',pins=pins,
                         wallet_patch=None,replacements=updates))
assert len(results) == 2
(args.output/'release.json').write_text(json.dumps({'version':'0.3.156','releases':results},indent=2),encoding='utf8')
