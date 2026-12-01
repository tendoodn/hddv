// TP Office "PDF nhanh" = the /pdf page (inherited at build time) + OpenCV.js 4.12.0.
// Everything runs on this device: photos go only to a same-origin Web Worker.
// - New photos (CCCD, giấy tờ) are straightened automatically: 4-corner detection,
//   perspective warp, CCCD ratio and orientation from the QR / MRZ. "↺ Ảnh gốc" undoes.
// - "✨ OpenCV" opens the corner editor with a before/after preview.
// - The CCCD holder name for the file name is read from the QR code (no OCR, no CDN).
// - The comparison signature is the member's own one (TP › Cấu hình chữ ký), only while ticked.
import {createScanner} from '/tp/opencv-scanner.js?v=cccd-side1';
import {scanDialog,autoCropDocument} from '/tp/comparison.js?v=mysign34';
import {recognizeCccdName,classifyCccdImages,selectCccdCandidate} from '/tp/cccd-name-ocr.js?v=cccd-side2';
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
 const src=obj.data;let c=null,url=null,out=null;
 try{
  c=await toCanvas(src);
  const input=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Không tạo được ảnh.')),'image/png'));
  const result=await autoCropDocument(input,kind==='card'?'cccd_front':'gpkd',{signal:nameOcrLifetime.signal});
  if(obj.data!==src)return;
  if(!result.file){setNote(obj,result.note||'Giữ nguyên ảnh gốc',true);return}
  url=URL.createObjectURL(result.file);out=await toCanvas(url);
  if(obj.data===src)await apply(obj,out,src,'');
 }catch(e){setNote(obj,'OpenCV: '+(e?.message||e),true)}
 finally{if(c)c.width=c.height=0;if(out)out.width=out.height=0;if(url)URL.revokeObjectURL(url)}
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


 // Each upload belongs to one record + one slot. Do not overwrite its sibling.
