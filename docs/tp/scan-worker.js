'use strict';
// TP Office document scanner worker. OpenCV.js 4.12.0 (self-hosted, CSP-safe build).
// Runs off the main thread; receives pixels only from the page that created it,
// never performs network requests and never logs document content. The page
// terminates this worker after each scan session, releasing all WASM memory.
importScripts('/tp/vendor/opencv-4.12.0-csp1.js');

const CARD_RATIO=85.6/53.98;
let cvPromise=null;
function getCv(){
 if(cvPromise)return cvPromise;
 cvPromise=new Promise((resolve,reject)=>{
  const m=self.cv;
  if(!m)return reject(new Error('OpenCV.js không khởi tạo.'));
  // OpenCV 4.12 exposes a self-referencing then(); remove it before resolving
  // or Promise adoption loops forever.
  const done=()=>{try{delete m.then}catch(e){}resolve(m)};
  if(m.calledRun&&typeof m.Mat==='function')done();
  else{const prev=m.onRuntimeInitialized;m.onRuntimeInitialized=()=>{if(prev)prev();done()}}
 });
 return cvPromise;
}

// Every Mat created through keep() is deleted when the scope ends, even on error.
function scope(fn){
 const owned=[];
 const keep=m=>{owned.push(m);return m};
 try{return fn(keep)}
 finally{for(let i=owned.length-1;i>=0;i--){try{owned[i].delete()}catch(e){}}}
}
async function scopeAsync(fn){
 const owned=[];
 const keep=m=>{owned.push(m);return m};
 try{return await fn(keep)}
 finally{for(let i=owned.length-1;i>=0;i--){try{owned[i].delete()}catch(e){}}}
}

const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// Clockwise order starting with the point nearest the image's top-left.
function order(p){
 const cx=p.reduce((s,a)=>s+a[0],0)/4,cy=p.reduce((s,a)=>s+a[1],0)/4;
 const q=p.slice().sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));
 const k=q.reduce((best,a,i)=>a[0]+a[1]<q[best][0]+q[best][1]?i:best,0);
 return q.slice(k).concat(q.slice(0,k));
}
function polyArea(p){let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1]}return Math.abs(s)/2}
function convex(p){
 let sign=0;
 for(let i=0;i<4;i++){
  const a=p[i],b=p[(i+1)%4],c=p[(i+2)%4],z=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
  if(Math.abs(z)<1e-6)return false;
  if(!sign)sign=Math.sign(z);else if(Math.sign(z)!==sign)return false;
 }
 return true;
}
function quadAspect(p){
 const a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 return Math.max(a,b)/Math.max(1,Math.min(a,b));
}
function intersect(l1,l2){
 // Lines as point + direction.
 const [x1,y1,dx1,dy1]=l1,[x2,y2,dx2,dy2]=l2,den=dx1*dy2-dy1*dx2;
 if(Math.abs(den)<1e-9)return null;
 const t=((x2-x1)*dy2-(y2-y1)*dx2)/den;
 return [x1+t*dx1,y1+t*dy1];
}
// Refine an approximate quad by fitting a line to the contour points of each side
// (excluding the rounded corner zones) and intersecting neighbouring lines.
// This recovers the virtual sharp corner of a rounded ID card.
function refineCorners(quad,pts){
 const diag=Math.hypot(...[0,1].map(k=>Math.max(...quad.map(p=>p[k]))-Math.min(...quad.map(p=>p[k]))));
 const tol=Math.max(2,diag*0.012),lines=[];
 for(let i=0;i<4;i++){
  const a=quad[i],b=quad[(i+1)%4],len=dist(a,b);if(len<8)return quad;
  const ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
  let sel=[];
  for(let j=0;j<pts.length;j+=2){
   const px=pts[j]-a[0],py=pts[j+1]-a[1],t=(px*ux+py*uy)/len,d=Math.abs(px*uy-py*ux);
   if(t>=0.12&&t<=0.88&&d<=tol)sel.push(pts[j],pts[j+1]);
  }
  // Total least squares, refitted twice on inliers so stray points (QR border,
  // background touching the card) cannot tilt the side.
  let line=null;
  for(let pass=0;pass<3;pass++){
   const n=sel.length/2;if(n<6)return quad;
   let mx=0,my=0;for(let j=0;j<sel.length;j+=2){mx+=sel[j];my+=sel[j+1]}mx/=n;my/=n;
   let cxx=0,cyy=0,cxy=0;for(let j=0;j<sel.length;j+=2){const dx=sel[j]-mx,dy=sel[j+1]-my;cxx+=dx*dx;cyy+=dy*dy;cxy+=dx*dy}
   const angle=0.5*Math.atan2(2*cxy,cxx-cyy),dx=Math.cos(angle),dy=Math.sin(angle);
   line=[mx,my,dx,dy];
   if(pass===2)break;
   const res=[];for(let j=0;j<sel.length;j+=2)res.push(Math.abs((sel[j]-mx)*dy-(sel[j+1]-my)*dx));
   const med=res.slice().sort((x,y)=>x-y)[res.length>>1],lim=Math.max(1.5,2.5*med),keepPts=[];
   for(let j=0,k=0;j<sel.length;j+=2,k++)if(res[k]<=lim)keepPts.push(sel[j],sel[j+1]);
   sel=keepPts;
  }
  lines.push(line);
 }
 const out=[];
 for(let i=0;i<4;i++){const p=intersect(lines[(i+3)%4],lines[i]);if(!p)return quad;out.push(p)}
 for(let i=0;i<4;i++)if(dist(out[i],quad[i])>diag*0.06)return quad;
 return convex(out)?out:quad;
}

