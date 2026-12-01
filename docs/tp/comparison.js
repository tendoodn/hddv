import {createScanner} from '/tp/opencv-scanner.js?v=cccd-side1';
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

async function loadImage(blob,maxDimension=Infinity){
 const u=URL.createObjectURL(blob);
 try{
  const im=new Image();im.src=u;await im.decode();
  if(im.naturalWidth*im.naturalHeight>32000000)throw Error('Ảnh quá lớn; vui lòng chọn ảnh nhỏ hơn 32 MP.');
  const scale=Math.min(1,maxDimension/Math.max(im.naturalWidth,im.naturalHeight));
  const c=canvas(Math.max(1,Math.round(im.naturalWidth*scale)),Math.max(1,Math.round(im.naturalHeight*scale)));ctx2d(c).drawImage(im,0,0,c.width,c.height);return c;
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

// signer (optional): {has,on}. When the member has a signature in "Cấu hình chữ ký",
// the dialog shows an explicit checkbox; the PDF is signed only while it stays ticked.
export function scanDialog(source,{title,kind='card',scanner,signer=null,signal=null}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(Error('Đã hủy xuất PDF.'));return}
  const card=kind!=='document';
  let stage='corners',corners=[],engine='',detected=false,done=false;
  let base=null,result=null,final=null,rotation=null,boxes=[],adding=null,marking=false,warnings=[],qrAfter=null,busy=false,engineInfo=null;
  const view=canvas(1,1),before=canvas(1,1),after=canvas(1,1);
  const status=el('p',{class:'small-note',role:'status','aria-live':'polite',style:'margin:6px 0 10px'});
  const notes=el('ul',{class:'small-note',style:'margin:8px 0 0;padding-left:18px'});
  const panelStyle='display:block;max-width:100%;max-height:52vh;width:auto;height:auto;margin:auto;touch-action:none;border-radius:8px;background:#f2f4f8';
  view.style.cssText=panelStyle+';cursor:grab';before.style.cssText=panelStyle;after.style.cssText=panelStyle+';cursor:pointer';
  const cornerPane=el('div',{},view);
  const wideReview=window.matchMedia('(min-width:781px)');
  const beforeFigure=el('figure',{class:'scan-before',style:'margin:0;min-width:0'},el('figcaption',{class:'small-note'},'Trước xử lý (ảnh gốc)'),before);
  const reviewPane=el('div',{class:'scan-review',style:'display:none;gap:12px;align-items:start'},beforeFigure,
   el('figure',{class:'scan-after',style:'margin:0;min-width:0'},el('figcaption',{class:'small-note'},'Sau xử lý'),after));
  function updateReviewLayout(){
   beforeFigure.hidden=!wideReview.matches;
   beforeFigure.style.display=wideReview.matches?'':'none';
   reviewPane.style.gridTemplateColumns=wideReview.matches?'repeat(2,minmax(0,1fr))':'minmax(0,1fr)';
   if(stage==='review'&&wideReview.matches)drawBefore();
  }
  function drawBefore(){
   const s=Math.min(1,900/Math.max(source.width,source.height));
   before.width=Math.max(1,Math.round(source.width*s));before.height=Math.max(1,Math.round(source.height*s));
   const ctx=before.getContext('2d');ctx.imageSmoothingQuality='high';
   ctx.drawImage(source,0,0,before.width,before.height);
   if(corners.length===4){
    ctx.strokeStyle='#ff3b30';ctx.lineWidth=2;ctx.beginPath();
    corners.forEach(([x,y],i)=>i?ctx.lineTo(x*s,y*s):ctx.moveTo(x*s,y*s));
    ctx.closePath();ctx.stroke();
   }
  }
  wideReview.addEventListener('change',updateReviewLayout);
  updateReviewLayout();
  const bar=el('div',{class:'dialog-actions',style:'flex-wrap:wrap;justify-content:flex-start;margin-top:12px'});
  let signRow='';
  if(signer?.has){
   const box=el('input',{type:'checkbox',style:'width:18px;height:18px;flex:0 0 18px;margin:0;padding:0'});box.checked=!!signer.on;box.onchange=()=>{signer.on=box.checked};
   signRow=el('label',{class:'small-note sign-confirm',style:'display:flex;flex-direction:row;gap:8px;align-items:center;margin:10px 0 0;font-weight:600'},box,'Gắn chữ ký đối chiếu của tôi vào PDF (Cấu hình chữ ký)');
  }else if(signer)signRow=el('p',{class:'small-note',style:'margin:10px 0 0'},'Chưa có chữ ký đối chiếu: PDF chỉ ghi “'+LABEL+'”. Tải chữ ký trong Cấu hình chữ ký.');
  const btn=(text,fn,cls='btn sm')=>{const b=el('button',{type:'button',class:cls},text);b.onclick=async()=>{if(busy)return;try{await fn()}catch(e){status.textContent=e.message||String(e)}};bar.append(b);return b};
  const dlg=el('dialog',{'aria-label':title,style:'width:min(980px,calc(100% - 16px));padding:16px'},
   el('h3',{style:'margin:0 0 4px'},title),status,cornerPane,reviewPane,notes,signRow,bar);
  const setBusy=(v,msg)=>{
   busy=v;dlg.toggleAttribute('aria-busy',v);
   if(msg)status.textContent=msg;
   else if(!v&&stage==='review')status.textContent='Kiểm tra ảnh “Sau xử lý”, rồi bấm “Dùng ảnh này”.';
   for(const b of bar.querySelectorAll('button'))b.disabled=v&&b!==cancelBtn;
  };

  // Corner stage ---------------------------------------------------------
  let viewScale=1,drag=-1,edgeDrag=null,activePointer=null;
  const segmentDistance=(p,a,b)=>{
   const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
   const t=den?clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den,0,1):0;
   return dist(p,[a[0]+t*dx,a[1]+t*dy]);
  };
  function drawCorners(){
   const s=Math.min(1,1100/Math.max(source.width,source.height));viewScale=s;
   view.width=Math.round(source.width*s);view.height=Math.round(source.height*s);
   const x=view.getContext('2d');x.drawImage(source,0,0,view.width,view.height);
   if(corners.length===4){
    x.lineWidth=Math.max(2,view.width/400);x.strokeStyle='#ff3b30';x.fillStyle='rgba(255,59,48,.12)';
    x.beginPath();corners.forEach(([px,py],i)=>i?x.lineTo(px*s,py*s):x.moveTo(px*s,py*s));x.closePath();x.fill();x.stroke();
    const r=Math.max(9,view.width/90);
    corners.forEach((a,i)=>{
     const b=corners[(i+1)%4],horizontal=i%2===0;
     const cx=(a[0]+b[0])*s/2,cy=(a[1]+b[1])*s/2;
     const half=Math.max(12,r*1.45),thin=Math.max(4,r*.42);
     x.fillStyle=edgeDrag?.i===i?'#ff9500':'#ff3b30';x.strokeStyle='#fff';x.lineWidth=2;
     const w=horizontal?2*half:2*thin,h=horizontal?2*thin:2*half;
     x.fillRect(cx-w/2,cy-h/2,w,h);x.strokeRect(cx-w/2,cy-h/2,w,h);
    });
    corners.forEach(([px,py],i)=>{x.beginPath();x.arc(px*s,py*s,r,0,Math.PI*2);x.fillStyle=i===drag?'#ff9500':'#ff3b30';x.fill();x.lineWidth=2;x.strokeStyle='#fff';x.stroke();x.fillStyle='#fff';x.font='bold '+Math.round(r*1.1)+'px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(String(i+1),px*s,py*s)});
   }
   nextBtn.disabled=busy||!validQuad(corners);
   view.dataset.corners=JSON.stringify(corners.map(p=>p.map(Math.round)));view.dataset.source=source.width+'x'+source.height;
  }
  const toSource=(e,c,w,h)=>{const r=c.getBoundingClientRect();return [clamp((e.clientX-r.left)*w/r.width,0,w-1),clamp((e.clientY-r.top)*h/r.height,0,h-1)]};
  view.addEventListener('pointerdown',e=>{
   if(stage!=='corners'||busy||activePointer!==null||corners.length!==4)return;
   const p=toSource(e,view,source.width,source.height),r=view.getBoundingClientRect(),perPx=source.width/r.width;
   let best=-1,bd=Infinity;corners.forEach((q,i)=>{const d=dist(q,p);if(d<bd){bd=d;best=i}});
   if(best>=0&&bd<=22*perPx){drag=best}
   else{
    let side=-1,sd=Infinity;
    corners.forEach((a,i)=>{const d=segmentDistance(p,a,corners[(i+1)%4]);if(d<sd){sd=d;side=i}});
    if(side<0||sd>24*perPx)return;
    edgeDrag={i:side,axis:side%2===0?1:0,start:p,initial:corners.map(q=>q.slice())};
   }
   activePointer=e.pointerId;view.setPointerCapture(e.pointerId);view.style.cursor='grabbing';e.preventDefault();drawCorners();
  });
  view.addEventListener('pointermove',e=>{
   if(e.pointerId!==activePointer)return;
   const p=toSource(e,view,source.width,source.height);
   if(edgeDrag){
    const {i,axis,start,initial}=edgeDrag,j=(i+1)%4,limit=(axis?source.height:source.width)-1;
    const lo=-Math.min(initial[i][axis],initial[j][axis]),hi=limit-Math.max(initial[i][axis],initial[j][axis]);
    const delta=clamp(p[axis]-start[axis],lo,hi),candidate=initial.map(q=>q.slice());
    candidate[i][axis]+=delta;candidate[j][axis]+=delta;
    if(validQuad(candidate))corners=candidate;
   }else if(drag>=0)corners[drag]=p;
   drawCorners();
  });
  const endDrag=e=>{
   if(e.pointerId!==activePointer)return;
   drag=-1;edgeDrag=null;activePointer=null;view.style.cursor='grab';
   try{if(view.hasPointerCapture(e.pointerId))view.releasePointerCapture(e.pointerId)}catch{}drawCorners();
  };
  view.addEventListener('pointerup',endDrag);view.addEventListener('pointercancel',endDrag);view.addEventListener('lostpointercapture',endDrag);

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
    status.textContent=(detected?'Đã nhận diện 4 góc. ':'Chưa thấy rõ mép giấy tờ — khung đang đặt theo mép ảnh. ')+'Kéo 4 chấm đỏ để chỉnh góc hoặc kéo thanh đỏ giữa cạnh: trên/dưới lên xuống, trái/phải sang ngang.';
   }finally{setBusy(false)}
   drawCorners();
  }
  const frameCorners=()=>{const w=source.width,h=source.height,m=Math.round(Math.min(w,h)*0.01);return [[m,m],[w-1-m,m],[w-1-m,h-1-m],[m,h-1-m]]};

  // Review stage ---------------------------------------------------------
  function drawReview(){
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
   cornerPane.style.display=next==='corners'?'':'none';reviewPane.style.display=next==='review'?'grid':'none';updateReviewLayout();
   for(const b of [detectBtn,frameBtn,nextBtn,originalBtn])b.hidden=next!=='corners';
   for(const b of [rotateBtn,markBtn,plainBtn,backBtn,useBtn])b.hidden=next!=='review';
   markBtn.hidden=plainBtn.hidden=next!=='review'||!card;
   rotateBtn.textContent=card?'Xoay 180°':'Xoay 90°';
  }
  function finish(value){if(done)return;done=true;signal?.removeEventListener('abort',abort);wideReview.removeEventListener('change',updateReviewLayout);dlg.close();dlg.remove();release(view,before,after);resolve(value)}
  function abort(){if(done)return;done=true;signal?.removeEventListener('abort',abort);wideReview.removeEventListener('change',updateReviewLayout);dlg.close();dlg.remove();release(view,before,after);reject(Error('Đã hủy xuất PDF.'))}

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
  const useBtn=btn('Dùng ảnh này',()=>{const img=final||base;finish({canvas:toCanvas(img),meta:{engine,orientation:result?.orientation?.by,qr:result?.qr?{found:result.qr.found,decoded:result.qr.decoded,hash:result.qr.hash,after:qrAfter?{decoded:qrAfter.decoded,same:qrAfter.hash===result.qr.hash}:null}:null,sharpness:result?.sharpness,enhanced:boxes.filter(b=>b.on).length}})},'btn sm primary');
  const cancelBtn=btn('Hủy',abort,'btn sm ghost');
  dlg.addEventListener('cancel',e=>{e.preventDefault();abort()});
  document.body.append(dlg);dlg.showModal();signal?.addEventListener('abort',abort,{once:true});show('corners');drawCorners();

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

// ---------- PDF writer (layout identical to /pdf), at most 600 KB per file ----------
// Each image is embedded once and placed with a matrix (no page rasterisation).
// Photos are JPEG: quality, then resolution, step down until the file fits the budget.
// A CCCD QR must still decode to the same payload hash after compression.
export const PDF_BUDGET=1000*1000;
const LADDER=[[1,.86],[1,.78],[.9,.72],[.8,.66],[.7,.6],[.6,.54],[.5,.48],[.42,.42]];
const MM=72/25.4,A4={w:595.28,h:841.89};
async function deflate(bytes){
 if(typeof CompressionStream!=='function')throw Error('Trình duyệt chưa hỗ trợ tạo PDF; vui lòng cập nhật trình duyệt.');
 const s=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
 return new Uint8Array(await new Response(s).arrayBuffer());
}
// Lossless Flate image: used for the small label and the signature (sharp strokes).
async function flateImage(c,mono){
 const {data}=pixels(c),n=c.width*c.height,raw=new Uint8Array(mono?n:n*3);
 if(mono)for(let i=0,j=0;i<n;i++,j+=4)raw[i]=Math.round(.299*data[j]+.587*data[j+1]+.114*data[j+2]);
 else for(let i=0,j=0;i<n;i++,j+=4){raw[i*3]=data[j];raw[i*3+1]=data[j+1];raw[i*3+2]=data[j+2]}
 return {w:c.width,h:c.height,gray:mono,bytes:await deflate(raw)};
}
function drawScaled(source,scale,mono){
 const w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
 const t=canvas(w,h),x=t.getContext('2d',{alpha:false,willReadFrequently:mono});
 x.fillStyle='#fff';x.fillRect(0,0,w,h);x.imageSmoothingQuality='high';x.drawImage(source,0,0,w,h);
 if(mono){const im=x.getImageData(0,0,w,h),d=im.data;for(let i=0;i<d.length;i+=4){const v=Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2]);d[i]=d[i+1]=d[i+2]=v}x.putImageData(im,0,0)}
 return t;
}
const jpegBlob=(c,q)=>new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Trình duyệt không tạo được ảnh JPEG.')),'image/jpeg',q));
async function jpegImage(source,mono,scale,q){
 const t=drawScaled(source,scale,mono);
 try{const blob=await jpegBlob(t,q);return {w:t.width,h:t.height,jpeg:true,blob,bytes:new Uint8Array(await blob.arrayBuffer())}}
 finally{release(t)}
}
// Document pages (GPKD): a lossless candidate is often far smaller than JPEG for clean
// text (vector PDFs): 4-bit grey for the grey copy, an exact ≤256-colour palette for the
// colour copy. The smaller of JPEG and lossless is kept, so photos stay JPEG.
async function flateGray4(c){
 const {data}=pixels(c),w=c.width,h=c.height,row=Math.ceil(w/2),raw=new Uint8Array(row*h);
 for(let y=0;y<h;y++){
  for(let x=0;x<w;x++){const j=(y*w+x)*4,v=((.299*data[j]+.587*data[j+1]+.114*data[j+2])*15+127.5)/255|0,k=y*row+(x>>1);raw[k]|=x&1?v:v<<4}
  if(w&1)raw[y*row+row-1]|=15;
 }
 return {w,h,gray:true,bits:4,bytes:await deflate(raw)};
}
async function flateIndexed(c){
 const {data}=pixels(c),n=c.width*c.height,slot=new Int16Array(32768).fill(-1),sum=[];let used=0;
 const idx=new Uint8Array(n);
 for(let i=0,j=0;i<n;i++,j+=4){
  const b=(data[j]>>3)<<10|(data[j+1]>>3)<<5|data[j+2]>>3;let k=slot[b];
  if(k<0){if(used===256)return null;k=slot[b]=used++;sum.push([0,0,0,0])}
  const t=sum[k];t[0]+=data[j];t[1]+=data[j+1];t[2]+=data[j+2];t[3]++;idx[i]=k;
 }
 const palette=sum.map(([r,g,b,m])=>[r,g,b].map(v=>Math.round(v/m).toString(16).padStart(2,'0')).join('')).join('');
 return {w:c.width,h:c.height,palette,colors:used,bytes:await deflate(idx)};
}
async function documentImage(source,mono,scale,q,cache){
 const t=drawScaled(source,scale,mono),key=mono+':'+scale;
 try{
  const blob=await jpegBlob(t,q),jpeg={w:t.width,h:t.height,jpeg:true,blob,bytes:new Uint8Array(await blob.arrayBuffer())};
  if(!cache.has(key))cache.set(key,mono?await flateGray4(t):await flateIndexed(t));
  const lossless=cache.get(key);
  return lossless&&lossless.bytes.length<jpeg.bytes.length*0.8?lossless:jpeg;
 }finally{release(t)}
}
function contain(img,x,y,w,h){const k=Math.min(w/img.w,h/img.h),dw=img.w*k,dh=img.h*k;return {img,x:x+(w-dw)/2,y:y+(h-dh)/2,w:dw,h:dh}}
let labelCache=null;
async function labelImage(){
 if(labelCache)return labelCache;
 const c=canvas(1400,64),x=ctx2d(c);x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
 x.fillStyle='#333';x.font='40px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(LABEL,c.width/2,c.height/2);
 labelCache=await flateImage(c,true);release(c);return labelCache;
}
const labelAt=async y=>({img:await labelImage(),x:(210-140)/2,y,w:140,h:6.4});
// The member's own signature, flattened on white, same slots as /pdf.
async function signatureImage(blob){
 const src=await loadImage(blob),{c}=scaled(src,1000),flat=canvas(c.width,c.height),x=flat.getContext('2d',{alpha:false,willReadFrequently:true});
 x.fillStyle='#fff';x.fillRect(0,0,flat.width,flat.height);x.drawImage(c,0,0);
 if(c!==src)release(c);release(src);
 try{
  const lossless=await flateImage(flat,false);
  if(lossless.bytes.length<=60000)return lossless;
  const blobJ=await jpegBlob(flat,.9);return {w:flat.width,h:flat.height,jpeg:true,bytes:new Uint8Array(await blobJ.arrayBuffer())};
 }finally{release(flat)}
}
export function encodePdf(pages,pageSizes=[]){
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
  const id=pageIds[i],names=new Map(),size=pageSizes[i]||A4;
  for(const it of p)if(!names.has(it.img))names.set(it.img,'Im'+names.size);
  const xo=[...names].map(([img,name])=>'/'+name+' '+objects.get(img)+' 0 R').join(' ');
  obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+size.w+' '+size.h+'] /Resources << /XObject << '+xo+' >> >> /Contents '+(id+1)+' 0 R >>');
  const cmd=p.map(it=>'q '+f(it.w*MM)+' 0 0 '+f(it.h*MM)+' '+f(it.x*MM)+' '+f(size.h-(it.y+it.h)*MM)+' cm /'+names.get(it.img)+' Do Q').join('\n')+'\n';
  obj(id+1,'<< /Length '+enc.encode(cmd).length+' >>\nstream\n'+cmd+'endstream');
 });
 for(const [img,n] of objects){
  offsets[n]=len;
  // Browser JPEG encoders write 3-component (YCbCr) data, also for the grey copy.
  const space=img.palette?'[/Indexed /DeviceRGB '+(img.colors-1)+' <'+img.palette+'>]':img.jpeg?'/DeviceRGB':img.gray?'/DeviceGray':'/DeviceRGB',filter=img.jpeg?'/DCTDecode':'/FlateDecode';
  put(n+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+img.w+' /Height '+img.h+' /ColorSpace '+space+' /BitsPerComponent '+(img.bits||8)+' /Filter '+filter+' /Length '+img.bytes.length+' >>\nstream\n');
  put(img.bytes);put('\nendstream\nendobj\n');
 }
 const start=len,count=next;
 put('xref\n0 '+count+'\n0000000000 65535 f \n');
 for(let i=1;i<count;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 put('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
 return new Blob(chunks,{type:'application/pdf'});
}
// Walk the quality ladder until the PDF fits; never trade away a readable QR.
async function fitBudget(build,check,onProgress){
 let first=true,lastGood=null,last=null,qrLost=false;
 for(const [i,[scale,q]] of LADDER.entries()){
  onProgress?.('Đang nén PDF (≤ '+Math.round(PDF_BUDGET/1000)+' KB)… bước '+(i+1)+'/'+LADDER.length);
  const final=i===LADDER.length-1;
  const r=await build(scale,q,final);
  if(!r.blob)continue; // stopped early: already over budget
  if(check&&!qrLost&&!(await check(r))){
   if(first)qrLost=true;
   else if(lastGood)return {...lastGood,overBudget:lastGood.blob.size>PDF_BUDGET,qrLost:false};
  }
  first=false;last=r;if(!qrLost)lastGood=r;
  if(r.blob.size<=PDF_BUDGET)return {...r,overBudget:false,qrLost};
 }
 return {...last,overBudget:true,qrLost};
}
async function qrSurvives(img,hash,scanner){
 const bmp=await createImageBitmap(img.blob),c=canvas(bmp.width,bmp.height);
 try{ctx2d(c).drawImage(bmp,0,0);const r=await scanner.qr(pixels(c));return r.decoded&&r.hash===hash}
 finally{bmp.close?.();release(c)}
}
const sizeNote=r=>Math.round(r.blob.size/1024)+' KB'+(r.overBudget?' — vượt '+Math.round(PDF_BUDGET/1000)+' KB vì tài liệu nhiều trang':'')+(r.qrLost?' — QR không đọc lại được sau nén':'');
async function confirmSignature(){
 return new Promise((resolve,reject)=>{
  const yes=el('button',{type:'button',class:'btn sm primary'},'Gắn chữ ký'),no=el('button',{type:'button',class:'btn sm'},'Không gắn'),cancel=el('button',{type:'button',class:'btn sm ghost'},'Hủy');
  const dlg=el('dialog',{'aria-label':'Chữ ký đối chiếu',style:'width:min(460px,calc(100% - 16px));padding:16px'},
   el('h3',{style:'margin:0 0 8px'},'Gắn chữ ký đối chiếu?'),
   el('p',{class:'small-note'},'PDF GPKD sẽ có chữ ký đối chiếu của bạn (Cấu hình chữ ký) ở các trang đen trắng. Chọn “Không gắn” để chỉ ghi “'+LABEL+'”.'),
   el('div',{class:'dialog-actions',style:'margin-top:12px;flex-wrap:wrap'},yes,no,cancel));
  const end=v=>{dlg.close();dlg.remove();v===null?reject(Error('Đã hủy xuất PDF.')):resolve(v)};
  yes.onclick=()=>end(true);no.onclick=()=>end(false);cancel.onclick=()=>end(null);
  dlg.addEventListener('cancel',e=>{e.preventDefault();end(null)});
  document.body.append(dlg);dlg.showModal();
 });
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
   const v=page.getViewport({scale:Math.min(150/72,1754/Math.max(v0.width,v0.height))});
   const c=canvas(Math.ceil(v.width),Math.ceil(v.height)),x=ctx2d(c);x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
   await page.render({canvasContext:x,viewport:v}).promise;page.cleanup();
   try{await fn(c,i,doc.numPages,{w:v0.width,h:v0.height})}finally{release(c)};
  }
 }finally{await task.destroy()}
}

