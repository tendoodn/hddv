/* Isolated demo page bridge. Page can see invoice headers, never raw XLSX or tokens. */
(() => {'use strict';
if(location.origin!=='https://tracuuhoadon.top'||!location.pathname.startsWith('/demo/'))return;
window.addEventListener('message',async e=>{
 if(e.source!==window||e.origin!==location.origin)return;
 const type=e.data?.type,nonce=String(e.data?.nonce||'');
 if(!/^[0-9a-f-]{36}$/i.test(nonce))return;
 if(type!=='AUTOTAX_DEMO_GET_QUEUE'&&type!=='AUTOTAX_DEMO_OPEN_INVOICE')return;
 let reply;
 try{
  reply=await chrome.runtime.sendMessage({
   type:type==='AUTOTAX_DEMO_GET_QUEUE'?'autotax-demo-web-list':'autotax-demo-web-open',
   invoiceKey:type==='AUTOTAX_DEMO_OPEN_INVOICE'?String(e.data.invoiceKey||''):''
  });
 }catch(error){reply={ok:false,error:error.message}}
 window.postMessage({type:'AUTOTAX_DEMO_REPLY',nonce,reply},location.origin);
});
})();