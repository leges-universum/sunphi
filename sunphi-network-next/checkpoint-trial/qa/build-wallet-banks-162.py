"""Add the three simulated issuers to the ordinary, pinned Home 0.3.161 wallet."""
import json
import re
from pathlib import Path
import runpy
import sys

qa = Path(__file__).resolve().parent
prior, out = map(Path, sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)
prefix = "sunphi-network-next/checkpoint-trial/"
demo = "bank-demo/" + prefix + "bank-deposits/"
source = qa.parent / "bank-deposits"
pins = {("home", "windows-x64"): "ae6f605407239dbc4c42c0977e060e32b550a12b093ba250e40752b292fc82ad",
        ("home", "linux-x64"): "ea624978f0c483582d3cd0517444e81a7aa794ba83d760ccc20953a4bcbcb49a"}
builder = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
version = "0.3.162"

def once(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)

public_routes = """
 if(req.method==='GET'&&req.url==='/wallet-banks.js'){
   res.setHeader('Content-Type','text/javascript');res.end(readFileSync(join(import.meta.dirname,'wallet-banks.js')));return;
 }
 const offerRoute=/^\\/wallet-bank\\/offer\\/([1-3])$/.exec(req.url);
 if(req.method==='GET'&&offerRoute){
   res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(bankTerms(banks[Number(offerRoute[1])-1]).text);return;
 }
"""
authenticated_routes = """
 if(req.url.startsWith('/wallet-bank/')){
   assert(wallet&&owner&&q.owner===owner,'Open the selected wallet first.');
   bankAccounts??=openWalletBanks(join(home,'simulated-bank-accounts'),config.chainId);
   const result=await bankAccounts.dispatch(req.url.slice('/wallet-bank/'.length),q,{
     owner,validateAddress:bankWalletAddress,unlock:password=>store.openVault(store.vault(activeId),password),
     origin:'http://127.0.0.1:'+port
   });
   assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');
   res.setHeader('Content-Type',Buffer.isBuffer(result)?'application/pdf':'application/json');
   res.end(Buffer.isBuffer(result)?result:JSON.stringify(result));return;
 }
"""
results = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(pkg["folder"]) / ("resources/app" if pkg["platform"] == "windows-x64" else "")
    server = (root / prefix / "wallet-server.mjs").read_text(encoding="utf8")
    server = "import {walletAddress as bankWalletAddress} from './indexed-wallet-payment.mjs';\nimport {banks,bankTerms,openWalletBanks} from '../../"+demo+"wallet-banks.mjs';\nlet bankAccounts;\n"+server
    server = once(server, " if(req.method==='GET'&&req.url==='/activity-plots.js')",public_routes+" if(req.method==='GET'&&req.url==='/activity-plots.js')")
    server = once(server, " if(req.url==='/nodes/vote-access'){", authenticated_routes+" if(req.url==='/nodes/vote-access'){")
    server = once(server, "wallet?.close();store.close();client.close();process.exit(0);","bankAccounts?.close();wallet?.close();store.close();client.close();process.exit(0);")
    html = (root / prefix / "wallet.html").read_text(encoding="utf8").replace(pkg["version"],version)
    html = once(html,"</body>",'<script src="/wallet-banks.js"></script></body>')
    html = once(html,"lastStatus=s;connectionHealth", "lastStatus=s;queueMicrotask(()=>window.walletBankStatus?.());connectionHealth")
    replacements = {prefix+"wallet-server.mjs":server.encode(),prefix+"wallet.html":html.encode(),
                    demo+"invoice.mjs":(source/"invoice.mjs").read_bytes()}
    additions = {prefix+"wallet-banks.js":source/"wallet-banks-ui.js",demo+"wallet-banks.mjs":source/"wallet-banks.mjs"}
    win = pkg["platform"] == "windows-x64"
    page = "consumer.html" if win else "node-management.html"
    script = "consumer-ui.js" if win else page
    view = (root / prefix / page).read_text(encoding="utf8")
    view, count = re.subn(r'<section(?: class="panel")?><h2>DBUSD bank demo</h2>.*?</section>', '', view, count=1, flags=re.S)
    assert count == 1
    code = (root / prefix / script).read_text(encoding="utf8") if win else view
    start = code.index("$('bank-demo-open').onclick=" if win else "$('demo-open').onclick=")
    end = code.index("$('connect').onclick=" if win else "$('logout').onclick=", start)
    assert len(code[start:end].splitlines()) == 2
    code = code[:start] + code[end:]
    replacements[prefix+page] = (view if win else code).replace(pkg["version"],version).encode()
    if win:
        replacements[prefix+script] = code.encode()
    results.append(builder(pkg,out,rcedit,version=version,pins=pins,wallet_patch=None,replacements=replacements,new_files=additions))
    print(results[-1]["platform"],results[-1]["sha256"],flush=True)
(out/"release.json").write_text(json.dumps({"version":version,"releases":results},indent=2),encoding="utf8")