function median(mat){
 const d=mat.data,h=new Uint32Array(256);for(let i=0;i<d.length;i++)h[d[i]]++;
 let c=0,half=d.length/2;for(let v=0;v<256;v++){c+=h[v];if(c>=half)return v}return 128;
}

// Find the most plausible card/document quadrilateral.
function detectQuad(cv,image,opts){
 const card=opts.kind!=='document',multiple=opts.multiple===true&&card;
 return scope(keep=>{
  const W=image.width,H=image.height,scale=Math.min(1,1000/Math.max(W,H));
  const src=keep(cv.matFromImageData(image)),small=keep(new cv.Mat());
  if(scale<1)cv.resize(src,small,new cv.Size(Math.max(1,Math.round(W*scale)),Math.max(1,Math.round(H*scale))),0,0,cv.INTER_AREA);
  else src.copyTo(small);
  const w=small.cols,h=small.rows,total=w*h;
  const gray=keep(new cv.Mat());cv.cvtColor(small,gray,cv.COLOR_RGBA2GRAY);
  const clahe=new cv.CLAHE(2.0,new cv.Size(8,8));const eq=keep(new cv.Mat());
  try{clahe.apply(gray,eq)}finally{clahe.delete()}
  const blur=keep(new cv.Mat());cv.GaussianBlur(eq,blur,new cv.Size(5,5),0);
  const kernel=keep(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(5,5)));
  const work=keep(new cv.Mat());
  const med=median(blur);
  // Edge evidence used to verify candidates: a real sheet has a visible border on all 4 sides.
  const support=keep(new cv.Mat());
  cv.Canny(blur,support,50,150);
  cv.dilate(support,support,keep(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(5,5))));
  const sideSupport=q=>{
   let worst=1;
   for(let i=0;i<4;i++){
    const a=q[i],b=q[(i+1)%4];let hit=0,n=0;
    for(let t=0.08;t<=0.92;t+=0.02){
     const x=Math.round(a[0]+(b[0]-a[0])*t),y=Math.round(a[1]+(b[1]-a[1])*t);n++;
     if(x>=0&&y>=0&&x<w&&y<h&&support.data[y*w+x])hit++;
    }
    worst=Math.min(worst,hit/n);
   }
   return worst;
  };
  let best=null;const candidates=[];
  const consider=(binary,mode)=>{
   const contours=new cv.MatVector(),hierarchy=new cv.Mat();
   try{
    cv.findContours(binary,contours,hierarchy,mode,cv.CHAIN_APPROX_NONE);
    for(let i=0;i<contours.size();i++){
     const c=contours.get(i),hull=new cv.Mat(),approx=new cv.Mat();
     try{
      const area=Math.abs(cv.contourArea(c));
      if(area<total*(multiple?0.018:0.06)||area>total*0.985)continue;
      cv.convexHull(c,hull,false,true);
      const hullArea=Math.abs(cv.contourArea(hull)),peri=cv.arcLength(hull,true);
      if(hullArea<=0)continue;
      for(const eps of [0.01,0.015,0.02,0.03,0.04,0.055]){
       cv.approxPolyDP(hull,approx,eps*peri,true);
       if(approx.rows<4)break;
       if(approx.rows!==4)continue;
       let q=order(Array.from({length:4},(_,k)=>[approx.data32S[k*2],approx.data32S[k*2+1]]));
       if(!convex(q))break;
       // Keep the line-fit refinement only when it follows the real border at least as well.
       const refined=order(refineCorners(q,c.data32S));
       if(sideSupport(refined)>=sideSupport(q)-0.02)q=refined;
       const qa=polyArea(q),fill=Math.min(hullArea,qa)/Math.max(hullArea,qa),aspect=quadAspect(q);
       if(fill<0.88)break;
       if(card&&(aspect<1.15||aspect>2.6))break;
       if(!card&&(aspect<1.05||aspect>2.2))break;
       const inside=q.every(([x,y])=>x>=-0.03*w&&y>=-0.03*h&&x<=1.03*w&&y<=1.03*h);
       if(!inside)break;
       // The photo's own frame (or a contour hugging it) is never the document.
       const m=0.015*Math.max(w,h),onEdge=q.filter(([x,y])=>x<m||x>w-1-m||y<m||y>h-1-m).length;
       if(onEdge>=3)break;
       const shape=card?Math.exp(-1.4*Math.abs(Math.log(aspect/CARD_RATIO))):1;
       const edge=sideSupport(q);
       if(edge<0.55)break;
       const score=(qa/total)*fill*fill*shape*edge*edge*edge;
       if(!best||score>best.score)best={score,quad:q,fill,aspect};
       if(multiple)candidates.push({score,quad:q,fill,aspect});
       break;
      }
     }finally{c.delete();hull.delete();approx.delete()}
    }
   }finally{contours.delete();hierarchy.delete()}
  };
  for(const [lo,hi] of [[Math.max(10,0.5*med),Math.min(250,1.4*med)],[30,90],[60,160],[100,220]]){
   cv.Canny(blur,work,lo,hi);
   cv.morphologyEx(work,work,cv.MORPH_CLOSE,kernel);
   consider(work,cv.RETR_LIST);
  }
  for(const inv of [false,true]){
   cv.threshold(blur,work,0,255,(inv?cv.THRESH_BINARY_INV:cv.THRESH_BINARY)+cv.THRESH_OTSU);
   cv.morphologyEx(work,work,cv.MORPH_OPEN,kernel);
   consider(work,cv.RETR_EXTERNAL);
  }
  if(multiple){
   const box=q=>{const x=q.map(p=>p[0]),y=q.map(p=>p[1]);return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]};
   const size=b=>(b[2]-b[0])*(b[3]-b[1]);
   const overlap=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
   const unique=[];
   for(const c of candidates.sort((a,b)=>b.score-a.score)){
    const b=box(c.quad);if(unique.some(u=>overlap(b,u.box)/(size(b)+size(u.box)-overlap(b,u.box))>.65))continue;
    unique.push({...c,box:b});if(unique.length>=24)break;
   }
   // Reject a surrounding frame when it contains two separate plausible cards.
   const filtered=unique.filter(c=>{const inside=unique.filter(u=>u!==c&&size(u.box)<size(c.box)*.8&&overlap(c.box,u.box)>size(u.box)*.93);return !inside.some((a,i)=>inside.slice(i+1).some(b=>overlap(a.box,b.box)<Math.min(size(a.box),size(b.box))*.15))});
   return {candidates:filtered.slice(0,8).map(c=>({corners:c.quad.map(([x,y])=>[Math.min(W-1,Math.max(0,x/scale)),Math.min(H-1,Math.max(0,y/scale))]),confidence:Math.round(Math.min(1,c.score*1.4)*100)/100}))};
  }
  if(!best)return {corners:[],confidence:0};
  return {
   corners:best.quad.map(([x,y])=>[Math.min(W-1,Math.max(0,x/scale)),Math.min(H-1,Math.max(0,y/scale))]),
   confidence:Math.round(Math.min(1,best.score*1.4)*100)/100
  };
 });
}

