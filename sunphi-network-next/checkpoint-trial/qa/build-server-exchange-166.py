"""Build the ordinary Home wallet with server-owner exchange controls."""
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
    ("home", "windows-x64"): "b146a74d00568e88ddb3defe3d955a8f6bf68021ae9ab97171442523156075b2",
    ("home", "linux-x64"): "c74b9c855401fdf7219ed798603491b8557ef0826552b6e899c51250891eefed",
}
prefix = "sunphi-network-next/checkpoint-trial/"
bank = qa.parent / "bank-deposits"
results = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(pkg["folder"])
    if pkg["platform"] == "windows-x64":
        root /= "resources/app"
    server = (root / prefix / "wallet-server.mjs").read_text(encoding="utf8")
    old = "   const result=await bankAccounts.dispatch(req.url.slice('/wallet-bank/'.length),q,{"
    assert server.count(old) == 1
    server = server.replace(old, """   const route=req.url.slice('/wallet-bank/'.length);
   const boardUrl=connection.exchangeBoardUrl||process.env.DUEBYTE_EXCHANGE_BOARD_URL;
   let verifiedState;
   if(['exchange-enable','exchange-terms','board-offer','board-publish-rate','board-withdraw'].includes(route)){
     const active=wallet;
     const fresh=await active.view();
     assert(active===wallet&&active.key.publicKey===owner&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     verifiedState=fresh.state;
   }else if(checkedAt&&!error&&Date.now()-checkedAt<60000){
     verifiedState=view?.state;
   }
   const result=await bankAccounts.dispatch(route,q,{
     verifiedState,boardAvailable:!!boardUrl,
     boardCall:async(kind,data,nonce)=>{
       const url=new URL(boardUrl);
       assert(!url.username&&!url.password&&(url.protocol==='https:'||(url.protocol==='http:'&&url.hostname==='127.0.0.1')),'Invalid shared board endpoint.');
       assert(typeof nonce==='string'&&nonce.length===36,'Board request reference required.');
       const b={domain:'DUEBYTE_EXCHANGE_INDICATION_V1',scope:hash(config),owner,at:Date.now(),nonce,kind,data};
       const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
         headers:{'content-type':'application/json'},body:JSON.stringify({body:b,signature:sign(b,wallet.key.privateKey)})});
       const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;assert(size<=131072,'Board response too large.');chunks.push(chunk);}
       const result=JSON.parse(Buffer.concat(chunks));assert(response.ok,result.error||'Board unavailable.');return result;
     },""")
    files = {prefix+"wallet-server.mjs": server.encode(),
             prefix+"wallet-banks.js": (bank/"wallet-banks-ui.js").read_bytes(),
             "bank-demo/"+prefix+"bank-deposits/wallet-banks.mjs": (bank/"wallet-banks.mjs").read_bytes()}
    additions={prefix+"bank-deposits/"+name:bank/name for name in ("exchange-board.mjs","exchange-board-service.mjs")}
    results.append(build(pkg,out,rcedit,version="0.3.166",pins=pins,wallet_patch=None,replacements=files,new_files=additions))
(out/"release.json").write_text(json.dumps({"version":"0.3.166","releases":results},indent=2),encoding="utf8")
