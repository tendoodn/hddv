// OpenCV.js 4.12.0, self-hosted single-file WASM distribution.
// No external script or network requests containing customer images.
let loading;
export function loadCv(){
 if(loading)return loading;
 loading=new Promise((resolve,reject)=>{
  let timer,script,settled=false;
  const done=(error,cv)=>{if(settled)return;settled=true;clearTimeout(timer);if(error){script?.remove();reject(error)}else resolve(cv)};
  const ready=cv=>cv&&typeof cv.Mat==='function'&&typeof cv.warpPerspective==='function'&&typeof cv.findContours==='function';
  const poll=()=>{
   if(settled)return;
   const cv=globalThis.cv;
   if(ready(cv)){done(null,cv);return}
   if(cv&&typeof cv.then==='function'){Promise.resolve(cv).then(v=>{if(ready(v))done(null,v);else if(!settled)setTimeout(poll,100)},e=>done(e));return}
   setTimeout(poll,100);
  };
  timer=setTimeout(()=>done(Error('OpenCV.js chưa sẵn sàng.')),20000);
  if(ready(globalThis.cv)){done(null,globalThis.cv);return}
  script=document.createElement('script');script.src='/tp/vendor/opencv-4.12.0.js';script.async=true;
  script.onload=poll;script.onerror=()=>done(Error('Không tải được OpenCV.js.'));
  document.head.append(script)
 }).catch(e=>{loading=undefined;throw e});
 return loading
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function order(p){
 const x=p.reduce((s,a)=>s+a[0],0)/4,y=p.reduce((s,a)=>s+a[1],0)/4;
 const q=p.slice().sort((a,b)=>Math.atan2(a[1]-y,a[0]-x)-Math.atan2(b[1]-y,b[0]-x));
 const k=q.reduce((best,a,i)=>a[0]+a[1]<q[best][0]+q[best][1]?i:best,0);
 return q.slice(k).concat(q.slice(0,k))
}
function free(items){for(const v of items.reverse())v.delete()}
export function detectCard(cv,source){
 const owned=[],keep=v=>(owned.push(v),v);
 try{
  const scale=Math.min(1,960/Math.max(source.width,source.height)),w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
  const probe=document.createElement('canvas');probe.width=w;probe.height=h;probe.getContext('2d').drawImage(source,0,0,w,h);
  const src=keep(cv.imread(probe)),gray=keep(new cv.Mat()),blur=keep(new cv.Mat()),edges=keep(new cv.Mat());
  cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);cv.GaussianBlur(gray,blur,new cv.Size(5,5),0);
  const kernel=keep(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(5,5)));
  let best=[],score=0;
  for(const [low,high] of [[35,105],[65,160],[100,220]]){
   cv.Canny(blur,edges,low,high);cv.morphologyEx(edges,edges,cv.MORPH_CLOSE,kernel);
   const contours=new cv.MatVector(),hierarchy=new cv.Mat();
   try{
    cv.findContours(edges,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
    for(let i=0;i<contours.size();i++){
     const c=contours.get(i),approx=new cv.Mat();
     try{
      const area=Math.abs(cv.contourArea(c)),fraction=area/(w*h);if(fraction<.07||fraction>.98)continue;
      const perimeter=cv.arcLength(c,true);
      for(const epsilon of [.012,.02,.035]){
       cv.approxPolyDP(c,approx,epsilon*perimeter,true);
       if(approx.rows!==4||!cv.isContourConvex(approx))continue;
       const p=order(Array.from({length:4},(_,k)=>[approx.data32S[k*2],approx.data32S[k*2+1]]));
       const a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
       const aspect=Math.max(a,b)/Math.min(a,b);if(aspect<1.15||aspect>2.5)continue;
       const candidate=area*(1-.25*Math.min(1,Math.abs(aspect-85.6/53.98)));
       if(candidate>score){score=candidate;best=p.map(([x,y])=>[x*source.width/w,y*source.height/h])}
       break
      }
     }finally{approx.delete();c.delete()}
    }
   }finally{hierarchy.delete();contours.delete()}
  }
  return best
 }finally{free(owned)}
}
export function warpCard(cv,source,p){
 let a=(dist(p[0],p[1])+dist(p[2],p[3]))/2,b=(dist(p[1],p[2])+dist(p[3],p[0]))/2;
 if(b>a){p=[p[3],p[0],p[1],p[2]];[a,b]=[b,a]}
 const w=Math.max(2,Math.min(1600,Math.round(a))),h=Math.max(2,Math.round(w/(85.6/53.98)));
 const owned=[],keep=v=>(owned.push(v),v);
 try{
  const src=keep(cv.imread(source)),dst=keep(new cv.Mat()),from=keep(cv.matFromArray(4,1,cv.CV_32FC2,p.flat())),to=keep(cv.matFromArray(4,1,cv.CV_32FC2,[0,0,w-1,0,w-1,h-1,0,h-1]));
  const m=keep(cv.getPerspectiveTransform(from,to));
  cv.warpPerspective(src,dst,m,new cv.Size(w,h),cv.INTER_LINEAR,cv.BORDER_REPLICATE,new cv.Scalar());
  const out=document.createElement('canvas');cv.imshow(out,dst);return out
 }finally{free(owned)}
}
export function sharpenDate(cv,c,x,y,w,h){
 const ctx=c.getContext('2d'),original=ctx.getImageData(x,y,w,h),owned=[],keep=v=>(owned.push(v),v);
 try{
  const src=keep(cv.matFromImageData(original)),blur=keep(new cv.Mat());
  cv.GaussianBlur(src,blur,new cv.Size(3,3),.8);
  // Bound correction to +/- 22 levels; leave alpha, ROI border and every outside pixel alone.
  for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++)for(let ch=0;ch<3;ch++){
   const k=(j*w+i)*4+ch,v=src.data[k],d=Math.max(-22,Math.min(22,(v-blur.data[k])*.65));original.data[k]=v+d
  }
  ctx.putImageData(original,x,y)
 }finally{free(owned)}
}