function trueAspect(p,W,H){
 const c=[W/2,H/2],m=[p[0],p[1],p[3],p[2]].map(([x,y])=>[x-c[0],y-c[1],1]);
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const k2=dot(cross(m[0],m[3]),m[2])/dot(cross(m[1],m[3]),m[2]),k3=dot(cross(m[0],m[3]),m[1])/dot(cross(m[2],m[3]),m[1]);
 const n2=m[1].map((v,i)=>k2*v-m[0][i]),n3=m[2].map((v,i)=>k3*v-m[0][i]);
 const f2=-(n2[0]*n3[0]+n2[1]*n3[1])/(n2[2]*n3[2]);
 const top=(dist(p[0],p[1])+dist(p[3],p[2]))/2,side=(dist(p[1],p[2])+dist(p[0],p[3]))/2;
 if(!isFinite(f2)||f2<=0||Math.abs(n2[2])<1e-6||Math.abs(n3[2])<1e-6)return top/side;
 const r=Math.sqrt((n2[0]*n2[0]+n2[1]*n2[1]+n2[2]*n2[2]*f2)/(n3[0]*n3[0]+n3[1]*n3[1]+n3[2]*n3[2]*f2));
 return isFinite(r)&&r>0.2&&r<5?r:top/side;
}
// Paper sizes a business licence is printed on; snap when the estimate is close.
function snapPaper(r){
 for(const s of [1/Math.SQRT2,Math.SQRT2,8.5/11,11/8.5])if(Math.abs(r/s-1)<0.07)return s;
 return r;
}
function warpQuad(cv,image,corners,opts){
 let p=order(corners);
 let a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 // Cards: long side becomes the width; 0/180 is decided afterwards from the content.
 // Documents keep the orientation they have in the photo.
 if(opts.kind!=='document'&&b>a){p=[p[3],p[0],p[1],p[2]];[a,b]=[b,a]}
 const maxW=opts.maxWidth||1200;
 let w,h;
 if(opts.kind==='document'){
  const top=(dist(p[0],p[1])+dist(p[2],p[3]))/2,side=(dist(p[1],p[2])+dist(p[3],p[0]))/2,r=snapPaper(trueAspect(p,image.width,image.height));
  const longest=Math.min(opts.maxWidth||2400,Math.max(top,side));
  if(r>=1){w=Math.round(longest);h=Math.round(longest/r)}else{h=Math.round(longest);w=Math.round(longest*r)}
  w=Math.max(2,w);h=Math.max(2,h);
 }else{
  w=Math.max(2,Math.min(maxW,Math.round(a)));h=Math.max(2,Math.round(w/CARD_RATIO));
 }
 return scope(keep=>{
  const src=keep(cv.matFromImageData(image)),dst=keep(new cv.Mat());
  const from=keep(cv.matFromArray(4,1,cv.CV_32FC2,p.flat()));
  const to=keep(cv.matFromArray(4,1,cv.CV_32FC2,[0,0,w,0,w,h,0,h]));
  const m=keep(cv.getPerspectiveTransform(from,to));
  cv.warpPerspective(src,dst,m,new cv.Size(w,h),cv.INTER_CUBIC,cv.BORDER_REPLICATE,new cv.Scalar());
  return {image:new ImageData(new Uint8ClampedArray(dst.data),w,h),sourceLongEdge:Math.round(a)};
 });
}

