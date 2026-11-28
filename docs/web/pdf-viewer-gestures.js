/* Canonical AutoTax PDF gestures. Shared by Web, Add-on and HĐĐT Mini. */
(()=>{'use strict';
 const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
 const distance=(a,b)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
 const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
 function mount(viewport,{getScale,setScale,enabled=()=>true,stage=()=>viewport.firstElementChild,min=.1,max=5}={}){
  const pointers=new Map(),listeners=[];let base=null,disposed=false;
  const listen=(name,fn,opt)=>{viewport.addEventListener(name,fn,opt);listeners.push([name,fn,opt])};
  const relative=p=>{const r=viewport.getBoundingClientRect();return{x:p.x-r.left-viewport.clientLeft,y:p.y-r.top-viewport.clientTop}};
  const origin=()=>{const s=stage(),v=viewport.getBoundingClientRect(),r=s?.getBoundingClientRect();return r?{x:r.left-v.left-viewport.clientLeft+viewport.scrollLeft,y:r.top-v.top-viewport.clientTop+viewport.scrollTop}:{x:0,y:0}};
  const snapshot=p=>{const l=relative(p),o=origin(),s=Math.max(.001,getScale());return{x:(viewport.scrollLeft+l.x-o.x)/s,y:(viewport.scrollTop+l.y-o.y)/s,scale:s}};
  function zoom(scale,p,anchor=snapshot(p)){
   if(!enabled()||disposed)return;
   setScale(clamp(scale,min,max));
   const actual=getScale(),l=relative(p),o=origin();
   viewport.scrollLeft=o.x+anchor.x*actual-l.x;viewport.scrollTop=o.y+anchor.y*actual-l.y;
  }
  function rebase(){const a=[...pointers.values()];if(a.length>=2){const p=midpoint(a[0],a[1]);base={kind:'pinch',dist:distance(a[0],a[1]),anchor:snapshot(p)}}else if(a.length===1){base={kind:'pan',p:{...a[0]},left:viewport.scrollLeft,top:viewport.scrollTop}}else base=null;viewport.classList.toggle('is-dragging',a.length>0)}
  function reset(){const ids=[...pointers.keys()];pointers.clear();base=null;viewport.classList.remove('is-dragging');for(const id of ids)if(viewport.hasPointerCapture?.(id))try{viewport.releasePointerCapture(id)}catch{}}
  listen('pointerdown',e=>{if(!enabled()||disposed||e.pointerType!=='touch'&&(e.button!==0||!e.isPrimary)||e.target.closest?.('button,a,input,select,textarea'))return;const r=relative({x:e.clientX,y:e.clientY});if(r.x>=viewport.clientWidth||r.y>=viewport.clientHeight||r.x<0||r.y<0)return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});try{viewport.setPointerCapture(e.pointerId)}catch{}rebase()});
  listen('pointermove',e=>{if(!pointers.has(e.pointerId))return;if(!enabled()||e.pointerType==='mouse'&&!(e.buttons&1)){reset();return}e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const a=[...pointers.values()];if(a.length>=2&&base?.kind==='pinch'){zoom(base.anchor.scale*distance(a[0],a[1])/base.dist,midpoint(a[0],a[1]),base.anchor)}else if(a.length===1&&base?.kind==='pan'){viewport.scrollLeft=base.left+base.p.x-a[0].x;viewport.scrollTop=base.top+base.p.y-a[0].y}});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(event,e=>{if(!pointers.delete(e.pointerId))return;rebase()});
  listen('wheel',e=>{if(!enabled()||disposed||!Number.isFinite(e.deltaY)||!e.deltaY||e.target.closest?.('button,a,input,select,textarea'))return;if(e.shiftKey&&!e.ctrlKey){e.preventDefault();viewport.scrollLeft+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?viewport.clientWidth:1);return}e.preventDefault();e.stopPropagation();const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?viewport.clientHeight:1);zoom(getScale()*Math.exp(-clamp(dy,-600,600)*.0025),{x:e.clientX,y:e.clientY})},{passive:false});
  // Native touch and browser/page zoom are suppressed only in this PDF viewport.
  viewport.classList.add('autotax-pdf-gestures');
  return Object.freeze({zoom,reset,dispose(){reset();disposed=true;for(const [n,f,o] of listeners)viewport.removeEventListener(n,f,o);viewport.classList.remove('autotax-pdf-gestures')}})
 }
 globalThis.AutoTaxPdfGestures=Object.freeze({mount});
})();
