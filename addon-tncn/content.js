/* Bridge between tracuuhoadon.top/mst and the extension service worker.
   Page -> window.postMessage({source:'autotax-mst-page',id,op,...})
   Ext  -> window.postMessage({source:'autotax-tncn-bridge',id,reply}) */
(()=>{
'use strict';
const VERSION=chrome.runtime.getManifest().version;
document.documentElement.dataset.autotaxTncnBridge=VERSION;
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const m=event.data;
 if(!m||m.source!=='autotax-mst-page'||typeof m.id!=='string'||m.id.length>64)return;
 if(!['ping','official_captcha','official_lookup'].includes(m.op))return;
 const payload={op:m.op,kind:m.kind==='business'?'business':'personal',
  identifier:String(m.identifier||'').slice(0,20),captcha:String(m.captcha||'').slice(0,12)};
 chrome.runtime.sendMessage(payload,reply=>{
  const err=chrome.runtime.lastError;
  window.postMessage({source:'autotax-tncn-bridge',id:m.id,
   reply:err?{success:false,error:'bridge_unavailable'}:reply},location.origin);
 });
});
window.postMessage({source:'autotax-tncn-bridge',id:'ready',reply:{success:true,version:VERSION}},location.origin);
})();