function sharpness(cv,gray,keep){
 const norm=keep(new cv.Mat());
 const s=Math.min(1,1000/gray.cols);
 if(s<1)cv.resize(gray,norm,new cv.Size(Math.round(gray.cols*s),Math.round(gray.rows*s)),0,0,cv.INTER_AREA);else gray.copyTo(norm);
 const lap=keep(new cv.Mat()),mean=keep(new cv.Mat()),sd=keep(new cv.Mat());
 cv.Laplacian(norm,lap,cv.CV_64F,3,1,0,cv.BORDER_DEFAULT);
 cv.meanStdDev(lap,mean,sd);
 const v=sd.data64F[0];return Math.round(v*v);
}

async function hashText(text){
 const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(d).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('');
}

// QR readability check. Returns a short hash of the decoded payload, never the payload.
// withName (PDF nhanh file naming only): also the holder's name field of a CCCD QR
// ("số|CMND|Họ tên|ngày sinh|…"), as /pdf previously derived from OCR. Nothing else leaves.
function qrHolderName(text){
 const parts=String(text||'').replace(/^\uFEFF/,'').split('|').map(s=>s.trim());
 // Accept the standard CCCD payload (old ID may be empty), and the variant without old ID.
 if(!/^\d{12}$/.test(parts[0]||''))return '';
 const i=/^\d{9,12}$/.test(parts[1]||'')||parts[1]===''?2:1;
 if(parts.length<i+3||!/^\d{8}$/.test((parts[i+1]||'').replace(/[\/.-]/g,'')))return '';
 let name=(parts[i]||'').normalize('NFC').replace(/\s+/g,' ').trim();
 // Some decoder builds expose UTF-8 bytes as Latin-1 code points. Repair only if strictly valid UTF-8.
 if(/[\u0080-\u00ff]/.test(name)&&[...name].every(ch=>ch.codePointAt(0)<=255)){
  try{const repaired=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(name,ch=>ch.charCodeAt(0)));if(repaired!==name)name=repaired.normalize('NFC')}catch{}
 }
 return /^[\p{L}\p{M}' -]{3,80}$/u.test(name)&&/\s/.test(name)?name:'';
}
async function readQr(cv,image,withName=false){
 return scopeAsync(async keep=>{
  const rgba=keep(cv.matFromImageData(image)),gray=keep(new cv.Mat());
  cv.cvtColor(rgba,gray,cv.COLOR_RGBA2GRAY);
  let box=null,text='';
  const attempts=[1,1.6,0.7];
  for(const Detector of [cv.QRCodeDetector,cv.QRCodeDetectorAruco]){
   if(typeof Detector!=='function')continue;
   for(const f of attempts){
    const det=new Detector(),pts=new cv.Mat(),straight=new cv.Mat(),img=new cv.Mat();
    try{
     if(f===1)gray.copyTo(img);else cv.resize(gray,img,new cv.Size(Math.round(gray.cols*f),Math.round(gray.rows*f)),0,0,f>1?cv.INTER_CUBIC:cv.INTER_AREA);
     let t='';try{t=det.detectAndDecode(img,pts,straight)||''}catch(e){t=''}
     if(pts.rows*pts.cols>=4&&pts.data32F&&pts.data32F.length>=8){
      const xs=[],ys=[];for(let k=0;k<4;k++){xs.push(pts.data32F[k*2]/f);ys.push(pts.data32F[k*2+1]/f)}
      const x=Math.min(...xs),y=Math.min(...ys),bw=Math.max(...xs)-x,bh=Math.max(...ys)-y;
      if(bw>8&&bh>8&&!box)box={x:Math.round(x),y:Math.round(y),w:Math.round(bw),h:Math.round(bh)};
     }
     if(t){text=t;break}
    }finally{det.delete();pts.delete();straight.delete();img.delete()}
   }
   if(text)break;
  }
  const result={found:!!box||!!text,decoded:!!text,box,hash:text?await hashText(text):null};
  if(withName){result.name=qrHolderName(text);result.cccd=result.name?String(text).replace(/^\uFEFF/,'').split('|')[0].trim():''}
  text='';
  return result;
 });
}

