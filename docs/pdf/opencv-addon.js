// TP Office "PDF nhanh" = the /pdf page (inherited at build time) + OpenCV.js 4.12.0.
// Everything runs on this device: photos go only to a same-origin Web Worker.
// - New photos (CCCD, giấy tờ) are straightened automatically: 4-corner detection,
//   perspective warp, CCCD ratio and orientation from the QR / MRZ. "↺ Ảnh gốc" undoes.
// - "✨ OpenCV" opens the corner editor with a before/after preview.
// - The CCCD holder name for the file name is read from the QR code (no OCR, no CDN).
// - The comparison signature is the member's own one (TP › Cấu hình chữ ký), only while ticked.
import {createScanner} from '/tp/opencv-scanner.js?v=qr5';
import {scanDialog} from '/tp/comparison.js?v=scan15';
import {recognizeCccdName} from '/tp/cccd-name-ocr.js?v=ocr31';
const nameOcrLifetime=new AbortController();

const $=id=>document.getElementById(id);
const state={auto:true,sign:true,signURL:null,signText:'Đang tải chữ ký…'};
const original=new WeakMap(),pending=new WeakMap(),notes=new WeakMap(),attempted=new WeakSet();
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
function area(p){let a=0;for(let i=0;i<4;i++){const [x1,y1]=p[i],[x2,y2]=p[(i+1)%4];a+=x1*y2-x2*y1}return Math.abs(a)/2}
const kindNow=()=>mode==='cccd'?'card':'document';
function setNote(obj,text,warn=false){notes.set(obj,{text,warn})}
const FIELDS=['data','sourceImageUnmodified','sourceBitmapModified','sourceUnmodified','cropMode','cropRects','orientation','imageWidthPx','imageHeightPx','pageWidthPt','pageHeightPt'];

async function apply(obj,img,prev,label){
 const url=await pngURL(img);
 if(!original.has(obj)){const snap={};for(const k of FIELDS)snap[k]=obj[k];snap.data=prev;original.set(obj,snap)}
 obj.data=url;obj.sourceImageUnmodified=false;obj.sourceBitmapModified=true;obj.sourceUnmodified=false;
 obj.cropMode='manual';obj.cropRects={};
 if(mode==='makepdf'||obj.imageWidthPx){
  const m=await imagePageMetrics(url);
  Object.assign(obj,{orientation:m.orientation,imageWidthPx:m.imageWidthPx,imageHeightPx:m.imageHeightPx});
  if(mode==='makepdf')Object.assign(obj,{pageWidthPt:m.pageWidthPt,pageHeightPt:m.pageHeightPt});
 }
 setNote(obj,'✓ OpenCV đã nắn thẳng'+(label?' ('+label+')':''));
}
const orientLabel=r=>({qr:'chiều theo QR',mrz:'chiều theo MRZ'})[r?.orientation?.by]||'';

async function straighten(obj,kind){
 const src=obj.data,sc=use();
 try{
  await sc.init();
  const c=await toCanvas(src),{data,s}=imageData(c,1400);
  const found=await sc.detect(data,kind);
  if(obj.data!==src)return;
  if(found?.corners?.length!==4){setNote(obj,'OpenCV chưa thấy rõ mép — giữ ảnh gốc. Bấm ✨ OpenCV để chỉnh tay.',true);return}
  const corners=found.corners.map(([x,y])=>[x/s,y/s]);
  if(kind==='document'&&area(corners)>0.94*c.width*c.height){setNote(obj,'Ảnh đã phẳng — giữ nguyên.');return}
  const r=await sc.scan(imageData(c).data,corners,{kind,maxWidth:kind==='card'?1600:2400});
  c.width=c.height=0;
  if(obj.data!==src)return;
  await apply(obj,r.image,src,orientLabel(r));
 }catch(e){setNote(obj,'OpenCV: '+(e?.message||e),true)}
 finally{done()}
}
function autoProcess(obj){
 if(pending.has(obj))return pending.get(obj);
 if(!state.auto||!obj?.data||obj.fromPdf||attempted.has(obj)||!['cccd','docs'].includes(mode))return null;
 attempted.add(obj);
 const kind=kindNow();
 setNote(obj,'OpenCV đang nắn thẳng…');
 const job=(queue=queue.catch(()=>{}).then(()=>straighten(obj,kind))).finally(()=>{pending.delete(obj);render()});
 pending.set(obj,job);soon();
 return job;
}
let renderQueued=false;
function soon(){if(renderQueued)return;renderQueued=true;setTimeout(()=>{renderQueued=false;if(mode)render()},0)}

