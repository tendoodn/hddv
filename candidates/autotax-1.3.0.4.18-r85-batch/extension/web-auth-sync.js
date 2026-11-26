(()=>{
'use strict';
if(window.__AutoTaxWebAuthSync)return;
window.__AutoTaxWebAuthSync=true;
const CONTRACT=globalThis.AutoTaxContract;
const STORE=CONTRACT?.auth?.sessionKey||'autotax_license_session_v1';
const SYNC=CONTRACT?.auth.syncKey||'autotax_auth_sync_v1';
const MANUAL_SIGNOUT=CONTRACT?.auth.manualLogoutKey||'autotax_extension_explicit_logout_v12412';
const MST_SYNC=CONTRACT?.auth.mstSyncKey||'autotax_selected_mst_sync_v124g';
const WEB_SOURCE=CONTRACT?.auth.webSource||'autotax-web-auth-v1';
const EXT_SOURCE=CONTRACT?.auth.addonSource||'autotax-extension-auth-v1';
const ISSUER_REQUEST='AUTOTAX_VINVOICE_WEB_REQUEST_V1';
const ISSUER_REPLY='AUTOTAX_VINVOICE_WEB_REPLY_V1';
const ISSUER_PING='AUTOTAX_VINVOICE_WEB_PING_V1';
const ISSUER_PONG='AUTOTAX_VINVOICE_WEB_READY_V1';
const ISSUER_OPEN='AUTOTAX_VINVOICE_WEB_OPEN_V1';
const ISSUER_OPENED='AUTOTAX_VINVOICE_WEB_OPENED_V1';
const PANEL_OPEN='AUTOTAX_ISSUER_PANEL_OPEN_V1';
const PANEL_OPENED='AUTOTAX_ISSUER_PANEL_OPENED_V1';
const ISSUER_QUEUE='AUTOTAX_ISSUER_WEB_QUEUE_V1';
const ISSUER_QUEUED='AUTOTAX_ISSUER_WEB_QUEUED_V1';
const REGISTRY_DIRECT='AUTOTAX_ISSUER_REGISTRY_WEB_DIRECT_V1';
const REGISTRY_RESULT='AUTOTAX_ISSUER_REGISTRY_WEB_RESULT_V1';
const MISA_DIRECT='AUTOTAX_ISSUER_MISA_WEB_DIRECT_V1';
const MISA_RESULT='AUTOTAX_ISSUER_MISA_WEB_RESULT_V1';
const origin=location.origin;
const validSession=s=>!!(s&&typeof s==='object'&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'&&s.user?.id);
const cleanSession=s=>validSession(s)?{
 access_token:s.access_token,
 refresh_token:s.refresh_token,
 token_type:s.token_type||'bearer',
 expires_in:Number(s.expires_in||0)||undefined,
 expires_at:Number(s.expires_at||0)||undefined,
 user:s.user
}:null;
async function readState(){
 const data=await chrome.storage.local.get([STORE,SYNC,MANUAL_SIGNOUT]);
 const stored=cleanSession(data[STORE]);
 const sync=data[SYNC]&&typeof data[SYNC]==='object'?data[SYNC]:null;
 const signout=data[MANUAL_SIGNOUT];
 // An explicit logout is durable. Never advertise a stale session cached by
 // another Web tab, an in-flight refresh or a previous Side Panel instance.
 if(Number(signout?.at)>0)return {
  state:'signed_out',session:null,
  syncedAt:Math.max(Number(sync?.syncedAt)||0,Number(signout.at)),
  authSource:signout.source==='web'?'web':'extension',
  logoutAt:Number(signout.at),explicitLogout:true
 };
 if(sync&&Number(sync.syncedAt)>0){
  return {
   state:sync.state==='signed_in'&&cleanSession(sync.session)?'signed_in':
    sync.state==='signed_out'?'signed_out':'unknown',
   session:sync.state==='signed_in'?cleanSession(sync.session):null,
   syncedAt:Number(sync.syncedAt)||0,
   initialInstall:sync.initialInstall===true,
   authSource:sync.source||null,
   explicitLogin:sync.explicitLogin===true,
   explicitLogout:sync.explicitLogout===true,
   logoutAt:Number(data[MANUAL_SIGNOUT]?.at||0)
  };
 }
 return {state:stored?'signed_in':'unknown',session:stored,syncedAt:0};
}
function send(state){
 window.postMessage({source:EXT_SOURCE,type:'state',...state},origin);
}
// Reloading/updating an unpacked Add-on invalidates old content-script
// contexts until the tab is refreshed. This is NOT a logout signal.
const contextAlive=()=>{try{return !!chrome.runtime?.id}catch{return false}};
async function publish(){
 if(!contextAlive())return;
 try{send(await readState())}catch(error){
  if(!contextAlive()||/Extension context invalidated/i.test(String(error)))return;
  console.warn('AutoTax Web sync read unavailable:',String(error?.message||error).slice(0,140));
 }
}
const validMst=mst=>/^(?:\d{10}|\d{12}|\d{13})$/.test(mst);
const normalizeMst=value=>String(value||'').replace(/\D/g,'');
async function publishMst(){
 if(!contextAlive())return;
 try{
  const data=await chrome.storage.local.get([STORE,MST_SYNC]);
  const selected=data[MST_SYNC],userId=data[STORE]?.user?.id;
  if(!selected||selected.userId!==userId||!validMst(selected.mst))return;
  window.postMessage({source:EXT_SOURCE,type:'mst-state',
   userId,mst:selected.mst,syncedAt:selected.syncedAt},origin);
 }catch(error){
  if(!contextAlive()||/Extension context invalidated/i.test(String(error)))return;
  console.warn('AutoTax MST sync read unavailable:',String(error?.message||error).slice(0,140));
 }
}
window.addEventListener('message',event=>{
 if(!contextAlive()||event.source!==window||event.origin!==origin)return;
 const msg=event.data;
 if(msg?.source===REGISTRY_DIRECT){
  const payload={type:'issuer-reference-direct',accountId:msg.accountId,
   ownerMst:msg.ownerMst,sellerMst:msg.sellerMst,buyerMst:msg.buyerMst,
   invoiceNumber:msg.invoiceNumber,series:msg.series,code:msg.code,
   link:msg.link,ngcnhat:msg.ngcnhat,msttcgp:msg.msttcgp,
   templateCode:msg.templateCode,providerInvoiceId:msg.providerInvoiceId,
   qrCode:msg.qrCode,providerName:msg.providerName};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:REGISTRY_RESULT,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:REGISTRY_RESULT,requestId:msg.requestId,
   result:{ok:false,error:error?.message||String(error)}},origin));
  return;
 }
 if(msg?.source===MISA_DIRECT){
  const payload={type:'issuer-web-misa-pdf',accountId:msg.accountId,
   ownerMst:msg.ownerMst,sellerMst:msg.sellerMst,
   series:msg.series,invoiceNumber:msg.invoiceNumber,code:msg.code};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:MISA_RESULT,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:MISA_RESULT,requestId:msg.requestId,
   result:{ok:false,error:error?.message||String(error)}},origin));
  return;
 }
 if(msg?.source===ISSUER_PING){
  void chrome.runtime.sendMessage({type:'issuer-web-ping'}).then(result=>{
   window.postMessage({source:ISSUER_PONG,requestId:msg.requestId,ok:result?.ok===true},origin);
  }).catch(()=>window.postMessage({source:ISSUER_PONG,requestId:msg.requestId,ok:false},origin));
  return;
 }
 if(msg?.source===ISSUER_REQUEST){
  const payload={type:'issuer-web-retrieve',accountId:msg.accountId,ownerMst:msg.ownerMst,
   sellerMst:msg.sellerMst,invoiceNumber:msg.invoiceNumber,series:msg.series};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:ISSUER_REPLY,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:ISSUER_REPLY,requestId:msg.requestId,
    result:{ok:false,error:error?.message||String(error)}},origin));
  return;
 }

 // Compatibility channel used when the direct external connection is absent.
 // This message originates ONLY from https://tracuuhoadon.top page.
 if(msg?.source===ISSUER_QUEUE){
  const payload={type:'issuer-web-queue-invoice',
   accountId:msg.accountId,ownerMst:msg.ownerMst,
   sellerMst:msg.sellerMst,buyerMst:msg.buyerMst,
   invoiceNumber:msg.invoiceNumber,series:msg.series,
   code:msg.code,secretCode:msg.secretCode,link:msg.link,
   providerId:msg.providerId,providerName:msg.providerName,
   providerInvoiceId:msg.providerInvoiceId,templateCode:msg.templateCode,
   documentId:msg.documentId,qrCode:msg.qrCode,date:msg.date,
   ngcnhat:msg.ngcnhat,msttcgp:msg.msttcgp};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:ISSUER_QUEUED,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:ISSUER_QUEUED,requestId:msg.requestId,
   result:{ok:false,error:String(error?.message||error)}},origin));
  return;
 }
 if(msg?.source===PANEL_OPEN){
  // Open panel immediately, before async account or network checks.
  const payload={type:'autotax-issuer-web-open-sidepanel',
   accountId:msg.accountId,ownerMst:msg.ownerMst,
   sellerMst:msg.sellerMst,buyerMst:msg.buyerMst,
   invoiceNumber:msg.invoiceNumber,series:msg.series,
   link:msg.link,code:msg.code,secretCode:msg.secretCode,
   providerId:msg.providerId,providerName:msg.providerName,
   providerInvoiceId:msg.providerInvoiceId,documentId:msg.documentId,
   qrCode:msg.qrCode,templateCode:msg.templateCode,date:msg.date,
   ngcnhat:msg.ngcnhat,msttcgp:msg.msttcgp};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:PANEL_OPENED,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:PANEL_OPENED,requestId:msg.requestId,
   result:{ok:false,error:String(error?.message||error)}},origin));
  return;
 }
 if(msg?.source===ISSUER_OPEN){
  const payload={type:'issuer-web-open-portal',accountId:msg.accountId,
   ownerMst:msg.ownerMst,sellerMst:msg.sellerMst,buyerMst:msg.buyerMst,
   invoiceNumber:msg.invoiceNumber,series:msg.series,
   link:msg.link,code:msg.code};
  void chrome.runtime.sendMessage(payload).then(result=>{
   window.postMessage({source:ISSUER_OPENED,requestId:msg.requestId,result},origin);
  }).catch(error=>window.postMessage({source:ISSUER_OPENED,requestId:msg.requestId,
   result:{ok:false,error:error?.message||String(error)}},origin));
  return;
 }
 if(!msg||msg.source!==WEB_SOURCE)return;
 if(msg.type==='mst-password-request'){
  const requestId=String(msg.requestId||'').slice(0,120);
  const mst=String(msg.mst||'').replace(/\D/g,'');
  const userId=String(msg.userId||'');
  if(!requestId||!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst)||!/^[0-9a-f-]{36}$/i.test(userId))return;
  void chrome.runtime.sendMessage({type:'autotax-web-read-addon-mst-password',mst,userId}).then(result=>{
   window.postMessage({source:EXT_SOURCE,type:'mst-password-response',requestId,mst,
    password:result?.ok?String(result.password||'').slice(0,256):''},origin);
  }).catch(()=>window.postMessage({source:EXT_SOURCE,type:'mst-password-response',requestId,mst,password:''},origin));
  return;
 }
 if(msg.type==='mst-password-updated'){
  // The Web vault has committed the encrypted password. Read it on demand
  // from the authenticated page; never transport plaintext in postMessage.
  void (async()=>{
   const mst=normalizeMst(msg.mst),userId=String(msg.userId||'');
   if(!validMst(mst)||!/^[0-9a-f-]{36}$/i.test(userId))return;
   const state=await readState();
   if(state.state!=='signed_in'||state.session?.user?.id!==userId)return;
   await chrome.runtime.sendMessage({type:'autotax-web-cache-owned-mst-password',userId,mst});
  })().catch(error=>console.warn('AutoTax: Web MST password sync retry:',error.message));
  return;
 }
 if(msg.type==='pull'){void publish();void publishMst();return}
 if(msg.type==='mst-push'){
  void (async()=>{
   const mst=normalizeMst(msg.mst),userId=String(msg.userId||'');
   if(!validMst(mst)||!/^[0-9a-f-]{36}$/i.test(userId))return;
   const auth=await readState();
   if(auth.state!=='signed_in'||auth.session?.user?.id!==userId)return;
   const data=await chrome.storage.local.get(MST_SYNC);
   const old=data[MST_SYNC],at=Number(msg.syncedAt)||Date.now();
   if(old?.userId===userId&&Number(old.syncedAt)>at){await publishMst();return}
   if(old?.userId===userId&&old.mst===mst&&Number(old.syncedAt)===at)return;
   await chrome.storage.local.set({[MST_SYNC]:{userId,mst,syncedAt:at,source:'web'}});
   // Only send MST metadata. Background reads the already encrypted Web vault
   // for the same authenticated account and re-encrypts inside the extension.
   void chrome.runtime.sendMessage({
     type:'autotax-web-cache-owned-mst-password',userId,mst
   }).catch(()=>{});
  })().catch(error=>console.warn('AutoTax MST web sync:',error.message));
  return;
 }
 if(msg.type!=='push')return;
 void (async()=>{
  const incomingAt=Number(msg.syncedAt)||Date.now();
  const next=msg.state==='signed_in'?cleanSession(msg.session):null;
  if(msg.state==='signed_in'&&!next)return;
  const result=await chrome.runtime.sendMessage({type:'autotax-auth-commit-v12',state:msg.state,session:next,syncedAt:incomingAt,explicitLogin:msg.explicitLogin===true,explicitLogout:msg.explicitLogout===true});
  if(!result?.ok)return;
  await publish();
  if(msg.state==='signed_out'&&msg.explicitLogout&&
     typeof msg.requestId==='string'&&/^[0-9a-f-]{36}$/i.test(msg.requestId))
   window.postMessage({source:EXT_SOURCE,type:'auth-ack',
     requestId:msg.requestId,ok:true},origin);
 })().catch(()=>{});
});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local')return;
 if(changes[STORE]||changes[SYNC]){void publish();void publishMst()}
 else if(changes[MST_SYNC])void publishMst();
});
// Two-way refresh after switching back to Web or restoring a background tab.
window.addEventListener('pageshow',()=>{
 void publish();void publishMst();
});
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden){void publish();void publishMst();}
});
void publish();
void publishMst();
})();