// Long, dense text lines inside a horizontal band (used to locate the MRZ).
function longLines(cv,gray,keep,y0,y1){
 const w=gray.cols,band=keep(gray.roi(new cv.Rect(0,y0,w,Math.max(1,y1-y0))));
 const grad=keep(new cv.Mat()),bin=keep(new cv.Mat()),k1=keep(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(3,3)));
 cv.morphologyEx(band,grad,cv.MORPH_GRADIENT,k1);
 cv.threshold(grad,bin,0,255,cv.THRESH_BINARY+cv.THRESH_OTSU);
 const k2=keep(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(Math.max(9,Math.round(w*0.03)),1)));
 cv.morphologyEx(bin,bin,cv.MORPH_CLOSE,k2);
 const contours=keep(new cv.MatVector()),hier=keep(new cv.Mat());
 cv.findContours(bin,contours,hier,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE);
 let n=0;
 for(let i=0;i<contours.size();i++){const c=contours.get(i);const r=cv.boundingRect(c);c.delete();if(r.width>w*0.62&&r.height<gray.rows*0.1&&r.height>gray.rows*0.015)n++}
 return n;
}

function orientation(cv,image,qr){
 // Only a decoded QR is trusted for orientation (fingerprint rings can look like finder patterns).
 if(qr.decoded&&qr.box){
  const cy=qr.box.y+qr.box.h/2;
  return {rotate:cy>image.height/2?180:0,by:'qr'};
 }
 return scope(keep=>{
  const rgba=keep(cv.matFromImageData(image)),gray=keep(new cv.Mat());
  cv.cvtColor(rgba,gray,cv.COLOR_RGBA2GRAY);
  const h=gray.rows,top=longLines(cv,gray,keep,0,Math.round(h*0.3)),bottom=longLines(cv,gray,keep,Math.round(h*0.66),h);
  if(bottom>=2&&top<2)return {rotate:0,by:'mrz'};
  if(top>=2&&bottom<2)return {rotate:180,by:'mrz'};
  return {rotate:0,by:'none'};
 });
}

