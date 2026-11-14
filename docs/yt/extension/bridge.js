(() => {
"use strict";
const bridgeOrigin=location.origin;
if(!["https://tracuuhoadon.top","https://tracuuhoadon.pages.dev"].includes(bridgeOrigin))return;
window.postMessage({source:"automedia-extension",type:"READY"},bridgeOrigin);
window.addEventListener("message",e=>{
  if(e.source!==window||e.origin!==bridgeOrigin||e.data?.source!=="automedia-web")return;
  if(!["AM_LIST","AM_DOWNLOAD","AM_CLEAR","AM_HLS_QUALITIES","AM_HLS_DOWNLOAD"].includes(e.data.type))return;
  chrome.runtime.sendMessage({type:e.data.type,id:e.data.id,index:e.data.index},response=>{
    window.postMessage({source:"automedia-extension",type:"REPLY",requestId:e.data.requestId,response:response||{ok:false,error:chrome.runtime.lastError?.message||"Tiện ích chưa phản hồi"}},bridgeOrigin);
  });
});
})();
