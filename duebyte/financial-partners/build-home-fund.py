"""Build a Home overlay from an authenticated 0.3.193 package and the rates overlay."""
from hashlib import sha256
from pathlib import Path
import argparse
import shutil

HERE = Path(__file__).resolve().parent

def replace(text, before, after):
    if text.count(before) != 1:
        raise ValueError("Ambiguous Home integration point: " + before)
    return text.replace(before, after)

def build(home, rates, output):
    output.mkdir(parents=True, exist_ok=False)
    (output / "research").mkdir()
    def pinned(name, digest):
        data = (home / name).read_bytes()
        if sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected Home release source: " + name)
        return data.decode("utf-8")
    def save(name, text):
        (output / name).write_bytes(text.encode("utf-8"))
    server = pinned("wallet-server.mjs", "70dd62c2ab2efbf4ec7216999919e4fef0c24bd3e8c2a426bc28a1ee0db6680e")
    mark = " if(req.method==='GET'&&req.url==='/wallet-banks.js'){"
    server = replace(server, mark, """ if(req.method==='GET'&&['/home-fund-control.js','/home-fund-panel.js','/fund-stop-wallet.css'].includes(req.url)){
   res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');
   res.end(readFileSync(join(import.meta.dirname,req.url.slice(1))));return;
 }
""" + mark)
    server = replace(server,"return {preparationFeedback:","return {fundManagement:Boolean(wallet && owner===dashboardPolicy.company && hash(config)===dashboardPolicy.configHash),preparationFeedback:")
    mark = " if(['/reserve/native/page'"
    server = replace(server,mark,""" if(['/reserve/fund/status','/reserve/fund/lookup','/reserve/fund/relay'].includes(req.url)){
  const active=wallet;
  const session=()=>assert(active && active===wallet && active.key.publicKey===owner && token===sessionToken && sessionEpoch===admittedEpoch && !sessionDrain.pending,'Wallet session changed.');
  session();assert(bounded && view?.certificate && !error && checkedAt && Date.now()-checkedAt<=60000,'Refresh the verified wallet view.');
  if(req.url.endsWith('/relay'))assert(owner===dashboardPolicy.company && hash(config)===dashboardPolicy.configHash,'Management wallet required');
  const profile=JSON.parse(readFileSync(join(import.meta.dirname,'../../connection-profile.json'),'utf8'));
  const {fundWalletRequest}=await import('./research/home-fund-relay.mjs');
  const result=await fundWalletRequest({wallet:active,view,servers:profile.rpcServers,session,company:dashboardPolicy.company,unlock:pw=>store.openVault(store.vault(activeId),pw)},req.url.split('/').pop(),q);
  session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
""" + mark)
    save("wallet-server.mjs",server)
    query = pinned("research/bounded-query.mjs","46f41ff62e24bee681f29d0c5a0a43174e7b0e033e93ded7338f06e83a2103d2")
    mark="else if(request.type==='native-hedge')"
    query=replace(query,mark,"else if(request.type==='financial-record')data=fundControlRecord(get,request.id);\n "+mark)
    save("research/bounded-query.mjs","import {fundControlRecord} from './fund-control-read.mjs';\n"+query)
    indexed=pinned("indexed-wallet-payment.mjs","a991e7f4618cf9283456ec0b5034cb5f17a888e0b3fa8641980cf7b01432e104")
    indexed=replace(indexed,"const actions=new Set([","const actions=new Set(['FINANCIAL_PARTNER_OPERATION_V1',")
    save("indexed-wallet-payment.mjs",indexed)
    for name in ["home-fund-relay.mjs","financial-partner-mandates.mjs","fund-control-read.mjs"]:
        shutil.copyfile(HERE/name,output/"research"/name)
    for name in ["home-fund-control.js","home-fund-panel.js","fund-stop-wallet.css"]:
        shutil.copyfile(HERE/name,output/name)
    css=(output/"fund-stop-wallet.css").read_text(encoding="utf-8").replace(".screen>.fund-control","#wallet-fund-control>.fund-control")
    save("fund-stop-wallet.css",css+"\n#wallet-fund-control{grid-column:1/-1;min-width:0} #wallet-fund-control[hidden]{display:none}\n")
    html=(rates/"wallet.html").read_text(encoding="utf-8")
    html=replace(html,"DueByte · DUBYT · 0.3.193","DueByte · DUBYT · USDB · 0.3.193")
    html=replace(html,'id="reserve-statement"', 'id="wallet-fund-control" hidden></section><section id="reserve-statement"')
    html=replace(html,'</head>','<link rel="stylesheet" href="/fund-stop-wallet.css"></head>')
    html=replace(html,'function paint(s){','let updateFundPanel;import("/home-fund-panel.js").then(({fundPanel})=>{updateFundPanel=fundPanel(api);if(lastStatus)updateFundPanel(lastStatus);});\nfunction paint(s){updateFundPanel?.(s);')
    save("wallet.html",html)
    shutil.copyfile(rates/"wallet-banks.js",output/"wallet-banks.js")
    desktop = output.with_name(output.name + "-desktop")
    (desktop/"brand").mkdir(parents=True,exist_ok=False)
    node_css=pinned("../desktop/node.css","72602c3c38776953beae095e98fca792ffb28e42dfa04f22d507930eaba55a23")
    node_css=replace(node_css,"#storage-readings meter { width: 100%; height: 1rem; }",
                     "#storage-readings meter { width: 100%; height: 8.45px; }")
    (desktop/"node.css").write_bytes(node_css.encode("utf-8"))
    theme=pinned("../desktop/brand/duebyte-window.css","07dbf28adc6b98b49791d4e50899bf3254d3b4c49527d2245d3bf8b60ac73284")
    # Share the existing collapsed, hover and keyboard rules. The open styles are separate.
    collapsed=":is(#details,#storage-panel:where(:not([open])))"
    for selector in ["#details{","#details>summary:hover{","#details>summary:focus-visible{","#details>summary{"]:
        theme=replace(theme,selector,selector.replace("#details",collapsed))
    theme=replace(theme,".home-updates,#details)",".home-updates,#details,#storage-panel:where(:not([open])))")
    (desktop/"brand/duebyte-window.css").write_bytes(theme.encode("utf-8"))

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for arg in ["home","rates","output"]:p.add_argument(arg,type=Path)
    args=p.parse_args()
    build(args.home,args.rates,args.output)
