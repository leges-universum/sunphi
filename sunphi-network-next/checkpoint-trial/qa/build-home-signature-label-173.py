"""Add the approved node and wallet label to the published Home 169 packages."""
import json
import re
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
prior, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
trial = "sunphi-network-next/checkpoint-trial/"
brand = "sunphi-network-next/desktop/brand/duebyte-window.css"
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {
    ("home", "windows-x64"): "8f49e69a96e77dfa34d99d123b0aafd55a8bf538364d37a0fba603f38828aecd",
    ("home", "linux-x64"): "c96b36bebc1729cf0c1b89c51748bd4e80ad77774083b3a0b77d807ff327b4a5",
}
source = (qa.parent / "consumer.html").read_bytes()
label = re.search(rb'(<span class="pq-signature-label">.+?</span>\s*</span>)</header>', source, re.S)[1]
css = (qa.parents[2] / brand).read_bytes()
styles = css[css.index(b"/* The shield"):css.index(b".desktop-caption{")]

def replace_once(data, old, new):
    if data.count(old) != 1:
        raise ValueError("Unexpected base package layout: " + repr(old))
    return data.replace(old, new, 1)

results = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(pkg["folder"])
    if pkg["platform"] == "windows-x64":
        root /= "resources/app"
    def content(name):
        return (root / name).read_bytes()
    node, wallet, preload = [trial + f for f in ("consumer.html", "wallet.html", "consumer-preload.cjs")]
    header = re.search(rb"<header>.*?</header>", content(wallet), re.S)[0]
    header_new = replace_once(header, b'<span class="tag">', b'<div class="wallet-header-actions"><span class="tag">')
    header_new = replace_once(header_new, b"</button></header>", b"</button></div>" + label + b"</header>")
    changes = {
        node: replace_once(content(node), b'<span class="node-label">HOME</span>', label),
        wallet: replace_once(content(wallet), header, header_new),
        brand: replace_once(content(brand), b".desktop-caption{position:sticky", styles + b".desktop-caption{position:sticky"),
        preload: replace_once(content(preload), b"document.querySelector('header')?.append(button);",
                              b"(document.querySelector('.wallet-header-actions') ?? document.querySelector('header'))?.append(button);"),
    }
    for name in (wallet, node):
        changes[name] = changes[name].replace(b"0.3.169", b"0.3.173")
    results.append(build(pkg, output, editor, copy=True, version="0.3.173", pins=pins,
                         wallet_patch=None, replacements=changes))
(output / "release.json").write_text(json.dumps({"version": "0.3.173", "releases": results}, indent=2))
