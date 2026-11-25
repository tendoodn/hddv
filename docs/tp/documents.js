// Isolated TP Office private document manager.
// No public URLs, no localStorage, no document content in PostgreSQL.
const TYPES=[
 {kind:'cccd_front',input:'cccd_front_file',label:'CCCD mặt trước'},
 {kind:'cccd_back',input:'cccd_back_file',label:'CCCD mặt sau'},
 {kind:'gpkd',input:'gpkd_file',label:'Giấy phép kinh doanh'}
];
const BUCKET='tp-private-files';
const MAX_SIZE=10*1024*1024;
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
 if(!type||(kind!=='gpkd'&&type==='application/pdf'))throw new Error('CCCD chỉ hỗ trợ JPG/PNG/WEBP; GPKD hỗ trợ ảnh hoặc PDF.');
 return type;
}
export function createDocumentManager({getDb,isEditable,toast,fail,confirmBox}){
 const form=document.getElementById('recordForm');
 const modal=document.getElementById('documentsDialog');
 const $=id=>document.getElementById(id);
 let current=null;

 const storage=()=>getDb().storage.from(BUCKET);
 const usesR2=()=>window.TP_CONFIG?.r2Enabled===true;
 async function r2(r,method,kind,file){
   const {data,error}=await getDb().auth.getSession();
   if(error||!data?.session)throw new Error('Vui lòng đăng nhập lại.');
   const response=await fetch('/tp/_files/'+r.id+(kind?'/'+kind:''),{
     method,headers:{Authorization:'Bearer '+data.session.access_token},body:file
   });
   if(!response.ok&&!(method==='GET'&&kind&&response.status===404)){
     const detail=await response.json().catch(()=>null);
     if(detail?.code==='storage_quota_exceeded')
       throw new Error('Đã chạm giới hạn 9,5 GB. Hãy xóa hồ sơ không cần giữ rồi thử lại.');
     if(detail?.code==='storage_busy')
       throw new Error('Đang có thao tác với giấy tờ. Vui lòng thử lại sau vài giây.');
     throw new Error('Không thể xử lý giấy tờ trên R2 (HTTP '+response.status+').');
   }
   return response;
 }
 async function writeFile(r,kind,file,contentType){
   if(usesR2()){await r2(r,'PUT',kind,file);return}
   const {error}=await storage().upload(path(r,kind),file,{upsert:true,contentType,cacheControl:'0'});
   if(error)throw error;
 }
 async function removeLegacy(r,kind){
   const {error}=await storage().remove([path(r,kind)]);
   if(error)throw error;
 }
 const chosen=()=>TYPES.flatMap(x=>{
   const file=form.elements.namedItem(x.input)?.files?.[0];
   return file?[{...x,file}]:[];
 });
 async function listKinds(r){
   const {data,error}=await storage().list(r.group_id+'/'+r.id,{limit:10});
   if(error)throw error;
   const remote=usesR2()?await (await r2(r,'GET')).json():[];
   return new Set([...remote,...(data||[]).map(x=>x.name)]);
 }
 function refreshLabels(){
   const list=chosen();
   const f=list.find(x=>x.kind==='cccd_front'),b=list.find(x=>x.kind==='cccd_back'),g=list.find(x=>x.kind==='gpkd');
   $('cccdFileState').textContent='Mặt trước: '+(f?f.file.name:'chưa chọn')+' | Mặt sau: '+(b?b.file.name:'chưa chọn');
   $('gpkdFileState').textContent='GPKD: '+(g?g.file.name:'chưa chọn');
 }
 async function fillExisting(r){
   try{
     const kinds=await listKinds(r);
     if(!document.getElementById('recordDialog').open||form.elements.namedItem('record_id').value!==r.id)return;
     if(!form.elements.namedItem('cccd_front_file').files.length&&!form.elements.namedItem('cccd_back_file').files.length)
       $('cccdFileState').textContent='Đã lưu: '+(kinds.has('cccd_front')?'mặt trước':'thiếu mặt trước')+', '+(kinds.has('cccd_back')?'mặt sau':'thiếu mặt sau');
     if(!form.elements.namedItem('gpkd_file').files.length)
       $('gpkdFileState').textContent=kinds.has('gpkd')?'Đã lưu GPKD':'Chưa có GPKD';
   }catch(e){fail(e)}
 }
 async function prepare(){
   const arr=chosen();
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
 async function doAction(action,kind){
   if(!current||!TYPES.some(x=>x.kind===kind))return;
   const r=current;
   if(action==='view'){
     const response=usesR2()?await r2(r,'GET',kind):null;
     let file;
     if(response?.ok)file=await response.blob();
     else{
       const {data,error}=await storage().download(path(r,kind));
       if(error)throw error;
       file=data;
     }
     const url=URL.createObjectURL(file);
     const anchor=document.createElement('a');
     anchor.href=url;anchor.target='_blank';anchor.rel='noopener noreferrer';
     anchor.click();
     setTimeout(()=>URL.revokeObjectURL(url),120000);
   }else if(action==='replace'&&isEditable(r)){
     picker.dataset.kind=kind;
     picker.accept=kind==='gpkd'?'image/jpeg,image/png,image/webp,application/pdf':'image/jpeg,image/png,image/webp';
     picker.value='';
     picker.click();
   }else if(action==='remove'&&isEditable(r)){
     confirmBox('Gỡ giấy tờ','Xóa '+TYPES.find(x=>x.kind===kind).label+' khỏi hồ sơ?',async()=>{
       await removeLegacy(r,kind);
       if(usesR2())await r2(r,'DELETE',kind);
       toast('Đã gỡ giấy tờ.');
       await renderList(r);
     });
   }
 }
 // One hidden picker for replacing a single side/document from the dialog.
 const picker=document.createElement('input');
 picker.type='file';picker.hidden=true;
 async function replaceChosen(){
   const file=picker.files?.[0],kind=picker.dataset.kind,r=current;
   if(!file||!r||!isEditable(r)||!TYPES.some(x=>x.kind===kind))return;
   const contentType=await detectMime(file,kind);
   await writeFile(r,kind,file,contentType);
   toast('Đã cập nhật '+TYPES.find(x=>x.kind===kind).label+'.');
   if(modal.open&&current?.id===r.id)await renderList(r);
 }
 function bind(){
   modal.appendChild(picker);
   picker.addEventListener('change',()=>void replaceChosen().catch(fail).finally(()=>{picker.value=''}));
   for(const input of form.querySelectorAll('input[type=file]'))input.addEventListener('change',refreshLabels);
   $('closeDocuments').addEventListener('click',()=>modal.close());
   modal.addEventListener('close',()=>{current=null});
   $('documentsList').addEventListener('click',ev=>{
     const btn=ev.target.closest('[data-doc-action]');
     if(btn)void doAction(btn.dataset.docAction,btn.dataset.kind).catch(fail);
   });
 }
 return {bind,refreshLabels,fillExisting,prepare,upload,removeAll,open};
}
