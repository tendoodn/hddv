/* AutoTax Android 1.2.4: native saves for PDF, ZIP, XLSX, XML and full-page PNG.
 * Loaded only by the trusted AutoTax Android WebView. Does not affect Web/PWA.
 * File bytes stay on-device: the bridge streams bounded base64 chunks into the
 * Android app cache and publishes the result through MediaStore or chosen SAF.
 */
(()=>{
 'use strict';
 if(window.__AutoTaxApkDownloadBridgeReady)return;
 const native=window.AutoTaxAndroid,token=window.__AutoTaxNativeToken;
 if(!native||!token||!/\bAutoTaxApp\/1\.2\.(?:3|4)\b/i.test(navigator.userAgent))return;
 window.__AutoTaxApkDownloadBridgeReady=true;
 const MAX_BYTES=128*1024*1024,CHUNK=48*1024;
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
   if(!native.finishFile(token,id))throw Error('APK không thể hoàn tất tệp.');
   return fileName;
  }catch(error){
   try{native.abortFile(token,id)}catch{}
   throw error;
  }
 }
 async function downloadFromAnchor(anchor){
  const href=anchor.href;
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
  if(this.hasAttribute('download')&&/^(?:blob:|data:)/i.test(url)){
   void downloadFromAnchor(this).catch(error=>
    console.error('AutoTax APK không lưu được file:',error?.message||error));
   return;
  }
  return originalClick.apply(this,arguments);
 };
 document.addEventListener('click',event=>{
  const target=event.target?.closest?.('a[download]');
  if(!target||!/^(?:blob:|data:)/i.test(target.href||''))return;
  event.preventDefault();
  void downloadFromAnchor(target).catch(error=>
   console.error('AutoTax APK không lưu được file:',error?.message||error));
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
  isAvailable:true,saveBlob,changeFolder,folderName
 });
 window.addEventListener('autotax-apk-folder-changed',()=>{
  document.dispatchEvent(new CustomEvent('autotax-download-folder-changed',{
   detail:{label:folderName()}
  }));
 });
})();
