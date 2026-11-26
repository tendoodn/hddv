import {createScanner} from '/tp/opencv-scanner.js?v=scan3';
// TP comparison export. Original files stay unchanged in private storage.
// All pixel work runs on this device (OpenCV.js 4.12.0 in a worker, JS fallback).
// No OCR service, no generative reconstruction, no CDN, no logging of document content.
const RATIO=85.60/53.98;
const LABEL='Bản đối chiếu - chưa xác nhận';
const PDFJS='/tp/vendor/pdfjs-4.6.82/';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
const ctx2d=c=>c.getContext('2d',{willReadFrequently:true});
const pixels=c=>ctx2d(c).getImageData(0,0,c.width,c.height);
const copy=im=>new ImageData(new Uint8ClampedArray(im.data),im.width,im.height);
function toCanvas(im){const c=canvas(im.width,im.height);ctx2d(c).putImageData(im,0,0);return c}
function release(...cs){for(const c of cs)if(c instanceof HTMLCanvasElement){c.width=0;c.height=0}}

async function loadImage(blob){
 const u=URL.createObjectURL(blob);
 try{
  const im=new Image();im.src=u;await im.decode();
  if(im.naturalWidth*im.naturalHeight>32000000)throw Error('Ảnh quá lớn; vui lòng chọn ảnh nhỏ hơn 32 MP.');
  const c=canvas(im.naturalWidth,im.naturalHeight);ctx2d(c).drawImage(im,0,0);return c;
 }finally{URL.revokeObjectURL(u)}
}
function scaled(source,max){
 const s=Math.min(1,max/Math.max(source.width,source.height));
 if(s===1)return {c:source,s};
 const c=canvas(Math.max(1,Math.round(source.width*s)),Math.max(1,Math.round(source.height*s)));
 const x=ctx2d(c);x.imageSmoothingQuality='high';x.drawImage(source,0,0,c.width,c.height);return {c,s};
}

