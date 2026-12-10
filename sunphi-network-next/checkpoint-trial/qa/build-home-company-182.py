"""Build the reserve selector and verified-view fix on the released Home 0.3.181."""
from pathlib import Path
import json
import runpy
import sys

prior, out = map(Path, sys.argv[1:])
out.mkdir(exist_ok=True, parents=True)
qa = Path(__file__).resolve().parent
prefix = "sunphi-network-next/checkpoint-trial/"
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {("home","windows-x64"): "7e541b17840877607152b9e459ab67bd1937ca5e5701f41bd6657f20596bc421",
        ("home","linux-x64"): "c5265a3a53c840c32c48d71e0940e3270e2ff1190734f2bc158dc4afebe072a0"}
results = []
for package in json.loads((prior / "release.json").read_bytes())["releases"]:
    assert package["version"] == "0.3.181"
    root = Path(package["folder"]) / ("resources/app" if package["platform"] == "windows-x64" else "") / prefix
    ui = (root / "wallet-banks.js").read_text(encoding="utf8")
    start = ui.index("  const companyPanel=")
    end = ui.index("return drawCompany;", start)
    ui = ui[:start] + (qa / "home-company-controls.js").read_text(encoding="utf8") + "\n" + ui[end:]
    server = (root / "wallet-server.mjs").read_text(encoding="utf8")
    start = server.index("     session();assert(view?.certificate", server.index("if(req.url.startsWith('/wallet-bank/company-usdb/'))"))
    end = server.index("     session();res.setHeader", start)
    server = server[:start] + """     const currentView=async()=>{
       for(let n=0;n<40;n++){
         session();
         if(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000&&hash(view.certificate)===active.client.verifiedServiceCertificate)return view;
         await new Promise(resolve=>setTimeout(resolve,250));
       }
       throw Error('Waiting for a fresh verified network block.');
     };
     const result=await companyWallet({wallet:active,currentView,route:req.url.slice('/wallet-bank/company-usdb/'.length),q,session,unlock:p=>store.openVault(store.vault(activeId),p)});
""" + server[end:]
    files = {prefix+"wallet-banks.js": ui.encode(), prefix+"wallet-server.mjs": server.encode(),
             prefix+"research/home-company-usdb.mjs": (qa.parent / "research/home-company-usdb.mjs").read_bytes()}
    result = build(package, out, editor, copy=prior.drive!=out.drive, version="0.3.182", pins=pins, wallet_patch=None, replacements=files)
    results.append(result)
    print(result["archive"], flush=True)
(out/"release.json").write_text(json.dumps({"version":"0.3.182","releases":results},indent=2))
