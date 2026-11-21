/* AutoTax Android 1.3.0.1: private and public storage for PDF, ZIP, XLSX, XML, PNG and images.
 * Loaded only by the trusted AutoTax Android WebView. Does not affect Web/PWA.
 * File bytes stay on-device: the bridge streams bounded base64 chunks into the
 * Android app cache and publishes the result through MediaStore or chosen SAF.
 */
(()=>{
 'use strict';
 if(window.__AutoTaxApkDownloadBridgeReady)return;
 const native=window.AutoTaxAndroid,token=window.__AutoTaxNativeToken;
 if(!native||!token||!/\bAutoTaxApp\/(?:1\.3\.0\.1|1\.2\.(?:3|4)(?:\.\d+)?)\b/i.test(navigator.userAgent))return;
 window.__AutoTaxApkDownloadBridgeReady=true;
 const MAX_BYTES=128*1024*1024,CHUNK=48*1024;
 const nativeAck=/\bAutoTaxApp\/(?:1\.3\.0\.1|1\.2\.4(?:\.\d+)?)\b/i.test(navigator.userAgent);
 const safeName=name=>String(name||'AutoTax_export').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,150);
 async function saveBlob(name,data,mime='application/octet-stream'){
  const blob=data instanceof Blob?data:new Blob([data],{type:mime});
  if(!blob.size||blob.size>MAX_BYTES)
   throw Error('Tệp phải có dữ liệu và không vượt quá 128 MB.');
  const fileName=safeName(name);
  const contentType=String(blob.type||mime).split(';')[0]||'application/octet-stream';
  const id=native.beginFile(token,fileName,contentType);
  if(!id)throw Error('APK chưa thể bắt đầu lưu tệp.');
  try{
   for(let offset=0;offset<blob.size;offset+=CHUNK){
    const bytes=new Uint8Array(await blob.slice(offset,offset+CHUNK).arrayBuffer());
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)
     binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    if(!native.appendChunk(token,id,btoa(binary)))
     throw Error('APK không nhận được đầy đủ nội dung tệp.');
   }
   if(nativeAck){
    return await new Promise((resolve,reject)=>{
     const cleanup=()=>{clearTimeout(timer);window.removeEventListener('autotax-native-download-result',onResult)};
     const onResult=event=>{
      if(event.detail?.id!==id)return;
      cleanup();
      if(event.detail?.ok)resolve(fileName);
      else reject(Error(event.detail?.message||'APK không ghi được tệp.'));
     };
     const timer=setTimeout(()=>{
      cleanup();reject(Error('Chưa nhận được xác nhận lưu tệp từ Android.'));
     },120000);
     window.addEventListener('autotax-native-download-result',onResult);
     if(!native.finishFile(token,id)){
      cleanup();reject(Error('APK không thể hoàn tất tệp.'));
     }
    });
   }
   if(!native.finishFile(token,id))throw Error('APK không thể hoàn tất tệp.');
   return fileName;
  }catch(error){
   try{native.abortFile(token,id)}catch{}
   throw error;
  }
 }
 async function downloadFromAnchor(anchor){
  const href=anchor.href;
  if(/^https:\/\//i.test(href)){
   if(!native.downloadHttps(token,href,anchor.getAttribute('download')||'',
       'application/octet-stream',navigator.userAgent))
    throw Error('Android không chấp nhận đường dẫn tải HTTPS này.');
   return anchor.getAttribute('download')||'Tệp tải xuống';
  }
  const response=await fetch(href);
  if(!response.ok)throw Error('Không đọc được tệp tải xuống.');
  const blob=await response.blob();
  const fallback=(blob.type==='application/pdf'?'AutoTax.pdf':
    blob.type.startsWith('image/')?'AutoTax.png':'AutoTax_download');
  return saveBlob(anchor.getAttribute('download')||fallback,blob,blob.type);
 }
 const originalClick=HTMLAnchorElement.prototype.click;
 HTMLAnchorElement.prototype.click=function(){
  const url=String(this.href||'');
  if(this.hasAttribute('download')&&/^(?:blob:|data:|https:\/\/)/i.test(url)){
   void downloadFromAnchor(this).catch(error=>
    console.error('AutoTax APK không lưu được file:',error?.message||error));
   return;
  }
  return originalClick.apply(this,arguments);
 };
 document.addEventListener('click',event=>{
  const target=event.target?.closest?.('a[download]');
  if(!target||!/^(?:blob:|data:|https:\/\/)/i.test(target.href||''))return;
  event.preventDefault();
  void downloadFromAnchor(target).catch(error=>
   console.error('AutoTax APK không lưu được file:',error?.message||error));
 },true);
 // Direct image/PDF/document links must be handled inside Android even if
 // the issuing site forgot to add the HTML download attribute.
 const downloadLinkPattern=/\.(?:pdf|xml|xlsx?|csv|zip|png|jpe?g|webp|gif|bmp|heic|avif|svg|txt)(?:$)/i;
 function isDirectDownload(href){
  try{
   const u=new URL(href,location.href);
   if(u.protocol!=='https:')return false;
   if(downloadLinkPattern.test(u.pathname))return true;
   const keys=['download','attachment','export','filetype','format'];
   return keys.some(key=>{
    const value=u.searchParams.get(key);
    return value!==null&&(/^(?:1|true|yes|pdf|xml|xlsx?|zip|png|jpe?g|webp|csv)$/i.test(value)||key==='download');
   });
  }catch{return false}
 }
 document.addEventListener('click',event=>{
  const anchor=event.target?.closest?.('a[href]');
  if(!anchor||anchor.hasAttribute('download')||!isDirectDownload(anchor.href))return;
  event.preventDefault();
  void downloadFromAnchor(anchor).catch(error=>
   console.error('AutoTax APK không tải được liên kết tệp:',error?.message||error));
 },true);

 async function changeFolder(){
  return new Promise((resolve,reject)=>{
   let settled=false;
   const finish=(error)=>{
    if(settled)return;settled=true;
    clearTimeout(timeout);
    window.removeEventListener('autotax-apk-folder-changed',ok);
    window.removeEventListener('autotax-apk-folder-cancelled',cancel);
    if(error)reject(error);else resolve(folderName());
   };
   const ok=()=>finish();
   const cancel=()=>finish(Error('Bạn chưa chọn thư mục lưu.'));
   const timeout=setTimeout(()=>finish(Error('Hộp chọn thư mục chưa hoàn thành.')),120000);
   window.addEventListener('autotax-apk-folder-changed',ok,{once:true});
   window.addEventListener('autotax-apk-folder-cancelled',cancel,{once:true});
   try{native.chooseFolder(token)}catch(error){finish(error)}
  });
 }
 function folderName(){try{return native.folderName(token)}catch{return 'Downloads/AutoTax'}}
 window.AutoTaxNativeDownloads=Object.freeze({
  isAvailable:true,storageScope:'app',saveBlob,
  saveImage:(name,data,mime='image/png')=>saveBlob(name,data,mime),
  saveData:(name,data,mime='application/json')=>saveBlob(name,
   typeof data==='string'?data:JSON.stringify(data),mime),
  changeFolder,folderName
 });
 window.addEventListener('autotax-apk-folder-changed',()=>{
  document.dispatchEvent(new CustomEvent('autotax-download-folder-changed',{
   detail:{label:folderName()}
  }));
 });
})();
