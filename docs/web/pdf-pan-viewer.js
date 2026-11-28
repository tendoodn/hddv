/* AutoTax canonical PDF.js viewer: Web, Add-on, HĐĐT Mini. No changes to PDF bytes. */
(()=>{'use strict';
 const root=new URL('./',document.currentScript.src);
 const vendor=new URL(root.protocol==='chrome-extension:'?'vendor/pdfjs-4.6.82/':'../tp/vendor/pdfjs-4.6.82/',root);
 let engine;
 async function load(){return engine||=(import(new URL('pdf.mjs',vendor).href).then(pdf=>{pdf.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.mjs',vendor).href;return pdf}).catch(e=>{engine=null;throw e}))}
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 function mount({viewport,stage,frame=stage,output,onError=()=>{}}){
  let task=null,doc=null,pages=[],scale=1,fitting=true,seq=0,revision=0,timer=0,active=null,pending=Promise.resolve(),settle=null,disposed=false;
  viewport.classList.add('autotax-pdf-pan-viewport');stage.classList.add('autotax-pdf-pan-stage');frame.classList.add('autotax-pdf-canvas-pages');
  viewport.tabIndex=0;viewport.style.setProperty('touch-action','none','important');viewport.style.setProperty('overflow','auto','important');
  stage.style.cssText+=';box-sizing:border-box;max-width:none;min-width:0;margin-inline:auto;display:block;flex:none';
  const fitScale=()=>Math.min(1,Math.max(1,viewport.clientWidth-8)/Math.max(1,...pages.map(p=>p.width)),Math.max(1,viewport.clientHeight-8)/Math.max(1,...pages.map(p=>p.height)));
  function layout(){stage.style.width=Math.ceil(Math.max(1,...pages.map(p=>p.width*scale)))+'px';
   for(const p of pages){p.slot.style.width=(p.width*scale)+'px';p.slot.style.height=(p.height*scale)+'px';p.slot.dataset.baseWidth=String(p.width)}
   if(output)output.textContent=fitting?'Vừa trang':Math.round(scale*100)+'%'}
  function cancel(){revision++;clearTimeout(timer);settle?.(false);settle=null;active?.cancel();active=null}
  async function render(id,rev){
   const coarse=matchMedia('(pointer:coarse)').matches,budget=coarse?24000000:48000000;
   const area=pages.reduce((n,p)=>n+p.width*p.height*scale*scale,0),target=scale;
   const ratio=Math.min(devicePixelRatio||1,3,Math.sqrt(budget/Math.max(1,area)));
   for(const p of pages){
    if(id!==seq||rev!==revision)return false;
    const page=p.page,v=page.getViewport({scale:target*96/72}),r=Math.min(ratio,8192/Math.max(v.width,v.height),Math.sqrt(16000000/Math.max(1,v.width*v.height)));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(v.width*r));canvas.height=Math.max(1,Math.ceil(v.height*r));
    canvas.dataset.baseWidth=String(p.width);canvas.style.cssText='display:block;width:100%;height:100%;max-width:none!important;margin:0!important;background:white';
    canvas.setAttribute('aria-label','Trang PDF '+page.pageNumber);
    const job=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:v,transform:[r,0,0,r,0,0]});active=job;
    try{await job.promise}catch(e){if(id!==seq||rev!==revision||e.name==='RenderingCancelledException')return false;throw e}
    finally{if(active===job)active=null}
    if(id!==seq||rev!==revision)return false;
    p.slot.replaceChildren(canvas);
   }return true;
  }
  function queue(immediate=false){cancel();const id=seq,rev=revision;
   pending=new Promise((resolve,reject)=>{settle=resolve;const run=()=>{settle=null;render(id,rev).then(resolve,reject)};if(immediate)run();else timer=setTimeout(run,100)});
   pending.catch(e=>{if(id===seq&&rev===revision)onError(e)});return pending}
  function setScale(n){if(!pages.length)return;fitting=false;scale=clamp(n,.1,5);layout();queue()}
  const gestures=globalThis.AutoTaxPdfGestures.mount(viewport,{getScale:()=>scale,setScale,enabled:()=>!disposed&&pages.length>0,stage:()=>stage,min:.1,max:5});
  function fit(){if(!pages.length)return;fitting=true;scale=fitScale();layout();viewport.scrollLeft=viewport.scrollTop=0;queue()}
  const obs=new ResizeObserver(()=>{if(fitting&&pages.length&&viewport.clientWidth&&viewport.clientHeight){const next=fitScale();if(Math.abs(next-scale)>.002){scale=next;layout();queue()}}});obs.observe(viewport);
  function clear(){seq++;cancel();gestures.reset();const old=task;task=null;doc=null;pages=[];frame.replaceChildren();scale=1;fitting=true;stage.style.width='0px';viewport.scrollLeft=viewport.scrollTop=0;if(output)output.textContent='Vừa trang';if(old)void old.destroy().catch(()=>{})}
  async function open(_url,bytes){
   clear();const id=seq;if(!(bytes instanceof Uint8Array)||bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('PDF không hợp lệ.');
   const pdf=await load();if(id!==seq||disposed)return false;
   const current=pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:true});task=current;
   const loaded=await current.promise;if(id!==seq)return false;doc=loaded;
   const list=[];for(let n=1;n<=doc.numPages;n++){const page=await loaded.getPage(n);if(id!==seq)return false;const v=page.getViewport({scale:96/72});
    const slot=document.createElement('div');slot.className='autotax-pdf-page-slot';slot.style.cssText='display:block;max-width:none;margin:0 auto 8px;background:white;overflow:hidden;flex:none';list.push({page,width:v.width,height:v.height,slot})}
   if(id!==seq)return false;pages=list;frame.replaceChildren(...pages.map(p=>p.slot));scale=fitScale();layout();
   await queue(true);if(id!==seq)return false;await ready();return id===seq;
  }
  async function ready(){let p;do{p=pending;await p}while(p!==pending);return pages.every(x=>!!x.slot.firstElementChild)}
  return Object.freeze({open,clear,fit,ready,getScale:()=>scale,isFit:()=>fitting,change(delta){if(!pages.length)return;const r=viewport.getBoundingClientRect();gestures.zoom(scale+delta/100,{x:r.left+viewport.clientWidth/2,y:r.top+viewport.clientHeight/2})},dispose(){clear();disposed=true;gestures.dispose();obs.disconnect()}});
 }
 globalThis.AutoTaxPdfPan=Object.freeze({mount});
})();