// Locate "dd/mm/yyyy" tokens: 10 glyphs with two slashes at positions 3 and 6.
// Pattern recognition on connected components; no generative model, no network.
function findDates(cv,image,avoid){
 return scope(keep=>{
  const W=image.width,H=image.height;
  const rgba=keep(cv.matFromImageData(image)),gray=keep(new cv.Mat()),bin=keep(new cv.Mat());
  cv.cvtColor(rgba,gray,cv.COLOR_RGBA2GRAY);
  let block=Math.round(H/14)|1;if(block<15)block=15;
  cv.adaptiveThreshold(gray,bin,255,cv.ADAPTIVE_THRESH_GAUSSIAN_C,cv.THRESH_BINARY_INV,block,12);
  const labels=keep(new cv.Mat()),stats=keep(new cv.Mat()),cents=keep(new cv.Mat());
  const n=cv.connectedComponentsWithStats(bin,labels,stats,cents,8,cv.CV_32S);
  const S=stats.data32S,L=labels.data32S,comps=[];
  for(let i=1;i<n;i++){
   const x=S[i*5],y=S[i*5+1],w=S[i*5+2],h=S[i*5+3],a=S[i*5+4];
   if(h<H*0.016||h>H*0.085||w>h*1.4||a<6)continue;
   if(avoid&&x<avoid.x+avoid.w&&x+w>avoid.x&&y<avoid.y+avoid.h&&y+h>avoid.y)continue;
   comps.push({i,x,y,w,h,a,cx:x+w/2,cy:y+h/2});
  }
  const slashScore=c=>{
   if(c.w/c.h<0.18||c.w/c.h>0.8||c.a>c.w*c.h*0.6)return 0;
   let n=0,mx=0,my=0,sxx=0,syy=0,sxy=0;
   for(let y=c.y;y<c.y+c.h;y++)for(let x=c.x;x<c.x+c.w;x++)if(L[y*W+x]===c.i){n++;mx+=x;my+=y;sxx+=x*x;syy+=y*y;sxy+=x*y}
   if(n<5)return 0;
   mx/=n;my/=n;const vx=sxx/n-mx*mx,vy=syy/n-my*my,cxy=sxy/n-mx*my;
   if(vx<=0||vy<=0)return 0;
   return -cxy/Math.sqrt(vx*vy);
  };
  comps.sort((a,b)=>a.cy-b.cy);
  const lines=[];
  for(const c of comps){
   const line=lines.find(l=>Math.abs(l.cy-c.cy)<Math.min(l.h,c.h)*0.45);
   if(line){line.items.push(c);line.cy=(line.cy*(line.items.length-1)+c.cy)/line.items.length;line.h=Math.max(line.h,c.h)}
   else lines.push({cy:c.cy,h:c.h,items:[c]});
  }
  const found=[];
  for(const line of lines){
   const it=line.items.sort((a,b)=>a.x-b.x);
   for(let s=0;s+10<=it.length;s++){
    const g=it.slice(s,s+10),digits=g.filter((_,k)=>k!==2&&k!==5),slashes=[g[2],g[5]];
    const dh=digits.map(d=>d.h).sort((a,b)=>a-b),mh=dh[4];
    if(digits.some(d=>d.h<mh*0.72||d.h>mh*1.3||d.w>mh*1.05||d.w<mh*0.12))continue;
    if(slashes.some(c=>c.h<mh*0.85||c.h>mh*1.6||slashScore(c)<0.62))continue;
    if(digits.some(c=>slashScore(c)>0.9&&c.w/c.h<0.6))continue;
    let ok=true;
    for(let k=1;k<10;k++){const gap=g[k].x-(g[k-1].x+g[k-1].w);if(gap>mh*0.75||gap<-mh*0.35){ok=false;break}}
    if(!ok)continue;
    const x0=Math.min(...g.map(c=>c.x)),y0=Math.min(...g.map(c=>c.y)),x1=Math.max(...g.map(c=>c.x+c.w)),y1=Math.max(...g.map(c=>c.y+c.h));
    const pad=Math.round(mh*0.35);
    const box={x:Math.max(0,x0-pad),y:Math.max(0,y0-pad),w:0,h:0};
    box.w=Math.min(W,x1+pad)-box.x;box.h=Math.min(H,y1+pad)-box.y;
    if(!found.some(f=>Math.abs(f.x-box.x)<mh&&Math.abs(f.y-box.y)<mh))found.push(box);
    s+=9;
   }
  }
  return found.slice(0,4);
 });
}