const sideImports=new Map();let sideQueue=Promise.resolve();
function slotsFor(r){let slots=sideImports.get(r);if(!slots){slots=new Map();sideImports.set(r,slots)}return slots}
function releaseSideJob(job,keep=[]){if(!job)return;for(const data of new Set((job.candidates||[]).flatMap(c=>[c.data,c.rawData]).filter(Boolean)))if(!keep.includes(data)&&data.startsWith('blob:'))URL.revokeObjectURL(data);job.candidates=[]}
function cancelSideJob(r,i){const slots=sideImports.get(r),job=slots?.get(i);if(!job)return;job.cancel.abort();releaseSideJob(job);slots.delete(i);if(!slots.size)sideImports.delete(r)}
function sideCurrent(r,i,job){return mode==='cccd'&&records.includes(r)&&sideImports.get(r)?.get(i)===job&&r.images[i]===job.previous&&!job.cancel.signal.aborted&&!nameOcrLifetime.signal.aborted}
function sideStatus(job,msg){job.message=msg;render()}
async function commitSide(r,i,job,candidate){
 if(!sideCurrent(r,i,job))return;
 const data=candidate.data,rawData=candidate.rawData;
 releaseSideJob(job,[data,rawData]);sideImports.get(r)?.delete(i);if(!sideImports.get(r)?.size)sideImports.delete(r);
 const obj={data,filename:job.filename,cropMode:'manual',cropRects:{},fromPdf:job.fromPdf,sourceImageUnmodified:false,sourceBitmapModified:true,sourceUnmodified:false};
 r.images[i]=obj;attempted.add(obj);
 if(rawData&&rawData!==data){const snap={};for(const k of FIELDS)snap[k]=obj[k];snap.data=rawData;original.set(obj,snap)}
 setNote(obj,'✓ OpenCV đã cắt '+(i?'mặt sau':'mặt trước'));
 if(i===0){r.name='';r.ocrStatus=''}
 render();window.scanName(r);
}
async function chooseSideRegion(r,i,job,candidate){
 if(!sideCurrent(r,i,job)||job.busy)return;
 if(!candidate.manual)return commitSide(r,i,job,candidate);
 job.busy=true;sideStatus(job,'Chỉnh 4 góc của mặt '+(i?'sau':'trước')+'…');
 let sc=null,c=null,output=null;
 try{
  sc=use();c=await toCanvas(candidate.data);
  const res=await scanDialog(c,{title:'OpenCV — chọn '+(i?'mặt sau':'mặt trước'),kind:'card',scanner:sc,signal:job.cancel.signal});
  if(!sideCurrent(r,i,job)||res.meta?.original)return;
  output=await pngURL(res.canvas);
  if(!sideCurrent(r,i,job))return;
  job.candidates.push({data:output});
  await commitSide(r,i,job,{data:output});output=null;
 }catch(e){if(sideCurrent(r,i,job))job.message='Chưa chọn được vùng thẻ. Vui lòng thử lại.'}
 finally{if(output)URL.revokeObjectURL(output);if(c)c.width=c.height=0;if(sc)done();if(sideCurrent(r,i,job))job.busy=false;render()}
}
async function addSideCandidates(sc,src,job,valid,page){
 const c=await toCanvas(src);
 try{
  if(!valid())throw Error('Đã hủy');
  const small=imageData(c,1400),found=await sc.detectCards(small.data);
  const regions=(found.candidates||[]).map(x=>x.corners.map(([a,b])=>[a/small.s,b/small.s]));
  // A tightly cropped card can legitimately have no surrounding contour.
  const ratio=Math.max(c.width,c.height)/Math.min(c.width,c.height);
  if(!regions.length&&ratio>=1.45&&ratio<=1.75)regions.push([[0,0],[c.width-1,0],[c.width-1,c.height-1],[0,c.height-1]]);
  if(!regions.length){
   if(job.candidates.length>=24)throw Error('Tệp có quá nhiều vùng giấy tờ; hãy tải riêng trang CCCD cần đối chiếu.');
   const data=await pngURL(c);if(!valid()){URL.revokeObjectURL(data);return}
   job.candidates.push({data,page,side:'unknown',manual:true});return;
  }
  for(const corners of regions){
   if(!valid())throw Error('Đã hủy');
   if(job.candidates.length>=24)throw Error('Tệp có quá nhiều vùng giấy tờ; hãy tải riêng trang CCCD cần đối chiếu.');
   const input=imageData(c,3200);
   const scaled=corners.map(([x,y])=>[x*input.s,y*input.s]);
   // Protect QR in this card only, not a QR on the other card in the upload.
   const xs=scaled.map(p=>p[0]),ys=scaled.map(p=>p[1]);
   const x=Math.max(0,Math.floor(Math.min(...xs))),y=Math.max(0,Math.floor(Math.min(...ys)));
   const w=Math.min(input.data.width-x,Math.ceil(Math.max(...xs))-x+1),h=Math.min(input.data.height-y,Math.ceil(Math.max(...ys))-y+1);
   let before=null,rawData=null,data=null;
   try{
    if(w>8&&h>8){
     const bytes=new Uint8ClampedArray(w*h*4);
     for(let j=0;j<h;j++)bytes.set(input.data.data.subarray(((y+j)*input.data.width+x)*4,((y+j)*input.data.width+x+w)*4),j*w*4);
     const raw=new ImageData(bytes,w,h);rawData=await pngURL(raw);before=await sc.qr(raw);
    }
    const result=await sc.scan(input.data,scaled,{kind:'card',maxWidth:1600});
    data=await pngURL(result.image);
    if(!valid())return;
    const qrUnsafe=Boolean(before?.decoded&&(!result.qr?.decoded||before.hash!==result.qr.hash));
    if(qrUnsafe){job.candidates.push({data:rawData,page,side:'unknown',manual:true});rawData=null;continue}
    job.candidates.push({data,rawData,page,side:'unknown',manual:false});data=rawData=null;
   }finally{if(data)URL.revokeObjectURL(data);if(rawData)URL.revokeObjectURL(rawData)}
  }
 }finally{c.width=c.height=0}
}
async function importCccdSide(r,i,file){
 if(!file||mode!=='cccd'||!records.includes(r)||(i!==0&&i!==1))return;
 cancelSideJob(r,i);
 const job={previous:r.images[i],filename:file.name,fromPdf:isPdfFile(file),cancel:new AbortController(),candidates:[],busy:true,message:'OpenCV đang tìm các vùng CCCD…'};
 slotsFor(r).set(i,job);render();
 const work=sideQueue.catch(()=>{}).then(()=>processSideJob(r,i,file,job));sideQueue=work;return work;
}
async function processSideJob(r,i,file,job){
 const valid=()=>sideCurrent(r,i,job);if(!valid())return;
 const sc=createScanner();
 const stop=()=>sc.close(),stopLifetime=()=>job.cancel.abort();job.cancel.signal.addEventListener('abort',stop,{once:true});nameOcrLifetime.signal.addEventListener('abort',stopLifetime,{once:true});
 try{
  await sc.init();if(!valid())return;
  if(job.fromPdf){
   await readPdfPages(file,(p,n)=>{if(valid())sideStatus(job,'OpenCV đang đọc trang '+p+'/'+n+'…')},async entry=>{if(!valid())throw Error('Đã hủy');await addSideCandidates(sc,entry.data,job,valid,entry.sourcePageIndex+1)});
  }else{
   if(!file.type.startsWith('image/')&&!/\.(?:png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name||''))throw Error('Chỉ hỗ trợ ảnh hoặc PDF.');
   const src=URL.createObjectURL(file);try{await addSideCandidates(sc,src,job,valid,1)}finally{URL.revokeObjectURL(src)}
  }
  if(!valid())return;
  const candidates=job.candidates.filter(c=>!c.manual&&!c.qrUnsafe);
  sideStatus(job,'Đang nhận diện mặt '+(i?'sau':'trước')+' từ các vùng OpenCV…');
  const results=candidates.length?await classifyCccdImages(candidates.map(c=>c.data),valid,job.cancel.signal):[];
  if(!valid())return;
  for(let k=0;k<candidates.length;k++){
   const c=candidates[k],result=results[k];c.side=result.side;
   if(result.rotate===180){
    const canvas=await toCanvas(c.data);
    try{const out=canvasOf(canvas.width,canvas.height),ctx=out.getContext('2d');ctx.translate(out.width,out.height);ctx.rotate(Math.PI);ctx.drawImage(canvas,0,0);const data=await pngURL(out);out.width=out.height=0;if(!valid()){URL.revokeObjectURL(data);return}URL.revokeObjectURL(c.data);c.data=data}finally{canvas.width=canvas.height=0}
   }
  }
  const wanted=i?'back':'front',matches=candidates.filter(c=>c.side===wanted);
  // Only an unambiguous matching face may be committed automatically.
  const selected=selectCccdCandidate(candidates,i);if(selected){await commitSide(r,i,job,selected);return}
  job.busy=false;job.message=matches.length>1?'Có nhiều vùng cùng mặt. Chọn đúng vùng bên dưới.':'Chưa xác định chắc chắn '+(i?'mặt sau':'mặt trước')+'. Chọn vùng đúng hoặc tải tệp khác.';
 }catch(e){
  if(valid()){job.busy=false;job.message='Chưa xử lý được mặt CCCD: '+(e?.message||'Lỗi nhận diện')+'. Có thể chọn vùng thủ công nếu có.'}
 }finally{
  job.cancel.signal.removeEventListener('abort',stop);nameOcrLifetime.signal.removeEventListener('abort',stopLifetime);sc.close();
  if(!valid()){if(sideImports.get(r)?.get(i)===job)cancelSideJob(r,i);else releaseSideJob(job)}
  render();
 }
}