// Returns the PDF Blob; blob.tpInfo = {size, overBudget, qrLost, signed, note}.
// Scan results are persisted losslessly; never replace a source with an unconfirmed crop.
const losslessBlob=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Không lưu được ảnh đã cắt.')),'image/png'));
// Automatic corner detection / perspective correction, using the same OpenCV
// detect + scan path as PDF nhanh. No user dialog, no synthesized text.

// Input adapter only: select one face before the established OpenCV crop pipeline.
// A normal single image never requires OCR classification and is returned byte-for-byte.
export async function selectCccdInput(file,kind,{signal=null}={}){
 if(kind!=='cccd_front'&&kind!=='cccd_back')return file;
 const check=()=>{if(signal?.aborted)throw Error('Đã hủy xử lý ảnh.')};
 check();
 const pdf=await isPdf(file);check();
 const scanner=createScanner();const stop=()=>scanner.close();
 signal?.addEventListener('abort',stop,{once:true});
 const candidates=[];let multiple=false,source=null;
 const named=blob=>new File([blob],(file.name||'cccd').replace(/\.[^.]+$/,'')+'.png',{type:'image/png'});
 const box=(quad,s,w,h)=>{
  const xs=quad.map(p=>p[0]/s),ys=quad.map(p=>p[1]/s);
  const x=Math.max(0,Math.floor(Math.min(...xs))),y=Math.max(0,Math.floor(Math.min(...ys)));
  return {x,y,w:Math.min(w-x,Math.ceil(Math.max(...xs))-x+1),h:Math.min(h-y,Math.ceil(Math.max(...ys))-y+1)};
 };
 const area=b=>b.w*b.h;
 const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
 async function inspect(c,page,total){
  check();let small=null;
  try{
   const reduced=scaled(c,1400);small=reduced.c;
   const result=await scanner.detectCards(pixels(small));check();
   const boxes=(result.candidates||[]).map(q=>box(q.corners,reduced.s,c.width,c.height)).filter(b=>b.w>=40&&b.h>=40);
   // Ignore duplicate/nested contours. Only two spatially separate, comparable cards
   // trigger the multi-card path; retain the legacy full image for all other images.
   const pair=boxes.flatMap((a,i)=>boxes.slice(i+1).map(b=>[a,b])).filter(([a,b])=>Math.min(area(a),area(b))>=.30*Math.max(area(a),area(b))&&overlap(a,b)<=.10*Math.min(area(a),area(b))).sort((a,b)=>area(b[0])+area(b[1])-area(a[0])-area(a[1]))[0];
   if(!pair&&total===1&&!pdf)return;
   if(pair)multiple=true;
   const regions=pair||((total>1&&boxes.length)?[boxes[0]]:[]);
   if(!regions.length){candidates.push({file:named(await losslessBlob(c)),page});return}
   for(const b of regions){
    check();const pad=Math.round(Math.min(b.w,b.h)*.025),x=Math.max(0,b.x-pad),y=Math.max(0,b.y-pad);
    const w=Math.min(c.width-x,b.x+b.w+pad-x),h=Math.min(c.height-y,b.y+b.h+pad-y),roi=canvas(w,h);
    try{ctx2d(roi).drawImage(c,x,y,w,h,0,0,w,h);candidates.push({file:named(await losslessBlob(roi)),page})}finally{release(roi)}
   }
   if(candidates.length>24)throw Error('Quá nhiều vùng CCCD; vui lòng tách tệp.');
  }finally{if(small!==c)release(small)}
 }
 try{
  try{await scanner.init();check();if(pdf){await forEachPdfPage(file,inspect)}else{source=await loadImage(file,matchMedia('(max-width:780px)').matches?2800:Infinity);await inspect(source,1,1)}}
  catch(e){check();if(!pdf&&!multiple)return file;throw e}
  check();
  if(!multiple&&!pdf)return file;
  if(candidates.length===1&&!multiple)return candidates[0].file;
  if(!candidates.length)throw Error('Không tìm thấy mặt CCCD trong tệp.');
  const {classifyCccdImages,selectCccdCandidate}=await import('/tp/cccd-name-ocr.js?v=cccd-side2');
  const urls=candidates.map(c=>URL.createObjectURL(c.file));
  try{
   const results=await classifyCccdImages(urls,()=>!signal?.aborted,signal);check();
   candidates.forEach((c,i)=>{c.side=results[i]?.side||'unknown'});
   const match=selectCccdCandidate(candidates,kind==='cccd_back'?1:0);
   if(!match)throw Error('Chưa xác định chắc chắn '+(kind==='cccd_back'?'mặt sau':'mặt trước')+'. Vui lòng tải riêng mặt cần dùng.');
   return match.file;
  }finally{urls.forEach(u=>URL.revokeObjectURL(u))}
 }finally{signal?.removeEventListener('abort',stop);scanner.close();release(source)}
}

