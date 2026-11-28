import {buildComparison,downloadComparison,cropDocument,autoCropDocument,compressUploadedPdf} from '/tp/comparison.js?v=mysign34';
// Isolated TP Office private document manager.
// No public URLs, no localStorage, no document content in PostgreSQL.
const TYPES=[
 {kind:'cccd_front',input:'cccd_front_file',label:'CCCD mặt trước'},
 {kind:'cccd_back',input:'cccd_back_file',label:'CCCD mặt sau'},
 {kind:'gpkd',input:'gpkd_file',label:'Giấy phép kinh doanh'}
];
export const MYSIGN_FILES={
 school:[{kind:'phu_luc',label:'Phụ lục'},{kind:'phieu_yeu_cau',label:'Phiếu yêu cầu'},{kind:'qd_ht',label:'QĐ HT'}],
 teacher:TYPES.slice(0,2)
};
const BUCKET='tp-private-files';
const MAX_SIZE=10*1024*1024;
const SCHOOL_KINDS=new Set(MYSIGN_FILES.school.map(x=>x.kind));
const acceptFor=kind=>SCHOOL_KINDS.has(kind)?'application/pdf,.pdf':'image/jpeg,image/png,image/webp'+(kind.startsWith('cccd_')?'':',application/pdf');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const path=(r,kind)=>r.group_id+'/'+r.id+'/'+kind;

