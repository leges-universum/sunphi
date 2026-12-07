"""Build Home with a pinned public exchange channel independent of node sync."""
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
    ("home", "windows-x64"): "d5fd655badf70e904d2cd1afdfa0c0fb316a846e88d6748f97a0912425560e40",
    ("home", "linux-x64"): "f37b2884913e11c9209723afabb4b700a443ae8abd1c939e94151e1393c8ba14",
}
prefix = "sunphi-network-next/checkpoint-trial/"
style = "sunphi-network-next/desktop/brand/duebyte-window.css"
bank = qa.parent / "bank-deposits"
results = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(pkg["folder"])
    if pkg["platform"] == "windows-x64":
        root /= "resources/app"
    server = (root / prefix / "wallet-server.mjs").read_text(encoding="utf8")
    def replace(old, new):
        global server
        assert server.count(old) == 1, old
        server = server.replace(old, new)
    replace("assert(!paymentLane.pending||corporateRequest||proposalRead||",
            "const exchangeRequest=req.url==='/wallet-bank/state'||req.url.startsWith('/wallet-bank/board-')||"
            "['/wallet-bank/exchange-enable','/wallet-bank/exchange-terms'].includes(req.url);\n"
            " assert(!paymentLane.pending||exchangeRequest||corporateRequest||proposalRead||")
    replace("verifiedState,boardAvailable:!!boardUrl,", "verifiedState,boardAvailable:!!boardUrl||hash(config)==='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c',")
    replace("const url=new URL(boardUrl);", "const url=boardUrl?new URL(boardUrl):null;")
    replace("assert(!url.username&&!url.password&&", "assert(!url||!url.username&&!url.password&&")
    replace("const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),",
            "const packet=JSON.stringify({body:b,signature:sign(b,wallet.key.privateKey)});\n"
            "       const response=url?await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),")
    replace("body:JSON.stringify({body:b,signature:sign(b,wallet.key.privateKey)})});",
            "body:packet}):await postPublicBoard(home,packet);")
    server = "import {postPublicBoard} from './bank-deposits/public-board-transport.mjs';\n" + server
    files = {prefix+"wallet-server.mjs": server.encode(), prefix+"wallet-banks.js": (bank/"wallet-banks-ui.js").read_bytes(),
             style: (root/style).read_bytes()+b"\n"+(qa.parents[2]/style).with_name("field-focus.css").read_bytes()}
    additions = {prefix+"bank-deposits/public-board-transport.mjs": bank/"public-board-transport.mjs"}
    results.append(build(pkg,out,rcedit,version="0.3.167",pins=pins,wallet_patch=None,replacements=files,new_files=additions))
(out/"release.json").write_text(json.dumps({"version":"0.3.167","releases":results},indent=2),encoding="utf8")