// ---------- JavaScript fallback (used only when OpenCV.js cannot start) ----------
function validQuad(p){
 if(!Array.isArray(p)||p.length!==4)return false;
 const crosses=p.map((a,i)=>{const b=p[(i+1)%4],c=p[(i+2)%4];return (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])});
 return (crosses.every(x=>x>1)||crosses.every(x=>x<-1))&&p.every((a,i)=>dist(a,p[(i+1)%4])>20);
}
function propose(source){
 const {c,s:scale}=scaled(source,400),w=c.width,h=c.height;
 const d=ctx2d(c).getImageData(0,0,w,h).data,seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
 const bright=i=>{const j=i*4;return (d[j]+d[j+1]+d[j+2])/3>155&&Math.max(d[j],d[j+1],d[j+2])-Math.min(d[j],d[j+1],d[j+2])<100};
 let best=null,largest=0;
 for(let i=0;i<w*h;i++){
  if(seen[i]||!bright(i))continue;
  let n=1,k=0;queue[0]=i;seen[i]=1;const corners=[null,null,null,null],scores=[Infinity,-Infinity,-Infinity,Infinity];
  while(k<n){const j=queue[k++],x=j%w,y=Math.floor(j/w),v=[x+y,x-y,x+y,x-y];
   for(let t=0;t<4;t++){if((t===0||t===3)?v[t]<scores[t]:v[t]>scores[t]){scores[t]=v[t];corners[t]=[x,y]}}
   for(const a of [x>0?j-1:-1,x<w-1?j+1:-1,y>0?j-w:-1,y<h-1?j+w:-1])if(a>=0&&!seen[a]){seen[a]=1;if(bright(a))queue[n++]=a}
  }
  if(n>largest){largest=n;best=corners}
 }
 if(c!==source)release(c);
 if(!best||largest<w*h*.10)return [];
 const p=best.map(([x,y])=>[x/scale,y/scale]);
 return validQuad(p)?p:[];
}
export function projective(p){
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p,dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
 const den=dx1*dy2-dx2*dy1;if(Math.abs(den)<1e-8)throw Error('Bốn góc không hợp lệ.');
 const g=(dx3*dy2-dx2*dy3)/den,h=(dx1*dy3-dx3*dy1)/den;
 return (u,v)=>{const z=1+g*u+h*v;return [(x0+(x1-x0+g*x1)*u+(x3-x0+h*x3)*v)/z,(y0+(y1-y0+g*y1)*u+(y3-y0+h*y3)*v)/z]}
}
function jsWarp(source,p,kind){
 let a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 if(kind!=='document'&&b>a){p=[p[3],p[0],p[1],p[2]];[a,b]=[b,a]}
 const w=Math.max(2,Math.min(1200,Math.round(a))),h=Math.max(2,Math.round(kind==='document'?w*b/a:w/RATIO));
 const out=new ImageData(w,h),s=pixels(source).data,sw=source.width,sh=source.height,map=projective(p);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let [sx,sy]=map(x/Math.max(1,w-1),y/Math.max(1,h-1));sx=clamp(sx,0,sw-1);sy=clamp(sy,0,sh-1);
  const l=Math.floor(sx),t=Math.floor(sy),r=Math.min(sw-1,l+1),bt=Math.min(sh-1,t+1),fx=sx-l,fy=sy-t,i=(y*w+x)*4;
  for(let k=0;k<3;k++)out.data[i+k]=(s[(t*sw+l)*4+k]*(1-fx)+s[(t*sw+r)*4+k]*fx)*(1-fy)+(s[(bt*sw+l)*4+k]*(1-fx)+s[(bt*sw+r)*4+k]*fx)*fy;
  out.data[i+3]=255;
 }
 return out;
}
function jsSharpen(image,boxes){
 const W=image.width,out=copy(image);
 for(const b of boxes){
  for(let j=b.y+1;j<b.y+b.h-1;j++)for(let i=b.x+1;i<b.x+b.w-1;i++){
   const k=(j*W+i)*4;
   for(let ch=0;ch<3;ch++){const p=k+ch,d=image.data,blur=(d[p-4]+d[p+4]+d[p-W*4]+d[p+W*4])/4;out.data[p]=clamp(d[p]+clamp((d[p]-blur)*.65,-22,22),0,255)}
  }
 }
 return out;
}
function rotate180Image(im){
 const out=new ImageData(im.width,im.height),a=new Uint32Array(im.data.buffer,im.data.byteOffset,im.width*im.height),b=new Uint32Array(out.data.buffer);
 for(let i=0,n=a.length;i<n;i++)b[n-1-i]=a[i];return out;
}
function rotate90(c,clockwise=true){
 const out=canvas(c.height,c.width),x=ctx2d(out);
 x.translate(clockwise?out.width:0,clockwise?0:out.height);x.rotate((clockwise?1:-1)*Math.PI/2);x.drawImage(c,0,0);return out;
}

// ---------- Scan dialog ----------
const BLUR_LIMIT=60;
function el(tag,attrs={},...kids){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='style')e.style.cssText=v;else if(k.startsWith('on'))e[k]=v;else e.setAttribute(k,v)}e.append(...kids);return e}