export async function autoCropDocument(file,kind,{signal=null}={}){
 if(await isPdf(file))return {file:null,note:'PDF gốc'};
 const cancelled=()=>{if(signal?.aborted)throw Error('Đã hủy xử lý ảnh.')};
 cancelled();
 const source=await loadImage(file,matchMedia('(max-width:780px)').matches?2800:Infinity),scanner=createScanner();
 const stop=()=>scanner.close();
 signal?.addEventListener('abort',stop,{once:true});
 let small=null,output=null,qrSource=null;
 try{
  cancelled();await scanner.init();cancelled();
  const card=kind!=='gpkd',scanKind=card?'card':'document';
  const reduced=scaled(source,1400);small=reduced.c;
  const found=await scanner.detect(pixels(small),scanKind);cancelled();
  if(found?.corners?.length!==4)return {file:null,note:'Chưa rõ mép · giữ ảnh gốc'};
  const corners=found.corners.map(([x,y])=>[x/reduced.s,y/reduced.s]);
  if(!validQuad(corners))return {file:null,note:'Chưa rõ mép · giữ ảnh gốc'};
  const area=Math.abs(corners.reduce((sum,[x,y],i)=>{const [nx,ny]=corners[(i+1)%4];return sum+x*ny-y*nx},0))/2;
  if(!card&&area>.94*source.width*source.height)return {file:null,note:'Ảnh đã phẳng · giữ nguyên'};
  // If a QR is readable on the input, do not replace it with a crop losing that QR.
  qrSource=scaled(source,2400).c;
  const originalQr=await scanner.qr(pixels(qrSource));cancelled();
  const result=await scanner.scan(pixels(source),corners,{kind:scanKind,maxWidth:card?1600:2400});cancelled();
  if(originalQr?.decoded&&(!result.qr?.decoded||result.qr.hash!==originalQr.hash))return {file:null,note:'Giữ ảnh gốc để bảo toàn QR'};
  output=toCanvas(result.image);
  const cropped=await losslessBlob(output);cancelled();
  if(cropped.size>10*1024*1024)return {file:null,note:'Ảnh cắt vượt 10 MB · giữ ảnh gốc'};
  return {file:cropped,note:'Đã tự cắt bằng OpenCV'};
 }finally{
  signal?.removeEventListener('abort',stop);scanner.close();
  release(...new Set([source,small,output,qrSource]));
 }
}

