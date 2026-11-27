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
 const info=await page.evaluate(async()=>{const {createScanner}=await import('/tp/opencv-scanner.js?v=scan4');window.__scanner=createScanner();const i=await window.__scanner.init();return {...i,running:window.__scanner.running}});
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
  const {createScanner}=await import('/tp/opencv-scanner.js?v=scan4');
  gc();const js1=performance.memory.usedJSHeapSize;
  for(let i=0;i<6;i++){const x=createScanner();await x.init();const d=await x.detect(T.copy(s.im),'card');await x.scan(T.copy(f.im),d.corners.map(([a,b])=>[a/s.s,b/s.s]));x.close()}
  await new Promise(r=>setTimeout(r,300));gc();const js2=performance.memory.usedJSHeapSize;
  return {wasmHeapAfter2:h1,wasmHeapAfter17:h2,running:S.running,jsHeapGrowthMB:+((js2-js1)/1048576).toFixed(2)};
 });
 check('No WASM heap growth over 15 scan cycles',mem.wasmHeapAfter17===mem.wasmHeapAfter2,mem);
 check('Worker terminated on close; JS heap stable over 6 open/close sessions',!mem.running&&mem.jsHeapGrowthMB<12,mem);

 // 6. Full dialog flow → CCCD comparison PDF (mouse drag of a corner included).
 //    signature: fixture name passed as the member's signature; sign: keep the box ticked or not.
 async function cccdFlow(p,{tap=false,front='front_rot180_tilt.jpg',back='back_rot90_tilt.jpg',signature=null,sign=true}={}){
  await p.evaluate(LIB);
  await p.evaluate(({front,back,signature})=>{window.__job=(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan15');
   const get=async n=>(await fetch('/__fixtures__/'+n)).blob();
   const f=await get(front),b=await get(back),sig=signature?await (await import('/tp/signature.js?v=scan4')).cleanSignature(await get(signature)):null;
   const blob=await buildComparison('cccd',[f,b],{signature:sig});window.__info=blob.tpInfo;const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s)})();return true},{front,back,signature});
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
   const figs=await dlg.locator('figure canvas:visible').evaluateAll(cs=>cs.map(c=>c.width>1&&c.height>1));
   const wide=await p.evaluate(()=>matchMedia('(min-width:781px)').matches);
   check('Status line tells the next step after processing ('+side+')',/Dùng ảnh này/.test(await dlg.locator('[role=status]').innerText()));
   const box=dlg.locator('.sign-confirm input');
   const signUi={box:await box.count(),checked:await box.count()?await box.isChecked():null,hint:await dlg.getByText('Chưa có chữ ký đối chiếu').count()};
   if(signUi.box&&!sign&&signUi.checked)tap?await box.tap():await box.click();
   notes.push({side,text:await dlg.locator('ul').innerText(),reviewLayout:figs.every(Boolean)&&figs.length===(wide?2:1),signUi});
   await press('Dùng ảnh này');
  }
  const b64=await p.evaluate(()=>window.__job);
  return {pdf:Buffer.from(b64,'base64'),notes,info:await p.evaluate(()=>window.__info)};
 }
 const flow=await cccdFlow(page);
 const nf=flow.notes[0].text,nb=flow.notes[1].text;
 check('Desktop review shows before and after',flow.notes.every(n=>n.reviewLayout));
 check('Dialog reports OpenCV engine, QR orientation, QR match after processing',/OpenCV\.js 4\.12\.0/.test(nf)&&/vị trí QR/.test(nf)&&/khớp sau xử lý ✓/.test(nf),nf.split('\n'));
 check('Back side orientation from MRZ, issue date located',/dải MRZ/.test(nb)&&/Vùng ngày: 1 vùng/.test(nb),nb.split('\n'));
 check('Without a signature: no checkbox, a hint to add one in Cấu hình chữ ký',flow.notes.every(n=>!n.signUi.box&&n.signUi.hint===1),flow.notes.map(n=>n.signUi));
 writeFileSync(join(fixtures,'out_cccd.pdf'),flow.pdf);

 // PDF structure. JPEG and Flate images are decoded in the page (grey check, ink, QR).
 const BUDGET=600000;
 function parsePdf(buf){
  const s=buf.toString('latin1'),pages=(s.match(/\/Type \/Page /g)||[]).length,images=[];
  // Encodings written by comparison.js: JPEG (DCT), Flate 8-bit RGB/grey, Flate 4-bit grey, Flate indexed palette.
  const re=/\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/ColorSpace (\/DeviceRGB|\/DeviceGray|\[\/Indexed \/DeviceRGB (\d+) <([0-9a-f]+)>\]) \/BitsPerComponent (\d+) \/Filter \/(FlateDecode|DCTDecode) \/Length (\d+) >>\nstream\n/g;let m;
  while((m=re.exec(s))){const start=m.index+m[0].length,len=+m[8],bytes=buf.subarray(start,start+len),w=+m[1],h=+m[2],bits=+m[6];
   const img={w,h,jpeg:m[7]==='DCTDecode',bits,encoding:m[7]==='DCTDecode'?'jpeg':m[4]?'indexed':bits===4?'grey4':m[3]==='/DeviceGray'?'grey8':'rgb8'};
   if(img.jpeg){img.raw=Buffer.from(bytes);img.space='/DeviceRGB'}
   else{const d=inflateSync(bytes),rgb=Buffer.alloc(w*h*3);
    if(img.encoding==='indexed'){const pal=Buffer.from(m[5],'hex');for(let i=0;i<w*h;i++)pal.copy(rgb,i*3,d[i]*3,d[i]*3+3)}
    else if(img.encoding==='grey4'){const row=Math.ceil(w/2);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=(d[y*row+(x>>1)]>>(x&1?0:4)&15)*17;rgb[(y*w+x)*3]=rgb[(y*w+x)*3+1]=rgb[(y*w+x)*3+2]=v}}
    else if(img.encoding==='grey8'){for(let i=0;i<w*h;i++)rgb[i*3]=rgb[i*3+1]=rgb[i*3+2]=d[i]}
    else d.copy(rgb);
    img.raw=rgb;img.space='/DeviceRGB'}
   images.push(img)}
  const media=[...s.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(x=>[+x[1],+x[2]]);
  const placed=[...s.matchAll(/q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/Im\d+ Do Q/g)].map(x=>x.slice(1,5).map(Number));
  return {pages,images,media,placed,size:buf.length};
 }
 async function analyse(p,imgs,{qr=false}={}){
  return p.evaluate(async({imgs,qr})=>{
   const {createScanner}=await import('/tp/opencv-scanner.js?v=scan4');const S=qr?createScanner():null;if(S)await S.init();const out=[];
   for(const im of imgs){
    const raw=Uint8Array.from(atob(im.b64),c=>c.charCodeAt(0));let d;
    if(im.jpeg){const bm=await createImageBitmap(new Blob([raw],{type:'image/jpeg'}));const c=new OffscreenCanvas(bm.width,bm.height),x=c.getContext('2d');x.drawImage(bm,0,0);d=x.getImageData(0,0,bm.width,bm.height)}
    else{d=new ImageData(im.w,im.h);for(let i=0,n=im.w*im.h;i<n;i++){const j=i*4;d.data[j]=raw[i*3];d.data[j+1]=raw[i*3+1];d.data[j+2]=raw[i*3+2];d.data[j+3]=255}}
    let colour=0,ink=0;for(let j=0;j<d.data.length;j+=4){const r=d.data[j],g=d.data[j+1],b=d.data[j+2];if(Math.max(Math.abs(r-g),Math.abs(g-b),Math.abs(r-b))>8)colour++;if(.299*r+.587*g+.114*b<128)ink++}
    const res={w:d.width,h:d.height,gray:colour<d.width*d.height*0.002,ink};
    if(S){const q=await S.qr(d);res.qr={decoded:q.decoded,hash:q.hash}}
    out.push(res);
   }
   S?.close();return out;
  },{imgs:imgs.map(i=>({w:i.w,h:i.h,space:i.space,jpeg:i.jpeg,b64:i.raw.toString('base64')})),qr});
 }
 const isCard=i=>Math.abs(i.w/i.h-85.6/53.98)<0.012,isLabel=i=>i.w===1400&&i.h===64;
 const cp=parsePdf(flow.pdf);
 const cards=cp.images.filter(isCard),cardInfo=await analyse(page,cards,{qr:true});
 check('CCCD PDF: 1 A4 page, 2 colour + 2 grey JPEG cards and the "chưa xác nhận" label',cp.pages===1&&cp.media.every(([w,h])=>w===595.28&&h===841.89)&&cards.length===4&&cards.every(i=>i.jpeg)&&cardInfo.filter(i=>!i.gray).length===2&&cardInfo.filter(i=>i.gray).length===2&&cp.images.filter(isLabel).length===1&&cp.images.length===5,{pages:cp.pages,images:cp.images.map(i=>[i.w,i.h,i.jpeg?'jpeg':'flate'])});
 check('CCCD PDF at most 600 KB',cp.size<=BUDGET&&flow.info?.size===cp.size&&!flow.info.overBudget,{bytes:cp.size,info:flow.info});
 const fronts=cardInfo.filter(q=>q.qr.decoded);
 check('QR readable from PDF (colour and grey front) and identical',fronts.length===2&&fronts.every(q=>q.qr.hash===truth.qrHash),cardInfo.map(q=>({gray:q.gray,decoded:q.qr.decoded,same:q.qr.hash===truth.qrHash})));
 const cardSlots=cp.placed.filter(([w,h])=>Math.abs(w/h-85.6/53.98)<0.02);
 check('Card slots identical to /pdf (64 mm high, side by side)',cardSlots.length===4&&cardSlots.every(([,h])=>Math.abs(h-64*72/25.4)<0.6),cardSlots.map(x=>x.map(v=>+v.toFixed(1))));
 try{execFileSync('qpdf',['--check',join(fixtures,'out_cccd.pdf')],{stdio:'pipe'});check('qpdf --check CCCD PDF',true)}catch(e){if(e.code==='ENOENT')check('qpdf --check CCCD PDF (qpdf not installed: skipped)',true);else check('qpdf --check CCCD PDF',false,String(e.stdout||e).slice(0,300))}

 // 7. Download file name.
 const [dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(async()=>{const {downloadComparison}=await import('/tp/comparison.js?v=scan15');downloadComparison(new Blob(['%PDF-1.4'],{type:'application/pdf'}),'0101234567','cccd')})]);
 check('File name MST_doi_chieu_CCCD.pdf',dl.suggestedFilename()==='0101234567_doi_chieu_CCCD.pdf',dl.suggestedFilename());

 // 8. Signature cleaning (Cấu hình chữ ký): margins trimmed, paper transparent, ink kept.
 const sigInfo=await page.evaluate(async()=>{
  const {cleanSignature}=await import('/tp/signature.js?v=scan4');
  const blob=await cleanSignature(await (await fetch('/__fixtures__/signature.jpg')).blob());
  const bm=await createImageBitmap(blob),c=new OffscreenCanvas(bm.width,bm.height),x=c.getContext('2d');x.drawImage(bm,0,0);
  const d=x.getImageData(0,0,bm.width,bm.height).data;let clear=0,ink=0;for(let i=3;i<d.length;i+=4){if(d[i]===0)clear++;if(d[i]===255&&d[i-1]>d[i-3]+40)ink++}
  let rejected='';try{await cleanSignature(new Blob(['%PDF-1.4'],{type:'application/pdf'}))}catch(e){rejected=e.message}
  return {type:blob.type,bytes:blob.size,w:bm.width,h:bm.height,corner:d[3],clearShare:+(clear/(bm.width*bm.height)).toFixed(2),ink,rejected};
 });
 const [ix0,iy0,ix1,iy1]=truth.signature.ink;
 check('Signature cleaned: PNG, trimmed to the ink, paper transparent',sigInfo.type==='image/png'&&sigInfo.corner===0&&sigInfo.clearShare>0.6&&sigInfo.ink>2000&&sigInfo.w<=1000&&sigInfo.w<(ix1-ix0)*1.25&&sigInfo.h<(iy1-iy0)*1.4,sigInfo);
 check('Signature upload refuses a non-image',/PNG, JPG hoặc WEBP/.test(sigInfo.rejected),sigInfo.rejected);

 // 9. GPKD multi-page PDF through self-hosted PDF.js; member signature confirmed explicitly.
 const before=cspViolations.length;
 await page.evaluate(()=>{window.__job=(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan15');const {cleanSignature}=await import('/tp/signature.js?v=scan4');
  const get=async n=>(await fetch('/__fixtures__/'+n)).blob();
  const b=await buildComparison('gpkd',[await get('gpkd_3pages.pdf')],{signature:await cleanSignature(await get('signature.jpg'))});window.__info=b.tpInfo;
  const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)})();return true});
 const sd=page.locator('dialog[open][aria-label="Chữ ký đối chiếu"]');await sd.waitFor();
 await sd.getByRole('button',{name:'Gắn chữ ký'}).click();
 const gpdf=Buffer.from(await page.evaluate(()=>window.__job),'base64');writeFileSync(join(fixtures,'out_gpkd_pdf.pdf'),gpdf);
 const gInfo=await page.evaluate(()=>window.__info);
 const g=parsePdf(gpdf),pagesImg=g.images.filter(i=>i.h>500),pageInfo=await analyse(page,pagesImg);
 check('GPKD PDF (3-page source): 6 A4 pages, colour copies then grey copies, full page kept',g.pages===6&&pagesImg.length===6&&pagesImg.slice(3).every(i=>/grey/.test(i.encoding)||i.jpeg)&&pageInfo.slice(3).every(i=>i.gray)&&pagesImg.every(i=>Math.abs(i.w/i.h-595.28/841.89)<0.01),{pages:g.pages,images:pagesImg.map((i,k)=>[i.w,i.h,i.encoding,pageInfo[k].gray?'grey':'colour'])});
 check('Vector GPKD kept at full 150 dpi (lossless palette / 4-bit grey beats JPEG on text)',pagesImg.every(i=>i.w>=1200&&!i.jpeg),pagesImg.map(i=>[i.w,i.encoding]));
 check('GPKD PDF at most 600 KB',g.size<=BUDGET&&!gInfo.overBudget,{bytes:g.size,info:gInfo});
 check('GPKD pages actually rendered (text present)',pageInfo.every(i=>i.ink>2000),pageInfo.map(i=>i.ink));
 const sigImgs=g.images.filter(i=>!isLabel(i)&&i.h<=600&&i.w<=1000);
 check('Confirmed signature on the 3 grey pages, no "chưa xác nhận" label',gInfo.signed&&sigImgs.length===1&&g.images.filter(isLabel).length===0&&(gpdf.toString('latin1').match(new RegExp('/Im1 '+'\\d+ 0 R','g'))||[]).length>=3,{signed:gInfo.signed,sig:sigImgs.map(i=>[i.w,i.h])});
 check('No CSP violation while rendering PDF with PDF.js',cspViolations.length===before,cspViolations.slice(before));

 // 10. GPKD photo: document mode, perspective correction keeps A4 proportions.
 await page.evaluate(()=>{window.__job=(async()=>{const {buildComparison}=await import('/tp/comparison.js?v=scan15');const f=await (await fetch('/__fixtures__/gpkd_photo.jpg')).blob();const b=await buildComparison('gpkd',[f]);window.__info=b.tpInfo;const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)})();return true});
 const gd=page.locator('dialog[open][aria-label="Scan GPKD"]');await gd.waitFor();
 await page.waitForFunction(()=>/Đã nhận diện 4 góc/.test(document.querySelector('dialog[open] [role=status]')?.textContent||''),null,{timeout:60000});
 const gc=JSON.parse(await gd.locator('canvas').first().getAttribute('data-corners'));
 const gdiag=dist(truth.gpkdPhoto.corners[0],truth.gpkdPhoto.corners[2]);
 const gerr=Math.max(...truth.gpkdPhoto.corners.map(t=>Math.min(...gc.map(c=>dist(c,t)))));
 check('GPKD photo: 4 corners detected',gerr<gdiag*0.015,{errPx:+gerr.toFixed(1)});
 await gd.getByRole('button',{name:'Cắt và xem trước'}).click();
 await page.waitForFunction(()=>{const d=document.querySelector('dialog[open]');return d&&!d.hasAttribute('aria-busy')&&d.querySelector('.scan-after canvas')?.width>1},null,{timeout:60000});
 await gd.getByRole('button',{name:'Dùng ảnh này'}).click();
 const gppBuf=Buffer.from(await page.evaluate(()=>window.__job),'base64'),gpp=parsePdf(gppBuf);
 const docImg=gpp.images.filter(i=>i.h>500);
 check('GPKD photo PDF: colour + grey page, A4 proportion kept, ≤ 600 KB, label',gpp.pages===2&&docImg.length===2&&docImg.every(i=>Math.abs(i.w/i.h-1240/1754)<0.03)&&gpp.size<=BUDGET&&gpp.images.filter(isLabel).length===1,{images:docImg.map(i=>[i.w,i.h]),bytes:gpp.size});

 // 11. Record without images → clear message (Supabase storage and R2 paths).
 const missing=await page.evaluate(async()=>{
  const {createDocumentManager}=await import('/tp/documents.js?v=scan8');const out={};
  const db={storage:{from:()=>({download:async()=>({data:null,error:{message:'Object not found'}})})},auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}};
  let failed=null;const m=createDocumentManager({getDb:()=>db,isEditable:()=>false,toast:()=>{},fail:e=>{failed=e.message},confirmBox:async()=>false});
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'cccd');out.supabase=failed;failed=null;
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'gpkd');out.gpkd=failed;failed=null;
  const old=window.TP_CONFIG;window.TP_CONFIG={...old,r2Enabled:true};
  await m.exportComparison({id:'00000000-0000-4000-8000-000000000001',group_id:'g',mst:'0101'},'cccd');out.r2=failed;window.TP_CONFIG=old;
  out.dialogs=document.querySelectorAll('dialog[open]').length;return out;
 });
 check('Missing images reported, no dialog opened',missing.supabase==='Hồ sơ thiếu CCCD mặt trước.'&&missing.gpkd==='Hồ sơ thiếu Giấy phép kinh doanh.'&&missing.r2==='Hồ sơ thiếu CCCD mặt trước.'&&missing.dialogs===0,missing);
 const previewControls=await page.evaluate(()=>[...document.querySelectorAll('#documentPreview footer button')].map(b=>b.textContent));
 check('All document previews share exactly Replace and Close buttons',previewControls.join('|')==='Thay thế|Đóng',previewControls);
 await page.close();

 // 12. Phone (Pixel 7 emulation, touch taps), with the member's signature ticked.
 const mctx=await browser.newContext({...pw.devices['Pixel 7']});const mp=await mctx.newPage();watch(mp);
 await mp.goto(url+'/tp/');
 const mflow=await cccdFlow(mp,{tap:true,front:'front_rot90.jpg',back:'back_rot180.jpg',signature:'signature.jpg'});
 const mpdf=parsePdf(mflow.pdf);
 check('Phone: CCCD flow with taps produces the PDF',mpdf.pages===1&&mpdf.images.filter(isCard).length===4&&/khớp sau xử lý ✓/.test(mflow.notes[0].text),{pages:mpdf.pages});
 check('Signature checkbox shown ticked; signed PDF has the signature instead of the label',mflow.notes.every(n=>n.signUi.box===1&&n.signUi.checked)&&mflow.info.signed&&mpdf.images.filter(isLabel).length===0&&mpdf.images.length===5&&mpdf.size<=BUDGET,{ui:mflow.notes.map(n=>n.signUi),info:mflow.info});
 const sigSlot=mpdf.placed.find(([w,h,x,y])=>Math.abs(x+w/2-297.64)<2&&y>400&&y<600&&w<=54*72/25.4+0.5);
 check('Signature in the /pdf slot between the two rows',!!sigSlot,mpdf.placed.map(x=>x.map(v=>+v.toFixed(1))));
 const uflow=await cccdFlow(mp,{tap:true,front:'front_flat.jpg',back:'back_flat.jpg',signature:'signature.jpg',sign:false});
 const updf=parsePdf(uflow.pdf);
 check('Unticking the box exports without the signature (label kept)',!uflow.info.signed&&updf.images.filter(isLabel).length===1&&updf.images.length===5,uflow.info);
 await mctx.close();

 // 13. PDF nhanh: the /pdf page rebuilt for TP, with OpenCV and local libraries only.
 const qctx=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:900}});const q=await qctx.newPage();watch(q);
 const external=[];q.on('request',r=>{const u=r.url();if(!u.startsWith(url)&&!/^(blob|data):/.test(u))external.push(u)});
 const qresp=await q.goto(url+'/pdf/');
 const qcsp=qresp.headers()['content-security-policy']||'';
 check('PDF nhanh: same TP CSP, framable only by TP (same origin)',qresp.status()===200&&/script-src 'self'/.test(qcsp)&&/frame-ancestors 'self'/.test(qcsp)&&!/'unsafe-eval'|'unsafe-inline' 'self' https:\/\/esm/.test(qcsp),qcsp);
 await q.waitForSelector('.tp-banner');
 check('PDF nhanh: banner, OpenCV toggle and signature state',/OpenCV\.js 4\.12\.0/.test(await q.locator('.tp-banner').innerText())&&await q.locator('#tpAuto').isChecked()&&await q.locator('#tpSign').isDisabled());
 await q.click('#ccMode');
 // Per-face inputs (the /pdf "Chọn ảnh" buttons) go through changeImage.
 await q.locator('#profiles .cccd-face input[type=file]').nth(0).setInputFiles(join(fixtures,'front_rot180_tilt.jpg'));
 await q.locator('#profiles .cccd-face input[type=file]').nth(1).setInputFiles(join(fixtures,'back_rot90_tilt.jpg'));
 await q.waitForFunction(()=>{const n=[...document.querySelectorAll('.cccd-face .tp-cv-note')];return n.length===2&&n.every(x=>/OpenCV đã nắn thẳng/.test(x.textContent))},null,{timeout:120000});
 const faces=await q.evaluate(async()=>{const out=[];for(const o of records[0].images){const im=await loadImg(o.data);out.push({w:im.naturalWidth,h:im.naturalHeight})}return out});
 check('PDF nhanh: both CCCD photos straightened by OpenCV (card ratio)',faces.every(f=>Math.abs(f.w/f.h-85.6/53.98)<0.006),faces);
 await q.waitForFunction(()=>/mã QR/.test(document.querySelector('.cccd-info .muted')?.textContent||''),null,{timeout:60000});
 const qname=await q.evaluate(()=>({value:document.querySelector('.cccd-info input').value,status:document.querySelector('.cccd-info .muted').textContent}));
 check('PDF nhanh: file name read from the CCCD QR (no OCR, no CDN)',qname.value==='01nguyenvanmauthu'&&/Đã đọc tên từ mã QR/.test(qname.status),qname);
 const [qd]=await Promise.all([q.waitForEvent('download'),q.getByRole('button',{name:'Tải PDF hồ sơ này'}).click()]);
 const qbuf=readFileSync(await qd.path());
 check('PDF nhanh: CCCD PDF exported by the /pdf code, ≤ 600 KB',qd.suggestedFilename()==='01nguyenvanmauthu.pdf'&&qbuf.subarray(0,5).toString()==='%PDF-'&&qbuf.length<=BUDGET,{name:qd.suggestedFilename(),bytes:qbuf.length});
 await q.locator('.cccd-face').first().getByRole('button',{name:'✨ OpenCV'}).click();
 const qdlg=q.locator('dialog[open][aria-label="OpenCV — mặt trước"]');await qdlg.waitFor();
 await q.waitForFunction(()=>/Đã nhận diện 4 góc|Chưa thấy rõ mép/.test(document.querySelector('dialog[open] [role=status]')?.textContent||''),null,{timeout:60000});
 await qdlg.getByRole('button',{name:'Đặt khung theo mép ảnh'}).click();
 const cv=qdlg.locator('canvas[data-corners]');
 const dims=await cv.evaluate(e=>e.dataset.source.split('x').map(Number));
 const rect=await cv.boundingBox();
 for(const i of [0,1,2,3]){
  const before=await cv.evaluate(e=>JSON.parse(e.dataset.corners)),j=(i+1)%4;
  const m=[(before[i][0]+before[j][0])/2,(before[i][1]+before[j][1])/2];
  const x=rect.x+m[0]/dims[0]*rect.width,y=rect.y+m[1]/dims[1]*rect.height;
  const dx=i===1?-Math.max(16,rect.width*.06):i===3?Math.max(16,rect.width*.06):0;
  const dy=i===0?Math.max(16,rect.height*.06):i===2?-Math.max(16,rect.height*.06):0;
  await q.mouse.move(x,y);await q.mouse.down();await q.mouse.move(x+dx,y+dy,{steps:5});await q.mouse.up();
  const after=await cv.evaluate(e=>JSON.parse(e.dataset.corners)),axis=i%2===0?1:0;
  const d1=after[i][axis]-before[i][axis],d2=after[j][axis]-before[j][axis];
  check('PDF nhanh edge '+i+' translates both endpoints along one axis',Math.abs(d1)>2&&Math.abs(d1-d2)<=1&&after[i][1-axis]===before[i][1-axis]&&after[j][1-axis]===before[j][1-axis]&&[0,1,2,3].filter(k=>k!==i&&k!==j).every(k=>after[k].every((v,a)=>v===before[k][a])));
 }
 await qdlg.getByRole('button',{name:'Tự nhận diện lại'}).click();
 await q.waitForFunction(()=>!document.querySelector('dialog[open]')?.hasAttribute('aria-busy'));
 await qdlg.getByRole('button',{name:'Cắt và xem trước'}).click();
 await q.waitForFunction(()=>{const d=document.querySelector('dialog[open]');return d&&!d.hasAttribute('aria-busy')&&/Vùng ngày/.test(d.querySelector('ul')?.textContent||'')},null,{timeout:60000});
 await qdlg.getByRole('button',{name:'Dùng ảnh này'}).click();
 await q.waitForFunction(()=>/chỉnh tay/.test(document.querySelector('.cccd-face .tp-cv-note')?.textContent||''));
 await q.locator('.cccd-face').first().getByRole('button',{name:'↺ Ảnh gốc'}).click();
 const undone=await q.evaluate(async()=>{const im=await loadImg(records[0].images[0].data);return {w:im.naturalWidth,h:im.naturalHeight,note:document.querySelector('.cccd-face .tp-cv-note')?.textContent}});
 check('PDF nhanh: manual OpenCV dialog and undo to the original photo',undone.w===truth.photos.front_rot180_tilt.size[0]&&undone.h===truth.photos.front_rot180_tilt.size[1]&&/ảnh gốc/.test(undone.note),undone);
 await q.click('#docMode');
 // "Chọn nhiều tờ" adds a new record through addRecord.
 await q.setInputFiles('#batch',[join(fixtures,'gpkd_photo.jpg')]);
 await q.waitForFunction(()=>/OpenCV đã nắn thẳng/.test(document.querySelector('.doc-pages .tp-cv-note')?.textContent||''),null,{timeout:120000});
 const page1=await q.evaluate(async()=>{const im=await loadImg(records.at(-1).images[0].data);return {w:im.naturalWidth,h:im.naturalHeight}});
 check('PDF nhanh: document photo straightened (A4 proportion)',Math.abs(page1.w/page1.h-1240/1754)<0.03,page1);
 const [qd2]=await Promise.all([q.waitForEvent('download'),q.getByRole('button',{name:'Tải PDF hồ sơ này'}).last().click()]);
 const qbuf2=readFileSync(await qd2.path());
 check('PDF nhanh: document PDF ≤ 600 KB',qbuf2.subarray(0,5).toString()==='%PDF-'&&qbuf2.length<=BUDGET,{bytes:qbuf2.length});
 await q.click('#makePdfMode');
 await q.setInputFiles('#createPdfInput',[join(fixtures,'gpkd_3pages.pdf'),join(fixtures,'gpkd_photo.jpg')]);
 await q.waitForFunction(()=>records[0]?.images?.filter(x=>x.data).length===4,null,{timeout:60000});
 const [qd3]=await Promise.all([q.waitForEvent('download'),q.click('#export')]);
 const merged=readFileSync(await qd3.path());
 const mergedPages=await q.evaluate(async b64=>{const lib=await import('/tp/vendor/pdfjs-4.6.82/pdf.mjs');lib.GlobalWorkerOptions.workerSrc='/tp/vendor/pdfjs-4.6.82/pdf.worker.mjs';const d=await lib.getDocument({data:Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),isEvalSupported:false}).promise;const n=d.numPages;await d.destroy();return n},merged.toString('base64'));
 const usedPdfLib=await q.evaluate(()=>!!window.PDFLib?.PDFDocument);
 check('PDF nhanh: "Tạo PDF" merges with the self-hosted pdf-lib (4 pages)',mergedPages===4&&usedPdfLib,{pages:mergedPages,pdfLib:usedPdfLib});
 check('PDF nhanh: no request leaves the site (no CDN)',external.length===0,external.slice(0,5));
 await qctx.close();

 // 14. TP Office UI (origin mode: real /tp/_files API; Supabase client stubbed, no network):
 //     "Cấu hình chữ ký" signature upload, "PDF nhanh" tab frame and its signature.
 if(process.env.TP_TARGET==='origin'){
  const uctx=await browser.newContext({viewport:{width:1366,height:900}});
  await uctx.route('https://esm.sh/**',r=>r.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:readFileSync(new URL('./supabase-stub.mjs',import.meta.url),'utf8')}));
  const u=await uctx.newPage();watch(u);
  await u.goto(url+'/tp/');
  await u.locator('#appPage').waitFor({state:'visible',timeout:30000});
  check('TP Office: "PDF nhanh" and "Cấu hình chữ ký" in the menu',await u.locator('#sideNav [data-view="pdfnhanh"]').isVisible()&&await u.locator('#sideNav [data-view="settings"]').isVisible());
  await u.click('#sideNav [data-view="settings"]');
  await u.waitForFunction(()=>/Chưa có chữ ký/.test(document.getElementById('signaturePreview')?.textContent||''),null,{timeout:20000});
  await u.setInputFiles('#signatureFile',join(fixtures,'signature.jpg'));
  await u.locator('#signaturePreview img').waitFor({timeout:20000});
  const stored=await u.evaluate(async()=>{const r=await fetch('/tp/_files/profile/00000000-0000-4000-8000-0000000000aa/signature',{headers:{Authorization:'Bearer local-test-session'}});return {status:r.status,type:r.headers.get('content-type'),bytes:(await r.arrayBuffer()).byteLength}});
  check('Cấu hình chữ ký: signature cleaned on the device and stored privately (R2 profile/<user>/signature)',stored.status===200&&stored.type==='image/png'&&stored.bytes>1000&&await u.locator('#signatureRemove').isVisible(),stored);
  const other=await u.evaluate(async()=>(await fetch('/tp/_files/profile/00000000-0000-4000-8000-0000000000cc/signature',{headers:{Authorization:'Bearer local-test-session'}})).status);
  check('Another member\'s signature cannot be read',other===403,other);
  await u.click('#sideNav [data-view="pdfnhanh"]');
  const frame=u.frameLocator('iframe.pdf-nhanh-frame');
  await frame.locator('.tp-banner').waitFor({timeout:30000});
  await u.waitForFunction(()=>{const f=document.querySelector('iframe.pdf-nhanh-frame');return f&&f.contentWindow.document.getElementById('tpSign')?.checked},null,{timeout:20000});
  const qf=u.frames().find(f=>f.url().includes('/pdf/'));
  check('PDF nhanh tab: TP page frames /pdf/, member signature ticked',!!qf&&await qf.evaluate(()=>SIGN.startsWith('blob:')&&/chữ ký đối chiếu của bạn/.test(document.getElementById('tpSignNote').textContent)));
  await qf.click('#ccMode');
  await qf.locator('#profiles .cccd-face input[type=file]').nth(0).setInputFiles(join(fixtures,'front_flat.jpg'));
  await qf.waitForFunction(()=>/OpenCV đã nắn thẳng/.test(document.querySelector('.cccd-face .tp-cv-note')?.textContent||''),null,{timeout:120000});
  const kept=await qf.evaluate(()=>records[0].images[0].data);
  await u.click('#sideNav [data-view="overview"]');
  const hidden=await u.locator('iframe.pdf-nhanh-frame').isHidden();
  await u.click('#sideNav [data-view="pdfnhanh"]');
  check('PDF nhanh keeps its work while switching TP tabs',hidden&&await qf.evaluate(k=>records[0].images[0].data===k,kept));
  await u.click('#sideNav [data-view="settings"]');
  await u.locator('#signaturePreview img').waitFor();
  await u.click('#signatureRemove');
  await u.waitForFunction(()=>/Chưa có chữ ký/.test(document.getElementById('signaturePreview')?.textContent||''),null,{timeout:20000});
  await qf.waitForFunction(()=>SIGN===TP_NO_SIGN,null,{timeout:20000});
  check('Deleting the signature in Cấu hình chữ ký removes it from PDF nhanh too',await qf.evaluate(()=>SIGN===TP_NO_SIGN&&document.getElementById('tpSign').disabled));
  await uctx.close();
 }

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