function overlaps(a,b,margin=0){
 return a.x<b.x+b.w+margin&&a.x+a.w>b.x-margin&&a.y<b.y+b.h+margin&&a.y+a.h>b.y-margin;
}

// Bounded local enhancement inside the given boxes only. Pixels outside every box
// (and the 1 px border of each box) are copied unchanged.
function enhance(cv,image,boxes,avoid){
 const W=image.width,H=image.height,out=new Uint8ClampedArray(image.data);
 const applied=[];
 for(const raw of boxes){
  const b={x:Math.max(0,Math.floor(raw.x)),y:Math.max(0,Math.floor(raw.y))};
  b.w=Math.min(W,Math.ceil(raw.x+raw.w))-b.x;b.h=Math.min(H,Math.ceil(raw.y+raw.h))-b.y;
  if(b.w<8||b.h<8)continue;
  if(b.w*b.h>W*H*0.06||b.h>H*0.14)throw new Error('Vùng tăng nét quá lớn; chỉ chọn dòng ngày.');
  if(avoid&&overlaps(b,avoid,Math.round(Math.max(avoid.w,avoid.h)*0.08)))throw new Error('Vùng tăng nét chạm mã QR; QR phải giữ nguyên.');
  scope(keep=>{
   const roiData=new ImageData(b.w,b.h);
   for(let y=0;y<b.h;y++)roiData.data.set(image.data.subarray(((b.y+y)*W+b.x)*4,((b.y+y)*W+b.x+b.w)*4),y*b.w*4);
   const rgba=keep(cv.matFromImageData(roiData)),gray=keep(new cv.Mat()),blur=keep(new cv.Mat()),eq=keep(new cv.Mat());
   cv.cvtColor(rgba,gray,cv.COLOR_RGBA2GRAY);
   cv.GaussianBlur(gray,blur,new cv.Size(0,0),1.0);
   const clahe=new cv.CLAHE(1.6,new cv.Size(Math.max(1,Math.round(b.w/b.h)),1));
   try{clahe.apply(gray,eq)}finally{clahe.delete()}
   const G=gray.data,B=blur.data,E=eq.data;
   for(let y=1;y<b.h-1;y++)for(let x=1;x<b.w-1;x++){
    const k=y*b.w+x,delta=Math.max(-22,Math.min(22,(G[k]-B[k])*0.7+(E[k]-G[k])*0.35));
    const o=((b.y+y)*W+b.x+x)*4;
    out[o]=image.data[o]+delta;out[o+1]=image.data[o+1]+delta;out[o+2]=image.data[o+2]+delta;
   }
  });
  applied.push(b);
 }
 return {image:new ImageData(out,W,H),applied};
}

function rotate180(image){
 const {width:w,height:h,data:d}=image,out=new Uint8ClampedArray(d.length),px=new Uint32Array(d.buffer,d.byteOffset,w*h),po=new Uint32Array(out.buffer);
 for(let i=0,n=w*h;i<n;i++)po[n-1-i]=px[i];
 return new ImageData(out,w,h);
}