export async function cropDocument(file,kind,{signal=null}={}){
 if(await isPdf(file))throw Error('GPKD dạng PDF không cần cắt ảnh.');
 const src=await loadImage(file,matchMedia('(max-width:780px)').matches?2800:Infinity),scanner=createScanner();let output;
 try{
  const r=await scanDialog(src,{title:kind==='gpkd'?'Scan GPKD':'Scan CCCD '+(kind==='cccd_back'?'mặt sau':'mặt trước'),kind:kind==='gpkd'?'document':'card',scanner,signal});
  output=r.canvas;
  if(r.meta?.original)return null;
  return await losslessBlob(output);
 }finally{scanner.close();if(output&&output!==src)release(output);release(src)}
}
export async function buildComparison(kind,files,{onProgress,signature=null,prepared=[],onScanned,silent=false}={}){
 const signer=signature?{has:true,on:true}:{has:false,on:false};
 const signAt=async(x,y,w,h)=>contain(await signatureImage(signature),x,y,w,h);
 const finish=(r,signed)=>{r.blob.tpInfo={size:r.blob.size,overBudget:r.overBudget,qrLost:r.qrLost,signed,note:sizeNote(r)};return r.blob};
 if(kind==='cccd'){
  if(files.length!==2)throw Error('Cần đủ hai mặt CCCD.');
  const scanner=createScanner(),sides=[],metas=[];
  try{
   for(const [i,file] of files.entries()){
    const src=await loadImage(file);let output=src;
    try{
     if(prepared[i]){
      // Recheck QR on saved bytes, so background export retains the same QR guard.
      let meta={};try{await scanner.init();const qr=await scanner.qr(pixels(src));meta={engine:'opencv',qr}}catch{}
      sides.push(src);metas.push(meta);
     }else{
      const r=await scanDialog(src,{title:'Scan CCCD '+(i?'mặt sau':'mặt trước'),kind:'card',scanner,signer});output=r.canvas;
      if(onScanned&&!r.meta?.original)await onScanned(i,await losslessBlob(output));
      sides.push(output);metas.push(r.meta||{});
     }
    }catch(e){if(output!==src)release(output);release(src);throw e}
    if(output!==src)release(src);
   }
   const signed=signer.has&&signer.on;
   const h=64,w=h*1.586,x0=(210-2*w)/2,mark=signed?await signAt(78,84,54,28):await labelAt(95);
   const build=async(scale,q)=>{
    const page=[],imgs=[];
    for(const [i,c] of sides.entries()){
     const color=await jpegImage(c,false,scale,q),mono=await jpegImage(c,true,scale,q);
     imgs.push([color,mono]);
     page.push(contain(color,x0+i*w,11,w,h),contain(mono,x0+i*w,122,w,h));
    }
    page.push(mark);
    return {blob:encodePdf([page]),imgs};
   };
   const withQr=metas.map((m,i)=>m.engine==='opencv'&&m.qr?.decoded&&m.qr.hash?i:-1).filter(i=>i>=0);
   const check=withQr.length?async r=>{for(const i of withQr)for(const img of r.imgs[i])if(!await qrSurvives(img,metas[i].qr.hash,scanner))return false;return true}:null;
   const result=await fitBudget(build,check,onProgress);
   return finish(result,signed);
  }finally{for(const c of sides)release(c);scanner.close()}
 }
 if(kind!=='gpkd'||files.length!==1)throw Error('Thiếu GPKD.');
 // Masters are capped at A4 150 dpi (1754 px, as /pdf). PDF pages are kept as lossless PNG
 // (small for text, bounded memory for up to 30 pages); a scanned photo stays a canvas.
 const masters=[];
 const keep=async(c,own=false)=>{const {c:m}=scaled(c,1754);
  if(own){masters.push({canvas:m===c?toCanvas(pixels(c)):m,cache:new Map()});return}
  masters.push({cache:new Map(),blob:await new Promise((ok,no)=>m.toBlob(b=>b?ok(b):no(Error('Không lưu được trang PDF.')),'image/png'))});if(m!==c)release(m)};
 let signed=false;
 if(await isPdf(files[0])){
  if(signer.has)signed=silent?true:await confirmSignature();
  await forEachPdfPage(files[0],async(c,i,n)=>{onProgress?.('Đang đọc trang '+i+'/'+n+'…');await keep(c)});
 }else{
  const src=await loadImage(files[0]),scanner=createScanner();
  let output=src;
  try{if(!prepared[0]){const r=await scanDialog(src,{title:'Scan GPKD',kind:'document',scanner,signer});output=r.canvas;if(onScanned&&!r.meta?.original)await onScanned(0,await losslessBlob(output));}await keep(output,true)}
  finally{scanner.close();if(output!==src)release(output);release(src)}
  signed=signer.has&&signer.on;
 }
 const mark=signed?await signAt(78,257,54,35):await labelAt(270);
 const build=async(scale,q,final)=>{
  const color=[],mono=[];let total=0;
  for(const m of masters){
   const src=m.canvas||await createImageBitmap(m.blob);
   try{
    const a=await documentImage(src,false,scale,q,m.cache),b=await documentImage(src,true,scale,q,m.cache);
    total+=a.bytes.length+b.bytes.length;
    color.push([contain(a,15,10,180,239)]);mono.push([contain(b,15,10,180,239),mark]);
   }finally{if(!m.canvas)src.close?.()}
   if(!final&&total>PDF_BUDGET)return {blob:null};
  }
  return {blob:encodePdf([...color,...mono])};
 };
 const result=await fitBudget(build,null,onProgress);
 for(const m of masters)if(m.canvas)release(m.canvas);
 return finish(result,signed);
}
export const MAX_PDF_BYTES=1990000;
export function pdfFileName(name,kind){
 const clean=String(name||'hoso').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,c=>c==='đ'?'d':'D').toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().replace(/\s+/g,' ');
 const prefix={phu_luc:'pl',phieu_yeu_cau:'pyc',qd_ht:'qdht',gpkd:'gpkd'}[kind];
 const stem=(['cccd','gpkd'].includes(kind)?clean.replace(/ /g,''):clean)||'hoso';
 return (prefix?prefix+' ':'')+stem+'.pdf';
}
export function downloadComparison(blob,name,kind){
 const limit=['cccd','gpkd'].includes(kind)?PDF_BUDGET:2000000;
 if(blob.size>limit)throw Error('PDF vượt giới hạn '+(limit===PDF_BUDGET?'1 MB':'2 MB')+'. Vui lòng tách tài liệu hoặc chọn ảnh rõ hơn.');
 if(blob.tpInfo?.qrLost)throw Error('Không thể bảo toàn QR CCCD trong giới hạn dung lượng. Vui lòng chọn ảnh rõ hơn.');
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=pdfFileName(name,kind);document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
// Compress only oversized PDFs. Never rewrite a file with a detectable digital signature.
export async function compressUploadedPdf(blob,onProgress,{maxBytes=2000000,targetBytes=MAX_PDF_BYTES}={}){
 if(!await isPdf(blob))throw Error('Chỉ chấp nhận tệp PDF hợp lệ.');
 if(blob.size<=maxBytes)return blob;
 if(blob.size>50*1024*1024)throw Error('PDF vượt giới hạn xử lý 50 MB.');
 const raw=new Uint8Array(await blob.arrayBuffer());
 if(/\/ByteRange\s*\[|\/Type\s*\/Sig\b/.test(new TextDecoder('latin1').decode(raw)))throw Error('PDF có chữ ký số; không nén vì sẽ làm mất hiệu lực chữ ký.');
 const lib=await import(PDFJS+'pdf.mjs');lib.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.mjs';
 const task=lib.getDocument({data:raw,isEvalSupported:false,enableXfa:false});
 try{const doc=await task.promise;const fields=await doc.getFieldObjects();if(Object.values(fields||{}).flat().some(f=>f.type==='signature'))throw Error('PDF có chữ ký số; hãy cung cấp bản đạt giới hạn dung lượng.');}finally{await task.destroy()}
 const masters=[],sizes=[];
 await forEachPdfPage(blob,async(c,i,n,size)=>{onProgress?.('Đang đọc PDF '+i+'/'+n);masters.push(await losslessBlob(c));sizes.push(size)});
 for(const [scale,q] of LADDER){
  const pages=[];let bytes=0;
  for(let i=0;i<masters.length;i++){
   const c=await createImageBitmap(masters[i]);
   try{const img=await jpegImage(c,false,scale,q);bytes+=img.bytes.length;pages.push([contain(img,0,0,sizes[i].w/MM,sizes[i].h/MM)]);}finally{c.close()}
   if(bytes>targetBytes)break;
  }
  if(pages.length!==masters.length)continue;
  const result=encodePdf(pages,sizes);if(result.size<=targetBytes)return result;
 }
 throw Error('Không thể nén PDF xuống giới hạn dung lượng với chất lượng tối thiểu. Vui lòng tách tệp.');
}
