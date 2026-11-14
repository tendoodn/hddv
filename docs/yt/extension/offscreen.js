"use strict";
// Offscreen has DOM/Blob URL APIs but no chrome.downloads. The service worker
// invokes chrome.downloads.download() after receiving the blob URL.
const generated=new Map();
let assembling=false;
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
 if(message?.target!=="offscreen")return false;
 if(message.type==="AM_HLS_RELEASE"){
   const url=generated.get(message.id);
   if(url){URL.revokeObjectURL(url);generated.delete(message.id)}
   sendResponse({ok:true});return false;
 }
 if(message.type!=="AM_HLS_ASSEMBLE")return false;
 if(assembling){sendResponse({ok:false,error:"Đang xử lý luồng HLS khác."});return false}
 assembling=true;
 (async()=>{
   const result=await AutoMediaHLS.assemble(message.url,message.index);
   const blobUrl=URL.createObjectURL(result.blob);
   generated.set(message.job,blobUrl);
   return {ok:true,blobUrl,extension:result.extension,bytes:result.bytes,job:message.job};
 })().then(sendResponse).catch(e=>sendResponse({ok:false,error:String(e?.message||"HLS xử lý thất bại")})).finally(()=>{assembling=false});
 return true;
});
