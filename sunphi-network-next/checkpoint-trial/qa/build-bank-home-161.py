"""Build from the pinned stable Home packages with a separate, disposable demo."""
import json, runpy, subprocess, sys
from pathlib import Path

qa=Path(__file__).resolve().parent
ws=qa.parents[2]
prefix="sunphi-network-next/checkpoint-trial/"
bank=prefix+"bank-deposits/"
prior,out=map(Path,sys.argv[1:3])
out.mkdir(exist_ok=True)
stage=out/"demo-assets"
stage.mkdir(exist_ok=True)
version="0.3.161"
builder=runpy.run_path(str(qa/"build-settlement-151.py"))["build"]
pins={("home","windows-x64"):"92f96875c430a83e1e692341259f0570a4d202cae6af1959a924a9b7645895bb",("home","linux-x64"):"788da1a1cf0360eeaef6259b8014fa0a08f910c057bb2e07eff6641ce5161807"}
rcedit=ws/"sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
def once(text,old,new):
    assert text.count(old)==1,old
    return text.replace(old,new)
def staged(name,text):
    path=stage/name
    path.write_text(text,encoding="utf-8",newline="\n")
    return path
# Only reachable source modules and named public assets. Keep module-relative paths.
graph="""import esbuild from './ai-agent-online-V1/node_modules/esbuild/lib/main.js';
const r=await esbuild.build({entryPoints:process.argv.slice(1),outdir:'unused',bundle:true,
packages:'external',platform:'node',format:'esm',metafile:true,write:false,logLevel:'silent'});
console.log(JSON.stringify(Object.keys(r.metafile.inputs)));"""
files=json.loads(subprocess.check_output(["node","--input-type=module","-e",graph,bank+"start-home.mjs",prefix+"wallet-server.mjs"],cwd=ws))
assert all(f.endswith((".js",".mjs",".cjs")) and not Path(f).is_absolute() and ".." not in Path(f).parts for f in files)
add={"bank-demo/"+f:ws/f for f in files}
def demo(name,source):add["bank-demo/"+name]=source
for f in ["panel.html","panel.js","panel.css","home-tab.js","release-session.mjs","portable-redemption.mjs"]:
    demo(bank+f,ws/bank/f)
demo(prefix+"activity-plots.js",ws/prefix/"activity-plots.js")
for f in (ws/"sunphi-network-next/desktop/brand").iterdir():
    if f.suffix in (".woff2",".svg",".png",".css",".txt"):demo("sunphi-network-next/desktop/brand/"+f.name,f)
