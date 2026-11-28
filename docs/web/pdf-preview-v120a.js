/* AutoTax V1.1.20a — local PDF viewer; never labels rebuilt PDFs as originals. */
(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const freeOnly=()=>window.AutoTaxTier?.free_only===true||window.AutoTaxPaidReady?.()!==true;
 const syncViewPermissions=()=>{
   const free=freeOnly();
   for(const id of ['downloadInvoicePdfPreview','quickCaptureInvoicePdf']){
     const button=$(id);if(!button)continue;
     button.hidden=free;
     if(free)button.style.setProperty('display','none','important');else button.style.removeProperty('display');
     button.setAttribute('aria-hidden',String(free));
     if(free)button.disabled=true;else if(id==='quickCaptureInvoicePdf'||bytes&&url)button.disabled=false;
   }
 };
 document.addEventListener('autotax-tier-change',syncViewPermissions);
 let generation=0,url='',bytes=null,filename='',captureFilename='',zoom=1,sourceBytes=null;
 const pdfByteAudit={source:'',previewBytes:0,previewMatchesSource:null,
  downloadBytes:0,downloadMatchesPreview:null,sha256:'',verificationBoundary:'before-browser-download'};
 const sameBytes=(a,b)=>{
  if(!(a instanceof Uint8Array)||!(b instanceof Uint8Array)||a.byteLength!==b.byteLength)return false;
  for(let i=0;i<a.byteLength;i++)if(a[i]!==b[i])return false;
  return true;
 };
 window.AutoTaxPdfByteAudit=Object.freeze({getLast:()=>({...pdfByteAudit})});
 const ZOOM_MIN=.4,ZOOM_MAX=5;
 let pdfJsLoader=null;
 async function loadPdfJs(){
  if(pdfJsLoader)return pdfJsLoader;
  const locations=[
   ['https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs'],
   ['https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.mjs',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.mjs'],
   ['https://unpkg.com/pdfjs-dist@6.5.438/legacy/build/pdf.mjs',
    'https://unpkg.com/pdfjs-dist@6.5.438/legacy/build/pdf.worker.mjs']
  ];
  pdfJsLoader=(async()=>{
   let lastError=null;
   for(const [script,worker] of locations){
    try{
     const pdfjs=await import(script);
     pdfjs.GlobalWorkerOptions.workerSrc=worker;
     return pdfjs;
    }catch(error){lastError=error;console.warn('Đổi nguồn hiển thị PDF:',error.message)}
   }
   throw lastError||Error('Không tải được PDF.js.');
  })();
  try{return await pdfJsLoader}
  catch(error){pdfJsLoader=null;throw error}
 }
 function applyZoom(next){
  zoom=Math.max(ZOOM_MIN,Math.min(ZOOM_MAX,Number(next)||1));
  const host=$('invoicePdfCanvasPages');
  host?.querySelectorAll('canvas[data-base-width]').forEach(canvas=>{
   canvas.style.maxWidth='none';
   canvas.style.width=(Number(canvas.dataset.baseWidth)*zoom)+'px';
  });
  const label=$('invoicePdfZoomValue');if(label)label.textContent=Math.round(zoom*100)+'%';
 }
 function fitToViewer(){
  const host=$('invoicePdfCanvasPages');
  if(!host)return;
  const available=Math.max(1,Math.floor(host.clientWidth-8));
  zoom=1;
  host.querySelectorAll('canvas[data-pdf-width]').forEach(canvas=>{
   const width=Math.min(available,1100);
   canvas.dataset.baseWidth=String(width);
   canvas.style.maxWidth='none';
   canvas.style.width=width+'px';
  });
  host.scrollLeft=0;
  const label=$('invoicePdfZoomValue');if(label)label.textContent='100%';
 }
 function syncViewerViewport(){
  const dialog=$('invoicePdfPreviewDialog');if(!dialog)return;
  const vv=window.visualViewport;
  const width=vv?.width||window.innerWidth,height=vv?.height||window.innerHeight;
  const left=vv?.offsetLeft||0,top=vv?.offsetTop||0;
  dialog.style.setProperty('--autotax-pdf-vw',width+'px');
  dialog.style.setProperty('--autotax-pdf-vh',height+'px');
  dialog.style.setProperty('--autotax-pdf-center-x',(left+width/2)+'px');
  dialog.style.setProperty('--autotax-pdf-center-y',(top+height/2)+'px');
 }
 async function copyText(value){
  const text=String(value||'').trim();if(!text)return false;
  try{await navigator.clipboard.writeText(text);return true}catch{}
  try{
   const area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');
   area.style.cssText='position:fixed;left:-9999px;top:-9999px';document.body.append(area);
   area.select();const ok=document.execCommand('copy');area.remove();return ok;
  }catch{return false}
 }
 function renderInvoiceTitle(row){
  const title=$('invoicePdfPreviewTitle');if(!title)return;
  const symbol=String(row?.khhdon||'').trim(),number=String(row?.shdon||'').trim();
  const suffix=[symbol,number?('Số '+number):''].filter(Boolean).join(' · ');
  title.textContent='Thông tin hóa đơn'+(suffix?' · '+suffix:'');
 }
 function renderMeta(meta,row,detail){
  if(!meta)return;
  const mst=String(detail?.head?.nbmst||row?.nbmst||'').trim();
  const warning=document.createElement('strong');warning.className='invoice-pdf-rebuilt-warning';warning.textContent='Đây là bản dựng';
  const seller=document.createElement('span');seller.className='invoice-pdf-seller-mst';seller.textContent=mst?'MST người bán: '+mst:'MST người bán: —';
  const copy=document.createElement('button');copy.type='button';copy.className='invoice-pdf-copy-mst';copy.textContent='Sao chép';copy.disabled=!mst;
  copy.addEventListener('click',async()=>{
   if(!mst)return;
   const ok=await copyText(mst);copy.textContent=ok?'Đã sao chép':'Không sao chép được';
   setTimeout(()=>{if(copy.isConnected)copy.textContent='Sao chép'},1400);
  });
  meta.replaceChildren(warning,document.createTextNode(' · '),seller,copy);
 }
 function clear(){
  generation++;
  document.body?.classList.remove('autotax-pdf-open');
  const frame=$('invoicePdfPreviewFrame');
  if(frame){frame.removeAttribute('src');frame.hidden=true}
  const canvasHost=$('invoicePdfCanvasPages');if(canvasHost){canvasHost.replaceChildren();canvasHost.hidden=true}
  if(url)URL.revokeObjectURL(url);
  url='';bytes=null;sourceBytes=null;filename='';captureFilename='';zoom=1;applyZoom(1);
  Object.assign(pdfByteAudit,{source:'',previewBytes:0,previewMatchesSource:null,
   downloadBytes:0,downloadMatchesPreview:null,sha256:''});
  const download=$('downloadInvoicePdfPreview');if(download)download.disabled=true;
 }
 async function open(row,source=null){
  const dialog=$('invoicePdfPreviewDialog'),frame=$('invoicePdfPreviewFrame');
  const status=$('invoicePdfPreviewStatus'),download=$('downloadInvoicePdfPreview');
  const meta=$('invoicePdfPreviewMeta');
  if(!dialog||!frame||!status||!download||!meta||!row)return;
  const sourceMode=source?.bytes instanceof Uint8Array;
  clear();
  const request=++generation;
  status.hidden=false;status.textContent=sourceMode?'Đang mở tệp PDF nguồn…':'Đang dựng bản thể hiện PDF…';
  renderInvoiceTitle(row);
  if(sourceMode){
   const heading=$('invoicePdfPreviewTitle');
   if(heading)heading.textContent=String(source.title||'Xem PDF nguồn');
   meta.textContent=String(source.label||'Tệp PDF nguồn, chưa tự xác minh chữ ký số.');
  }else renderMeta(meta,row,null);
  document.body?.classList.add('autotax-pdf-open');
  syncViewerViewport();
  if(!dialog.open)dialog.showModal();
  syncViewerViewport();
  try{
   let detail=null,output;
   if(sourceMode){
    if(source.bytes.byteLength>12*1024*1024)throw Error('PDF nguồn vượt 12 MB.');
    // Copy the exact received PDF bytes; never reconstruct or alter its pages.
    output=new Uint8Array(source.bytes);
    sourceBytes=source.bytes;
    pdfByteAudit.source=String(source.label||'PDF nguồn').slice(0,120);
    pdfByteAudit.previewBytes=output.byteLength;
    pdfByteAudit.previewMatchesSource=sameBytes(sourceBytes,output);
    if(!pdfByteAudit.previewMatchesSource)throw Error('Byte PDF nguồn khác bản xem trước.');
   }else{
    const app=window.WebInvoiceApp;
    if(!app?.fetchDetail||!window.Pdf?.buildInvoicePdf)throw Error('Bộ dựng PDF chưa khởi tạo.');
    detail=await app.fetchDetail(row);
    if(request!==generation||!dialog.open)return;
    const lookup=window.HDDT?.originalLookup?.(row,detail?.head)||{};
    output=await window.Pdf.buildInvoicePdf(row,detail,lookup);
   }
   if(request!==generation||!dialog.open)return;
   if(!(output instanceof Uint8Array)||output.length<5||
    String.fromCharCode(...output.subarray(0,5))!=='%PDF-')
    throw Error('Không dựng được bản PDF hợp lệ.');
   bytes=output;
   if(sourceMode&&globalThis.crypto?.subtle?.digest){
    const reportRequest=request;
    void globalThis.crypto.subtle.digest('SHA-256',bytes).then(hash=>{
     if(reportRequest===generation)pdfByteAudit.sha256=[...new Uint8Array(hash)]
      .map(n=>n.toString(16).padStart(2,'0')).join('');
    }).catch(()=>{});
   }
   const sourceFile=String(source?.filename||'PDF_nguon.pdf').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,180);
   let canonicalPdf='',canonicalPng='';
   try{
    canonicalPdf=window.AutoTaxPdfNames.name(row,detail?.head||{},sourceMode&&source?.sourceOriginal===true?'goc':'dung_lai');
    canonicalPng=window.AutoTaxPdfNames.pngName(row,detail?.head||{});
   }catch{}
   filename=sourceMode?(canonicalPdf&&source?.sourceOriginal===true?canonicalPdf:sourceFile):
    canonicalPdf||sourceFile;
   captureFilename=canonicalPng||'hoa_don_PNG_Dung_Lai.png';
   url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
   // Mobile Chromium frequently has no PDF iframe plugin. Render every page
   // with PDF.js onto HTML canvas so it also works in Android browsers.
   const canvasHost=$('invoicePdfCanvasPages');
   if(!canvasHost)throw Error('Chưa tải được bộ xem PDF.');
   canvasHost.replaceChildren();canvasHost.hidden=false;
   frame.hidden=true;
   status.textContent='Đang hiển thị PDF trực tiếp…';
   try{
    // Do not rely on Android's missing built-in PDF plug-in. Render PDF
    // pixels with Mozilla PDF.js as canvas inside the current page.
    const pdfjs=await loadPdfJs();
    const doc=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true}).promise;
    for(let n=1;n<=doc.numPages;n++){
      if(request!==generation||!dialog.open)break;
      const page=await doc.getPage(n);
      const viewport=page.getViewport({scale:1});
      const width=Math.max(1,Math.min(canvasHost.clientWidth||window.innerWidth-30,1100));
      const renderScale=width/viewport.width;
      const scaled=page.getViewport({scale:renderScale});
      // V1.2.2: render sharper text while keeping a per-page memory ceiling.
      const coarse=window.matchMedia?.('(pointer:coarse)').matches;
      const pixelBudget=coarse?10000000:16000000;
      const pixelRatio=Math.max(1,Math.min(window.devicePixelRatio||1,coarse?2.4:3,
        Math.sqrt(pixelBudget/Math.max(1,scaled.width*scaled.height))));
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(scaled.width*pixelRatio);
      canvas.height=Math.ceil(scaled.height*pixelRatio);
      canvas.dataset.pdfWidth=String(viewport.width);
      canvas.dataset.baseWidth=String(scaled.width);
      canvas.style.maxWidth='none';
      canvas.style.width=(scaled.width*zoom)+'px';canvas.style.height='auto';
      canvas.setAttribute('aria-label','Trang PDF '+n);
      canvasHost.append(canvas);
      const ctx=canvas.getContext('2d',{alpha:false});
      await page.render({canvasContext:ctx,viewport:scaled,transform:
        [pixelRatio,0,0,pixelRatio,0,0]}).promise;
      page.cleanup();
    }
    if(request===generation){
     // At 100%, always fit the PDF to the current viewer width. This also
     // makes orientation changes/resizes adapt to the user's screen ratio.
     fitToViewer();
     doc.cleanup?.();
     status.hidden=true;
    }
   }catch(pdfError){
    // On mobile do NOT show a native PDF iframe: it asks users to install a
    // plugin even though a PDF blob is already available for download.
    canvasHost.hidden=true;
    const mobile=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||
      window.matchMedia('(pointer:coarse)').matches;
    if(!mobile&&!freeOnly()){frame.src=url+'#view=FitH';frame.hidden=false;}
    else{frame.removeAttribute('src');frame.hidden=true;}
    status.hidden=false;
    status.textContent=freeOnly()?'Không tải được bộ xem PDF. Vui lòng thử lại.':mobile?
      'Chế độ xem PDF chưa tải được. Bạn có thể bấm “Tải PDF” để xem bằng trình đọc tệp trên điện thoại, không cần cài plugin.' :
      'Bộ xem PDF trực tiếp chưa tải được; đang thử bộ xem tích hợp hoặc tải PDF phía trên.';
    console.warn('PDF.js preview unavailable:',pdfError);
   }
   download.disabled=freeOnly();
    syncViewPermissions();
    if(!sourceMode)renderMeta(meta,row,detail);
  }catch(error){
   if(request===generation&&dialog.open){
    status.textContent='Không xem được PDF: '+(error.message||String(error));
    status.hidden=false;
   }
  }
 }
 function init(){
  const dialog=$('invoicePdfPreviewDialog'),close=$('closeInvoicePdfPreview');
  const download=$('downloadInvoicePdfPreview');if(!dialog||!close||!download)return;
  const canvasHost=$('invoicePdfCanvasPages');
  // Always show an explicit text action; old cached builds used a narrow "×" button.
  close.textContent='Đóng';
  close.setAttribute('aria-label','Đóng trình xem PDF');
  const actions=dialog.querySelector('.invoice-pdf-actions,.invoice-pdf-buttons')||close.parentElement;
  if(actions&&!$('quickCaptureInvoicePdf')){
   const capture=document.createElement('button');
   capture.id='quickCaptureInvoicePdf';capture.type='button';capture.textContent='Chụp Nhanh';
   capture.setAttribute('aria-label','Chụp toàn bộ hóa đơn thành một ảnh dài');
   actions.insertBefore(capture,close);
    syncViewPermissions();
    capture.addEventListener('click',async()=>{
     if(freeOnly())return;
    const pages=[...canvasHost?.querySelectorAll('canvas[data-base-width]')||[]];
    if(!pages.length)return;
    capture.disabled=true;
    const status=$('invoicePdfPreviewStatus');
    if(status){status.hidden=false;status.textContent='Đang chụp toàn bộ hóa đơn…'}
    try{
     const sourceMax=Math.max(...pages.map(p=>p.width||1));
     const coarse=window.matchMedia?.('(pointer:coarse)').matches;
     let targetWidth=Math.min(coarse?1200:1600,sourceMax);
     const gap=0;
     const projected=()=>pages.reduce((sum,p)=>sum+Math.max(1,Math.round(p.height*targetWidth/(p.width||1))),0)+gap*(pages.length-1);
     let totalHeight=projected();
     const maxHeight=coarse?22000:28000,maxArea=coarse?32000000:60000000;
     let factor=Math.min(1,maxHeight/Math.max(1,totalHeight),Math.sqrt(maxArea/Math.max(1,targetWidth*totalHeight)));
     if(factor<1){targetWidth=Math.max(320,Math.floor(targetWidth*factor));totalHeight=projected()}
     const shot=document.createElement('canvas');shot.width=Math.round(targetWidth);shot.height=Math.max(1,totalHeight);
     const ctx=shot.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,shot.width,shot.height);
     let y=0;
     for(let i=0;i<pages.length;i++){
      const page=pages[i],h=Math.max(1,Math.round(page.height*shot.width/(page.width||1)));
      ctx.drawImage(page,0,0,page.width,page.height,0,y,shot.width,h);
      y+=h;
      if(i<pages.length-1&&gap){ctx.fillStyle='#fff';ctx.fillRect(0,y,shot.width,gap);y+=gap}
     }
     const blob=await new Promise(resolve=>shot.toBlob(resolve,'image/png',.94));
     if(!blob)throw Error('Không tạo được ảnh chụp.');
     const pictureName=captureFilename;
     if(window.AutoTaxNativeDownloads?.isAvailable){
      await window.AutoTaxNativeDownloads.saveBlob(pictureName,blob,'image/png');
     }else{
      const href=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=href;a.download=pictureName;
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1500);
     }
     if(status){status.textContent='Đã chụp '+pages.length+' trang hóa đơn thành một ảnh dài.';setTimeout(()=>{if(status.textContent.startsWith('Đã chụp'))status.hidden=true},1800)}
    }catch(error){
     if(status){status.hidden=false;status.textContent='Không chụp được hóa đơn: '+(error.message||String(error))}
    }finally{capture.disabled=false}
   });
  }
  if(actions&&!$('invoicePdfZoomOut')){
   const group=document.createElement('span');group.className='invoice-pdf-zoom';
   group.innerHTML='<button id="invoicePdfZoomOut" type="button" aria-label="Thu nhỏ PDF">−</button><output id="invoicePdfZoomValue" aria-live="polite">100%</output><button id="invoicePdfZoomIn" type="button" aria-label="Phóng to PDF">+</button><button id="invoicePdfZoomReset" type="button">Vừa trang</button>';
   actions.insertBefore(group,download);
   $('invoicePdfZoomOut').addEventListener('click',()=>applyZoom(zoom-.2));
   $('invoicePdfZoomIn').addEventListener('click',()=>applyZoom(zoom+.2));
   $('invoicePdfZoomReset').addEventListener('click',fitToViewer);
  }
  // PDF-only touch gestures: two fingers zoom; one finger pans its document.
  // The dialog and the underlying Web/PWA page retain their fixed dimensions.
  if(canvasHost&&!canvasHost.dataset.pinchReady){
   canvasHost.dataset.pinchReady='1';
   let pinch=null,pan=null;
   const distance=t=>Math.hypot(t[1].clientX-t[0].clientX,t[1].clientY-t[0].clientY);
   const midpoint=t=>({x:(t[0].clientX+t[1].clientX)/2,y:(t[0].clientY+t[1].clientY)/2});
   const beginPan=t=>{pan={x:t.clientX,y:t.clientY,left:canvasHost.scrollLeft,top:canvasHost.scrollTop}};
   const beginPinch=t=>{
    const p=midpoint(t),rect=canvasHost.getBoundingClientRect();
    pan=null;
    pinch={dist:Math.max(1,distance(t)),initialZoom:zoom,
     x:(canvasHost.scrollLeft+p.x-rect.left)/Math.max(.01,zoom),
     y:(canvasHost.scrollTop+p.y-rect.top)/Math.max(.01,zoom)};
   };
   canvasHost.addEventListener('touchstart',event=>{
    if(event.touches.length>=2)beginPinch(event.touches);
    else if(event.touches.length===1&&!pinch)beginPan(event.touches[0]);
    if(event.cancelable)event.preventDefault();
    event.stopPropagation();
   },{passive:false});
   canvasHost.addEventListener('touchmove',event=>{
    if(event.touches.length>=2){
     if(!pinch)beginPinch(event.touches);
     applyZoom(pinch.initialZoom*distance(event.touches)/pinch.dist);
     const rect=canvasHost.getBoundingClientRect(),p=midpoint(event.touches);
     canvasHost.scrollLeft=Math.max(0,pinch.x*zoom-(p.x-rect.left));
     canvasHost.scrollTop=Math.max(0,pinch.y*zoom-(p.y-rect.top));
    }else if(event.touches.length===1){
     if(pinch){pinch=null;beginPan(event.touches[0])}
     if(!pan)beginPan(event.touches[0]);
     canvasHost.scrollLeft=pan.left+pan.x-event.touches[0].clientX;
     canvasHost.scrollTop=pan.top+pan.y-event.touches[0].clientY;
    }
    if(event.cancelable)event.preventDefault();
    event.stopPropagation();
   },{passive:false});
   const endTouch=event=>{
    if(event.touches?.length>=2)beginPinch(event.touches);
    else{
     pinch=null;
     if(event.touches?.length===1)beginPan(event.touches[0]);
     else pan=null;
    }
    event.stopPropagation();
   };
   canvasHost.addEventListener('touchend',endTouch,{passive:false});
   canvasHost.addEventListener('touchcancel',endTouch,{passive:false});
   let gestureStartZoom=1;
   canvasHost.addEventListener('gesturestart',event=>{
    gestureStartZoom=zoom;event.preventDefault();event.stopPropagation();
   },{passive:false});
   canvasHost.addEventListener('gesturechange',event=>{
    applyZoom(gestureStartZoom*(Number(event.scale)||1));
    event.preventDefault();event.stopPropagation();
   },{passive:false});
   canvasHost.addEventListener('gestureend',event=>{
    event.preventDefault();event.stopPropagation();
   },{passive:false});
   // Desktop wheel scrolls; never changes PDF or browser zoom inside the viewer.
   canvasHost.addEventListener('wheel',event=>{
    if(event.ctrlKey&&window.matchMedia('(pointer:fine)').matches){
     event.preventDefault();event.stopPropagation();
     if(event.shiftKey)canvasHost.scrollLeft+=event.deltaY;else canvasHost.scrollTop+=event.deltaY;
    }
   },{passive:false});
   // Mouse drag uses the same scroll viewport as the existing touch gestures.
   let drag=null;
   const stopDrag=event=>{if(drag&&(!event||event.pointerId===drag.id)){drag=null;canvasHost.style.cursor='grab'}};
   canvasHost.style.cursor='grab';
   canvasHost.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0||!event.target.closest('canvas'))return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:canvasHost.scrollLeft,top:canvasHost.scrollTop};
    canvasHost.setPointerCapture(event.pointerId);canvasHost.style.cursor='grabbing';event.preventDefault();
   });
   canvasHost.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    if(!(event.buttons&1)){stopDrag(event);return}
    canvasHost.scrollLeft=drag.left+drag.x-event.clientX;canvasHost.scrollTop=drag.top+drag.y-event.clientY;event.preventDefault();
   });
   for(const name of ['pointerup','pointercancel','lostpointercapture'])canvasHost.addEventListener(name,stopDrag);

  }
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',clear);
  download.addEventListener('click',async()=>{
    if(freeOnly())return;
    if(!bytes||!url)return;
   if(sourceBytes){
    pdfByteAudit.downloadBytes=bytes.byteLength;
    pdfByteAudit.downloadMatchesPreview=sameBytes(sourceBytes,bytes);
    if(!pdfByteAudit.downloadMatchesPreview){
     const status=$('invoicePdfPreviewStatus');
     if(status){status.hidden=false;status.textContent='PDF đã thay đổi so với bản xem trước, từ chối tải.'}
     return;
    }
   }
   if(window.AutoTaxNativeDownloads?.isAvailable){
    download.disabled=true;
    try{
     await window.AutoTaxNativeDownloads.saveBlob(filename||'hoa_don.pdf',
      new Blob([bytes],{type:'application/pdf'}),'application/pdf');
    }catch(error){
     const status=$('invoicePdfPreviewStatus');
     if(status){status.hidden=false;status.textContent='Không tải được PDF: '+(error.message||String(error))}
    }finally{download.disabled=false}
    return;
   }
   const a=document.createElement('a');a.href=url;a.download=filename;
   document.body.append(a);a.click();a.remove();
  });
  let resizeTimer=0;
  syncViewerViewport();
  window.visualViewport?.addEventListener('resize',syncViewerViewport,{passive:true});
  window.visualViewport?.addEventListener('scroll',syncViewerViewport,{passive:true});
  window.addEventListener('resize',()=>{syncViewerViewport();
   clearTimeout(resizeTimer);
   resizeTimer=setTimeout(()=>{
    if(zoom!==1||!canvasHost||canvasHost.hidden)return;
    fitToViewer();
   },80);
  },{passive:true});
  window.addEventListener('pagehide',clear);
 }
 window.WebPdfPreview={open,openSource:(row,pdfBytes,options={})=>open(row,{...options,bytes:pdfBytes})};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
 else init();
})();