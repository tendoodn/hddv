/* Private parser document: use the existing invoice parser, not a second XML engine. */
(()=>{'use strict';
 chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.type!=='autotax-local-xml-offscreen-v1'||sender.id!==chrome.runtime.id||sender.tab|| (sender.url&&!sender.url.startsWith(chrome.runtime.getURL(''))))return false;
  (async()=>{
   const cache=globalThis.AutoTaxLocalXml;
   if(msg.op==='get'){
    const b=await cache.read(msg.scope,msg.row);if(!b)return {ok:true,found:false};
    if(!cache.parse(msg.scope,msg.row,b))throw Error('local_xml_invalid');
    return {ok:true,found:true,xmlBase64:cache.encode(b),sha256:await cache.hash(b)};
   }
   if(msg.op==='put'){
    const b=cache.decode(msg.xmlBase64);if(!cache.parse(msg.scope,msg.row,b))throw Error('xml_identity_mismatch');
    return cache.write(msg.scope,msg.row,b);
   }
   if(msg.op==='clear')return {ok:await cache.clear(msg.scope.userId,msg.scope.mst)};
   throw Error('invalid_local_xml_operation');
  })().then(reply,()=>reply({ok:false,error:'local_xml_unverified'}));return true;
 });
})();