function scanDialog(source,{title,kind='card',scanner}){
 return new Promise((resolve,reject)=>{
  const card=kind!=='document';
  let stage='corners',corners=[],engine='',detected=false,done=false;
  let base=null,result=null,final=null,rotation=null,boxes=[],adding=null,marking=false,warnings=[],qrAfter=null,busy=false,engineInfo=null;
  const view=canvas(1,1),before=canvas(1,1),after=canvas(1,1);
  const status=el('p',{class:'small-note',role:'status','aria-live':'polite',style:'margin:6px 0 10px'});
  const notes=el('ul',{class:'small-note',style:'margin:8px 0 0;padding-left:18px'});
  const panelStyle='display:block;max-width:100%;max-height:52vh;width:auto;height:auto;margin:auto;touch-action:none;border-radius:8px;background:#f2f4f8';
  view.style.cssText=panelStyle+';cursor:grab';before.style.cssText=panelStyle;after.style.cssText=panelStyle+';cursor:pointer';
  const cornerPane=el('div',{},view);
  const reviewPane=el('div',{style:'display:none;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))'},
   el('figure',{style:'margin:0'},el('figcaption',{class:'small-note'},'Trước xử lý (ảnh gốc)'),before),
   el('figure',{style:'margin:0'},el('figcaption',{class:'small-note'},'Sau xử lý'),after));
  const bar=el('div',{class:'dialog-actions',style:'flex-wrap:wrap;justify-content:flex-start;margin-top:12px'});
  const btn=(text,fn,cls='btn sm')=>{const b=el('button',{type:'button',class:cls},text);b.onclick=async()=>{if(busy)return;try{await fn()}catch(e){status.textContent=e.message||String(e)}};bar.append(b);return b};
  const dlg=el('dialog',{'aria-label':title,style:'width:min(980px,calc(100% - 16px));padding:16px'},
   el('h3',{style:'margin:0 0 4px'},title),status,cornerPane,reviewPane,notes,bar);
  const setBusy=(v,msg)=>{
   busy=v;dlg.toggleAttribute('aria-busy',v);
   if(msg)status.textContent=msg;
   else if(!v&&stage==='review')status.textContent='Kiểm tra ảnh “Sau xử lý”, rồi bấm “Dùng ảnh này”.';
   for(const b of bar.querySelectorAll('button'))b.disabled=v&&b!==cancelBtn;
  };

  // Corner stage ---------------------------------------------------------
  let viewScale=1,drag=-1;
  function drawCorners(){
   const s=Math.min(1,1100/Math.max(source.width,source.height));viewScale=s;
   view.width=Math.round(source.width*s);view.height=Math.round(source.height*s);
   const x=view.getContext('2d');x.drawImage(source,0,0,view.width,view.height);
   if(corners.length===4){
    x.lineWidth=Math.max(2,view.width/400);x.strokeStyle='#ff3b30';x.fillStyle='rgba(255,59,48,.12)';
    x.beginPath();corners.forEach(([px,py],i)=>i?x.lineTo(px*s,py*s):x.moveTo(px*s,py*s));x.closePath();x.fill();x.stroke();
    const r=Math.max(9,view.width/90);
    corners.forEach(([px,py],i)=>{x.beginPath();x.arc(px*s,py*s,r,0,Math.PI*2);x.fillStyle=i===drag?'#ff9500':'#ff3b30';x.fill();x.lineWidth=2;x.strokeStyle='#fff';x.stroke();x.fillStyle='#fff';x.font='bold '+Math.round(r*1.1)+'px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(String(i+1),px*s,py*s)});
   }
   nextBtn.disabled=busy||!validQuad(corners);
   view.dataset.corners=JSON.stringify(corners.map(p=>p.map(Math.round)));view.dataset.source=source.width+'x'+source.height;
  }
  const toSource=(e,c,w,h)=>{const r=c.getBoundingClientRect();return [clamp((e.clientX-r.left)*w/r.width,0,w-1),clamp((e.clientY-r.top)*h/r.height,0,h-1)]};
  view.addEventListener('pointerdown',e=>{
   if(stage!=='corners'||busy)return;
   const p=toSource(e,view,source.width,source.height),r=view.getBoundingClientRect(),perPx=source.width/r.width;
   let best=-1,bd=Infinity;corners.forEach((c,i)=>{const d=dist(c,p);if(d<bd){bd=d;best=i}});
   if(best>=0&&bd<=34*perPx){drag=best;view.setPointerCapture(e.pointerId);view.style.cursor='grabbing';e.preventDefault();drawCorners()}
  });
  view.addEventListener('pointermove',e=>{if(drag<0)return;corners[drag]=toSource(e,view,source.width,source.height);drawCorners()});
  const endDrag=e=>{if(drag<0)return;drag=-1;view.style.cursor='grab';try{view.releasePointerCapture(e.pointerId)}catch{}drawCorners()};
  view.addEventListener('pointerup',endDrag);view.addEventListener('pointercancel',endDrag);

  async function autoDetect(){
   setBusy(true,'Đang nhận diện mép giấy tờ…');
   try{
    if(engine==='opencv'){
     const {c,s}=scaled(source,1400);const im=pixels(c);if(c!==source)release(c);
     const r=await scanner.detect(im,kind);
     corners=r.corners.length===4?r.corners.map(([x,y])=>[x/s,y/s]):[];
    }else corners=propose(source);
    detected=corners.length===4;
    if(!detected)corners=frameCorners();
    status.textContent=(detected?'Đã nhận diện 4 góc. ':'Chưa thấy rõ mép giấy tờ — khung đang đặt theo mép ảnh. ')+'Kéo các chấm đỏ để chỉnh góc nếu cần.';
   }finally{setBusy(false)}
   drawCorners();
  }
  const frameCorners=()=>{const w=source.width,h=source.height,m=Math.round(Math.min(w,h)*0.01);return [[m,m],[w-1-m,m],[w-1-m,h-1-m],[m,h-1-m]]};

  // Review stage ---------------------------------------------------------
  function drawReview(){
   const s1=Math.min(1,900/Math.max(source.width,source.height));
   before.width=Math.round(source.width*s1);before.height=Math.round(source.height*s1);
   const b=before.getContext('2d');b.drawImage(source,0,0,before.width,before.height);
   if(corners.length===4){b.strokeStyle='#ff3b30';b.lineWidth=2;b.beginPath();corners.forEach(([x,y],i)=>i?b.lineTo(x*s1,y*s1):b.moveTo(x*s1,y*s1));b.closePath();b.stroke()}
   const img=final||base;if(!img)return;
   const s2=Math.min(1,900/img.width);after.width=Math.round(img.width*s2);after.height=Math.round(img.height*s2);
   const a=after.getContext('2d'),tmp=toCanvas(img);a.imageSmoothingQuality='high';a.drawImage(tmp,0,0,after.width,after.height);release(tmp);
   a.lineWidth=2;
   boxes.forEach(bx=>{a.strokeStyle=bx.on?'#34c759':'#8e8e93';a.setLineDash(bx.on?[]:[5,4]);a.strokeRect(bx.x*s2,bx.y*s2,bx.w*s2,bx.h*s2)});a.setLineDash([]);
   if(result?.qr?.decoded&&result.qr.box){const q=result.qr.box;a.strokeStyle='#0a84ff';a.strokeRect(q.x*s2,q.y*s2,q.w*s2,q.h*s2)}
   if(adding){a.fillStyle='#ff9500';a.beginPath();a.arc(adding[0]*s2,adding[1]*s2,5,0,Math.PI*2);a.fill()}
  }
  function renderNotes(){
   const items=[];
   items.push('Bộ xử lý: '+(engine==='opencv'?'OpenCV.js '+(engineInfo?.opencv||'?')+' (WebAssembly, chạy trên máy)':'JavaScript dự phòng (OpenCV không khả dụng)'));
   if(card&&result){
    items.push('Chiều thẻ: '+({qr:'tự xác định theo vị trí QR',mrz:'tự xác định theo dải MRZ',user:'đã xoay thủ công',none:'không tự xác định được — kiểm tra và bấm Xoay 180° nếu ngược'})[result.orientation?.by||'none']);
    const q=result.qr;
    if(q?.decoded)items.push('QR: đọc được trước xử lý'+(qrAfter?(qrAfter.decoded&&qrAfter.hash===q.hash?', vẫn đọc được và khớp sau xử lý ✓':' — sau xử lý KHÔNG khớp, đã bỏ tăng nét'):''));
    else if(q?.found)items.push('QR: có thể có mã QR nhưng không đọc được — nếu đây là mặt có QR, nên chụp lại rõ hơn.');
    const on=boxes.filter(b=>b.on).length;
    items.push(boxes.length?('Vùng ngày: '+boxes.length+' vùng ('+on+' đang tăng nét). Chạm vào khung để bật/tắt.'):'Vùng ngày: chưa tự tìm thấy — bấm “Khoanh vùng ngày” rồi chạm 2 góc.');
   }
   if(result&&result.sharpness<BLUR_LIMIT)items.push('⚠ Ảnh mờ (độ nét '+result.sharpness+'). Nên chụp lại.');
   if(result&&result.sourceLongEdge<500)items.push('⚠ Giấy tờ trong ảnh quá nhỏ ('+result.sourceLongEdge+' px). Nên chụp gần hơn.');
   for(const w of warnings)items.push('⚠ '+w);
   notes.replaceChildren(...items.map(t=>el('li',{},t)));
  }
  async function runScan(rotate){
   setBusy(true,'Đang cắt, căn chỉnh và kiểm tra…');
   try{
    warnings=[];qrAfter=null;
    if(engine==='opencv'){
     result=await scanner.scan(pixels(source),corners,{kind,rotate,maxWidth:card?1200:2400});
     base=result.image;
     boxes=(result.dates||[]).map(b=>({...b,on:true}));
    }else{
     base=jsWarp(source,corners,kind);
     if(card&&rotate===180)base=rotate180Image(base);
     result={image:base,orientation:{rotate:rotate||0,by:rotate?'user':'none'},qr:null,sharpness:999,dates:[],sourceLongEdge:Math.round(Math.max(base.width,base.height))};
     boxes=[];
    }
    rotation=result.orientation?.rotate||0;
    await applyEnhance();
   }finally{setBusy(false)}
  }
  async function applyEnhance(){
   const on=boxes.filter(b=>b.on);
   qrAfter=null;
   if(!card||!on.length){final=base;drawReview();renderNotes();return}
   if(engine!=='opencv'){final=jsSharpen(base,on);drawReview();renderNotes();return}
   setBusy(true,'Đang tăng nét vùng ngày…');
   try{
    const r=await scanner.enhance(copy(base),on,result.qr?.box||null,result.qr?.hash||null);
    qrAfter=r.qr;
    if(result.qr?.decoded&&(!r.qr?.decoded||r.qr.hash!==result.qr.hash)){final=base;warnings.push('QR không còn khớp sau khi tăng nét nên đã giữ ảnh chưa tăng nét.')}
    else final=r.image;
   }catch(e){final=base;warnings.push(e.message)}finally{setBusy(false)}
   drawReview();renderNotes();
  }
  after.addEventListener('click',async e=>{
   if(stage!=='review'||busy||!card)return;
   const img=final||base,p=toSource(e,after,img.width,img.height);
   if(marking&&!adding){adding=p;status.textContent='Chạm tiếp góc dưới-phải của dòng ngày.';drawReview();return}
   if(adding){
    const a=adding;adding=null;marking=false;
    const b={x:Math.round(Math.min(a[0],p[0])),y:Math.round(Math.min(a[1],p[1])),w:Math.round(Math.abs(a[0]-p[0])),h:Math.round(Math.abs(a[1]-p[1])),on:true,manual:true};
    if(b.w<8||b.h<8||b.w*b.h>img.width*img.height*0.06||b.h>img.height*0.14){status.textContent='Chỉ khoanh một dòng ngày nhỏ, không chọn QR, chân dung hoặc vân tay.';drawReview();return}
    boxes.push(b);await applyEnhance();return;
   }
   const hit=boxes.find(b=>p[0]>=b.x&&p[0]<=b.x+b.w&&p[1]>=b.y&&p[1]<=b.y+b.h);
   if(hit){hit.on=!hit.on;await applyEnhance()}
  });

  function show(next){
   stage=next;
   cornerPane.style.display=next==='corners'?'':'none';reviewPane.style.display=next==='review'?'grid':'none';
   for(const b of [detectBtn,frameBtn,nextBtn,originalBtn])b.hidden=next!=='corners';
   for(const b of [rotateBtn,markBtn,plainBtn,backBtn,useBtn])b.hidden=next!=='review';
   markBtn.hidden=plainBtn.hidden=next!=='review'||!card;
   rotateBtn.textContent=card?'Xoay 180°':'Xoay 90°';
  }
  function finish(value){if(done)return;done=true;dlg.close();dlg.remove();release(view,before,after);resolve(value)}
  function abort(){if(done)return;done=true;dlg.close();dlg.remove();release(view,before,after);reject(Error('Đã hủy xuất PDF.'))}

  const detectBtn=btn('Tự nhận diện lại',autoDetect);
  const frameBtn=btn('Đặt khung theo mép ảnh',()=>{corners=frameCorners();drawCorners()});
  const nextBtn=btn('Cắt và xem trước',async()=>{if(!validQuad(corners))throw Error('Bốn góc chưa hợp lệ.');show('review');await runScan()},'btn sm primary');
  const originalBtn=btn('Dùng ảnh nguyên bản',()=>finish({canvas:source,meta:{engine,original:true}}));
  const rotateBtn=btn('Xoay 180°',async()=>{
   if(card){await runScan((rotation+180)%360);return}
   const c=rotate90(toCanvas(final||base));base=final=pixels(c);release(c);drawReview();
  });
  const markBtn=btn('Khoanh vùng ngày',()=>{adding=null;marking=true;status.textContent='Chạm góc trên-trái rồi góc dưới-phải của dòng ngày.'});
  const plainBtn=btn('Bỏ tăng nét',async()=>{for(const b of boxes)b.on=false;await applyEnhance()});
  const backBtn=btn('Chỉnh lại góc',()=>{show('corners');drawCorners()});
  const useBtn=btn('Dùng ảnh này',()=>{const img=final||base;finish({canvas:toCanvas(img),meta:{engine,orientation:result?.orientation?.by,qr:result?.qr?{found:result.qr.found,decoded:result.qr.decoded,after:qrAfter?{decoded:qrAfter.decoded,same:qrAfter.hash===result.qr.hash}:null}:null,sharpness:result?.sharpness,enhanced:boxes.filter(b=>b.on).length}})},'btn sm primary');
  const cancelBtn=btn('Hủy',abort,'btn sm ghost');
  dlg.addEventListener('cancel',e=>{e.preventDefault();abort()});
  document.body.append(dlg);dlg.showModal();show('corners');drawCorners();

  (async()=>{
   setBusy(true,'Đang khởi động OpenCV.js (lần đầu tải khoảng 11 MB)…');
   try{engineInfo=await scanner.init();engine='opencv'}
   catch{engine='js'}
   finally{setBusy(false)}
   renderNotes();
   await autoDetect();
  })().catch(e=>{status.textContent=e.message});
 });
}

// ---------- Lossless PDF writer (layout identical to /pdf) ----------
// Each image is embedded once at its own resolution (Flate, RGB or Gray) and placed
// with a transformation matrix: no page rasterisation and no JPEG recompression.
const MM=72/25.4,A4={w:595.28,h:841.89};
async function deflate(bytes){
 if(typeof CompressionStream!=='function')throw Error('Trình duyệt chưa hỗ trợ xuất PDF không mất dữ liệu; vui lòng cập nhật trình duyệt.');
 const s=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
 return new Uint8Array(await new Response(s).arrayBuffer());
}
async function pdfImage(c,mono){
 const {data}=pixels(c),n=c.width*c.height,raw=new Uint8Array(mono?n:n*3);
 if(mono)for(let i=0,j=0;i<n;i++,j+=4)raw[i]=Math.round(.299*data[j]+.587*data[j+1]+.114*data[j+2]);
 else for(let i=0,j=0;i<n;i++,j+=4){raw[i*3]=data[j];raw[i*3+1]=data[j+1];raw[i*3+2]=data[j+2]}
 return {w:c.width,h:c.height,gray:mono,bytes:await deflate(raw)};
}
function contain(img,x,y,w,h){const k=Math.min(w/img.w,h/img.h),dw=img.w*k,dh=img.h*k;return {img,x:x+(w-dw)/2,y:y+(h-dh)/2,w:dw,h:dh}}
let labelCache=null;
async function labelImage(){
 if(labelCache)return labelCache;
 const c=canvas(1400,64),x=ctx2d(c);x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
 x.fillStyle='#333';x.font='40px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(LABEL,c.width/2,c.height/2);
 labelCache=await pdfImage(c,true);release(c);return labelCache;
}
const labelAt=async y=>({img:await labelImage(),x:(210-140)/2,y,w:140,h:6.4});
export function encodePdf(pages){
 const enc=new TextEncoder(),chunks=[],offsets=[0];let len=0;
 const put=v=>{const b=typeof v==='string'?enc.encode(v):v;chunks.push(b);len+=b.length};
 const objects=new Map();let next=3;
 const pageIds=pages.map(()=>{const id=next;next+=2;return id});
 for(const p of pages)for(const it of p)if(!objects.has(it.img))objects.set(it.img,next++);
 const obj=(n,body)=>{offsets[n]=len;put(n+' 0 obj\n');put(body);put('\nendobj\n')};
 put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
 obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
 obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] >>');
 const f=n=>Number(n.toFixed(3));
 pages.forEach((p,i)=>{
  const id=pageIds[i],names=new Map();
  for(const it of p)if(!names.has(it.img))names.set(it.img,'Im'+names.size);
  const xo=[...names].map(([img,name])=>'/'+name+' '+objects.get(img)+' 0 R').join(' ');
  obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+A4.w+' '+A4.h+'] /Resources << /XObject << '+xo+' >> >> /Contents '+(id+1)+' 0 R >>');
  const cmd=p.map(it=>'q '+f(it.w*MM)+' 0 0 '+f(it.h*MM)+' '+f(it.x*MM)+' '+f(A4.h-(it.y+it.h)*MM)+' cm /'+names.get(it.img)+' Do Q').join('\n')+'\n';
  obj(id+1,'<< /Length '+enc.encode(cmd).length+' >>\nstream\n'+cmd+'endstream');
 });
 for(const [img,n] of objects){
  offsets[n]=len;
  put(n+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+img.w+' /Height '+img.h+' /ColorSpace '+(img.gray?'/DeviceGray':'/DeviceRGB')+' /BitsPerComponent 8 /Filter /FlateDecode /Length '+img.bytes.length+' >>\nstream\n');
  put(img.bytes);put('\nendstream\nendobj\n');
 }
 const start=len,count=next;
 put('xref\n0 '+count+'\n0000000000 65535 f \n');
 for(let i=1;i<count;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 put('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
 return new Blob(chunks,{type:'application/pdf'});
}

// ---------- GPKD sources ----------
async function isPdf(blob){return String.fromCharCode(...new Uint8Array(await blob.slice(0,5).arrayBuffer()))==='%PDF-'}
async function forEachPdfPage(blob,fn){
 // Self-hosted PDF.js 4.6.82 (same version as /pdf). Only the authorised local bytes enter its worker.
 const lib=await import(PDFJS+'pdf.mjs');
 lib.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.mjs';
 const task=lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true});
 try{
  const doc=await task.promise;
  if(doc.numPages>30)throw Error('GPKD vượt 30 trang; vui lòng tách tệp.');
  for(let i=1;i<=doc.numPages;i++){
   const page=await doc.getPage(i),v0=page.getViewport({scale:1});
   const v=page.getViewport({scale:Math.min(200/72,2400/Math.max(v0.width,v0.height))});
   const c=canvas(Math.ceil(v.width),Math.ceil(v.height)),x=ctx2d(c);x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
   await page.render({canvasContext:x,viewport:v}).promise;page.cleanup();
   await fn(c,i,doc.numPages);release(c);
  }
 }finally{await task.destroy()}
}

