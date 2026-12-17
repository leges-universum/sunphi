import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
// Separate browser origin. The screen has no API for the Home journal or keys.
export async function startScreen(parent){
 let pending;
 const screen=createServer((req,res)=>{
  const path=req.url;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors "+parent);
  if(req.headers.host==='127.0.0.1:'+screen.address().port&&req.method==='GET'){
   if(path==='/frame.mjs'){
    res.setHeader('Content-Type','text/javascript');
    return res.end(readFileSync(new URL('frame.mjs',import.meta.url)));
   }
   if(pending&&path===pending.path&&Date.now()<pending.until){
    const data=Buffer.from(JSON.stringify({parent,...pending.message})).toString('base64');
    pending=null;
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end('<!doctype html><html lang="en"><title>Test provider</title><body data-msg="'+data+'"><script type="module" src="/frame.mjs"></script></body></html>');
   }
  }
  res.writeHead(404);res.end();
 });
 await new Promise((ok,fail)=>{screen.once('error',fail);screen.listen(0,'127.0.0.1',ok)});
 const origin='http://127.0.0.1:'+screen.address().port;
 return {screen,origin,clear(){pending=null},issue(data){
  const path='/screen/'+randomBytes(32).toString('hex');
  const nonce=randomBytes(32).toString('hex');
  pending={path,until:Date.now()+60000,message:{nonce,data}};
  return {url:origin+path,nonce};
 }};
}
