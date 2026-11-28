// Synthetic browser verification of the actual bundled OCR under TP CSP.
import {readFileSync} from 'node:fs';
import {resolve,join,extname} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve(process.argv[2]||'cloudflare/tp-standalone/dist');
const headers=JSON.parse(readFileSync(join(root,'headers.generated.json'),'utf8'));
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.gz':'application/octet-stream'};
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/tp/ocr-smoke.html'){res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'});return res.end('<!doctype html><meta charset="utf-8"><title>OCR test</title>')}
 if(!path.startsWith('/tp/')||path.includes('..')){res.writeHead(404);return res.end()}
 try{const p=resolve(root,'.'+path);if(!p.startsWith(root+'/'))throw Error('path');const bytes=readFileSync(p);res.writeHead(200,{...headers,'Content-Type':mime[extname(p)]||'application/octet-stream'});res.end(bytes)}
 catch{res.writeHead(404);res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(/Content Security Policy|Refused to|EvalError/i.test(m.text()))errors.push(m.text())});
 await page.goto('http://127.0.0.1:'+server.address().port+'/tp/ocr-smoke.html');
 const result=await page.evaluate(async()=>{
  const {recognizeCccdName,foldName}=await import('/tp/cccd-name-ocr.js?v=ocr31');
  const fakeName='NGUYỄN VĂN MẪU',fakeID='000000000000';
  const make=(modern,back)=>{
   const c=document.createElement('canvas');c.width=900;c.height=568;const x=c.getContext('2d');
   x.fillStyle='#e4f1e9';x.fillRect(0,0,900,568);x.fillStyle='#102030';
   if(back){
    x.font='bold 35px monospace';
    x.fillText('IDVNM0000000000000000000000<<0',36,406);
    x.fillText('0000000M0000000VNM<<<<<<<<<<0',36,448);
    x.fillText('NGUYEN<<VAN<MAU<<<<<<<<<<<<<<<',36,495);
   }else{
    x.font='20px sans-serif';x.fillText(modern?'Số định danh cá nhân / Personal identification number':'Số / No:',260,modern?251:211);
    x.font='bold 40px sans-serif';x.fillText(fakeID,modern?262:330,modern?295:267);
    x.font='20px sans-serif';x.fillText(modern?'Họ, chữ đệm và tên khai sinh / Full name':'Họ và tên / Full name:',260,modern?330:294);
    x.font='bold 34px sans-serif';x.fillText(fakeName,260,modern?375:337);
   }
   return c.toDataURL('image/png');
  };
  const back=make(false,true),results=[];
  for(const modern of [false,true]){
   const value=await recognizeCccdName([[make(modern,false)],[back]],()=>true,new AbortController().signal,{readNumber:true});
   results.push({nameOK:foldName(value.name)===foldName(fakeName),idOK:value.cccd===fakeID,conflict:Boolean(value.conflict||value.numberConflict)});
  }
  return results;
 });
 assert.deepEqual(result,[{nameOK:true,idOK:true,conflict:false},{nameOK:true,idOK:true,conflict:false}]);
 assert.deepEqual(errors,[]);
 console.log('PASS: actual OCR on both synthetic card layouts');
}finally{await browser?.close();server.close()}
