"""Build Home with root-consistent signer reads and bounded pre-sign recovery."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
replace = runpy.run_path(str(qa / "build-home-navigation.py"))["replace"]
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "554fd37c866e791ef7aa4fc2319aaa590c9657a27d2dd01493ab4dc1b8344475",
    ("home", "linux-x64"): "e3f565912c552d85b75c2433744bd1100d526958164efe7ed5c20b3a56be8f25",
}


def changes(root):
    files = {}

    def edit(name, old, new):
        if name not in files:
            files[name] = (root / name).read_text("utf8")
        files[name] = replace(files[name], old, new)

    bounded = "research/bounded-wallet-view.mjs"
    edit(bounded, "assert(response.ok,response.status===409?'indexed root advanced; retry verification':'indexed query failed');", """
  if(!response.ok){
   const kind=url.pathname.split('/')[2],status=response.status;
   await response.body?.cancel();
   const error=new Error(status===409?'indexed root advanced; retry verification':'indexed query failed');
   error.retryIndexedRead=status===409||status===429||status>=500||(status===400&&kind==='read-lease');
   error.indexRead={kind,status};throw error;
  }
  """)
    client = "client.mjs"
    edit(client, "try{const result=await this.syncOnce(doc,url,{...options,onProgress:progress});", """try{
   const verify=()=>this.syncOnce(doc,url,{...options,onProgress:progress});
   let result;
   try{result=await verify();}catch(error){
    if(!options.payment||!error.retryIndexedRead)throw error;
    await new Promise(resolve=>setTimeout(resolve,350));
    result=await verify();
   }
   """)
    edit(client, "service=false,rewardIds=[],payment=null}={})", "service=false,rewardIds=[],payment=null,signerFromHeight=null}={})")
    edit(client, "let state,history;", "let state,history,signerProof;")
    edit(client, "withLease(v.appHash,query=>(service?loadBoundedServiceView:loadBoundedWalletView)(query,{root:v.appHash,height:v.appHeight,configHash:hash(this.config),owner,requestIds,rewardIds,payment}));", """withLease(v.appHash,async query=>{
    const configHash=hash(this.config);
    const view=await (service?loadBoundedServiceView:loadBoundedWalletView)(query,{root:v.appHash,height:v.appHeight,configHash,owner,requestIds,rewardIds,payment});
    if(owner&&Number.isSafeInteger(signerFromHeight)&&v.appHeight>=signerFromHeight){
     const request={type:'wallet-signer',id:owner};
     const proof=verifyBoundedQuery(await query(request,v.appHash),request,v.appHash,configHash);
     assert.equal(proof.height,v.appHeight);assert(!proof.isolatedIssuance);
     signerProof={owner,root:v.appHash,data:proof.data};
    }
    return view;
   });""")
    edit(client, "this.verifiedServiceCertificate=hash(v);", "this.verifiedServiceCertificate=hash(v);\n  this.#signerProof=signerProof;")
    edit(client, " async walletSigner(root,owner){", """ #signerProof;
 async walletSigner(root,owner){
  const proof=this.#signerProof;
  if(proof&&proof.root===root&&proof.owner===owner)return structuredClone(proof.data);""")
    edit("wallet.mjs", "requestIds,payment,rewardIds:[...new Set", """requestIds,payment,
 signerFromHeight:this.key?.enrollment&&this.client.config.chainId===walletHandover.certificate.body.network?walletHandover.certificate.body.updateHeight:null,
 rewardIds:[...new Set""")
    edit("wallet.mjs", "}catch(e){throw e instanceof WalletPreparationError?e:new WalletPreparationError(e.message);}", """}catch(e){
   if(e.retryIndexedRead){
    console.warn('Payment verification paused',e.indexRead?.kind,e.indexRead?.status);
    throw new WalletPreparationError('The node could not provide a current verified snapshot. You can retry this review.','VERIFICATION_BUSY');
   }
   throw e instanceof WalletPreparationError?e:new WalletPreparationError(e.message);
  }""")
    edit("wallet.html", "width:40px;height:40px;min-width:40px;min-height:40px;padding:9px;flex:none;line-height:1",
         "width:var(--control-height);height:var(--control-height);min-width:var(--control-height);min-height:var(--control-height);padding:4px;flex:none;line-height:1")
    files["wallet.html"] = files["wallet.html"].replace("0.3.191", "0.3.192")
    return {prefix+name: data.encode() for name,data in files.items()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    packages = []
    for package in json.loads((prior / "release.json").read_bytes())["releases"]:
        assert package["version"] == "0.3.191"
        inner = "resources/app" if package["platform"] == "windows-x64" else ""
        patches = changes(Path(package["folder"]) / inner / prefix)
        packages.append(build(package,out,editor,copy=prior.drive!=out.drive,version="0.3.192",
                              pins=pins,wallet_patch=None,replacements=patches))
    (out / "release.json").write_text(json.dumps({"version":"0.3.192","releases":packages},indent=2))