export async function buildComparison(kind,files,{onProgress}={}){
 if(kind==='cccd'){
  if(files.length!==2)throw Error('Cần đủ hai mặt CCCD.');
  const scanner=createScanner();
  try{
   const sides=[];
   for(const [i,file] of files.entries()){
    const src=await loadImage(file);
    const r=await scanDialog(src,{title:'Scan CCCD '+(i?'mặt sau':'mặt trước'),kind:'card',scanner});
    sides.push(r.canvas);if(r.canvas!==src)release(src);
   }
   onProgress?.('Đang tạo PDF…');
   const h=64,w=h*1.586,x0=(210-2*w)/2,page=[];
   for(const [i,c] of sides.entries()){
    page.push(contain(await pdfImage(c,false),x0+i*w,11,w,h));
    page.push(contain(await pdfImage(c,true),x0+i*w,122,w,h));
    release(c);
   }
   page.push(await labelAt(95));
   return encodePdf([page]);
  }finally{scanner.close()}
 }
 if(kind!=='gpkd'||files.length!==1)throw Error('Thiếu GPKD.');
 const color=[],mono=[];
 const add=async c=>{color.push([contain(await pdfImage(c,false),15,10,180,239)]);mono.push([contain(await pdfImage(c,true),15,10,180,239),await labelAt(270)])};
 if(await isPdf(files[0])){
  await forEachPdfPage(files[0],async(c,i,n)=>{onProgress?.('Đang đọc trang '+i+'/'+n+'…');await add(c)});
 }else{
  const src=await loadImage(files[0]),scanner=createScanner();
  try{const r=await scanDialog(src,{title:'Scan GPKD',kind:'document',scanner});await add(r.canvas);if(r.canvas!==src)release(r.canvas)}
  finally{scanner.close();release(src)}
 }
 return encodePdf([...color,...mono]);
}
export function downloadComparison(blob,mst,kind){
 const name=String(mst||'hoso').replace(/[^a-zA-Z0-9_-]/g,'_'),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name+'_doi_chieu_'+kind.toUpperCase()+'.pdf';document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
