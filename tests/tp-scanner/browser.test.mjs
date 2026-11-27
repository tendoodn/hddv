// TP scanner acceptance test in a real Chromium, under the production /tp CSP.
// Usage: node tests/tp-scanner/browser.test.mjs <built site dir> <fixtures dir> [report.json]
//   site: output of `node cloudflare/pages/build.mjs` (.cloudflare-pages-dist)
//   fixtures: output of `python3 tests/tp-scanner/make_fixtures.py <dir>` (synthetic, fake data)
// Env: PLAYWRIGHT_MODULE (default "playwright"), CHROME_PATH (optional executable).
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {serve} from './cf-static-server.mjs';
import {serveOrigin} from './origin-server.mjs';

const [site,fixtures,reportPath]=process.argv.slice(2);
if(!site||!fixtures){console.error('usage: browser.test.mjs <site> <fixtures> [report]');process.exit(2)}
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const truth=JSON.parse(readFileSync(join(fixtures,'truth.json'),'utf8'));
const results=[];
const check=(name,ok,detail)=>{results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(detail!==undefined?' — '+JSON.stringify(detail):''))};
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// TP_TARGET=origin: run through cloudflare/tp-standalone/origin.mjs (official TP Worker); site = its dist dir.
const {server,url}=process.env.TP_TARGET==='origin'?await serveOrigin(site,{mounts:{'/__fixtures__/':fixtures}}):await serve(site,{mounts:{'/__fixtures__/':fixtures}});
const browser=await pw.chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,
 args:['--js-flags=--expose-gc','--enable-precise-memory-info','--disable-background-networking','--disable-component-update','--no-first-run']});
const cspViolations=[];
function watch(page){
 page.on('console',m=>{const t=m.text();if(/Content Security Policy|Refused to|EvalError/i.test(t))cspViolations.push(t.slice(0,240))});
 page.on('pageerror',e=>{const t=String(e);if(/Content Security Policy|EvalError/i.test(t))cspViolations.push(t.slice(0,240))});
}

// Shared in-page helpers (evaluated in the page, not injected as inline script: CSP stays intact).
const LIB=`
window.__tp=window.__tp||{
 async load(name,max){const b=await (await fetch('/__fixtures__/'+name)).blob();const bm=await createImageBitmap(b);
  const s=Math.min(1,(max||1e9)/Math.max(bm.width,bm.height));const c=new OffscreenCanvas(Math.round(bm.width*s),Math.round(bm.height*s));
  const x=c.getContext('2d');x.drawImage(bm,0,0,c.width,c.height);bm.close();return {im:x.getImageData(0,0,c.width,c.height),s}},
 copy(im){return new ImageData(new Uint8ClampedArray(im.data),im.width,im.height)},
 gray(im,w,h){const t=new OffscreenCanvas(im.width,im.height);t.getContext('2d').putImageData(im,0,0);const c=new OffscreenCanvas(w,h);const x=c.getContext('2d');x.drawImage(t,0,0,w,h);const d=x.getImageData(0,0,w,h).data,g=new Float32Array(w*h);for(let i=0;i<w*h;i++)g[i]=.299*d[i*4]+.587*d[i*4+1]+.114*d[i*4+2];return g},
 ncc(a,b){let ma=0,mb=0;for(let i=0;i<a.length;i++){ma+=a[i];mb+=b[i]}ma/=a.length;mb/=b.length;let s=0,sa=0,sb=0;for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;s+=x*y;sa+=x*x;sb+=y*y}return s/Math.sqrt(sa*sb)}
};true`;

