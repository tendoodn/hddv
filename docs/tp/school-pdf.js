import {autoCropDocument,cropDocument,compressUploadedPdf,pdfFileName} from '/tp/comparison.js?v=mysign34';
const ROOT='/tp/vendor/pdfjs-4.6.82/';
const LIMIT=30;
let libraryLoading;
async function pdfLib(){
 if(window.PDFLib?.PDFDocument)return window.PDFLib;
 if(!libraryLoading)libraryLoading=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='/tp/vendor/pdf-lib-1.17.1/pdf-lib.min.js';
  script.onload=()=>window.PDFLib?.PDFDocument?resolve(window.PDFLib):reject(Error('Không tải được thư viện PDF.'));
  script.onerror=()=>reject(Error('Không tải được thư viện PDF.'));document.head.append(script);
 }).catch(e=>{libraryLoading=null;throw e});
 return libraryLoading;
}
async function openPdf(blob){
 const lib=await import(ROOT+'pdf.mjs');lib.GlobalWorkerOptions.workerSrc=ROOT+'pdf.worker.mjs';
 return lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true});
}
function canvasBlob(c){return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Không tạo được ảnh.')),'image/png'))}
async function renderPage(doc,index,max){
 const page=await doc.getPage(index+1),v0=page.getViewport({scale:1}),v=page.getViewport({scale:Math.min(2,max/Math.max(v0.width,v0.height))});
 const c=document.createElement('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);
 try{await page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:v}).promise;return c}finally{page.cleanup()}
}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e}
function btn(text,cls='btn'){const e=el('button',cls,text);e.type='button';return e}
async function signedPdf(blob){
 const raw=new TextDecoder('latin1').decode(await blob.arrayBuffer());if(/\/ByteRange\s*\[|\/Type\s*\/Sig\b/.test(raw))return true;
 const task=await openPdf(blob);try{const doc=await task.promise;const fields=await doc.getFieldObjects();return Object.values(fields||{}).flat().some(f=>f.type==='signature')}finally{await task.destroy()}
}
async function imageBytes(blob){
 const bmp=await createImageBitmap(blob),c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bmp,0,0);bmp.close();
 try{return new Uint8Array(await (await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Không tạo được ảnh.')),'image/jpeg',.92))).arrayBuffer())}finally{c.width=c.height=0}
}
export async function buildSchoolPdf(pages,onProgress){
 if(!pages.length)throw Error('Chưa có tờ nào.');
 const sources=[...new Set(pages.filter(p=>p.source).map(p=>p.source))];
 const only=pages[0].source;
 if(only&&pages.every((p,i)=>p.source===only&&p.index===i)&&pages.length===pages[0].total)return compressUploadedPdf(only,onProgress);
 for(const source of sources)if(await signedPdf(source))throw Error('Không ghép, xóa hoặc đổi thứ tự trang PDF đã ký số. Hãy lưu tệp đó riêng nguyên bản.');
 const lib=await pdfLib(),out=await lib.PDFDocument.create(),opened=new Map();
 for(const [i,p] of pages.entries()){
  onProgress?.('Đang tạo PDF '+(i+1)+'/'+pages.length);
  if(p.source){let src=opened.get(p.source);if(!src){src=await lib.PDFDocument.load(await p.source.arrayBuffer());opened.set(p.source,src)}const [page]=await out.copyPages(src,[p.index]);out.addPage(page);continue}
  const img=await out.embedJpg(await imageBytes(p.file)),landscape=img.width>img.height;
  const w=landscape?841.89:595.28,h=landscape?595.28:841.89,k=Math.min((w-12)/img.width,(h-12)/img.height);
  const page=out.addPage([w,h]);page.drawImage(img,{x:(w-img.width*k)/2,y:(h-img.height*k)/2,width:img.width*k,height:img.height*k});
 }
 return compressUploadedPdf(new Blob([await out.save({useObjectStreams:true})],{type:'application/pdf'}),onProgress);
}
function shell(title){
 const d=el('dialog','school-dialog'),section=el('section'),header=el('header','dialog-top'),heading=el('h2','',title),body=el('div','school-scroll'),footer=el('footer','dialog-actions');header.append(heading);section.append(header,body,footer);d.append(section);document.body.append(d);return {d,header,body,footer};
}
export function createSchoolPdfWorkspace({documents,toast,fail,valid}){
 let active=null;
 function close(){if(active?.open)active.close()}
 async function edit({id,kind,name,label}){
  if(active?.open)return;
  const {d,header,body,footer}=shell('Tải lên giấy tờ · '+label),grid=el('div','school-page-grid'),status=el('p','small-note'),add=btn('+ Thêm tờ','school-page-add'),save=btn('Lưu','btn primary'),exit=btn('Đóng','btn ghost'),input=el('input');
  input.type='file';input.accept='application/pdf,.pdf,image/jpeg,image/png,image/webp';input.multiple=true;input.hidden=true;header.append(status);body.append(grid,input);footer.append(save,exit);
  let pages=[],busy=false,disposed=false,controller=new AbortController();const urls=new Set();
  const makeUrl=b=>{const url=URL.createObjectURL(b);urls.add(url);return url};
  function render(){
   grid.replaceChildren();
   pages.forEach((p,i)=>{const card=el('div','school-page-card'),img=el('img');img.src=p.url;img.loading='lazy';img.decoding='async';img.alt='Tờ '+(i+1);const info=el('p','small-note','Tờ '+(i+1)+' · '+p.note),remove=btn('Gỡ','btn sm ghost'),up=btn('↑','btn sm ghost'),down=btn('↓','btn sm ghost'),cv=btn('OpenCV','btn sm'),original=btn('Ảnh gốc','btn sm ghost');
    remove.disabled=busy;up.disabled=busy||i===0;down.disabled=busy||i===pages.length-1;cv.disabled=busy;original.disabled=busy;original.hidden=!p.original;
    remove.onclick=()=>{pages.splice(i,1);render()};up.onclick=()=>{[pages[i-1],pages[i]]=[pages[i],pages[i-1]];render()};down.onclick=()=>{[pages[i+1],pages[i]]=[pages[i],pages[i+1]];render()};const actions=el('div','action-bar');cv.onclick=()=>void manualCrop(p,i);original.onclick=()=>{pages[i]=p.original;render()};actions.append(cv,original,up,down,remove);card.append(img,info,actions);grid.append(card)});
   add.disabled=busy||pages.length>=LIMIT;grid.append(add);save.disabled=busy||!pages.length;exit.disabled=busy;
  }
  function check(){if(disposed||!valid())throw Error('Đã đóng hoặc quyền truy cập thay đổi.')}
  async function manualCrop(p,i){
   if(busy)return;busy=true;render();
   try{
    check();let image=p.file;
    if(p.source){
     if(await signedPdf(p.source))throw Error('PDF đã ký số: giữ nguyên trang để bảo toàn chữ ký.');
     const task=await openPdf(p.source);try{const doc=await task.promise,c=await renderPage(doc,p.index,1754);try{image=await canvasBlob(c)}finally{c.width=c.height=0}}finally{await task.destroy()}
    }
    const result=await cropDocument(image,'gpkd',{signal:controller.signal});check();
    if(result&&pages[i]===p){pages[i]={file:result,url:makeUrl(result),note:'Đã chỉnh bằng OpenCV',original:p.original||p};status.textContent='Đã chỉnh tờ '+(i+1)}
   }catch(e){if(!disposed&&e.message!=='Đã hủy xuất PDF.')fail(e)}finally{busy=false;if(!disposed)render()}
  }
  async function append(file){
   check();if(!file.size||file.size>10*1024*1024)throw Error('Mỗi tệp tối đa 10 MB.');
   const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer()),isPdf=String.fromCharCode(...bytes.slice(0,5))==='%PDF-';
   if(isPdf){
    const task=await openPdf(file),added=[];
    try{const doc=await task.promise;if(pages.length+doc.numPages>LIMIT)throw Error('Tối đa 30 tờ.');
     for(let i=0;i<doc.numPages;i++){check();const c=await renderPage(doc,i,450);try{added.push({source:file,index:i,total:doc.numPages,url:makeUrl(await canvasBlob(c)),note:'PDF gốc'})}finally{c.width=c.height=0}}
    }finally{await task.destroy()}
    check();pages.push(...added);return;
   }
   if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Chỉ nhận PDF hoặc ảnh JPG/PNG/WEBP.');
   if(pages.length>=LIMIT)throw Error('Tối đa 30 tờ.');
   const original={file,url:makeUrl(file),note:'Ảnh gốc'};
   let crop;try{crop=await autoCropDocument(file,'gpkd',{signal:controller.signal})}catch(e){check();crop={file:null,note:'OpenCV chưa xử lý được · giữ ảnh gốc'}}check();const final=crop.file||file;pages.push(crop.file?{file:final,url:makeUrl(final),note:crop.note,original}:{...original,note:crop.note});
  }
  async function ingest(list){
   busy=true;render();try{for(const file of list){status.textContent='Đang nhận diện và xử lý tờ…';await append(file);render()}status.textContent=pages.length+' tờ'}catch(e){if(!disposed)fail(e)}finally{busy=false;if(!disposed)render()}
  }
  add.onclick=()=>input.click();input.onchange=()=>{const list=[...input.files];input.value='';void ingest(list)};
  exit.onclick=()=>d.close();save.onclick=async()=>{if(busy)return;busy=true;render();try{const blob=await buildSchoolPdf(pages,s=>status.textContent=s);check();await documents.saveSchoolFile('school',id,kind,blob);toast('Đã lưu PDF hoàn chỉnh.');d.close()}catch(e){if(!disposed)fail(e)}finally{busy=false;if(!disposed)render()}};
  d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  d.addEventListener('close',()=>{disposed=true;controller.abort();urls.forEach(u=>URL.revokeObjectURL(u));d.remove();if(active===d)active=null},{once:true});
  active=d;d.showModal();render();busy=true;render();
  try{const existing=await documents.getSchoolPdf(id,kind);check();if(existing)await append(existing);status.textContent=pages.length+' tờ'}catch(e){if(!disposed)fail(e)}finally{busy=false;if(!disposed)render()}
 }
 async function preview({id,kind,name,label}){
  if(active?.open)return;
  const {d,header,body,footer}=shell(label+' · '+name),download=btn('Tải về','btn primary'),exit=btn('Đóng','btn ghost'),status=el('p','small-note','Đang tải PDF…');header.append(status);body.classList.add('school-pdf-view');footer.append(download,exit);download.disabled=true;
  let disposed=false,task=null,blob=null,url=null;
  d.addEventListener('close',()=>{disposed=true;void task?.destroy().catch(()=>{});if(url)URL.revokeObjectURL(url);d.remove();if(active===d)active=null},{once:true});
  exit.onclick=()=>d.close();download.onclick=()=>{if(!blob||!valid())return;const a=el('a');a.href=url;a.download=pdfFileName(name,kind);document.body.append(a);a.click();a.remove()};
  active=d;d.showModal();
  try{blob=await documents.getSchoolPdf(id,kind);if(disposed||!valid())return;if(!blob)throw Error('Chưa có PDF. Hãy tải giấy tờ trước.');if(blob.size>2000000)blob=await compressUploadedPdf(blob,s=>status.textContent=s);if(disposed)return;url=URL.createObjectURL(blob);task=await openPdf(blob);if(disposed){await task.destroy();return}const doc=await task.promise;download.disabled=false;
   for(let i=0;i<doc.numPages;i++){if(disposed||!valid())return;const c=await renderPage(doc,i,1500);if(disposed){c.width=c.height=0;return}body.append(c);status.textContent=(i+1)+' / '+doc.numPages+' trang'}
  }catch(e){if(!disposed){status.textContent=e.message;fail(e)}}
 }
 return {edit,preview,close};
}
