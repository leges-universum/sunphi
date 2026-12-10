"""Build the company-only reserve panel on stable Home without changing other wallet screens."""
import json
import runpy
import sys
from pathlib import Path

prior,out=map(Path,sys.argv[1:]);out.mkdir(exist_ok=True,parents=True)
qa=Path(__file__).resolve().parent
prefix="sunphi-network-next/checkpoint-trial/"
bank="bank-demo/"+prefix+"bank-deposits/"
pins={("home","windows-x64"):"0246817879d2032296860dd13d4847ad0d7e68b45b2e2717f610f5acaa2fc4d0",
      ("home","linux-x64"):"0dd638b8e341004e69964250c223b3cc10070db290792775d8aecbadf863f0b3"}
build=runpy.run_path(str(qa/"build-settlement-151.py"))["build"]
editor=qa.parents[2]/"sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
def patch(s,old,new):
    assert s.count(old)==1,old
    return s.replace(old,new)
assets=out/"overlay";assets.mkdir(exist_ok=True)
forp=qa.parent/"bank-deposits/portable-redemption.mjs"
pdf=forp.read_text(encoding="utf8")
start=pdf.index("export function issuancePdf");end=pdf.index("\n}",start)+2
pdf=pdf[start:end].replace("DueByte  /  Isolated pilot","DueByte  /  Company-declared USD reserve")
ui=(qa/"home-company-controls.js").read_text(encoding="utf8")
def put(files,root,name,data):
    files[name]=data.encode("utf8")
results=[]
for p in json.loads((prior/"release.json").read_bytes())["releases"]:
    assert p["version"]=="0.3.178"
    r=Path(p["folder"])/("resources/app" if p["platform"]=="windows-x64" else "")
    rd=lambda name:(r/name).read_text(encoding="utf8")
    edits={}
    n=prefix+"wallet-banks.js"
    u=patch(rd(n),"  const management=", "  const drawCompany=(()=>{\n"+ui+"\nreturn drawCompany;\n})();\n  const management=")
    u=patch(u,"    const s=state;address.textContent", "    drawCompany();\n    const s=state;address.textContent")
    put(edits,r,n,u)
    n=prefix+"wallet-server.mjs"
    route="""   if(req.url.startsWith('/wallet-bank/company-usdb/')){
     const active=wallet,session=()=>assert(wallet===active&&owner===q.owner&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     session();assert(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000,'Waiting for a fresh verified network block.');
     const result=await companyWallet({wallet,verified:view,route:req.url.slice('/wallet-bank/company-usdb/'.length),q,session,unlock:p=>store.openVault(store.vault(activeId),p)});
     session();res.setHeader('Content-Type',Buffer.isBuffer(result)?'application/pdf':'application/json');
     res.end(Buffer.isBuffer(result)?result:JSON.stringify(result));return;
   }
"""
    put(edits,r,n,"import {companyWallet} from './research/home-company-usdb.mjs';\n"+patch(rd(n),"   if(req.url.startsWith('/wallet-bank/funded/'))",route+"   if(req.url.startsWith('/wallet-bank/funded/'))"))
    n=prefix+"indexed-wallet-payment.mjs"
    put(edits,r,n,patch(rd(n),"const actions=new Set([","const actions=new Set(['DECLARE_COMPANY_OWN_USD_V1','ISSUE_COMPANY_OWN_USDB_V1',"))
    n=prefix+"research/bounded-query.mjs"
    put(edits,r,n,"import {companyRecord} from './company-own-usd.mjs';\n"+patch(rd(n)," else if(request.type==='settlement-order')"," else if(request.type==='company-usdb')data=companyRecord(get,request.id);\n else if(request.type==='settlement-order')"))
    n=bank+"portable-redemption.mjs"
    put(edits,r,n,rd(n)+"\n"+pdf+"\n")
    extra={prefix+"research/"+name:qa.parent/"research"/name for name in ["company-own-usd.mjs","home-company-usdb.mjs","first-investor-reserve.mjs"]}
    results.append(build(p,out,editor,copy=prior.drive!=out.drive,version="0.3.181",pins=pins,wallet_patch=None,replacements=edits,new_files=extra))
    print(results[-1]["archive"],flush=True)
(out/"release.json").write_text(json.dumps({"version":"0.3.181","releases":results},indent=2))