async function manual(r,i){
 const obj=r.images[i];if(!obj?.data||pending.has(obj))return;
 const src=obj.data,sc=use();
 try{
  const c=await toCanvas(original.get(obj)?.data||src);
  const res=await scanDialog(c,{title:'OpenCV — '+(mode==='cccd'?(i?'mặt sau':'mặt trước'):'tờ '+(i+1)),kind:kindNow(),scanner:sc});
  if(obj.data!==src)return;
  if(res.meta?.original){if(original.has(obj))undo(r,i);else{setNote(obj,'Giữ ảnh gốc.');render()}return}
  await apply(obj,res.canvas,src,'chỉnh tay');render();
  if(mode==='cccd')window.scanName(r);
 }catch(e){if(e?.message!=='Đã hủy xuất PDF.')alert('OpenCV: '+(e?.message||e))}
 finally{done()}
}
function undo(r,i){
 const obj=r.images[i],snap=original.get(obj);if(!snap)return;
 for(const k of FIELDS)obj[k]=snap[k];
 original.delete(obj);setNote(obj,'Đã trả về ảnh gốc.');render();
 if(mode==='cccd')window.scanName(r);
}

// Local name recognition: QR first; printed name and MRZ OCR when QR is unreadable.
window.scanName=async function(r){
 if(mode!=='cccd'||!r?.images?.some(o=>o?.data))return;
 const id=r.ocrRequestId=(r.ocrRequestId||0)+1,initialName=r.name,faces=r.images.slice();
 const valid=()=>mode==='cccd'&&records.includes(r)&&r.ocrRequestId===id&&faces.every((o,i)=>r.images[i]===o);
 r.ocrStatus='Đang đọc tên từ mã QR (OpenCV)…';render();
 // The base upload schedules this before the auto-crop hook. Let it register first.
 await new Promise(ok=>setTimeout(ok,0));
 if(!valid())return;
 // Serialize name detection with automatic cropping so two jobs do not race the same worker.
 const job=queue.catch(()=>{}).then(async()=>{
  if(!valid())return;
  let sc=null,decoded=false,error=false;
  try{
   const sources=[...new Set(faces.flatMap(o=>[o?.data,original.get(o)?.data]).filter(Boolean))];
   sc=use();await sc.init();
   for(const src of sources){
    if(!valid())return;
    let c=null;
    try{
     c=await toCanvas(src);
     for(const max of [2000,3200]){
      if(!valid())return;
      const q=await sc.qrName(imageData(c,max).data);
      decoded=decoded||q.decoded;
      if(q.name){
       if(!valid())return;
       if(r.name===initialName)r.name=compactPdfName(q.name);
       r.ocrStatus='Đã đọc tên từ mã QR (OpenCV) — đã chuyển không dấu.';
       return;
      }
      if(Math.max(c.width,c.height)<=max)break;
     }
    }catch{error=true}
    finally{if(c)c.width=c.height=0}
   }
   if(valid()){
    r.ocrStatus='QR chưa đọc được · đang quét Họ và tên và dòng MRZ…';render();
    try{
     const result=await recognizeCccdName(faces.map(o=>[...new Set([o?.data,original.get(o)?.data].filter(Boolean))]),valid,nameOcrLifetime.signal);
     if(!valid())return;
     if(result.name){if(r.name===initialName)r.name=compactPdfName(result.name);r.ocrStatus='Đã đọc tên từ '+result.source+' — đã chuyển không dấu.';return}
     if(result.conflict){r.ocrStatus='Tên mặt trước và MRZ không khớp. Vui lòng kiểm tra và nhập tên.';return}
    }catch{if(valid()){r.ocrStatus='Không đọc được QR/OCR; kiểm tra ảnh hoặc nhập tên.';return}}
   }
   if(valid())r.ocrStatus=decoded?'Mã QR không chứa họ tên hợp lệ; vui lòng nhập tên.':error?'Chưa đọc được mã QR; thử ảnh rõ hơn hoặc nhập tên.':'Không đọc được mã QR; vui lòng nhập tên.';
  }catch{if(valid())r.ocrStatus='Không khởi tạo được bộ đọc QR; vui lòng nhập tên.'}
  finally{if(sc)done();if(valid())render()}
 });
 queue=job;
 await job;
};