// Hooks on the inherited /pdf functions (global function declarations).
const baseChange=window.changeImage,baseAdd=window.addRecord,baseRender=window.render;
window.changeImage=async function(r,i,file){if(mode==='cccd')return importCccdSide(r,i,file);await baseChange(r,i,file);autoProcess(r.images[i])};
window.addRecord=function(images=[]){
 const out=baseAdd(images);
 if(images.some(Boolean)){const r=records.at(-1);for(const obj of r?.images||[])autoProcess(obj);if(mode==='cccd'&&!r?.images?.[0]?.data)window.scanName(r)}
 return out;
};
window.render=function(){const out=baseRender.apply(this,arguments);try{decorate()}catch{}return out};

function button(text,title,fn,cls='secondary'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.title=title;b.onclick=fn;return b}
function decorate(){
 const root=$('profiles');if(!root||!mode)return;
 for(const [r,slots] of sideImports){for(const [i,job] of slots){if(!sideCurrent(r,i,job))cancelSideJob(r,i)}}
 const importing=mode==='cccd'&&sideImports.size>0,exportButton=$('export');
 if(exportButton){if(importing&&!exportButton.disabled){exportButton.dataset.cccdImportLock='1';exportButton.disabled=true}else if(!importing&&exportButton.dataset.cccdImportLock){delete exportButton.dataset.cccdImportLock;exportButton.disabled=false}}
 [...root.children].forEach((card,ri)=>{
  const r=records[ri],list=mode==='cccd'?card._faces:card._pages;if(!r||!list)return;
  if(mode==='cccd'&&r.images.some(o=>o?.data)&&card._info)card._info.append(button('Đọc lại QR / tên','Đọc QR, Họ và tên mặt trước và MRZ mặt sau',()=>window.scanName(r)));
  [...list.children].forEach((block,i)=>{
   const obj=r.images[i],box=block.querySelector('.cropbox');if(!box)return;
   const job=mode==='cccd'?sideImports.get(r)?.get(i):null;
   if(job){
    const note=document.createElement('small');note.className='tp-cv-note'+(job.busy?'':' warn');note.textContent=job.message;box.append(note);
    box.append(button('Hủy tải','Giữ nguyên ảnh đang có',()=>{cancelSideJob(r,i);render()}));
    if(!job.busy){const wanted=i?'back':'front';for(const candidate of job.candidates.filter(c=>!c.qrUnsafe&&(c.side===wanted||c.side==='unknown'))){const select=button('Chọn vùng · trang '+candidate.page,'Chỉ dùng vùng này cho ô hiện tại',()=>chooseSideRegion(r,i,job,candidate));const img=new Image();img.src=candidate.data;img.className='thumb';img.alt='Vùng CCCD cần kiểm tra';select.prepend(img);box.append(select)}}
   }
   if(mode==='cccd'&&sideImports.get(r)&&card._info){for(const b of card._info.querySelectorAll('button'))if(b.textContent==='Tải PDF hồ sơ này')b.disabled=true}
   if(!obj?.data)return;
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
 
 if(mode)render();
}
async function ownSignature(){
 // Public /pdf uses a fixed, explicitly published signature snapshot.
 // The embedded TP build replaces this function with its member-only signature loader.
 const bytes=Uint8Array.from(atob(PUBLIC_PDF_SIGN.split(',')[1]),c=>c.charCodeAt(0));
 return new Blob([bytes],{type:'image/png'});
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
 // Public /pdf has no settings banner. TP's embedded build supplies only a signature shortcut.
}
banner();
applySign();
void loadSignature();
// TP › Cấu hình chữ ký calls this after the member saves or deletes the signature.
window.tpReloadSignature=()=>loadSignature();
