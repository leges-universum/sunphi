"""Build ordinary Home with the full-width banking forms."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, out = map(Path, sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {
    ("home", "windows-x64"): "f04ada9845f45b266a9c3249948d1fa70ef8806447ebdb593ddb2fb63e4712f3",
    ("home", "linux-x64"): "be9d324109853db4bbdba5eb0e09bd8d72e2130c7832a80ddc48b460cba0f92f",
}
ui = (qa.parent / "bank-deposits/wallet-banks-ui.js").read_bytes()
dialogs = (qa.parents[1] / "desktop/brand/home-dialogs.css").read_bytes()
window_css = "sunphi-network-next/desktop/brand/duebyte-window.css"
node_page = "sunphi-network-next/checkpoint-trial/node-management.html"
packages = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(pkg["folder"]) / ("resources/app" if pkg["platform"] == "windows-x64" else "")
    # The standalone local node page embeds its styles and serves no brand assets.
    page = (root / node_page).read_bytes()
    marker = b'<dialog id="review">'
    action = b'<button id="confirm"'
    end = b'</button></dialog>'
    for anchor in (marker, action, end):
        assert page.count(anchor) == 1, anchor
    page = page.replace(marker, marker.replace(b'>', b' aria-labelledby="review-title">'))
    page = page.replace(action, b'<div class="actions">' + action).replace(end, b'</button></div></dialog>')
    tag = b'</style>'
    position = page.index(tag) + len(tag)
    page = page[:position] + b'<style>' + dialogs + b'</style>' + page[position:]
    replacements = {"sunphi-network-next/checkpoint-trial/wallet-banks.js": ui,
                    window_css: (root / window_css).read_bytes() + b"\n" + dialogs,
                    node_page: page}
    packages.append(build(pkg, out, rcedit, version="0.3.164", pins=pins,
                          wallet_patch=None, replacements=replacements))
(out / "release.json").write_text(json.dumps({"version": "0.3.164", "releases": packages}, indent=2), encoding="utf8")
