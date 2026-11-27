// Canonical /pdf: local OpenCV once per new CCCD image, never on swap or rotate.
import {createScanner} from '/tp/opencv-scanner.js?v=scan4';

const $=id=>document.getElementById(id);
const state={sign:false,signURL:null,signText:'Đang tải chữ ký…'};
const attempted=new WeakSet(),pending=new WeakMap(),notes=new WeakMap();
let scanner=null,users=0,idleTimer=null,queue=Promise.resolve();

// One worker shared by all pages; it is terminated after 90 s without work (frees WASM).
function use(){clearTimeout(idleTimer);users++;if(!scanner)scanner=createScanner();return scanner}
function done(){users=Math.max(0,users-1);if(!users){clearTimeout(idleTimer);idleTimer=setTimeout(()=>{if(!users){scanner?.close();scanner=null}},90000)}}

function canvasOf(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
async function toCanvas(src){const im=await loadImg(src),c=canvasOf(im.naturalWidth,im.naturalHeight);c.getContext('2d').drawImage(im,0,0);return c}
function imageData(c,max=Infinity){
 const s=Math.min(1,max/Math.max(c.width,c.height));
 if(s===1)return {data:c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height),s};
 const t=canvasOf(Math.round(c.width*s),Math.round(c.height*s)),x=t.getContext('2d',{willReadFrequently:true});
 x.imageSmoothingQuality='high';x.drawImage(c,0,0,t.width,t.height);
 const data=x.getImageData(0,0,t.width,t.height);t.width=t.height=0;return {data,s};
}
function pngURL(img){
 let c=img;
 if(!(img instanceof HTMLCanvasElement)){c=canvasOf(img.width,img.height);c.getContext('2d').putImageData(img,0,0)}
 return new Promise((ok,no)=>c.toBlob(b=>b?ok(URL.createObjectURL(b)):no(Error('Không tạo được ảnh.')),'image/png'));
}
function setNote(obj,text,warn=false){notes.set(obj,{text,warn})}
const isCurrent=(obj,src)=>obj.data===src&&records.some(r=>r.images.includes(obj));
async function apply(obj,img,src,label){
 const url=await pngURL(img);
 if(!isCurrent(obj,src)){URL.revokeObjectURL(url);return}
 obj.data=url;obj.sourceImageUnmodified=false;obj.sourceBitmapModified=true;obj.sourceUnmodified=false;
 obj.cropMode='manual';obj.cropRects={};
 setNote(obj,'✓ OpenCV đã nắn thẳng'+(label?' ('+label+')':''));
}
const orientLabel=r=>({qr:'chiều theo QR',mrz:'chiều theo MRZ'})[r?.orientation?.by]||'';

async function straighten(obj){
 const src=obj.data,sc=use();let c;
 try{
  if(!isCurrent(obj,src))return;
  await sc.init();
  c=await toCanvas(src);
  const {data,s}=imageData(c,1400);
  const found=await sc.detect(data,'card');
  if(!isCurrent(obj,src))return;
  if(found?.corners?.length!==4){setNote(obj,'Không thấy rõ mép — giữ nguyên ảnh. Có thể thay ảnh khác.',true);return}
  const corners=found.corners.map(([x,y])=>[x/s,y/s]);
  const before=await sc.qr(imageData(c,1800).data);
  const r=await sc.scan(imageData(c).data,corners,{kind:'card',maxWidth:1600});
  if(!isCurrent(obj,src))return;
  if(before.decoded){
   const after=await sc.qr(new ImageData(new Uint8ClampedArray(r.image.data),r.image.width,r.image.height));
   if(!after.decoded||after.hash!==before.hash){setNote(obj,'QR không còn khớp — giữ nguyên ảnh.',true);return}
  }
  await apply(obj,r.image,src,orientLabel(r));
 }catch(e){if(isCurrent(obj,src))setNote(obj,'OpenCV chưa xử lý được — giữ nguyên ảnh.',true)}
 finally{if(c)c.width=c.height=0;done()}
}
function autoProcess(obj){
 if(!obj?.data||obj.fromPdf||mode!=='cccd'||attempted.has(obj))return pending.get(obj)||null;
 attempted.add(obj);
 setNote(obj,'OpenCV đang nắn thẳng…');
 const job=(queue=queue.catch(()=>{}).then(()=>straighten(obj))).finally(()=>{pending.delete(obj);render()});
 pending.set(obj,job);soon();return job;
}
let renderQueued=false;
function soon(){if(renderQueued)return;renderQueued=true;setTimeout(()=>{renderQueued=false;if(mode)render()},0)}

// File name from the CCCD QR code (replaces /pdf's Tesseract OCR from a CDN).
window.scanName=async function(r){
 if(mode!=='cccd'||!r?.images?.[0]?.data)return;
 await new Promise(ok=>setTimeout(ok,0)); // let automatic straightening register first
 const obj=r.images[0];
 if(pending.has(obj)){r.ocrStatus='Đang chờ OpenCV nắn thẳng mặt trước…';render();await pending.get(obj).catch(()=>{})}
 const src=obj.data;if(!src||r.images[0]!==obj||!records.includes(r))return;
 const id=r.ocrRequestId=(r.ocrRequestId||0)+1;
 r.ocrStatus='Đang đọc tên từ mã QR (OpenCV)…';render();
 const sc=use();
 try{
  await sc.init();
  const c=await toCanvas(src),{data}=imageData(c,1800);c.width=c.height=0;
  const q=await sc.qrName(data);
  if(r.images[0]!==obj||obj.data!==src||!records.includes(r)||r.ocrRequestId!==id)return;
  if(q.name)r.name=compactPdfName(q.name);
  r.ocrStatus=q.name?'Đã đọc tên từ mã QR (OpenCV) — đã chuyển không dấu.':q.decoded?'Mã QR không có họ tên; vui lòng nhập tên.':'Không đọc được mã QR; vui lòng nhập tên.';
 }catch(e){if(r.ocrRequestId===id)r.ocrStatus='Không đọc được mã QR: '+(e?.message||'hãy nhập tên thủ công')}
 finally{done()}
 render();
};