async function detectMime(file,kind){
 if(file.size<8||file.size>MAX_SIZE)throw new Error('Tệp vượt quá 10 MB hoặc không hợp lệ');
 const h=new Uint8Array(await file.slice(0,16).arrayBuffer());
 const bytes=(...b)=>b.every((v,i)=>h[i]===v);
 const str=(start,n)=>String.fromCharCode(...h.slice(start,start+n));
 let type=null;
 if(bytes(0xff,0xd8,0xff))type='image/jpeg';
 else if(bytes(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a))type='image/png';
 else if(str(0,4)==='RIFF'&&str(8,4)==='WEBP')type='image/webp';
 else if(str(0,5)==='%PDF-')type='application/pdf';
 if(!type||(kind.startsWith('cccd_')&&type==='application/pdf'))throw new Error('CCCD chỉ hỗ trợ JPG/PNG/WEBP; GPKD hỗ trợ ảnh hoặc PDF.');
 return type;
}
export function createDocumentManager({getDb,isEditable,toast,fail,confirmBox,getSignature=async()=>null,canStage=()=>true,onDraftChanged=()=>{}}){
 const form=document.getElementById('recordForm');
 const modal=document.getElementById('documentsDialog');
 const $=id=>document.getElementById(id);
 let current=null,reuse=null,reuseGeneration=0;
 const draftCrops=new Map(),draftUrls=new Map(),autoJobs=new Map(),draftNotes=new Map();let draftController=null,draftVersion=0,existingDraft=null,autoQueue=Promise.resolve();
 const fileFor=kind=>{const t=TYPES.find(x=>x.kind===kind);return t?form.elements.namedItem(t.input)?.files?.[0]||null:null};
 const draftFile=kind=>{const file=fileFor(kind),crop=draftCrops.get(kind);return crop?.source===file?crop.file:file};

 const storage=()=>getDb().storage.from(BUCKET);
 const usesR2=()=>window.TP_CONFIG?.r2Enabled===true;
 async function r2(r,method,kind,file,options={}){
   const {data,error}=await getDb().auth.getSession();
   if(error||!data?.session)throw new Error('Vui lòng đăng nhập lại.');
   const response=await fetch('/tp/_files/'+(r.entity?r.entity+'/':'')+r.id+(kind?'/'+kind:''),{
     method,headers:{Authorization:'Bearer '+data.session.access_token,...(options.scanned?{'X-TP-Scan-State':'v1','If-Match':options.etag}: {})},body:file
   });
   if(!response.ok&&!(method==='GET'&&kind&&response.status===404)){
     const detail=await response.json().catch(()=>null);
     if(detail?.code==='storage_quota_exceeded')
       throw new Error('Đã chạm giới hạn 9,5 GB. Hãy xóa hồ sơ không cần giữ rồi thử lại.');
     if(detail?.code==='school_has_teachers')throw Error('Trường còn hồ sơ thầy cô. Không xóa để tránh mất dữ liệu.');
     if(detail?.code==='document_changed')throw new Error('Ảnh đã được thay thế ở thiết bị khác. Mở lại giấy tờ trước khi cắt.');
     if(detail?.code==='storage_busy')
       throw new Error('Đang có thao tác với giấy tờ. Vui lòng thử lại sau vài giây.');
     throw new Error('Không thể xử lý giấy tờ trên R2 (HTTP '+response.status+').');
   }
   return response;
 }
 async function writeFile(r,kind,file,contentType,options={}){
    if(SCHOOL_KINDS.has(kind)&&contentType!=='application/pdf')throw Error('Giấy tờ trường chỉ chấp nhận PDF.');
    if(contentType==='application/pdf'){const maxBytes=kind==='gpkd'?1000000:2000000;if(file.size>maxBytes)file=await compressUploadedPdf(file,toast,{maxBytes,targetBytes:kind==='gpkd'?990000:1990000});}
   if(usesR2()){await r2(r,'PUT',kind,file,options);return}
   if(r.entity)throw new Error('Kho R2 MySign chưa được cấu hình.');
   const {error}=await storage().upload(path(r,kind),file,{upsert:true,contentType,cacheControl:'0'});
   if(error)throw error;
 }
 async function removeLegacy(r,kind){
   const {error}=await storage().remove([path(r,kind)]);
   if(error)throw error;
 }
 const chosen=()=>TYPES.flatMap(x=>{
   const file=draftFile(x.kind);
   return file?[{...x,file}]:[];
 });
 async function listKinds(r){
   const {data,error}=await storage().list(r.group_id+'/'+r.id,{limit:10});
   if(error)throw error;
   const remote=usesR2()?await (await r2(r,'GET')).json():[];
   return new Set([...remote,...(data||[]).map(x=>x.name)]);
 }
 function resetReuse(){reuseGeneration++;reuse=null;const list=$('reuseDocumentsDialog');if(list.open)list.close();$('reuseDocumentList').replaceChildren?.();if(previewTarget?.readOnly){previewRequest++;if(preview.open)preview.close();previewTarget=null;syncReplace();clearPreview()}refreshLabels()}
 async function selectReuse(r){
   const generation=++reuseGeneration;reuse=null;
   const kinds=await listKinds(r);
   if(generation!==reuseGeneration)return 0;
   reuse={r,kinds};refreshLabels();
   return TYPES.filter(x=>kinds.has(x.kind)).length;
 }
 async function readSource(r,kind){
   const response=usesR2()?await r2(r,'GET',kind):null;
   if(response?.ok)return response.blob();
   const {data,error}=await storage().download(path(r,kind));
   if(error||!data)throw Error('Không đọc được giấy tờ đã chọn. Vui lòng chọn lại khách hàng.');
   return data;
 }
 function refreshLabels(){
   for(const [i,t] of TYPES.entries()){
     const file=fileFor(t.kind),crop=draftCrops.get(t.kind),edited=Boolean(file&&crop?.source===file),saved=reuse?.kinds.has(t.kind)||existingDraft?.kinds.has(t.kind);
     const id=['cccdFileState','cccdBackFileState','gpkdFileState'][i];
     $(id).textContent=file?(autoJobs.has(t.kind)?'OpenCV đang tự cắt…':draftNotes.get(t.kind)||(edited?'Đã cắt bằng OpenCV':'Đã chọn tệp')):saved?'Đã lưu':'Chưa chọn';
     const card=$('thumb_'+t.kind)?.closest?.('[data-draft-kind]');
     if(!card)continue;
     const pdf=file&&(file.type==='application/pdf'||/\.pdf$/i.test(file.name||''));
     card.querySelector('[data-draft-action="view"]').disabled=!file&&!saved;
     card.querySelector('[data-draft-action="crop"]').disabled=!file||Boolean(pdf)||Boolean(draftController)||autoJobs.size>0;
     card.querySelector('[data-draft-action="undo"]').hidden=!edited;
   }
   $('reuseDocuments').hidden=!reuse;
   $('reuseDocuments').textContent='Xem giấy tờ';
 }
 function updateDraftThumb(kind){
   const box=$('thumb_'+kind);if(!box)return;
   const old=draftUrls.get(kind);if(old){URL.revokeObjectURL(old);draftUrls.delete(kind)}
   const file=draftFile(kind),img=box.querySelector('img');
   img.removeAttribute('src');box.hidden=true;
   if(!file||file.type==='application/pdf'||/\.pdf$/i.test(file.name||''))return;
   const url=URL.createObjectURL(file);draftUrls.set(kind,url);img.src=url;box.hidden=false;
 }
 function resetDraft(){
   draftVersion++;draftController?.abort();draftController=null;for(const job of autoJobs.values())job.controller.abort();autoJobs.clear();draftNotes.clear();existingDraft=null;draftCrops.clear();
   for(const [kind,url] of draftUrls){URL.revokeObjectURL(url);const box=$('thumb_'+kind);if(box){box.querySelector('img').removeAttribute('src');box.hidden=true}}
   draftUrls.clear();refreshLabels();
 }
 function autoDraft(kind){
   const source=fileFor(kind),generation=draftVersion;
   autoJobs.get(kind)?.controller.abort();autoJobs.delete(kind);
   draftCrops.delete(kind);draftNotes.delete(kind);updateDraftThumb(kind);
   if(!source||!canStage()||!$('recordDialog').open){refreshLabels();onDraftChanged(kind);return}
   if(kind==='gpkd'&&(source.type==='application/pdf'||/\.pdf$/i.test(source.name||''))){draftNotes.set(kind,'PDF gốc');refreshLabels();onDraftChanged(kind);return}
   const controller=new AbortController(),job={controller,source};
   const valid=()=>!controller.signal.aborted&&generation===draftVersion&&autoJobs.get(kind)===job&&fileFor(kind)===source&&$('recordDialog').open;
   autoJobs.set(kind,job);refreshLabels();onDraftChanged(kind);
   autoQueue=autoQueue.catch(()=>{}).then(async()=>{
     if(!valid())return;
     try{
       const mime=await detectMime(source,kind);if(!valid())return;
       if(mime==='application/pdf'){draftNotes.set(kind,'PDF gốc');return}
       const result=await autoCropDocument(source,kind,{signal:controller.signal});
       if(!valid())return;
       if(result.file){await detectMime(result.file,kind);if(!valid())return;draftCrops.set(kind,{source,file:result.file});updateDraftThumb(kind)}
       draftNotes.set(kind,result.note||'Giữ ảnh gốc');
     }catch(e){if(valid())draftNotes.set(kind,'Không tự cắt được · dùng OpenCV chỉnh tay')}
     finally{if(autoJobs.get(kind)===job){autoJobs.delete(kind);refreshLabels();onDraftChanged(kind)}}
   });
 }
 async function fillExisting(r){
   try{
     const kinds=await listKinds(r);
     if(!document.getElementById('recordDialog').open||form.elements.namedItem('record_id').value!==r.id)return;
     existingDraft={r,kinds};refreshLabels();
   }catch(e){fail(e)}
 }
 async function draftAction(action,kind){
   if(!canStage()||!$('recordDialog').open||!TYPES.some(t=>t.kind===kind))return;
   const source=fileFor(kind);
   if(action==='view'){
     if(!source){const saved=reuse?.kinds.has(kind)?reuse:existingDraft;if(saved?.kinds.has(kind))await view(saved.r,kind,{readOnly:true});return}
     const file=draftFile(kind),generation=draftVersion;
     const type=await detectMime(file,kind);
     if(generation!==draftVersion||!$('recordDialog').open||fileFor(kind)!==source)return;
     const request=++previewRequest;previewTarget=null;syncReplace();clearPreview();
     $('previewTitle').textContent=TYPES.find(t=>t.kind===kind).label;
     previewUrl=URL.createObjectURL(new Blob([file],{type}));
     const el=document.createElement(type==='application/pdf'?'a':'img');
     if(type==='application/pdf'){el.href=previewUrl;el.target='_blank';el.rel='noopener noreferrer';el.textContent='Mở PDF'}else{el.src=previewUrl;el.alt=$('previewTitle').textContent}
     $('previewBody').replaceChildren(el);if(!preview.open)preview.showModal();return;
   }
   if(draftController||autoJobs.size||!source)return;
   if(action==='undo'){draftCrops.delete(kind);draftNotes.set(kind,'Đã trả về ảnh gốc');updateDraftThumb(kind);refreshLabels();onDraftChanged(kind);return}
   if(action!=='crop')return;
   const controller=new AbortController(),generation=draftVersion;draftController=controller;refreshLabels();
   try{
     if(!((await detectMime(source,kind)).startsWith('image/')))return;
     const file=await cropDocument(source,kind,{signal:controller.signal});
     if(controller.signal.aborted||generation!==draftVersion||!$('recordDialog').open||fileFor(kind)!==source)return;
     if(file){await detectMime(file,kind);if(controller.signal.aborted||generation!==draftVersion||fileFor(kind)!==source)return;draftCrops.set(kind,{source,file});draftNotes.set(kind,'Đã cắt bằng OpenCV');updateDraftThumb(kind);toast('Đã cắt ảnh. Bấm Lưu hồ sơ để lưu giấy tờ.');onDraftChanged(kind)}
     else{draftCrops.delete(kind);draftNotes.set(kind,'Giữ ảnh gốc');updateDraftThumb(kind);onDraftChanged(kind)}
   }catch(e){if(!controller.signal.aborted&&e?.message!=='Đã hủy xuất PDF.')fail(e)}
   finally{if(draftController===controller){draftController=null;refreshLabels();onDraftChanged(kind)}}
 }
 async function prepare(source=null){
   const arr=chosen(),selected=reuse;
   if(source){
     if(!selected||selected.r.id!==source.id)throw Error('Vui lòng chọn lại khách hàng cũ.');
     for(const item of TYPES){
       if(!selected.kinds.has(item.kind)||arr.some(x=>x.kind===item.kind))continue;
       const file=await readSource(selected.r,item.kind);
       if(reuse!==selected)throw Error('Khách hàng đã thay đổi. Vui lòng thử lại.');
       arr.push({...item,file});
     }
   }
   for(const item of arr)item.contentType=await detectMime(item.file,item.kind);
   return arr;
 }
 async function upload(r,arr){
   for(const item of arr)await writeFile(r,item.kind,item.file,item.contentType);
 }
 async function removeAll(r){
   if(usesR2()){await r2(r,'DELETE');return true}
   const items=TYPES.map(x=>path(r,x.kind));
   const {error}=await storage().remove(items);
   if(error)throw error;
 }
 async function renderList(r){
   try{
     const kinds=await listKinds(r);
     if(!modal.open||current?.id!==r.id)return;
     $('documentsList').innerHTML=TYPES.map(x=>{
       const present=kinds.has(x.kind);
       return '<div class="summary-line document-row"><span>'+esc(x.label)+'<small>'+(present?'Đã lưu riêng tư':'Chưa tải lên')+'</small></span><div class="action-bar">'+
         (present?'<button class="btn sm ghost" data-doc-action="view" data-kind="'+x.kind+'">Xem</button>':'')+
         (isEditable(r)?'<button class="btn sm" data-doc-action="replace" data-kind="'+x.kind+'">'+(present?'Thay thế':'Tải lên')+'</button>':'')+
         (present&&isEditable(r)?'<button class="btn sm danger" data-doc-action="remove" data-kind="'+x.kind+'">Gỡ</button>':'')+'</div></div>';
     }).join('');
   }catch(e){$('documentsList').textContent='Không đọc được tài liệu.';fail(e)}
 }
 async function open(r){
   current=r;
   $('documentsTitle').textContent=r.buyer_name+' · MST '+(r.mst||'chưa có');
   $('documentsList').textContent='Đang kiểm tra các tài liệu...';
   if(!modal.open)modal.showModal();
   await renderList(r);
 }
 const preview=$('documentPreview');
 let previewRequest=0,previewUrl=null,previewTarget=null,pickTarget=null,replacing=false;
 const replaceButton=$('replacePreview'),cropButton=$('cropPreview');
 const documentTypes=r=>r.entity?MYSIGN_FILES[r.entity]||[]:TYPES;
 // School and teacher access follows the same existing MySign write policy; R2 rechecks every PUT.
 const canReplace=(r,kind)=>Boolean(r&&documentTypes(r).some(doc=>doc.kind===kind)&&(r.entity?usesR2():isEditable(r)));
 function syncReplace(){const locked=replacing||!previewTarget||previewTarget.readOnly||!canReplace(previewTarget.r,previewTarget.kind);replaceButton.disabled=locked;cropButton.hidden=Boolean(previewTarget?.r.entity&&!['teacher'].includes(previewTarget.r.entity));cropButton.disabled=locked||!previewTarget?.file||!previewTarget?.etag||!usesR2()||!previewTarget?.type?.startsWith('image/');}
 function clearPreview(){
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=null;
   $('previewBody').replaceChildren();
 }
 let comparisonBusy=false;
 async function exportComparison(r,kind){
   if(comparisonBusy||!['cccd','gpkd'].includes(kind))return;
   comparisonBusy=true;
   try{
     const kinds=kind==='cccd'?['cccd_front','cccd_back']:['gpkd'],files=[],prepared=[],etags=[],pending=[];
     for(const key of kinds){
       const missing=()=>Error('Hồ sơ thiếu '+TYPES.find(t=>t.kind===key).label+'.');
       let file,response;
       if(usesR2()){
         response=await r2(r,'GET',key);
         if(!response.ok)throw missing();
         file=await response.blob();
       }else{
         const {data,error}=await storage().download(path(r,key));if(error||!data)throw missing();file=data;
       }
       const type=await detectMime(file,key);
       const raw=new Blob([file],{type});
        const alreadyPrepared=type==='application/pdf'||response?.headers.get('X-TP-Scan-State')==='v1';
        const crop=r.entity==='teacher'&&!alreadyPrepared?await autoCropDocument(raw,key):null;
        files.push(crop?.file||raw);
        prepared.push(alreadyPrepared||r.entity==='teacher');
       etags.push(response?.headers.get('ETag')||null);
     }
     const silent=prepared.every(Boolean);
     let signature=null;
     // Member configures their own signature for direct PDF exports.
     try{signature=await getSignature()}catch{throw Error('Không tải được chữ ký đã cấu hình. Vui lòng thử lại.')}
     if(!signature)toast('Chưa có chữ ký. Vào Cấu hình chữ ký để thiết lập.',true);
     const writable=usesR2()&&isEditable(r);
     if(!silent&&!writable)toast('Hồ sơ chỉ đọc: có thể xuất PDF nhưng không ghi đè giấy tờ.',true);
     const blob=await buildComparison(kind,files,{onProgress:toast,signature,prepared,silent,onScanned:writable?async(i,file)=>{
       if(!etags[i])throw Error('Không xác định được phiên bản ảnh gốc. Mở lại giấy tờ.');
       await detectMime(file,kinds[i]);pending.push({i,file});
     }:undefined});
     // Persist confirmed crops before download; each is conditional on the original ETag.
     for(const {i,file} of pending)await writeFile(r,kinds[i],file,'image/png',{scanned:true,etag:etags[i]});
     downloadComparison(blob,r.buyer_name||r.name||r.mst||r.cccd,kind);
     const info=blob.tpInfo;
     toast('Đã tạo PDF đối chiếu'+(info?' ('+info.note+(info.signed?', có chữ ký':'')+')':'')+'.'+(!signature?' Chưa có chữ ký — vào Cấu hình chữ ký để thiết lập.':''),Boolean(!signature||info?.overBudget||info?.qrLost));
   }catch(e){if(e?.message==='Đã hủy xuất PDF.')toast(e.message);else fail(e)}finally{comparisonBusy=false}
 }
 async function view(r,kind,{readOnly=false}={}){
   const doc=documentTypes(r).find(x=>x.kind===kind);
   if(!doc)return;
   const request=++previewRequest;
   previewTarget={r,kind,request,readOnly};syncReplace();
   clearPreview();
   $('previewTitle').textContent=doc.label;
   $('previewBody').textContent='Đang tải giấy tờ…';
   if(!preview.open)preview.showModal();
   try{
     const response=usesR2()?await r2(r,'GET',kind):null;
     let file;
     if(response?.ok)file=await response.blob();
     else{
       if(r.entity)throw Object.assign(new Error('Chưa có giấy tờ.'),{status:response?.status});
       const {data,error}=await storage().download(path(r,kind));
       if(error)throw error;
       file=data;
     }
     if(!preview.open||request!==previewRequest)return;
     const type=await detectMime(file,kind);
     if(!preview.open||request!==previewRequest)return;
     previewTarget.file=file;previewTarget.type=type;previewTarget.etag=response?.ok?response.headers.get('ETag'):null;syncReplace();
     previewUrl=URL.createObjectURL(new Blob([file],{type}));
     const content=document.createElement(type==='application/pdf'?'a':'img');
     if(type==='application/pdf'){
       content.href=previewUrl;
       content.target='_blank';
       content.rel='noopener noreferrer';
       content.textContent='Mở bản PDF gốc';
     }else{
       content.src=previewUrl;
       content.alt=doc.label;
     }
     $('previewBody').replaceChildren(content);
   }catch(error){
     if(!preview.open||request!==previewRequest)return;
     $('previewBody').textContent=error?.statusCode==404||error?.status==404?'Chưa có giấy tờ này.':'Không mở được giấy tờ này.';
   }
 }
 async function cropPreviewFile(){
   const target=previewTarget;
   if(!target||cropButton.disabled||replacing||comparisonBusy)return;
   replacing=true;syncReplace();
   try{
     const file=await cropDocument(target.file,target.kind);
     if(!file)return;
     if(!preview.open||previewTarget!==target||target.readOnly||!canReplace(target.r,target.kind))return;
     await detectMime(file,target.kind);
     await writeFile(target.r,target.kind,file,'image/png',{scanned:true,etag:target.etag});
     toast('Đã lưu và thay thế ảnh đã cắt.');
     await view(target.r,target.kind);
   }catch(e){if(e?.message!=='Đã hủy xuất PDF.')fail(e)}finally{replacing=false;syncReplace()}
 }
 async function doAction(action,kind){
   if(!current||!TYPES.some(x=>x.kind===kind))return;
   const r=current;
   if(action==='view')return view(r,kind);
   if(action==='replace'&&isEditable(r)){
     pickFile(r,kind);
   }else if(action==='remove'&&isEditable(r)){
     confirmBox('Gỡ giấy tờ','Xóa '+TYPES.find(x=>x.kind===kind).label+' khỏi hồ sơ?',async()=>{
       await removeLegacy(r,kind);
       if(usesR2())await r2(r,'DELETE',kind);
       toast('Đã gỡ giấy tờ.');
       await renderList(r);
     });
   }
 }
 // Shared picker: capture the exact record/entity and document side at the click, never use stale list selection.
 const picker=document.createElement('input');
 picker.type='file';picker.hidden=true;
 function pickFile(r,kind,request=null){
   if(replacing||!canReplace(r,kind))return;
   pickTarget={r,kind,request};
   picker.accept=acceptFor(kind);
   picker.value='';picker.click();
 }
 async function replaceChosen(){
   const file=picker.files?.[0],target=pickTarget;pickTarget=null;
   if(!file||!target||replacing)return;
   const {r,kind,request}=target;
   if(!canReplace(r,kind)||(request!==null&&(!preview.open||previewTarget?.request!==request)))return;
   replacing=true;syncReplace();
   try{
     const contentType=await detectMime(file,kind);
     if(!canReplace(r,kind))return;
     await writeFile(r,kind,file,contentType);
     toast('Đã cập nhật '+documentTypes(r).find(x=>x.kind===kind).label+'.');
     if(modal.open&&!r.entity&&current?.id===r.id)await renderList(r);
     if(preview.open&&previewTarget?.r.id===r.id&&previewTarget.r.entity===r.entity&&previewTarget.kind===kind)await view(r,kind);
   }finally{replacing=false;syncReplace()}
 }
 function bind(){
   document.body.appendChild(picker);
   cropButton.addEventListener('click',()=>void cropPreviewFile());
   replaceButton.addEventListener('click',()=>{if(preview.open&&previewTarget&&!previewTarget.readOnly)pickFile(previewTarget.r,previewTarget.kind,previewTarget.request)});
   $('closePreview').addEventListener('click',()=>preview.close());
   preview.addEventListener('close',()=>{if(!preview.open){previewRequest++;previewTarget=null;syncReplace();clearPreview()}});
   picker.addEventListener('change',()=>void replaceChosen().catch(fail).finally(()=>{picker.value=''}));
   for(const input of form.querySelectorAll('input[type=file]'))input.addEventListener('change',()=>{const item=TYPES.find(t=>t.input===input.name);if(item){draftController?.abort();draftController=null;autoDraft(item.kind)}});
   form.addEventListener('click',e=>{const btn=e.target.closest('[data-draft-action]');if(btn)void draftAction(btn.dataset.draftAction,btn.dataset.kind).catch(fail)});
   const reuseDialog=$('reuseDocumentsDialog');
   $('reuseDocuments').addEventListener('click',()=>{
     if(!reuse)return;
     $('reuseDocumentList').innerHTML=TYPES.map(x=>'<div class="summary-line document-row"><span>'+esc(x.label)+'<small>'+(reuse.kinds.has(x.kind)?'Đã lưu':'Chưa có')+'</small></span><button type="button" class="btn sm ghost" data-reuse-kind="'+x.kind+'"'+(reuse.kinds.has(x.kind)?'':' disabled')+'>Xem</button></div>').join('');
     if(!reuseDialog.open)reuseDialog.showModal();
   });
   $('reuseDocumentList').addEventListener('click',e=>{
     const btn=e.target.closest('[data-reuse-kind]');
     if(btn&&reuse?.kinds.has(btn.dataset.reuseKind))void view(reuse.r,btn.dataset.reuseKind,{readOnly:true});
   });
   $('closeReuseDocuments').addEventListener('click',()=>reuseDialog.close());
   $('closeDocuments').addEventListener('click',()=>modal.close());
   modal.addEventListener('close',()=>{current=null});
   $('documentsList').addEventListener('click',ev=>{
     const btn=ev.target.closest('[data-doc-action]');
     if(btn)void doAction(btn.dataset.docAction,btn.dataset.kind).catch(fail);
   });
 }
 async function getSchoolPdf(id,kind){
   if(!SCHOOL_KINDS.has(kind))throw Error('Loại giấy tờ không hợp lệ.');
   const response=await r2({entity:'school',id},'GET',kind);
   if(response.status===404)return null;
   const file=await response.blob();if(await detectMime(file,kind)!=='application/pdf')throw Error('Giấy tờ cũ không phải PDF. Hãy tải lại PDF hoặc ảnh qua trình ghép.');
   return file;
 }
 async function removeSchool(id){await r2({entity:'school',id},'DELETE')}
 async function downloadSchoolFile(id,kind,name){
   const response=await r2({entity:'school',id},'GET',kind);if(!response.ok)throw Error('Chưa có giấy tờ.');
   const file=await response.blob();await detectMime(file,kind);downloadComparison(await compressUploadedPdf(file,toast),name,kind);
 }
 async function saveSchoolFile(entity,id,kind,file){
   if(!MYSIGN_FILES[entity]?.some(doc=>doc.kind===kind))return;
   if(entity==='school'&&file.size>2000000)file=await compressUploadedPdf(file,toast);
   await writeFile({entity,id},kind,file,await detectMime(file,kind));
 }
 async function removeSchoolFile(entity,id,kind){
   if(!MYSIGN_FILES[entity]?.some(doc=>doc.kind===kind))return;
   await r2({entity,id},'DELETE',kind);
 }
 return {bind,refreshLabels,fillExisting,prepare,upload,removeAll,open,view,exportComparison,listKinds,saveSchoolFile,downloadSchoolFile,removeSchoolFile,getSchoolPdf,removeSchool,resetReuse,selectReuse,resetDraft,draftFile,draftBusy:()=>Boolean(draftController)||autoJobs.size>0};
}