pdf=ws/"ai-agent-online-V1/node_modules/jspdf"
demo(bank+"jspdf.cjs",pdf/"dist/jspdf.umd.min.js")
demo(bank+"jsPDF-LICENSE.txt",pdf/"LICENSE")
fonts=ws/"sunphi-network-next/desktop/coin/desktop-wallet/fonts"
for name in ["IBMPlexMono-Regular.ttf","IBM-Plex-Mono-OFL.txt"]:demo(bank+name,fonts/name)
add[prefix+"bank-demo-controller.mjs"]=ws/bank/"release-controller.mjs"
pilot=(ws/bank/"pilot.mjs").read_text(encoding="utf-8")
a=pilot.index("        const pdf=await new Promise")
z=pilot.index("        res.writeHead(200,{'Content-Type':'application/pdf'",a)
pilot=pilot[:a]+"""        const {redemptionPdf}=await import('./portable-redemption.mjs');
        const pdf=redemptionPdf({...copy,offerText,url:new URL(offerPath,'http://127.0.0.1:'+port).href});
"""+pilot[z:]
demo(bank+"pilot.mjs",staged("pilot.mjs",pilot))
html=(ws/prefix/"wallet.html").read_text(encoding="utf-8").replace("DueByte · DUBYT · 0.3.8","DueByte · Bank demo · "+version)
html=once(html,'<span class="tag">DueByte network</span>','<strong class="tag">DBUSD bank demo · Simulated funds</strong>')
html=once(html,"Unlock your wallet</h2>","Open a demo wallet</h2><p>Choose Depositor to create an invoice. The password for all three demo wallets is <strong>DueByte-demo-only</strong>. Use fictional bank details.</p>")
html=once(html,"</style></head>","#tab-create,#tab-restore,#quick-backup{display:none!important}</style></head>")
demo(prefix+"wallet.html",staged("wallet.html",html))
server=(ws/prefix/"wallet-server.mjs").read_text(encoding="utf-8")
server=once(server,"const token=req.headers['x-duebyte-token'];","assert(!['/create','/restore'].includes(req.url),'Use one of the three demo wallets.');\n const token=req.headers['x-duebyte-token'];")
demo(prefix+"wallet-server.mjs",staged("wallet-server.mjs",server))
demo(bank+"panel.html",staged("panel.html",once((ws/bank/"panel.html").read_text(encoding="utf-8"),'My USD payout account</summary>','My USD payout account</summary><p>Use fictional account details for this demonstration.</p>')))
results=[]
for pkg in json.loads((prior/"release.json").read_bytes())["releases"]:
    win=pkg["platform"]=="windows-x64"
    root=Path(pkg["folder"])/("resources/app" if win else "")
    rep={}
    def patch(name,*pairs):
        text=(root/prefix/name).read_text(encoding="utf-8")
        for old,new in pairs:text=once(text,old,new)
        rep[prefix+name]=text.replace("0.3.160",version).encode()
    controller="import {bankDemoSession} from './bank-demo-controller.mjs';\n"
    if win:
        patch("consumer-main.mjs",("import {app,",controller+"import {app,"),
              ("const rendererReady=","const bankDemo=bankDemoSession(root);\nconst rendererReady="),
              ("if(action==='check-updates')","if(action==='open-bank-demo'){await shell.openExternal(await bankDemo.open());return {ok:true};}\n  if(action==='stop-bank-demo'){await bankDemo.stop();return {ok:true};}\n  if(action==='check-updates')"))
        patch("consumer.html",('<section class="panel home-updates"', '<section class="panel"><h2>DBUSD bank demo</h2><p>Try a deposit, payment and redemption with simulated funds in a separate wallet.</p><div class="update-actions"><button id="bank-demo-open">Open bank demo</button><button id="bank-demo-stop" hidden>Stop demo</button></div><p id="bank-demo-status" role="status"></p></section><section class="panel home-updates"'))
        patch("consumer-ui.js",("$('connect').onclick=", """$('bank-demo-open').onclick=async()=>{const b=$('bank-demo-open'),s=$('bank-demo-status');b.disabled=true;s.textContent='Starting local demo validators…';try{const r=await api.request('open-bank-demo');if(!r.ok)throw Error(r.error);s.textContent='Bank demo open in your browser.';$('bank-demo-stop').hidden=false;}catch(e){s.textContent=e.message;}finally{b.disabled=false;}};
$('bank-demo-stop').onclick=async()=>{const r=await api.request('stop-bank-demo');$('bank-demo-status').textContent=r.ok?'Demo stopped.':r.error;$('bank-demo-stop').hidden=r.ok;};
$('connect').onclick="""))
    else:
        patch("consumer-cli.mjs",("import {randomBytes}",controller+"import {randomBytes}"),
              ("const pin=JSON.parse","const bankDemo=bankDemoSession(root);\nconst pin=JSON.parse"),
              ("if(route==='/updates/check')","if(route==='/bank-demo/open'){assert.deepEqual(q,{});return {url:await bankDemo.open()};}\n if(route==='/bank-demo/stop'){assert.deepEqual(q,{});await bankDemo.stop();return {};}\n if(route==='/updates/check')"),
              ("closing=true;updates.close();","closing=true;updates.close();await bankDemo.stop();"))
        patch("node-management.mjs",("assert(['/funding/decide'","assert(['/bank-demo/open','/bank-demo/stop','/funding/decide'"))
        patch("node-management.html",('<section id="storage-panel"', '<section><h2>DBUSD bank demo</h2><p>Try deposits and payments with simulated funds in a separate wallet.</p><button id="demo-open">Start bank demo</button> <a id="demo-url" hidden target="_blank" rel="noopener">Open demo wallet</a> <button id="demo-stop" hidden>Stop demo</button><p id="demo-status" role="status"></p></section><section id="storage-panel"'),
              ('<button id="demo-open">','<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><button id="demo-open">'),
              ('Stop demo</button><p id="demo-status"', 'Stop demo</button></div><p id="demo-status"'),
              ("$('logout').onclick=", """$('demo-open').onclick=()=>work(async()=>{$('demo-status').textContent='Starting local demo validators…';const r=await api('/bank-demo/open');$('demo-url').href=r.url;$('demo-url').hidden=false;$('demo-stop').hidden=false;$('demo-status').textContent='Demo ready.';});
$('demo-stop').onclick=()=>work(async()=>{await api('/bank-demo/stop');$('demo-url').hidden=true;$('demo-stop').hidden=true;$('demo-status').textContent='Demo stopped.';});
$('logout').onclick="""))
    results.append(builder(pkg,out,rcedit,version=version,pins=pins,wallet_patch=None,replacements=rep,new_files=add))
(out/"release.json").write_text(json.dumps({"version":version,"releases":results},indent=2),encoding="utf-8")