// Hooks on the inherited /pdf functions (global function declarations).
const baseChange=window.changeImage,baseAdd=window.addRecord,baseRender=window.render;
const baseBuild=window.buildPdf,baseImageExport=window.exportProcessedImage;
async function waitForImages(r){await Promise.all(r.images.map(obj=>pending.get(obj)).filter(Boolean))}
window.buildPdf=async function(r){await waitForImages(r);return baseBuild(r)};
window.exportProcessedImage=async function(r,...args){await waitForImages(r);return baseImageExport(r,...args)};
window.changeImage=async function(r,i,file){await baseChange(r,i,file);autoProcess(r.images[i])};
window.addRecord=function(images=[]){
 const out=baseAdd(images);
 if(images.some(Boolean))for(const obj of records.at(-1)?.images||[])autoProcess(obj);
 return out;
};
window.render=function(){const out=baseRender.apply(this,arguments);try{decorate()}catch{}return out};

function decorate(){
 const root=$('profiles');if(!root||mode!=='cccd')return;
 [...root.children].forEach((card,ri)=>{
  const r=records[ri],list=card._faces;if(!r||!list)return;
  [...list.children].forEach((block,i)=>{
   const obj=r.images[i],box=block.querySelector('.cropbox');if(!obj?.data||!box)return;
   if(pending.has(obj))for(const b of box.querySelectorAll('.page-rotate-actions button'))b.disabled=true;
   const n=notes.get(obj);
   if(n){const s=document.createElement('small');s.className='tp-cv-note'+(n.warn?' warn':'');s.textContent=n.text;box.append(s)}
  });
 });
}
// Comparison signature: the member's own (TP › Cài đặt hồ sơ), never a shared default.
function applySign(){
 SIGN=state.sign&&state.signURL?state.signURL:TP_NO_SIGN;
 const note=$('tpSignNote');if(note)note.textContent=state.signURL?(state.sign?'PDF sẽ có chữ ký đối chiếu của bạn.':'PDF sẽ không có chữ ký.'):state.signText;
 const box=$('tpSign');if(box){box.disabled=!state.signURL;box.checked=!!state.signURL&&state.sign}
 if(mode)render();
}
async function ownSignature(){
 try{const api=window.parent!==window?window.parent.TP_SIGNATURE:null;if(api?.get){const b=await api.get();return b?new Blob([await b.arrayBuffer()],{type:b.type||'image/png'}):null}}catch{}
 // Opened in its own tab: use the TP session saved by /tp in this browser.
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);if(key!=='sb-qzqpsnbdyyginlplhacd-auth-token')continue;
  let s;try{s=JSON.parse(localStorage.getItem(key))}catch{continue}
  if(!s?.access_token||!s?.user?.id||(s.expires_at&&s.expires_at*1000<Date.now()))continue;
  const res=await fetch('/tp/_files/profile/'+encodeURIComponent(s.user.id)+'/signature',{headers:{Authorization:'Bearer '+s.access_token}});
  if(res.status===404)return null;
  if(res.ok)return await res.blob();
 }
 throw Error('Hãy đăng nhập TP Office để dùng chữ ký đối chiếu.');
}
async function loadSignature(){
 if(state.signURL){URL.revokeObjectURL(state.signURL);state.signURL=null}
 try{
  const blob=await ownSignature();
  if(blob){state.signURL=URL.createObjectURL(blob)}
  else state.signText='Chưa có chữ ký đối chiếu — tải lên trong TP Office › Cài đặt hồ sơ. PDF sẽ không có chữ ký.';
 }catch(e){state.signText=(e?.message||'Không tải được chữ ký.')+' PDF sẽ không có chữ ký.'}
 applySign();
}

function banner(){
 const panel=document.createElement('div');panel.className='panel tp-banner';
 const title=document.createElement('div');
 title.innerHTML='<b>PDF nhanh</b> — CCCD mới được nắn thẳng một lần bằng <b>OpenCV.js 4.12.0</b> ngay trên máy, không gửi ảnh đi.';
 const row=document.createElement('div');row.className='tp-row';
 const sign=document.createElement('label'),signBox=document.createElement('input');signBox.type='checkbox';signBox.id='tpSign';signBox.disabled=true;
 signBox.onchange=()=>{state.sign=signBox.checked;applySign()};sign.append(signBox,'Gắn chữ ký đối chiếu của tôi');
 const note=document.createElement('p');note.className='muted';note.id='tpSignNote';note.textContent=state.signText;
 row.append(sign);panel.append(title,row,note);
 document.querySelector('main.wrap')?.prepend(panel);
}
banner();
applySign();
void loadSignature();
// TP › Cài đặt hồ sơ calls this after the member saves or deletes the signature.
window.tpReloadSignature=()=>loadSignature();
