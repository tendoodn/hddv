/* Desktop Web <-> Add-on local original XML, confined to the official Web origin.
 * No XML is sent to Supabase; Auth/RPC only confirm both sessions and the MST.
 */
(()=>{'use strict';
 const TYPE='autotax-local-xml-external-v1',OFF='local-xml-offscreen.html',contract=globalThis.AutoTaxContract;
 let opening=null;const checks=new Map();
 const current=async()=>((await chrome.storage.local.get(contract.auth.sessionKey))[contract.auth.sessionKey]);
 const bearer=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{20,8192}$/.test(v);
 const sameSession=(a,b)=>a?.user?.id===b?.user?.id&&a?.access_token===b?.access_token;
 async function api(token,path,body){
  const r=await fetch(contract.supabase.url+path,{method:body===undefined?'GET':'POST',headers:{apikey:contract.supabase.publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('local_xml_access_denied');return r.json();
 }
 async function authorized(scope,webToken,session){
  if(!bearer(webToken)||!bearer(session?.access_token)||session.user?.id!==scope.userId)throw Error('local_xml_account_mismatch');
  const fingerprint=await globalThis.AutoTaxLocalXml.hash(new TextEncoder().encode(JSON.stringify([scope.userId,scope.mst,webToken,session.access_token])));
  const now=Date.now();for(const [k,v] of checks)if(v.expires<=now)checks.delete(k);
  const prior=checks.get(fingerprint);if(prior){await prior.promise;return;}
  // Brief, bounded cache to avoid multiplying Supabase calls during a batch.
  if(checks.size>=32)checks.delete(checks.keys().next().value);
  const prove=async token=>{
   const [user,rights,tier]=await Promise.all([api(token,'/auth/v1/user'),api(token,'/rest/v1/rpc/autotax_verify_session_mst_v118',{p_mst:scope.mst}),api(token,'/rest/v1/rpc/autotax_tracuu_access_v1',{})]);
   if(user?.id!==scope.userId||!user.email_confirmed_at||user.is_anonymous===true||user.app_metadata?.autotax_force_password_change||rights?.allowed!==true||tier?.free_only!==false)throw Error('local_xml_access_denied');
  };
  const promise=Promise.all([prove(webToken),...(webToken===session.access_token?[]:[prove(session.access_token)])]);
  checks.set(fingerprint,{expires:now+5000,promise});try{await promise;}catch(e){checks.delete(fingerprint);throw e;}
 }
 async function offscreen(){
  if(!chrome.offscreen?.createDocument)throw Error('local_xml_offscreen_unavailable');
  if(opening)return opening;
  opening=(async()=>{const url=chrome.runtime.getURL(OFF);let present=false;
   if(chrome.runtime.getContexts)present=(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[url]})).length>0;
   else present=(await clients.matchAll()).some(x=>x.url===url);
   if(!present)await chrome.offscreen.createDocument({url:OFF,reasons:['DOM_PARSER'],justification:'Verify original invoice XML with the existing local parser for same-account Web and Add-on storage.'});
  })();try{await opening;}finally{opening=null;}
 }
 chrome.runtime.onMessageExternal.addListener((msg,sender,reply)=>{
  if(msg?.type!==TYPE)return false;
  let origin;try{origin=new URL(String(sender?.url||sender?.origin||'')).origin;}catch{return false;}
  if(origin!=='https://tracuuhoadon.top'||(sender.frameId!==undefined&&sender.frameId!==0))return false;
  (async()=>{
   const cache=globalThis.AutoTaxLocalXml,scope=msg.scope;
   if(!scope||!/^\d{10}$|^\d{12}$|^\d{13}$/.test(String(scope.mst||''))||!['get','put','clear'].includes(msg.op))throw Error('invalid_scope');
   if(msg.op!=='clear'&&!cache.identity(scope,msg.row))throw Error('invalid_invoice_identity');
   if(msg.op==='put')cache.decode(msg.xmlBase64); // reject oversized/invalid transport before auth/network
   const session=await current();await authorized(scope,msg.webToken,session);
   if(!sameSession(session,await current()))throw Error('local_xml_account_changed');
   await offscreen();
   const result=await chrome.runtime.sendMessage({type:'autotax-local-xml-offscreen-v1',op:msg.op,scope,row:msg.row,xmlBase64:msg.op==='put'?msg.xmlBase64:undefined});
   if(!sameSession(session,await current()))throw Error('local_xml_account_changed');
   return result||{ok:false,error:'local_xml_unverified'};
  })().then(reply,e=>reply({ok:false,error:String(e?.message||'local_xml_unavailable').slice(0,100)}));return true;
 });
})();