const OPS={
 async init(){const cv=await getCv();return {opencv:(cv.getBuildInformation().match(/OpenCV (\d+\.\d+\.\d+)/)||[])[1]||'unknown',qr:typeof cv.QRCodeDetector==='function'}},
 async detect({image,kind}){const cv=await getCv();return detectQuad(cv,image,{kind})},
 async detectCards({image}){const cv=await getCv();return detectQuad(cv,image,{kind:'card',multiple:true})},
 // Warp, fix 0/180 orientation, measure sharpness, check QR and locate date tokens.
 async scan({image,corners,kind,maxWidth,rotate}){
  const cv=await getCv();
  let {image:card,sourceLongEdge}=warpQuad(cv,image,corners,{kind,maxWidth});
  let qr=await readQr(cv,card);
  let orient={rotate:0,by:'none'};
  if(kind!=='document'){
   orient=typeof rotate==='number'?{rotate,by:'user'}:orientation(cv,card,qr);
   if(orient.rotate===180){card=rotate180(card);if(qr.box)qr.box={x:card.width-qr.box.x-qr.box.w,y:card.height-qr.box.y-qr.box.h,w:qr.box.w,h:qr.box.h}}
  }
  const sharp=scope(keep=>{const m=keep(cv.matFromImageData(card)),g=keep(new cv.Mat());cv.cvtColor(m,g,cv.COLOR_RGBA2GRAY);return sharpness(cv,g,keep)});
  const dates=kind==='document'?[]:findDates(cv,card,qr.box);
  return {image:card,orientation:orient,qr,sharpness:sharp,dates,sourceLongEdge};
 },
 async rotate({image}){return {image:rotate180(image)}},
 async enhance({image,boxes,qrBox,qrHash}){
  const cv=await getCv();
  const res=enhance(cv,image,boxes||[],qrBox);
  const after=qrHash||qrBox?await readQr(cv,res.image):null;
  return {image:res.image,applied:res.applied,qr:after};
 },
 async qr({image}){const cv=await getCv();return readQr(cv,image)},
 async qrName({image}){
  // Local browser decoder, when available; OpenCV remains the offline fallback.
  let decoded=false;
  if(typeof BarcodeDetector==='function'&&typeof OffscreenCanvas==='function'){
   try{
    const canvas=new OffscreenCanvas(image.width,image.height);canvas.getContext('2d').putImageData(image,0,0);
    const hits=await new BarcodeDetector({formats:['qr_code']}).detect(canvas);canvas.width=canvas.height=1;
    for(const hit of hits){decoded=true;const name=qrHolderName(hit.rawValue);if(name)return {decoded:true,name,cccd:String(hit.rawValue).replace(/^\uFEFF/,'').split('|')[0].trim()}}
   }catch{}
  }
  const cv=await getCv(),r=await readQr(cv,image,true);
  if(r.name)return {decoded:true,name:r.name,cccd:r.cccd};
  // Crop a detected QR with a quiet zone, without changing the source image.
  if(r.box&&!r.decoded){
   const b=r.box,pad=Math.ceil(Math.max(b.w,b.h)*.25),x=Math.max(0,b.x-pad),y=Math.max(0,b.y-pad),w=Math.min(image.width-x,b.x+b.w+pad-x),h=Math.min(image.height-y,b.y+b.h+pad-y);
   if(w>8&&h>8){
    const data=new Uint8ClampedArray(w*h*4);
    for(let j=0;j<h;j++)data.set(image.data.subarray(((y+j)*image.width+x)*4,((y+j)*image.width+x+w)*4),j*w*4);
    const crop=await readQr(cv,new ImageData(data,w,h),true);if(crop.name)return {decoded:true,name:crop.name,cccd:crop.cccd};decoded=decoded||crop.decoded;
   }
  }
  return {decoded:decoded||r.decoded,name:''};
 },
 // WASM heap size only (used by the memory-leak test); no document data.
 async stats(){const cv=await getCv();return {heap:cv.HEAPU8.length}}
};

self.onmessage=async e=>{
 const {id,op}=e.data||{};
 try{
  if(!OPS[op])throw new Error('Thao tác không hợp lệ.');
  const result=await OPS[op](e.data);
  const transfer=result&&result.image?[result.image.data.buffer]:[];
  self.postMessage({id,ok:true,result},transfer);
 }catch(err){
  // Error text only; never echo pixel data or decoded document content.
  self.postMessage({id,ok:false,error:String(err&&err.message||err||'Lỗi xử lý ảnh.').slice(0,200)});
 }
};