try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});watch(page);
 const resp=await page.goto(url+'/tp/');
 check('TP page served with production CSP',/script-src 'self'/.test(resp.headers()['content-security-policy']||'')&&!/unsafe-eval'/.test(resp.headers()['content-security-policy'].replace("'wasm-unsafe-eval'",'')));
 const vendorHead=await page.evaluate(async()=>{const r=await fetch('/tp/vendor/opencv-4.12.0-csp1.js',{method:'HEAD'});return {status:r.status,cache:r.headers.get('cache-control')}});
 check('OpenCV.js self-hosted with long-term cache',vendorHead.status===200&&/immutable/.test(vendorHead.cache)&&!/no-store/.test(vendorHead.cache),vendorHead);
 await page.evaluate(LIB);

 // 1. Engine really is OpenCV WASM in a worker, not the JavaScript fallback.
 const info=await page.evaluate(async()=>{const {createScanner}=await import('/tp/opencv-scanner.js?v=scan3');window.__scanner=createScanner();const i=await window.__scanner.init();return {...i,running:window.__scanner.running}});
 check('OpenCV.js 4.12.0 WASM runs in Web Worker under CSP',info.opencv==='4.12.0'&&info.qr&&info.running,info);

 // 2. Card photos: corners, ratio, orientation, QR, date fields.
 const [CW,CH]=truth.card;
 for(const [name,t] of Object.entries(truth.photos)){
  const r=await page.evaluate(async({name,side,CW,CH})=>{
   const T=window.__tp,S=window.__scanner;
   const small=await T.load(name+'.jpg',1400),full=await T.load(name+'.jpg');
   const det=await S.detect(small.im,'card');
   const corners=det.corners.map(([x,y])=>[x/small.s,y/small.s]);
   if(corners.length!==4)return {corners};
   const t0=performance.now();
   const res=await S.scan(full.im,corners,{kind:'card'});
   const ms=Math.round(performance.now()-t0);
   const flat=await T.load('card_'+side+'_flat.png');
   const a=T.gray(res.image,428,270),b=T.gray(flat.im,428,270),b180=b.slice().reverse();
   const k=CW/res.image.width;
   return {corners,ms,w:res.image.width,h:res.image.height,ncc0:T.ncc(a,b),ncc180:T.ncc(a,b180),orientation:res.orientation,qr:res.qr,sharpness:res.sharpness,
    dates:res.dates.map(d=>[d.x*k,d.y*k,(d.x+d.w)*k,(d.y+d.h)*k])};
  },{name,side:t.side,CW,CH});
  if(r.corners.length!==4){check(name+': detect 4 corners',false,r);continue}
  const diag=dist(t.corners[0],t.corners[2]);
  const err=Math.max(...t.corners.map(g=>Math.min(...r.corners.map(c=>dist(c,g)))));
  check(name+': 4 corners within 1.5% of card diagonal',err<diag*0.015,{errPx:+err.toFixed(1),diagPx:Math.round(diag)});
  check(name+': card ratio 85.60×53.98',Math.abs(r.w/r.h-85.6/53.98)<0.006,{w:r.w,h:r.h});
  check(name+': orientation upright ('+r.orientation.by+')',r.ncc0>0.35&&r.ncc0>r.ncc180+0.2,{ncc0:+r.ncc0.toFixed(3),ncc180:+r.ncc180.toFixed(3)});
  const side=truth[t.side];
  if(side.qr)check(name+': QR readable after scan and identical',r.qr.decoded&&r.qr.hash===truth.qrHash,{decoded:r.qr.decoded,same:r.qr.hash===truth.qrHash});
  const iou=(a,b)=>{const x0=Math.max(a[0],b[0]),y0=Math.max(a[1],b[1]),x1=Math.min(a[2],b[2]),y1=Math.min(a[3],b[3]);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);return i/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-i)};
  const want=Object.entries(side.dates),hits=want.map(([k,g])=>[k,Math.max(0,...r.dates.map(d=>iou(d,g)))]);
  check(name+': date fields located ('+want.map(w=>w[0]).join(', ')+')',hits.every(([,v])=>v>0.35),Object.fromEntries(hits.map(([k,v])=>[k,+v.toFixed(2)])));
  const wrong=r.dates.filter(d=>!want.some(([,g])=>iou(d,g)>0.2));
  check(name+': no non-date region selected',wrong.length===0,{extra:wrong.length});
  results.at(-1).sharpness=r.sharpness;results.at(-1).ms=r.ms;
 }

 // 3. Sharpness ranking and the blur warning threshold.
 const sharp=await page.evaluate(async()=>{const T=window.__tp,S=window.__scanner,out={};for(const n of ['front_flat.jpg','front_far_blur.jpg']){const s=await T.load(n,1400),f=await T.load(n);const d=await S.detect(s.im,'card');const r=await S.scan(f.im,d.corners.map(([x,y])=>[x/s.s,y/s.s]));out[n]=r.sharpness}return out});
 check('Blur metric ranks the blurred photo lower',sharp['front_far_blur.jpg']<sharp['front_flat.jpg'],sharp);

 // 4. Enhancement: only inside date boxes, bounded, QR untouched and still readable; QR box rejected.
 const enh=await page.evaluate(async()=>{
  const T=window.__tp,S=window.__scanner;const s=await T.load('front_flat.jpg',1400),f=await T.load('front_flat.jpg');
  const d=await S.detect(s.im,'card');const r=await S.scan(f.im,d.corners.map(([x,y])=>[x/s.s,y/s.s]));
  const before=T.copy(r.image);const e=await S.enhance(T.copy(r.image),r.dates,r.qr.box,r.qr.hash);
  const W=before.width,H=before.height,inBox=(x,y)=>e.applied.some(b=>x>b.x&&x<b.x+b.w-1&&y>b.y&&y<b.y+b.h-1);
  let outside=0,inside=0,maxDelta=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;for(let c=0;c<4;c++){const dlt=Math.abs(before.data[i+c]-e.image.data[i+c]);if(!dlt)continue;if(inBox(x,y)){inside++;maxDelta=Math.max(maxDelta,dlt)}else outside++}}
  let qrRejected=false;try{await S.enhance(T.copy(r.image),[{x:r.qr.box.x+5,y:r.qr.box.y+5,w:40,h:20}],r.qr.box,r.qr.hash)}catch(err){qrRejected=/QR/.test(err.message)}
  return {boxes:e.applied.length,outside,inside,maxDelta,qrAfter:{decoded:e.qr?.decoded,same:e.qr?.hash===r.qr.hash},qrRejected};
 });
 check('Enhancement leaves every pixel outside date boxes unchanged',enh.boxes>=2&&enh.outside===0&&enh.inside>0,enh);
 check('Enhancement bounded to ±22 levels',enh.maxDelta<=22,{maxDelta:enh.maxDelta});
 check('QR still readable and identical after enhancement',enh.qrAfter.decoded&&enh.qrAfter.same,enh.qrAfter);
 check('Enhancement refuses a box touching the QR',enh.qrRejected);

 // 5. Memory: WASM heap stable across repeated scans; worker terminated on close.
 const mem=await page.evaluate(async()=>{
  const T=window.__tp,S=window.__scanner;const s=await T.load('front_oblique.jpg',1400),f=await T.load('front_oblique.jpg');
  const cycle=async()=>{const d=await S.detect(T.copy(s.im),'card');const c=d.corners.map(([x,y])=>[x/s.s,y/s.s]);const r=await S.scan(T.copy(f.im),c);await S.enhance(r.image,r.dates,r.qr.box,r.qr.hash);await S.qr(T.copy(f.im))};
  await cycle();await cycle();const h1=(await S.stats()).heap;
  for(let i=0;i<15;i++)await cycle();
  const h2=(await S.stats()).heap;S.close();
  const {createScanner}=await import('/tp/opencv-scanner.js?v=scan3');
  gc();const js1=performance.memory.usedJSHeapSize;
  for(let i=0;i<6;i++){const x=createScanner();await x.init();const d=await x.detect(T.copy(s.im),'card');await x.scan(T.copy(f.im),d.corners.map(([a,b])=>[a/s.s,b/s.s]));x.close()}
  await new Promise(r=>setTimeout(r,300));gc();const js2=performance.memory.usedJSHeapSize;
  return {wasmHeapAfter2:h1,wasmHeapAfter17:h2,running:S.running,jsHeapGrowthMB:+((js2-js1)/1048576).toFixed(2)};
 });
 check('No WASM heap growth over 15 scan cycles',mem.wasmHeapAfter17===mem.wasmHeapAfter2,mem);
 check('Worker terminated on close; JS heap stable over 6 open/close sessions',!mem.running&&mem.jsHeapGrowthMB<12,mem);

 // 6. Full dialog flow → CCCD comparison PDF (mouse drag of a corner included).
 async function cccdFlow(p,{tap=false,front='front_rot180_tilt.jpg',back='back_rot90_tilt.jpg'}={}){
  await p.evaluate(LIB);
  await p.evaluate(({front,back})=>{window.__job=(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan3');
   const f=await (await fetch('/__fixtures__/'+front)).blob(),b=await (await fetch('/__fixtures__/'+back)).blob();
   const blob=await buildComparison('cccd',[f,b]);const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s)})();return true},{front,back});
  const notes=[];
  for(const side of ['mặt trước','mặt sau']){
   const dlg=p.locator('dialog[open][aria-label="Scan CCCD '+side+'"]');
   await dlg.waitFor();
   await p.waitForFunction(()=>/Đã nhận diện 4 góc/.test(document.querySelector('dialog[open] [role=status]')?.textContent||''),null,{timeout:60000});
   if(!tap&&side==='mặt trước'){
    const cv=dlg.locator('canvas').first(),box=await cv.boundingBox();
    const read=async()=>JSON.parse(await cv.getAttribute('data-corners'));
    const [sw]=(await cv.getAttribute('data-source')).split('x').map(Number),k=box.width/sw;
    const c0=(await read())[0];
    await p.mouse.move(box.x+c0[0]*k,box.y+c0[1]*k);await p.mouse.down();await p.mouse.move(box.x+c0[0]*k+40,box.y+c0[1]*k+25,{steps:6});await p.mouse.up();
    const moved=(await read())[0];
    check('Corner handle can be dragged manually',Math.abs(moved[0]-c0[0]-40/k)<3/k+2&&Math.abs(moved[1]-c0[1]-25/k)<3/k+2,{from:c0,to:moved});
    await dlg.getByRole('button',{name:'Tự nhận diện lại'}).click();
    await p.waitForFunction(()=>/Đã nhận diện 4 góc/.test(document.querySelector('dialog[open] [role=status]')?.textContent||'')&&!document.querySelector('dialog[open]').hasAttribute('aria-busy'));
   }
   const press=async n=>{const b=dlg.getByRole('button',{name:n});tap?await b.tap():await b.click()};
   await press('Cắt và xem trước');
   await p.waitForFunction(()=>{const d=document.querySelector('dialog[open]');return d&&!d.hasAttribute('aria-busy')&&/Vùng ngày/.test(d.querySelector('ul')?.textContent||'')},null,{timeout:60000});
   const figs=await dlg.locator('figure canvas').evaluateAll(cs=>cs.map(c=>c.width>1&&c.height>1));
   check('Status line tells the next step after processing ('+side+')',/Dùng ảnh này/.test(await dlg.locator('[role=status]').innerText()));
   notes.push({side,text:await dlg.locator('ul').innerText(),beforeAfter:figs.every(Boolean)&&figs.length===2});
   await press('Dùng ảnh này');
  }
  const b64=await p.evaluate(()=>window.__job);
  return {pdf:Buffer.from(b64,'base64'),notes};
 }
 const flow=await cccdFlow(page);
 const nf=flow.notes[0].text,nb=flow.notes[1].text;
 check('Dialog shows before/after previews',flow.notes.every(n=>n.beforeAfter));
 check('Dialog reports OpenCV engine, QR orientation, QR match after processing',/OpenCV\.js 4\.12\.0/.test(nf)&&/vị trí QR/.test(nf)&&/khớp sau xử lý ✓/.test(nf),nf.split('\n'));
 check('Back side orientation from MRZ, issue date located',/dải MRZ/.test(nb)&&/Vùng ngày: 1 vùng/.test(nb),nb.split('\n'));
 writeFileSync(join(fixtures,'out_cccd.pdf'),flow.pdf);

 // PDF structure + QR readable from the embedded images themselves.
 function parsePdf(buf){
  const s=buf.toString('latin1'),pages=(s.match(/\/Type \/Page /g)||[]).length,images=[];
  const re=/\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/ColorSpace \/(DeviceRGB|DeviceGray) \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g;let m;
  while((m=re.exec(s))){const start=m.index+m[0].length,len=+m[4];images.push({w:+m[1],h:+m[2],gray:m[3]==='DeviceGray',raw:inflateSync(buf.subarray(start,start+len))})}
  const media=[...s.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(x=>[+x[1],+x[2]]);
  return {pages,images,media,jpeg:/DCTDecode/.test(s)};
 }
 const cp=parsePdf(flow.pdf);
 const cards=cp.images.filter(i=>Math.abs(i.w/i.h-85.6/53.98)<0.01);
 check('CCCD PDF: 1 A4 page, 2 colour + 2 grayscale cards, lossless, label',cp.pages===1&&cp.media.every(([w,h])=>w===595.28&&h===841.89)&&cards.filter(i=>!i.gray).length===2&&cards.filter(i=>i.gray).length===2&&!cp.jpeg&&cp.images.length===5,{pages:cp.pages,images:cp.images.map(i=>[i.w,i.h,i.gray?'gray':'rgb'])});
 const qrInPdf=await page.evaluate(async imgs=>{
  const {createScanner}=await import('/tp/opencv-scanner.js?v=scan3');const S=createScanner();await S.init();const out=[];
  for(const im of imgs){const raw=Uint8Array.from(atob(im.b64),c=>c.charCodeAt(0)),d=new ImageData(im.w,im.h);for(let i=0,n=im.w*im.h;i<n;i++){const j=i*4;if(im.gray){d.data[j]=d.data[j+1]=d.data[j+2]=raw[i]}else{d.data[j]=raw[i*3];d.data[j+1]=raw[i*3+1];d.data[j+2]=raw[i*3+2]}d.data[j+3]=255}out.push(await S.qr(d))}
  S.close();return out;
 },cards.map(i=>({w:i.w,h:i.h,gray:i.gray,b64:i.raw.toString('base64')})));
 const fronts=qrInPdf.filter(q=>q.decoded);
 check('QR readable from PDF (colour and grayscale front) and identical',fronts.length===2&&fronts.every(q=>q.hash===truth.qrHash),qrInPdf.map(q=>({decoded:q.decoded,same:q.hash===truth.qrHash})));
 try{execFileSync('qpdf',['--check',join(fixtures,'out_cccd.pdf')],{stdio:'pipe'});check('qpdf --check CCCD PDF',true)}catch(e){if(e.code==='ENOENT')check('qpdf --check CCCD PDF (qpdf not installed: skipped)',true);else check('qpdf --check CCCD PDF',false,String(e.stdout||e).slice(0,300))}

 // 7. Download file name.
 const [dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(async()=>{const {downloadComparison}=await import('/tp/comparison.js?v=scan3');downloadComparison(new Blob(['%PDF-1.4'],{type:'application/pdf'}),'0101234567','cccd')})]);
 check('File name MST_doi_chieu_CCCD.pdf',dl.suggestedFilename()==='0101234567_doi_chieu_CCCD.pdf',dl.suggestedFilename());

 // 8. GPKD multi-page PDF through self-hosted PDF.js (no CDN, under CSP).
 const before=cspViolations.length;
 const gp=await page.evaluate(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan3');const f=await (await fetch('/__fixtures__/gpkd_3pages.pdf')).blob();const b=await buildComparison('gpkd',[f]);const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)});
 const gpdf=Buffer.from(gp,'base64');writeFileSync(join(fixtures,'out_gpkd_pdf.pdf'),gpdf);
 const g=parsePdf(gpdf),pagesImg=g.images.filter(i=>i.h>500);
 check('GPKD PDF (3-page source): 6 A4 pages, 3 colour + 3 grayscale, full page kept',g.pages===6&&pagesImg.filter(i=>!i.gray).length===3&&pagesImg.filter(i=>i.gray).length===3&&pagesImg.every(i=>Math.abs(i.w/i.h-595.28/841.89)<0.01),{pages:g.pages,images:pagesImg.map(i=>[i.w,i.h,i.gray?'gray':'rgb'])});
 const ink=pagesImg.filter(i=>!i.gray).map(i=>{let dark=0;for(let k=0;k<i.raw.length;k+=3)if(i.raw[k]<128)dark++;return dark});
 check('GPKD pages actually rendered (text present)',ink.every(n=>n>2000),ink);
 check('No CSP violation while rendering PDF with PDF.js',cspViolations.length===before,cspViolations.slice(before));

 // 9. GPKD photo: document mode, perspective correction keeps A4 proportions.
 await page.evaluate(()=>{window.__job=(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan3');const f=await (await fetch('/__fixtures__/gpkd_photo.jpg')).blob();const b=await buildComparison('gpkd',[f]);const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)})();return true});
 const gd=page.locator('dialog[open][aria-label="Scan GPKD"]');await gd.waitFor();
 await page.waitForFunction(()=>/Đã nhận diện 4 góc/.test(document.querySelector('dialog[open] [role=status]')?.textContent||''),null,{timeout:60000});
 const gc=JSON.parse(await gd.locator('canvas').first().getAttribute('data-corners'));
 const gdiag=dist(truth.gpkdPhoto.corners[0],truth.gpkdPhoto.corners[2]);
 const gerr=Math.max(...truth.gpkdPhoto.corners.map(t=>Math.min(...gc.map(c=>dist(c,t)))));
 check('GPKD photo: 4 corners detected',gerr<gdiag*0.015,{errPx:+gerr.toFixed(1)});
 await gd.getByRole('button',{name:'Cắt và xem trước'}).click();
 await page.waitForFunction(()=>{const d=document.querySelector('dialog[open]');return d&&!d.hasAttribute('aria-busy')&&d.querySelectorAll('figure canvas')[1]?.width>1},null,{timeout:60000});
 await gd.getByRole('button',{name:'Dùng ảnh này'}).click();
 const gpp=parsePdf(Buffer.from(await page.evaluate(()=>window.__job),'base64'));
 const docImg=gpp.images.filter(i=>i.h>500);
 check('GPKD photo PDF: colour + grayscale page, A4 proportion kept',gpp.pages===2&&docImg.length===2&&docImg.every(i=>Math.abs(i.w/i.h-1240/1754)<0.03),docImg.map(i=>[i.w,i.h]));

 // 10. Record without images → clear message (Supabase storage and R2 paths).
 const missing=await page.evaluate(async()=>{
  const {createDocumentManager}=await import('/tp/documents.js?v=scan3');const out={};
  const db={storage:{from:()=>({download:async()=>({data:null,error:{message:'Object not found'}})})},auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}};
  let failed=null;const m=createDocumentManager({getDb:()=>db,isEditable:()=>false,toast:()=>{},fail:e=>{failed=e.message},confirmBox:async()=>false});
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'cccd');out.supabase=failed;failed=null;
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'gpkd');out.gpkd=failed;failed=null;
  const old=window.TP_CONFIG;window.TP_CONFIG={...old,r2Enabled:true};
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'cccd');out.r2=failed;window.TP_CONFIG=old;
  out.dialogs=document.querySelectorAll('dialog[open]').length;return out;
 });
 check('Missing images reported, no dialog opened',missing.supabase==='Hồ sơ thiếu CCCD mặt trước.'&&missing.gpkd==='Hồ sơ thiếu Giấy phép kinh doanh.'&&missing.r2==='Hồ sơ thiếu CCCD mặt trước.'&&missing.dialogs===0,missing);
 await page.close();

 // 11. Phone (Pixel 7 emulation, touch taps).
 const mctx=await browser.newContext({...pw.devices['Pixel 7']});const mp=await mctx.newPage();watch(mp);
 await mp.goto(url+'/tp/');
 const mflow=await cccdFlow(mp,{tap:true,front:'front_rot90.jpg',back:'back_rot180.jpg'});
 const mpdf=parsePdf(mflow.pdf);
 check('Phone: CCCD flow with taps produces the PDF',mpdf.pages===1&&mpdf.images.length===5&&/khớp sau xử lý ✓/.test(mflow.notes[0].text),{pages:mpdf.pages});
 await mctx.close();

 check('No CSP violations during the whole run',cspViolations.length===0,cspViolations);
}catch(e){
 check('Test run completed without exception',false,String(e&&e.stack||e).slice(0,800));
}finally{
 await browser.close();server.close();
}
const failed=results.filter(r=>!r.ok);
console.log('\n'+(results.length-failed.length)+'/'+results.length+' passed');
if(reportPath)writeFileSync(reportPath,JSON.stringify({passed:results.length-failed.length,total:results.length,results},null,1));
process.exit(failed.length?1:0);
