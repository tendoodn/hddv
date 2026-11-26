import {loadCv,detectCard,warpCard,sharpenDate} from '/tp/opencv-scanner.js?v=1';
// TP comparison export: original files stay unchanged; no OCR or generative reconstruction.
// All pixel operations run on the user's browser. No image data is sent to an external API.
const RATIO=85.60/53.98;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
async function loadImage(blob){
 const u=URL.createObjectURL(blob);
 try{const im=new Image();im.src=u;await im.decode();
 if(im.naturalWidth*im.naturalHeight>32000000)throw Error('Ảnh quá lớn; vui lòng chọn ảnh nhỏ hơn 32 MP.');
 const c=canvas(im.naturalWidth,im.naturalHeight);c.getContext('2d').drawImage(im,0,0);return c
 }finally{URL.revokeObjectURL(u)}
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function validQuad(p){
 if(p.length!==4)return false;
 const crosses=p.map((a,i)=>{const b=p[(i+1)%4],c=p[(i+2)%4];return (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])});
 return crosses.every(x=>x>1)&&p.every((a,i)=>dist(a,p[(i+1)%4])>20)
}
// Conservative foreground proposal. Never apply without user inspection.
function propose(source){
 const scale=Math.min(1,400/Math.max(source.width,source.height)),w=Math.round(source.width*scale),h=Math.round(source.height*scale);
 const c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,w,h);
 const d=ctx.getImageData(0,0,w,h).data,seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
 const bright=i=>{const j=i*4;return (d[j]+d[j+1]+d[j+2])/3>155&&Math.max(d[j],d[j+1],d[j+2])-Math.min(d[j],d[j+1],d[j+2])<100};
 let best=null,largest=0;
 for(let i=0;i<w*h;i++){
  if(seen[i]||!bright(i))continue;
  let n=1,k=0;queue[0]=i;seen[i]=1;let corners=[null,null,null,null],scores=[Infinity,-Infinity,-Infinity,Infinity];
  while(k<n){const j=queue[k++],x=j%w,y=Math.floor(j/w),v=[x+y,x-y,x+y,x-y];
   for(let t=0;t<4;t++){if((t===0||t===3)?v[t]<scores[t]:v[t]>scores[t]){scores[t]=v[t];corners[t]=[x,y]}}
   for(const a of [x>0?j-1:-1,x<w-1?j+1:-1,y>0?j-w:-1,y<h-1?j+w:-1])if(a>=0&&!seen[a]){seen[a]=1;if(bright(a))queue[n++]=a}
  }
  if(n>largest){largest=n;best=corners}
 }
 if(!best||largest<w*h*.10)return [];
 const p=best.map(([x,y])=>[x/scale,y/scale]);
 if(!validQuad(p))return [];
 const a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 if(Math.max(a,b)/Math.min(a,b)<1.15||Math.max(a,b)/Math.min(a,b)>2.4)return [];
 return p
}
// Projective mapping from a unit rectangle to the selected source quadrilateral.
export function projective(p){
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p,dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
 const den=dx1*dy2-dx2*dy1;if(Math.abs(den)<1e-8)throw Error('Bốn góc không hợp lệ.');
 const g=(dx3*dy2-dx2*dy3)/den,h=(dx1*dy3-dx3*dy1)/den;
 return (u,v)=>{const z=1+g*u+h*v;return [(x0+(x1-x0+g*x1)*u+(x3-x0+h*x3)*v)/z,(y0+(y1-y0+g*y1)*u+(y3-y0+h*y3)*v)/z]}
}
function warp(source,p){
 let a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 if(b>a){p=[p[3],p[0],p[1],p[2]];[a,b]=[b,a]}
 const w=Math.max(1,Math.min(1600,Math.round(a))),h=Math.max(1,Math.round(w/RATIO));
 const c=canvas(w,h),ctx=c.getContext('2d'),out=ctx.createImageData(w,h),s=source.getContext('2d').getImageData(0,0,source.width,source.height).data,sw=source.width,sh=source.height,map=projective(p);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let [sx,sy]=map(x/Math.max(1,w-1),y/Math.max(1,h-1));sx=clamp(sx,0,sw-1);sy=clamp(sy,0,sh-1);
  const l=Math.floor(sx),t=Math.floor(sy),r=Math.min(sw-1,l+1),b=Math.min(sh-1,t+1),fx=sx-l,fy=sy-t,i=(y*w+x)*4;
  for(let k=0;k<3;k++)out.data[i+k]=(s[(t*sw+l)*4+k]*(1-fx)+s[(t*sw+r)*4+k]*fx)*(1-fy)+(s[(b*sw+l)*4+k]*(1-fx)+s[(b*sw+r)*4+k]*fx)*fy;
  out.data[i+3]=255;
 }
 ctx.putImageData(out,0,0);return c
}
function sharpenRegion(c,a,b,cv){
 const x=clamp(Math.floor(Math.min(a[0],b[0])),0,c.width-1),y=clamp(Math.floor(Math.min(a[1],b[1])),0,c.height-1),w=clamp(Math.ceil(Math.abs(a[0]-b[0])),1,c.width-x),h=clamp(Math.ceil(Math.abs(a[1]-b[1])),1,c.height-y);
 if(w<8||h<8||w*h>c.width*c.height*.18)throw Error('Chỉ khoanh vùng nhỏ chứa ngày, không chọn QR hoặc toàn bộ thẻ.');
 if(cv){sharpenDate(cv,c,x,y,w,h);return}
 const ctx=c.getContext('2d'),im=ctx.getImageData(x,y,w,h),src=new Uint8ClampedArray(im.data);
 for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
  const k=(j*w+i)*4;
  for(let ch=0;ch<3;ch++){const p=k+ch,blur=(src[p-4]+src[p+4]+src[p-w*4]+src[p+w*4])/4;im.data[p]=clamp(src[p]+clamp((src[p]-blur)*.65,-22,22),0,255)}
 }
 ctx.putImageData(im,x,y)
}
function rotate180(c){const out=canvas(c.width,c.height),ctx=out.getContext('2d');ctx.translate(c.width,c.height);ctx.rotate(Math.PI);ctx.drawImage(c,0,0);return out}
async function scanCard(blob,side){
 const source=await loadImage(blob);
 const cv=await loadCv().catch(()=>null);
 let suggested=[];
 if(cv){try{suggested=detectCard(cv,source)}catch{suggested=[]}}
 if(!validQuad(suggested))suggested=propose(source);
 return new Promise((resolve,reject)=>{
  const dlg=document.createElement('dialog');dlg.style.cssText='max-width:94vw;width:760px;max-height:94vh;overflow:auto;padding:16px;border-radius:10px';
  const title=document.createElement('h3');title.textContent='Scan CCCD '+side+(cv?' · OpenCV.js':' · CV dự phòng');
  const hint=document.createElement('p'),view=canvas(1,1),bar=document.createElement('div');
  view.style.cssText='display:block;max-width:100%;max-height:57vh;width:auto;height:auto;touch-action:manipulation;margin:auto;cursor:crosshair';
  bar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:12px';
  const btn=(s,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn sm';b.textContent=s;b.onclick=fn;bar.append(b);return b};
  let stage='corners',points=suggested,current=null,region=[],done=false,processed=[];
  function finish(value){done=true;dlg.close();dlg.remove();resolve(value)}
  function abort(){if(done)return;done=true;dlg.close();dlg.remove();reject(Error('Đã hủy xuất PDF.'))}
  function draw(){
   const c=stage==='corners'?source:current;const s=Math.min(1,1000/Math.max(c.width,c.height));view.width=Math.round(c.width*s);view.height=Math.round(c.height*s);
   const ctx=view.getContext('2d');ctx.drawImage(c,0,0,view.width,view.height);
   const p=stage==='corners'?points:region;
   if(p.length){ctx.strokeStyle='#f55';ctx.lineWidth=2;ctx.beginPath();p.forEach(([x,y],i)=>i?ctx.lineTo(x*s,y*s):ctx.moveTo(x*s,y*s));if(stage==='corners'&&p.length===4)ctx.closePath();ctx.stroke();p.forEach(([x,y],i)=>{ctx.fillStyle='#f55';ctx.beginPath();ctx.arc(x*s,y*s,5,0,Math.PI*2);ctx.fill();ctx.fillText(String(i+1),x*s+8,y*s-6)})}
   hint.textContent=stage==='corners'?'Kiểm tra 4 góc gợi ý. Nếu sai, chọn lại theo thứ tự trên trái → trên phải → dưới phải → dưới trái.':'Kiểm tra đúng chiều. Chạm hai góc quanh từng dòng '+(side==='mặt trước'?'ngày sinh, ngày hết hạn':'ngày cấp')+' để tăng nét nhẹ. Không chọn QR, chân dung hoặc vân tay. '+(current.width<650?'Ảnh có độ phân giải thấp, nên chụp lại nếu khó đọc.':'');
   next.disabled=stage==='corners'&&!validQuad(points);
  }
  view.onclick=e=>{const c=stage==='corners'?source:current,r=view.getBoundingClientRect(),p=[clamp((e.clientX-r.left)*c.width/r.width,0,c.width-1),clamp((e.clientY-r.top)*c.height/r.height,0,c.height-1)];
   if(stage==='corners'){if(points.length===4)points=[];points.push(p)}else{
    region.push(p);if(region.length===2){try{sharpenRegion(current,...region,cv);processed.push(region)}catch(err){alert(err.message)}region=[]}
   }draw()
  };
  const reset=btn('Chọn lại 4 góc',()=>{stage='corners';points=[];current=null;region=[];processed=[];rotate.hidden=true;next.textContent='Cắt và xem trước';draw()});
  const rotate=btn('Xoay 180°',()=>{current=rotate180(current);region=[];draw()});rotate.hidden=true;
  const next=btn('Cắt và xem trước',()=>{try{if(stage==='corners'){current=cv?warpCard(cv,source,points):warp(source,points);stage='dates';region=[];rotate.hidden=false;next.textContent='Dùng ảnh này';draw()}else finish(current)}catch(e){alert(e.message)}});
  btn('Dùng ảnh nguyên bản',()=>finish(source));btn('Hủy',abort);
  dlg.addEventListener('cancel',e=>{e.preventDefault();abort()});dlg.append(title,hint,view,bar);document.body.append(dlg);dlg.showModal();draw()
 })
}
function paper(){const c=canvas(1400,1980),ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);return {c,ctx,mm:c.width/210}}
function paint(p,im,x,y,w,h,mono=false){
 const {ctx,mm}=p,k=Math.min(w/im.width,h/im.height),dw=im.width*k,dh=im.height*k;
 ctx.save();if(mono)ctx.filter='grayscale(1)';ctx.drawImage(im,(x+(w-dw)/2)*mm,(y+(h-dh)/2)*mm,dw*mm,dh*mm);ctx.restore()
}
function label(p,y){p.ctx.fillStyle='#333';p.ctx.font='22px sans-serif';p.ctx.textAlign='center';p.ctx.fillText('Bản đối chiếu - chưa xác nhận',p.c.width/2,y*p.mm)}
async function finish(p){
 const w=p.c.width,h=p.c.height;
 if(typeof CompressionStream!=='function')throw Error('Trình duyệt chưa hỗ trợ xuất PDF không mất dữ liệu; vui lòng cập nhật Chrome.');
 const rgba=p.ctx.getImageData(0,0,w,h).data,rgb=new Uint8Array(w*h*3);
 for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2]}
 const compressed=new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'));
 return {bytes:new Uint8Array(await new Response(compressed).arrayBuffer()),filter:'/FlateDecode',w,h}
}
async function gpkdPages(blob){
 const head=new Uint8Array(await blob.slice(0,5).arrayBuffer());
 if(String.fromCharCode(...head)!=='%PDF-')return [await loadImage(blob)];
 // Same pinned PDF.js version as /pdf. Only bytes from the authorized local blob enter the worker.
 const lib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs');
 lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs';
 const task=lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,enableXfa:false});
 try{const doc=await task.promise;if(doc.numPages>30)throw Error('GPKD vượt 30 trang; vui lòng tách tệp.');
  const result=[];for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i),v0=page.getViewport({scale:1}),v=page.getViewport({scale:Math.min(2.3,1800/Math.max(v0.width,v0.height))}),c=canvas(Math.ceil(v.width),Math.ceil(v.height));await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;result.push(c);page.cleanup()}return result
 }finally{await task.destroy()}
}
export async function buildComparison(kind,files){
 if(kind==='cccd'){
  if(files.length!==2)throw Error('Cần đủ hai mặt CCCD.');
  const front=await scanCard(files[0],'mặt trước'),back=await scanCard(files[1],'mặt sau'),p=paper(),h=64,w=h*1.586,x=(210-2*w)/2;
  [front,back].forEach((im,i)=>{paint(p,im,x+i*w,11,w,h);paint(p,im,x+i*w,122,w,h,true)});
  label(p,98);return encodePdf([await finish(p)])
 }
 if(kind!=='gpkd'||files.length!==1)throw Error('Thiếu GPKD.');
 const imgs=await gpkdPages(files[0]),pages=[];
 for(const mono of [false,true])for(const im of imgs){const p=paper();paint(p,im,15,10,180,239,mono);if(mono)label(p,273);pages.push(await finish(p))}
 return encodePdf(pages)
}
export function downloadComparison(blob,mst,kind){
 const name=String(mst||'hoso').replace(/[^a-zA-Z0-9_-]/g,'_'),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name+'_doi_chieu_'+kind.toUpperCase()+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}

