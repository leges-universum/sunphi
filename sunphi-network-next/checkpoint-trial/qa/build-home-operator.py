"""Build the operator wallet from the verified public 0.3.184 packages."""
import json
import re
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prefix = "sunphi-network-next/checkpoint-trial/"
version = "0.3.185"
pins = {("home", "windows-x64"): "7c277c8817d0a959bff4357eda46918ebe93445f2b396c25c12014fd9e85eada",
        ("home", "linux-x64"): "fb15fcf1a2b3c51a6925b09be565bef6bf53df00d05288d0579dc8a487636436"}


def between(source, start, end, replacement):
    assert source.count(start) == 1 and source.count(end) == 1, (start, end)
    left = source.index(start)
    return source[:left] + replacement + source[source.index(end, left):]


def changes(base):
    html = (base / "wallet.html").read_text("utf8")
    badge = re.search(r'(<span class="pq-signature-label".*?</span>\s*</span>)</header>', html, re.S)
    assert badge
    html = html.replace(badge.group(), "</header>").replace("</a></footer>", "</a>" + badge[1] + "</footer>")
    assert badge[1] in html[html.index("</main><footer>"):]
    html = html.replace("0.3.184", version).replace('<section aria-labelledby="reserve-access-title">',
                                                     '<section hidden aria-labelledby="reserve-access-title">')
    html = html.replace("Choose DUBYT or USDB and compare node exchange rates.",
                        "Exchange DUBYT and USDB. For fiat payments, choose a licensed operator that supports your currency and payout method.")
    html = html.replace("</style></head>", (qa / "home-operator-wallet.css").read_text("utf8") + "\n</style></head>")
    ui = (base / "wallet-banks.js").read_text("utf8")
    ui = between(ui, "    const hub=$('exchange-hub'),box=el('section'),heading=", "  (() => {\n    const hub=$('exchange-hub'),pane=",
                 (qa / "home-operator-picker.js").read_text("utf8") + "\n  }\n\n")
    ui = ui.replace("    const oldSchedule=window.scheduleExchangePicker;",
                    (qa / "home-financial-statements.js").read_text("utf8")+"\n    const oldSchedule=window.scheduleExchangePicker;")
    ui = ui.replace("'Funded node exchanges'", "'Exchange operators'")
    ui = between(ui, "    const offerTable=el('table')", "    const opFields=",
                 (qa / "home-funded-picker.js").read_text("utf8") + "\n")
    ui = between(ui, "      const offers=view.offers.filter(", "      opRecords.replaceChildren();", "      drawOptions();\n")
    ui = ui.replace("    qty.oninput=preview;", "    qty.oninput=drawOptions;")
    ui = ui.replace("const close=addButton(receipt,'Close'", """addButton(receipt,'Save receipt',()=>download(new Blob([JSON.stringify(Object.fromEntries(rows),null,2)],{type:'application/json'}),'DueByte-exchange-'+r.height+'.json'));
      const close=addButton(receipt,'Close'""")
    ui = ui.replace("const amount=$('native-exchange-amount');", "const amount=$('exchange-hub').classList.contains('funded-active')?$('funded-exchange-amount'):$('native-exchange-amount');")
    ui = ui.replace("amount.value=withdrawal.value;amount.focus()", "amount.value=withdrawal.value;amount.dispatchEvent(new Event('input'));amount.focus()")
    ui = ui.replace("amount.value=i.value;amount.focus()", "amount.value=i.value;amount.dispatchEvent(new Event('input'));amount.focus()")
    ui = ui.replace("  bankSelects.forEach(enhanceWalletSelect);",
                    (qa / "home-operator-management.js").read_text("utf8") + "\n  bankSelects.forEach(enhanceWalletSelect);")
    server = (base / "wallet-server.mjs").read_text("utf8")
    line = "   if(req.url.startsWith('/wallet-bank/company-usdb/')){"
    assert server.count(line) == 1
    server = server.replace(line, """   if(req.url.startsWith('/wallet-bank/financial-operators/')){
     const active=wallet, session=()=>assert(active===wallet && owner===q.owner && sessionToken===token && sessionEpoch===admittedEpoch && !sessionDrain.pending,'Wallet session changed.');
     const route=req.url.slice('/wallet-bank/financial-operators/'.length);
     const unlock=p=>store.openVault(store.vault(activeId),p);
     const currentView=async()=>{session();assert(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000&&hash(view.certificate)===active.client.verifiedServiceCertificate,'Waiting for a fresh verified network block.');return view;};
     const payment=(route,fields)=>companyWallet({wallet:active,currentView,route,q:{...fields,owner},session,unlock});
     const handler=['directory','estimate','quote','accept','statement','funding-status','bank-details'].includes(route)?
       (await import('./research/financial-operator-client.mjs')).operatorClient:(await import('./research/home-financial-operators.mjs')).manageOperator;
     const result=await handler({route,q,wallet:active,session,unlock,payment,
       registry:JSON.parse(readFileSync(new URL('./financial-operator-service.json',import.meta.url),'utf8')).origin});
     session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
   }
""" + line)
    return {prefix+"wallet.html":html.encode(), prefix+"wallet-banks.js":ui.encode(), prefix+"wallet-server.mjs":server.encode()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:3])
    out.mkdir(exist_ok=True, parents=True)
    build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
    editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    releases = []
    for package in json.loads((prior / "release.json").read_bytes())["releases"]:
        assert package["version"] == "0.3.184"
        base = Path(package["folder"]) / ("resources/app" if package["platform"] == "windows-x64" else "") / prefix
        modules = ["financial-operator-register.mjs","home-financial-operators.mjs","financial-operator-client.mjs"]
        releases.append(build(package,out,editor,copy=prior.drive!=out.drive,version=version,pins=pins,
                              wallet_patch=None,replacements=changes(base),
                              new_files={**{prefix+"research/"+m:qa.parent/"research"/m for m in modules},
                                         prefix+"financial-operator-service.json":qa/"financial-operator-service.json"}))
    (out / "release.json").write_text(json.dumps({"version": version, "releases": releases}, indent=2))
