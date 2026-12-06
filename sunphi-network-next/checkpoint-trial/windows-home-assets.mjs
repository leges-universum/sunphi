// Chromium receives stable resource URLs; Node reads the installed files using
// its native long-path handling. Only the Home renderer's public assets are served.
import {protocol} from 'electron';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';

const origin='duebyte-home://app';
export const homePage=origin+'/checkpoint-trial/consumer.html';
protocol.registerSchemesAsPrivileged([{scheme:'duebyte-home',privileges:{standard:true,secure:true}}]);

const files=[
  ...['consumer.html','consumer-ui.js','activity-plots.js','consumer-view.mjs','storage-display.mjs',
    'home-verification.mjs','home-recovery.mjs'].map(name=>'checkpoint-trial/'+name),
  'desktop/node.css','desktop/inter.woff2',
  ...['duebyte-brand.css','duebyte-window.css','duebyte-coin.css','inter.woff2',
    'sunphi-mark.svg','sunphi-mark-light.svg','duebyte-wordmark-dark-20261103.png','duebyte-wordmark-light-20261103.png',
    'duebyte-coin-v2.png','duebyte-coin-back-v1.png','duebyte-coin-light-front.png','duebyte-coin-light-back.png',
    'duebyte-coin-relief-front.svg','duebyte-coin-relief-back.svg'].map(name=>'desktop/brand/'+name)
];
const assets=new Map(files.map(name=>[origin+'/'+name,new URL('../'+name,import.meta.url)]));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
export function serveHomeAssets(){
  protocol.handle('duebyte-home',async req=>{
    if(req.method!=='GET')return new Response(null,{status:405});
    const file=assets.get(req.url);
    if(!file)return new Response(null,{status:404});
    return new Response(await readFile(file),{headers:{'Content-Type':mime[extname(file.pathname)],'X-Content-Type-Options':'nosniff'}});
  });
}