function encodePdf(pages){
 const enc=new TextEncoder(),chunks=[],offsets=[0];let len=0;
 function put(v){const bytes=typeof v==='string'?enc.encode(v):v;chunks.push(bytes);len+=bytes.length}
 function obj(n,body){offsets[n]=len;put(n+' 0 obj\n');put(body);put('\nendobj\n')}
 put('%PDF-1.4\n');const n=2+pages.length*3;obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
 obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
 for(let i=0;i<pages.length;i++){
  const p=pages[i],pn=3+i*3,imn=pn+1,cn=pn+2;
  const bytes=p.bytes||Uint8Array.from(atob(p.jpeg.split(',')[1]),c=>c.charCodeAt(0));
  const mediaW=p.pageWidthPt||(p.w>p.h?841.89:595.28),mediaH=p.pageHeightPt||(p.w>p.h?595.28:841.89);
  const f=n=>Number(n.toFixed(4)),ratio=Math.min(mediaW/p.w,mediaH/p.h);
  const drawW=f(p.w*ratio),drawH=f(p.h*ratio),left=f((mediaW-drawW)/2),bottom=f((mediaH-drawH)/2);
  obj(pn,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+f(mediaW)+' '+f(mediaH)+'] /Resources << /XObject << /Im0 '+imn+' 0 R >> >> /Contents '+cn+' 0 R >>');
  offsets[imn]=len;put(imn+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+p.w+' /Height '+p.h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter '+(p.filter||'/DCTDecode')+' /Length '+bytes.length+' >>\nstream\n');put(bytes);put('\nendstream\nendobj\n');
  const commands='q '+drawW+' 0 0 '+drawH+' '+left+' '+bottom+' cm /Im0 Do Q\n';obj(cn,'<< /Length '+enc.encode(commands).length+' >>\nstream\n'+commands+'endstream');
 }
 const start=len;put('xref\n0 '+(n+1)+'\n0000000000 65535 f \n');for(let i=1;i<=n;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n');put('trailer\n<< /Size '+(n+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF');return new Blob(chunks,{type:'application/pdf'});
}
