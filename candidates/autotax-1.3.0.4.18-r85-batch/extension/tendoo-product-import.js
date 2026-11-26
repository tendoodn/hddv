/* AutoTax product importer: uses Tendoo's own UI, never fabricates import task types. */
(()=>{'use strict';
 if(window.__autotaxTendooProductsV1)return;
 window.__autotaxTendooProductsV1=true;
 const SOURCE='autotax-tendoo-products-native-v1';
 const CONTRACT=globalThis.AutoTaxContract;
 const PRODUCT_URL=CONTRACT?.paths.products||'https://seller-v3.tendoo.vn/products-v2';
 const FAILED_URL=CONTRACT?.paths.uploadHistory||'https://seller-v3.tendoo.vn/setting/upload-management';
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const normalize=s=>String(s||'').replace(/\s+/g,' ').trim().toLocaleLowerCase('vi');
 const visible=el=>!!(el&&el.isConnected&&el.getClientRects().length);
 const buttons=()=>[...document.querySelectorAll('button,[role="button"],[role="menuitem"],li[role="option"]')].filter(visible);
 function byLabel(pattern){return buttons().find(el=>pattern.test(normalize(el.textContent)));}
 async function until(fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){
   const result=fn();if(result)return result;await sleep(180);
 }return null}
 const host=document.createElement('div');
 host.style.cssText='position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
 const root=host.attachShadow({mode:'closed'});
 const box=document.createElement('section');
 box.style.cssText='position:fixed;right:12px;top:12px;width:min(450px,calc(100vw - 24px));padding:18px;background:#fff;color:#173047;border-radius:16px;border:2px solid #15865c;box-shadow:0 10px 40px #0004;font:16px/1.5 system-ui,Arial;pointer-events:auto';
 const title=document.createElement('strong');title.style.cssText='font-size:20px;display:block;margin-bottom:8px';
 const info=document.createElement('div');info.setAttribute('role','status');
 box.append(title,info);root.append(box);
 function show(heading,detail,color='#15865c'){if(!host.isConnected)(document.body||document.documentElement).append(host);
  box.style.borderColor=color;title.textContent=heading;info.textContent=detail;}
 let active=false,expectedId='',taskToken='',settled=false;
 async function notify(state,message){
  try{await chrome.runtime.sendMessage({type:'autotax-tendoo-product-import-update',
    token:taskToken,state,message:String(message||'').slice(0,260)});}catch{}
 }
 async function conclude(success,detail){
  if(settled)return;settled=true;
  const state=success===true?'success':success===false?'failed':'unknown';
  await notify(state,detail);
  show(success===true?'✓ ĐÃ TẠO SẢN PHẨM':success===null?'? CHƯA XÁC NHẬN KẾT QUẢ':'✕ NHẬP SẢN PHẨM THẤT BẠI',
   detail+(success===true?' · Tự trở về danh sách sau 3 giây.':
     success===false?' · Đã xác nhận thất bại, chuyển tới lịch sử import.':
     ' · Vẫn ở trang sản phẩm; kiểm tra lại trên Tendoo, không tự gửi file lần hai.'),
     success===true?'#15865c':success===null?'#c08418':'#d32f45');
  if(success===null)return;
  await sleep(3000);
  host.remove();location.assign(success===true?PRODUCT_URL:FAILED_URL);
 }
 async function getStatus(uploadId){
  return chrome.runtime.sendMessage({type:'autotax-tendoo-product-import-status',
   token:taskToken,uploadId});
 }
 async function poll(uploadId){
  const end=Date.now()+100000;
  while(Date.now()<end&&!settled){
   const result=await getStatus(uploadId);
   if(!result?.ok)throw Error(result?.error||'Không đọc được trạng thái nhập từ Tendoo.');
   const status=normalize(result.status).toUpperCase(),total=result.total||0;
   const good=result.success||0,bad=result.failed||0;
   const progressText='Tendoo: '+(status||'Đang kiểm tra')+(total?' · '+good+'/'+total+' dòng':'');
   show('ĐANG XỬ LÝ FILE',progressText);
   void notify('processing',progressText);
   if(['FAILED','FAIL','ERROR','CANCELED','CANCELLED'].includes(status)||bad>0){
    await conclude(false,'Tendoo báo '+status+', thành công '+good+', lỗi '+bad+'.');return;
   }
   if(['DONE','COMPLETED','SUCCESS'].includes(status)){
    if(total>0&&good===total&&bad===0){await conclude(true,'Tendoo xác nhận '+good+'/'+total+' sản phẩm.');return;}
    throw Error('Tendoo đã kết thúc nhưng chưa xác minh được số dòng thành công.');
   }
   await sleep(1400);
  }
  throw Error('Tendoo chưa có kết quả cuối cùng. Không được coi là thành công.');
 }
 window.addEventListener('message',event=>{
  if(event.source!==window||event.origin!==location.origin||event.data?.source!==SOURCE||!active||settled)return;
  const data=event.data;
  if(data.kind!=='accepted'||!/^[0-9a-f-]{36}$/i.test(data.uploadId)||expectedId)return;
  expectedId=data.uploadId;
  void poll(expectedId).catch(error=>conclude(null,error.message));
 });
 async function start(payload){
  if(active)throw Error('Tác vụ đã chạy; không gửi file lần thứ hai.');
  if(location.origin!=='https://seller-v3.tendoo.vn'||location.pathname!=='/products-v2')
   throw Error('Hãy mở đúng trang sản phẩm Tendoo.');
  if(!/^[0-9a-f-]{36}$/i.test(String(payload?.token||''))||
     payload.filename!=='Tao_Them_SP_Tendoo.xlsx'||typeof payload.base64!=='string'||
     payload.base64.length>7*1024*1024)throw Error('Dữ liệu Excel không hợp lệ.');
  taskToken=payload.token;active=true;
  show('AUTOTAX ĐANG NHẬP SẢN PHẨM','Đang mở chức năng Nhập file của Tendoo…');
  try{
   // Recorded Tendoo DOM: <button><strong>Nhập file</strong></button>.
   // The button is asynchronous after route load; waiting prevents the old
   // manual-click deadlock when AutoTax ran before React mounted the toolbar.
   const entry=await until(()=>byLabel(/^nhập file\b|^nhập phiếu\b/),25000);
   if(!entry)throw Error('Chưa tìm thấy nút Nhập file trong trang Sản phẩm Tendoo.');
   entry.click();
   show('ĐANG MỞ MENU','Đã bấm Nhập file; đang chọn Tạo nhiều sản phẩm…');
   const findExcelField=()=>[...document.querySelectorAll('input[type="file"]')]
    .find(el=>!el.disabled&&el.name==='file'&&
      /\.(?:xls|xlsx)/i.test(el.accept||'')&&el.closest('form'));
   // Tendoo products-v2 opens a dropdown, then "Tạo nhiều sản phẩm"
   // opens the actual XLSX form. Some future builds may open it directly.
   const entryState=await until(()=>{
    const field=findExcelField();
    if(field)return {field};
    const option=byLabel(/^tạo nhiều sản phẩm$|^thêm nhiều sản phẩm$/);
    return option?{option}:null;
   },12000);
   if(!entryState)throw Error('Không thấy lựa chọn Tạo nhiều sản phẩm của Tendoo.');
   if(entryState.option){
    entryState.option.click();
    show('ĐANG MỞ FORM','Đã chọn Tạo nhiều sản phẩm; đang chờ biểu mẫu XLSX…');
   }
   const input=entryState.field||await until(findExcelField,25000);
   if(!input)throw Error('Tendoo chưa mở ô nhận file Excel sau khi chọn Tạo nhiều sản phẩm.');
   const binary=atob(payload.base64),bytes=new Uint8Array(binary.length);
   for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
   const file=new File([bytes],payload.filename,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
   const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
   input.dispatchEvent(new Event('input',{bubbles:true}));
   input.dispatchEvent(new Event('change',{bubbles:true}));
   show('ĐÃ CHỌN FILE','Tendoo đang đọc '+payload.filename+'; chờ phản hồi nhập sản phẩm…');
   // Use Tendoo's own final action, never post a guessed mass-upload/import body.
   const uploadForm=input.closest('form');
   if(!uploadForm)throw Error('Form nhập XLSX trên Tendoo chưa sẵn sàng.');
   const submit=await until(()=>[...uploadForm.querySelectorAll('button')].find(el=>
    visible(el)&&!el.disabled&&/^(tạo|tải lên|xác nhận|nhập|bắt đầu nhập)$/.test(normalize(el.textContent))
   ),25000);
   // Tendoo renders <button disabled><span>Tạo</span></button> until the
   // selected XLSX has been parsed. Click only inside its own form.
   if(submit&&!expectedId){
    show('ĐANG NHẬP SẢN PHẨM','Đã nạp XLSX và tự bấm '+normalize(submit.textContent)+'; đang chờ Tendoo xác nhận…');
    submit.click();
   }else if(!submit&&!expectedId)
    throw Error('Nút Tạo của Tendoo chưa được kích hoạt sau khi chọn file.');
   const cutoff=Date.now()+45000;
   while(!expectedId&&!settled&&Date.now()<cutoff)await sleep(250);
   if(!expectedId&&!settled)throw Error('Tendoo chưa xác nhận đã nhận file. Không tự gửi lại; kiểm tra giao diện sản phẩm để tránh nhập trùng.');
   return {ok:true,started:true};
  }catch(error){
   // A missing UI acknowledgement is *unknown*, not proof that Tendoo rejected import.
   await conclude(null,error.message||String(error));
   return {ok:false,uncertain:true,error:String(error.message||error)};
  }
 }
 chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.type!=='autotax-tendoo-products-start')return false;
  if(sender.id!==chrome.runtime.id){reply({ok:false});return false}
  void start(msg).then(reply,error=>reply({ok:false,error:String(error?.message||error)}));
  return true;
 });
})();