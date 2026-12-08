"""Build the USDB display-name release on the verified Home 0.3.168 packages."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
prior, output = map(Path, sys.argv[1:])
pins = {
    ("home", "windows-x64"): "061b7694622d7a673413178d53c3f02b0ad24cd0d42dc8de9b0318f4858f942b",
    ("home", "linux-x64"): "94237482b3de3fc98c1b929c443d771c325a75a97ba4561d17f6935ae5e0b829",
}
prefix = "sunphi-network-next/checkpoint-trial/"
bank = qa.parent / "bank-deposits"
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
output.mkdir(parents=True, exist_ok=True)
results = []
for package in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(package["folder"])
    if package["platform"] == "windows-x64":
        root /= "resources/app"
    changes = {prefix + "wallet-banks.js": (bank / "wallet-banks-ui.js").read_bytes()}
    demo = "bank-demo/" + prefix
    shape = next(line for line in (bank / "panel.css").read_bytes().splitlines()
                 if line.startswith(b':is(button, [role="button"]'))
    brand = "sunphi-network-next/desktop/brand/duebyte-window.css"
    for name in (brand, "bank-demo/" + brand, demo + "bank-deposits/panel.css"):
        changes[name] = (root / name).read_bytes() + b"\n" + shape + b"\n"
    manager = prefix + "node-management.html"
    page = (root / manager).read_bytes()
    assert b"<style>" in page
    changes[manager] = page.replace(b"<style>", b"<style>" + shape + b"\n", 1)
    for name in ["panel.js", "panel.html", "invoice.mjs", "home-consensus.mjs", "ledger.mjs",
                 "portable-redemption.mjs", "home-tab.js", "wallet-banks.mjs", "pilot.mjs"]:
        dest = demo + "bank-deposits/" + name
        data = (root / dest).read_bytes()
        if name == "home-tab.js":
            data = (bank / name).read_bytes()
        elif name == "wallet-banks.mjs":
            data = data.replace(b"DBUSD issuance", b"USDB issuance").replace(b"500.00 DBUSD", b"500.00 USDB")
        else:
            data = data.replace(b"DBUSD", b"USDB")
        changes[dest] = data
    dest = demo + "wallet.html"
    data = (root / dest).read_bytes()
    changes[dest] = (data.replace(b"DBUSD bank demo", b"USDB bank demo")
                     .replace(b"asset==='DBUSD'?asset:", b"asset==='DBUSD'?'USDB':")
                     .replace("r.fields['Node fee earned · DBUSD']".encode(),
                              "(r.fields['Node fee earned · USDB']??r.fields['Node fee earned · DBUSD'])".encode()))
    results.append(build(package, output, editor, version="0.3.169", pins=pins,
                         wallet_patch=None, replacements=changes))
(output / "release.json").write_text(json.dumps({"version": "0.3.169", "releases": results}, indent=2), encoding="utf-8")