// Hooks on the inherited /pdf functions (global function declarations).
const baseChange=window.changeImage,baseAdd=window.addRecord,baseRender=window.render;
window.changeImage=async function(r,i,file){await baseChange(r,i,file);autoProcess(r.images[i]);if(mode==='cccd'&&i!==0)window.scanName(r)};
window.addRecord=function(images=[]){
 const out=baseAdd(images);
 if(images.some(Boolean)){const r=records.at(-1);for(const obj of r?.images||[])autoProcess(obj);if(mode==='cccd'&&!r?.images?.[0]?.data)window.scanName(r)}
 return out;
};
window.render=function(){const out=baseRender.apply(this,arguments);try{decorate()}catch{}return out};

function button(text,title,fn,cls='secondary'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.title=title;b.onclick=fn;return b}
function decorate(){
 const root=$('profiles');if(!root||!mode)return;
 [...root.children].forEach((card,ri)=>{
  const r=records[ri],list=mode==='cccd'?card._faces:card._pages;if(!r||!list)return;
  if(mode==='cccd'&&r.images.some(o=>o?.data)&&card._info)card._info.append(button('Đọc lại QR / tên','Đọc QR, Họ và tên mặt trước và MRZ mặt sau',()=>window.scanName(r)));
  [...list.children].forEach((block,i)=>{
   const obj=r.images[i],box=block.querySelector('.cropbox');if(!obj?.data||!box)return;
   const busy=pending.has(obj);
   const cv=button(busy?'⏳ OpenCV…':'✨ OpenCV','Nắn thẳng bằng OpenCV: kéo 4 góc, xem trước rồi dùng',()=>manual(r,i),'tp-cv');
   cv.disabled=busy;box.append(cv);
   if(original.has(obj))box.append(button('↺ Ảnh gốc','Bỏ kết quả OpenCV, dùng lại ảnh đã tải lên',()=>undo(r,i)));
   const n=notes.get(obj);
   if(n){const s=document.createElement('small');s.className='tp-cv-note'+(n.warn?' warn':'');s.textContent=n.text;box.append(s)}
  });
 });
}

// Comparison signature: the member's own (TP › Cấu hình chữ ký), never a shared default.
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
  const key=localStorage.key(i);if(!/^sb-[a-z0-9]+-auth-token$/.test(key||''))continue;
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
  else state.signText='Chưa có chữ ký đối chiếu — tải lên trong TP Office › Cấu hình chữ ký. PDF sẽ không có chữ ký.';
 }catch(e){state.signText=(e?.message||'Không tải được chữ ký.')+' PDF sẽ không có chữ ký.'}
 applySign();
}

function banner(){
 const panel=document.createElement('div');panel.className='panel tp-banner';
 const title=document.createElement('div');
 title.innerHTML='<b>TP Office · PDF nhanh</b> — giữ nguyên các chức năng của trang /pdf; ảnh chụp được nắn thẳng bằng <b>OpenCV.js 4.12.0</b> ngay trên máy, không gửi ảnh đi.';
 const row=document.createElement('div');row.className='tp-row';
 const auto=document.createElement('label'),autoBox=document.createElement('input');autoBox.type='checkbox';autoBox.id='tpAuto';autoBox.checked=state.auto;
 autoBox.onchange=()=>{state.auto=autoBox.checked};auto.append(autoBox,'Tự nắn thẳng ảnh mới (CCCD, giấy tờ)');
 const sign=document.createElement('label'),signBox=document.createElement('input');signBox.type='checkbox';signBox.id='tpSign';signBox.disabled=true;
 signBox.onchange=()=>{state.sign=signBox.checked;applySign()};sign.append(signBox,'Gắn chữ ký đối chiếu của tôi');
 const note=document.createElement('p');note.className='muted';note.id='tpSignNote';note.textContent=state.signText;
 row.append(auto,sign);panel.append(title,row,note);
 document.querySelector('main.wrap')?.prepend(panel);
}
banner();
applySign();
void loadSignature();
// TP › Cấu hình chữ ký calls this after the member saves or deletes the signature.
window.tpReloadSignature=()=>loadSignature();
