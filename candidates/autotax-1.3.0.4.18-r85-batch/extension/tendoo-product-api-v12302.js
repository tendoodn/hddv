/* AutoTax 1.2.30.1 staging: first-party verified Tendoo create_product API.
 * Never send import_po_vat for products, never auto-replay an uncertain POST,
 * never store bearer tokens, presigned S3 URLs, or XLSX in localStorage.
 * Dependencies stay in the trusted background worker (tendoo-direct-api.js).
 */
(()=>{
'use strict';
const RECEIPTS='autotax_tendoo_product_api_receipts_v12302';
const PROGRESS='autotax_tendoo_product_api_progress_v12302';
const GUIDE='autotax_tendoo_product_result_v1230';
const PENDING_PREFIX='autotax:tendoo:confirmed-sku-pending:';
const API_TYPE='create_product',MAX_BYTES=5*1024*1024,MAX_POLL_MS=110000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let busy=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const clean=v=>String(v||'').slice(0,230).replace(/https?:\/\/\S+/gi,'[URL đã ẩn]')
 .replace(/Bearer\s+\S+/gi,'[quyền xác thực đã ẩn]');
const n=v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):null;
const failStatus=new Set(['FAILED','FAIL','ERROR','CANCELED','CANCELLED']);
const doneStatus=new Set(['DONE','COMPLETED','SUCCESS']);
function requireObject(obj,label){
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error(label+' trả phản hồi không hợp lệ.');
 return obj;
}
// Never infer which SKU succeeded from a numeric success_rows alone.
// Only Tendoo's scoped, terminal task result can prove individual SKU results.
const goodStates=new Set(['SUCCESS','SUCCEEDED','DONE','COMPLETED','CREATED','OK']);
const badStates=new Set(['FAILED','FAIL','ERROR','REJECTED','INVALID','SKIPPED','CANCELED','CANCELLED']);
const skuOf=value=>{
 if(typeof value==='string')return value.trim().toUpperCase();
 if(!value||typeof value!=='object')return '';
 return String(value.sku??value.sku_code??value.skuCode??
  value.product_sku??value.productSku??value.product_code??'').trim().toUpperCase();
};
function rowOutcome(value){
 if(typeof value==='string')return '';
 if(!value||typeof value!=='object')return '';
 const state=String(value.status??value.result??value.state??'').trim().toUpperCase();
 if(goodStates.has(state)||value.success===true||value.is_success===true)return 'good';
 if(badStates.has(state)||value.success===false||value.is_success===false)return 'bad';
 return '';
}
function confirmedSkuSubset(detail,requested,done,failed){
 const expected=new Set(requested);
 const good=new Set(),bad=new Set();
 let inconsistent=false,proof=false;
 const collect=(entries,kind)=>{
  if(!Array.isArray(entries))return;
  proof=true;
  for(const entry of entries){
   const sku=skuOf(entry);
   if(!expected.has(sku)){inconsistent=true;continue}
   const outcome=kind||rowOutcome(entry);
   if(outcome==='good')good.add(sku);
   else if(outcome==='bad')bad.add(sku);
   else inconsistent=true;
  }
 };
 // These arrays must belong to the already verified upload ID, business,
 // type and original XLSX file. Unknown fields are never treated as proof.
 for(const field of ['success_skus','successful_skus','created_skus'])
  collect(detail[field],'good');
 for(const field of ['failed_skus','error_skus','rejected_skus'])
  collect(detail[field],'bad');
 for(const field of ['results','result_rows','row_results','details'])
  collect(detail[field],'');
 if(!proof)return {skus:[],reason:'no_sku_evidence'};
 if(inconsistent||[...good].some(x=>bad.has(x))||good.size>done||bad.size>failed)
  return {skus:[],reason:'inconsistent_sku_evidence'};
 // When Tendoo explicitly identifies ALL failed SKUs, the remainder is
 // confirmed by the final success/failed row totals. No positional guessing.
 if(bad.size===failed&&done+failed===requested.length&&
   expected.size===requested.length){
  const complement=requested.filter(x=>!bad.has(x));
  if(complement.length===done&&complement.every(x=>!good.size||good.has(x)||!bad.has(x)))
   return {skus:complement,reason:'complete_failure_manifest'};
 }
 return {skus:requested.filter(x=>good.has(x)),reason:good.size?'per_sku_confirmed':'no_sku_evidence'};
}
async function receipts(){return (await chrome.storage.local.get(RECEIPTS))[RECEIPTS]||{}}
async function setReceipt(rec){
 const items=await receipts();
 items[rec.key]={...rec,updatedAt:Date.now()};
 // Bound long-term metadata so Chrome storage does not grow indefinitely.
 const keys=Object.keys(items).sort((a,b)=>
  Number(items[b]?.updatedAt||0)-Number(items[a]?.updatedAt||0));
 for(const key of keys.slice(80))delete items[key];
 await chrome.storage.local.set({[RECEIPTS]:items});
}
function create(dep){
 if(!dep||!['verify','assertAuth','getJson','uploadS3','signedUrl','storedUrl']
  .every(x=>typeof dep[x]==='function'))throw Error('Thiếu bộ xác thực API Tendoo.');
 async function emit(rec,state,message,done=0,total=rec.rows,meta={}){
  const report={token:rec.token,userId:rec.userId,mst:rec.mst,uploadId:rec.uploadId||'',
   state,message:clean(message),done:n(done)||0,total:n(total)||rec.rows,at:Date.now(),
   catalogAdded:Number(meta.catalogAdded)||0,catalogStatus:String(meta.catalogStatus||'')};
  await chrome.storage.local.set({[PROGRESS]:report});
  try{await chrome.runtime.sendMessage({type:'autotax-tendoo-product-api-progress',...report})}catch{}
 }
 async function finish(rec,kind,message,done=0,total=rec.rows,proof={skus:[],reason:'no_sku_evidence'}){
  rec.state=kind==='success'?'DONE':kind==='partial'?'PARTIAL':kind==='failed'?'FAILED':'UNCONFIRMED';
  await setReceipt(rec);
  let catalogAdded=0,catalogStatus='';
  const terminal=kind!=='unknown';
  if(terminal){
   // Full, verified success can map every row of the uploaded file.
   // For partial results we need an exact Tendoo-confirmed SKU subset;
   // the number 5/10 alone never identifies which five products were created.
   const verified=kind==='success'&&done===rec.rows&&total===rec.rows?
    rec.skus.slice():Array.isArray(proof.skus)?proof.skus:[];
   if(verified.length){
    try{
     const raw=await globalThis.DemoSecureStorage.getItem(PENDING_PREFIX+rec.token);
     const pending=raw?JSON.parse(raw):null;
     const matching=pending?.userId===rec.userId&&pending.mst===rec.mst&&
      pending.token===rec.token&&Array.isArray(pending.products)&&
      pending.products.length===rec.rows&&
      pending.products.every((p,i)=>p.sku===rec.skus[i]);
     if(!matching)throw Error('Không có dữ liệu SKU đã xác thực cho tác vụ.');
     const approved=new Set(verified), subset=pending.products.filter(p=>approved.has(p.sku));
     if(subset.length!==approved.size||subset.length>done)
      throw Error('Kết quả SKU không khớp các dòng Tendoo xác nhận thành công.');
     const result=await globalThis.AutoTaxStockCatalog.appendConfirmed(
      rec.userId,'tendoo',rec.mst,subset,{
       expectedRevision:pending.catalogRevision,uploadId:rec.uploadId
      });
     catalogAdded=Number(result.added)||0;
     catalogStatus=result.reason||'saved';
     message+=' Đã bổ sung '+catalogAdded+'/'+subset.length+' SKU được Tendoo xác nhận vào mẫu cục bộ.';
     if(result.reason==='catalog_updated_by_user')
      message+=' Mẫu được thay mới trong lúc tạo; không ghi đè bản mới.';
    }catch(error){
     catalogStatus='write_error';
     message+=' Chưa cập nhật được mẫu SKU: '+clean(error.message||error);
    }
   }else if(done>0){
    catalogStatus='partial_unverified';
    message+=' Tendoo báo '+done+' dòng thành công nhưng KHÔNG chỉ rõ SKU nào; '+
     'AutoTax chưa tự thêm mã vào mẫu để tránh nhập sai.';
   }else catalogStatus='none_confirmed';
   await globalThis.DemoSecureStorage.removeItem(PENDING_PREFIX+rec.token).catch(()=>{});
   await chrome.storage.local.set({[GUIDE]:{state:kind,
    message:clean(message),userId:rec.userId,mst:rec.mst,token:rec.token,
    at:Date.now(),uploadId:rec.uploadId,total:rec.rows,
    catalogAdded,catalogStatus}});
  }
  await emit(rec,kind,message,done,total,{catalogAdded,catalogStatus});
 }
 async function poll(rec,identity){
  if(!UUID.test(rec.uploadId||''))throw Error('Chưa có Upload ID xác minh; không thể theo dõi.');
  const until=Date.now()+MAX_POLL_MS;
  let last='',lastDone=-1,stages=0;
  while(Date.now()<until){
   dep.assertAuth(identity.bearer,identity);
   const result=await dep.getJson(identity.bearer,'GET',
    '/upload/api/v1/mass-upload/get-detail-upload?'+new URLSearchParams({upload_id:rec.uploadId}));
   const d=requireObject(result.data,'get-detail-upload');
   if(d.id!==rec.uploadId||d.type!==API_TYPE||d.business_id!==rec.businessId||
      d.file_name_origin!==rec.originalName)
    throw Error('Tendoo trả tác vụ không cùng cửa hàng, loại hoặc file AutoTax.');
   const status=String(d.status||'').toUpperCase();
   const total=n(d.total_rows),done=n(d.success_rows),failed=n(d.fail_rows);
   if(total===null||done===null||failed===null)throw Error('Tendoo chưa trả số dòng hợp lệ.');
   if(status!==last||done!==lastDone||stages++%5===0){
    await emit(rec,'processing','Tendoo '+status+' · '+done+'/'+(total||rec.rows)+' sản phẩm'+(failed?' · '+failed+' lỗi':''),done,total||rec.rows);
    last=status;lastDone=done;
   }
   if(failStatus.has(status)||doneStatus.has(status)){
    const full=doneStatus.has(status)&&total===rec.rows&&
     done===total&&failed===0;
    const subset=full?{skus:rec.skus,reason:'full_task_success'}:
     confirmedSkuSubset(d,rec.skus,done,failed);
    await finish(rec,full?'success':done>0?'partial':'failed',
     'Tendoo kết thúc '+status+': '+done+'/'+total+' thành công, '+failed+
     ' lỗi. Có thể bấm nhập lại; Tendoo quyết định mã SKU đã tồn tại.',
     done,total,subset);
    return;
   }
   if(!['NEW','PROCESSING','QUEUED','PENDING'].includes(status))
    throw Error('Tendoo trả trạng thái chưa được xác minh: '+clean(status));
   await sleep(1350);
  }
  throw Error('Quá thời gian đợi Tendoo. Đã giữ Upload ID để chỉ kiểm tra lại, không gửi file mới.');
 }
 async function work(rec,identity,bytes){
  let posted=false;
  try{
   await emit(rec,'starting','Đang xin đường dẫn tải Excel từ Tendoo…',0,rec.rows);
   dep.assertAuth(identity.bearer,identity);
   const pre=requireObject((await dep.getJson(identity.bearer,'POST',
     '/upload/api/v1/mass-upload/pre-up',
     {original_file_name:rec.originalName,mime_type:'excel'})).data,'pre-up');
   if(pre.file_name_origin!==rec.originalName||
      !/\.xlsx$/i.test(String(pre.file_name||'')))
     throw Error('Tendoo trả tên file khác với phiên AutoTax.');
   const link=dep.signedUrl(pre.link);
   await emit(rec,'uploading','Đang chuyển Excel lên kho tệp Tendoo…',0,rec.rows);
   await dep.uploadS3(link,bytes);
   const confirm=requireObject((await dep.getJson(identity.bearer,'POST',
     '/media/v2/files/confirm',
     {original_file_name:pre.file_name,mime_type:'excel'})).data,'files/confirm');
   if(String(confirm.storage_file_name||'')!==String(pre.file_name))
     throw Error('Tendoo xác nhận tên file không trùng gói vừa gửi.');
   const filePath=dep.storedUrl(confirm.storage_url);
   await emit(rec,'confirmed','Tệp đã lên Tendoo. Đang yêu cầu tạo sản phẩm…',0,rec.rows);
   dep.assertAuth(identity.bearer,identity);
   // Persist BEFORE the potentially mutating POST: response could be lost even
   // when Tendoo has accepted it. Never automatically re-POST this file.
   posted=true;rec.state='IMPORT_UNCONFIRMED';await setReceipt(rec);
   const accepted=requireObject((await dep.getJson(identity.bearer,'POST',
    '/upload/api/v1/mass-upload/import',{
      file_name:pre.file_name,file_name_origin:rec.originalName,
      status:'NEW',file_path:filePath,type:API_TYPE
    })).data,'mass-upload/import');
   if(!UUID.test(accepted.id)||accepted.business_id!==rec.businessId||
      accepted.type!==API_TYPE||accepted.file_name_origin!==rec.originalName||
      accepted.file_name!==pre.file_name||accepted.file_path!==filePath)
    throw Error('Tendoo đã nhận lệnh nhưng phản hồi thiếu Upload ID/loại tác vụ hợp lệ.');
   rec.uploadId=accepted.id;rec.state='PROCESSING';await setReceipt(rec);
   await emit(rec,'processing','Đã nhận Upload ID. Tendoo đang tạo sản phẩm…',0,rec.rows);
   await poll(rec,identity);
  }catch(error){
   // Network timeout after POST is NOT a definitive import failure.
   const status=posted?'unknown':'failed';
   await finish(rec,status,clean(error.message||error)+
     (posted?' Không gửi lại Excel khi chưa xác minh kết quả.':''),0,rec.rows);
  }
 }
 async function start(msg){
  if(busy)throw Error('Một phiên tạo sản phẩm đang chạy. Không gửi trùng.');
  busy=true;
  try{
   const uid=String(msg.userId||''),mst=String(msg.mst||'');
   const sess=(await chrome.storage.local.get('autotax_license_session_v1'))
     .autotax_license_session_v1;
   if(!uid||sess?.user?.id!==uid||!UUID.test(msg.token||''))
    throw Error('Phiên AutoTax đã đổi hoặc yêu cầu tạo sản phẩm không hợp lệ.');
   if(msg.filename!=='Tao_Them_SP_Tendoo.xlsx'||
      !Number.isSafeInteger(msg.rows)||msg.rows<1||msg.rows>2000||
      typeof msg.base64!=='string'||msg.base64.length>Math.ceil(MAX_BYTES/3)*4||
      msg.base64.length%4!==0||/[^A-Za-z0-9+/=]/.test(msg.base64))
    throw Error('Excel sản phẩm vượt giới hạn hoặc không đúng định dạng.');
   let raw;
   try{raw=atob(msg.base64)}catch{throw Error('Không đọc được file Excel sản phẩm.')}
   if(raw.length<100||raw.length>MAX_BYTES||raw.slice(0,2)!=='PK')
    throw Error('File không phải Excel XLSX hợp lệ.');
   const skus=Array.isArray(msg.skus)?msg.skus.map(x=>String(x||'').trim().toUpperCase()):[];
   if(skus.length!==msg.rows||new Set(skus).size!==skus.length||
      skus.some(x=>!/^SPN[0-9]{1,10}$/.test(x)))
    throw Error('Danh sách mã SPN không hợp lệ hoặc có mã trùng trong file.');
   const submitted=Array.isArray(msg.products)?msg.products:[];
   if(submitted.length!==skus.length||!submitted.every((p,i)=>
     p&&String(p.sku||'').trim().toUpperCase()===skus[i]&&
     typeof p.name==='string'&&p.name.trim()&&p.name.length<=300&&
     typeof p.unit==='string'&&p.unit.length<=80))
    throw Error('Danh sách sản phẩm gửi lên không khớp mã SKU của Excel.');
   const catalogRevision=String(msg.catalogRevision||'').slice(0,60);
   const bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
    .map(v=>v.toString(16).padStart(2,'0')).join('');
   const identity=await dep.verify({userId:uid,mst,phone:String(msg.phone||'')});
   if(!UUID.test(identity.activeBusinessId||''))throw Error('Không xác minh được cửa hàng Tendoo.');
   const key=[uid,identity.activeBusinessId,hash].join('::');
   const existing=await receipts();
   const old=existing[key];
   // Each intentional click is a NEW attempt; Tendoo itself rejects
   // duplicate products. Never permanently block the button because an
   // earlier request timed out, lost its acknowledgement, or was partial.
   // busy (above) is still the in-flight double-click guard.
   const rec={key,token:msg.token,userId:uid,mst,businessId:identity.activeBusinessId,
    originalName:crypto.randomUUID()+'.xlsx',hash,skus,rows:msg.rows,
    state:'PREPARING',createdAt:Date.now(),uploadId:''};
   // Keep product names ONLY in AES-GCM encrypted device storage. Receipts and
   // progress contain no plaintext product names; no Supabase SKU sync.
   await globalThis.DemoSecureStorage.setItem(PENDING_PREFIX+rec.token,JSON.stringify({
    token:rec.token,userId:uid,mst,catalogRevision,
    products:submitted.map(p=>({sku:String(p.sku).trim().toUpperCase(),
      name:p.name.trim(),unit:p.unit.trim()}))
   }));
   await setReceipt(rec);
   await chrome.storage.local.set({[GUIDE]:{state:'starting',userId:uid,at:Date.now()}});
   void work(rec,identity,bytes).finally(()=>{busy=false}).catch(()=>{busy=false});
   return {ok:true,started:true,token:rec.token};
  }catch(error){busy=false;throw error;}
 }
 async function resume(msg){
  if(busy)throw Error('Một tác vụ tạo sản phẩm đang chạy.');
  busy=true;
  try{
   const sess=(await chrome.storage.local.get('autotax_license_session_v1'))
     .autotax_license_session_v1;
   const uid=String(sess?.user?.id||'');
   const rec=Object.values(await receipts()).find(x=>
    x.token===msg.token&&x.userId===uid&&UUID.test(x.uploadId||''));
   if(!rec||!['PROCESSING','UNCONFIRMED'].includes(rec.state))
    throw Error('Không có Upload ID hợp lệ để tiếp tục theo dõi.');
   const identity=await dep.verify({userId:uid,mst:rec.mst,phone:String(msg.phone||'')});
   if(identity.activeBusinessId!==rec.businessId)throw Error('Cửa hàng Tendoo đã đổi.');
   await emit(rec,'processing','Đang tiếp tục theo dõi Upload ID cũ, không tải file lại…');
   void poll(rec,identity).catch(async error=>{
    await finish(rec,'unknown',clean(error.message||error)+
      ' Không gửi lại Excel, chỉ kiểm tra trạng thái upload.',0,rec.rows)
   }).finally(()=>{busy=false});
   return {ok:true,resumed:true};
  }catch(error){busy=false;throw error}
 }
 async function status(){
  const sess=(await chrome.storage.local.get('autotax_license_session_v1'))
    .autotax_license_session_v1;
  const uid=String(sess?.user?.id||'');
  const item=(await chrome.storage.local.get(PROGRESS))[PROGRESS];
  if(!uid||item?.userId!==uid)return {ok:true,progress:null};
  return {ok:true,progress:item};
 }
 return Object.freeze({start,resume,status});
}
globalThis.AutoTaxTendooProducts=Object.freeze({create});
// Pure verifier for deterministic QA; no network, credentials or mutations.
globalThis.AutoTaxTendooSkuEvidence=Object.freeze({confirmedSkuSubset});
})();