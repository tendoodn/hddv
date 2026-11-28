/* AutoTax V1.2.4.17 runtime behavior for browser/PWA/APK shells. */
(()=>{'use strict';
 const ua=navigator.userAgent||'';
 const match=/\bAutoTaxApp\/1\.2\.(?:3|4|30)(?:\.\d+)?\s+(Full|Lite)\b/i.exec(ua);
 const apk=!!match;
 const pwa=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;
 const edition=match?.[1]?.toLowerCase()||'';
 const runtime=apk?'apk':pwa?'pwa':'web';
 const storageScope=apk?'apk-app-sandbox':'web-origin';
 document.documentElement.dataset.autotaxRuntime=runtime;
 document.documentElement.dataset.autotaxStorageScope=storageScope;
 if(edition)document.documentElement.dataset.autotaxEdition=edition;
 window.AutoTaxRuntime=Object.freeze({
  kind:runtime,edition,storageScope,
  localDataPolicy:apk?'kept-until-app-data-cleared':'shared-by-browser-origin'
 });

 function hide(node){if(!node)return;node.hidden=true;node.style.setProperty('display','none','important')}
 function removeEscapedNewlines(){
  for(const node of [...document.body?.childNodes||[]]){
   if(node.nodeType===Node.TEXT_NODE&&/^(?:\s*\\n\s*)+$/.test(node.nodeValue||''))node.remove();
  }
  for(const el of document.querySelectorAll('[data-autotax-runtime-artifact]'))el.remove();
 }
 function accountPath(kind){
  const base=location.pathname.startsWith('/lite')?'/lite/':'/';
  if(kind==='renew')return base+'?panel=plans';
  if(kind==='grant')return base+'?panel=mst';
  return base+'?panel=account';
 }
 function bindInternalAccountActions(){
  if(!apk)return;
  const pairs=[['lic-renew-now','renew'],['lic-manage-account','account']];
  for(const [id,kind] of pairs){
   const el=document.getElementById(id);if(!el||el.dataset.autotaxApkBound==='1')continue;
   el.dataset.autotaxApkBound='1';
   el.removeAttribute?.('target');el.removeAttribute?.('rel');
   el.addEventListener('click',event=>{event.preventDefault();location.href=accountPath(kind)},true);
  }
 }
 function apply(){
  removeEscapedNewlines();
  if(apk||pwa){
   hide(document.getElementById('appsHeaderDownloadBtn'));
   document.getElementById('autotaxInstallApp')?.remove();
  }
  if(!apk)return;

  // Native APK owns navigation: suppress Web/PWA headers and duplicate app controls.
  for(const node of document.querySelectorAll('body>header,.topbar,#autotaxPwaLaunch'))hide(node);
  hide(document.getElementById('webLiteNow'));
  hide(document.getElementById('liteHome'));
  hide(document.getElementById('returnSearchLink'));
  hide(document.getElementById('extensionHeaderDownloadBtn'));
  for(const link of document.querySelectorAll('a[href^="/user"],a[href^="https://tracuuhoadon.top/user"]')){
   link.removeAttribute('target');link.removeAttribute('rel');
  }
  bindInternalAccountActions();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
 // R138 gói 3: react only to nodes that can matter, once per frame.
 const watched='[data-autotax-runtime-artifact],#lic-renew-now,#lic-manage-account';
 let queued=false;
 const run=()=>{queued=false;if(document.body){removeEscapedNewlines();if(apk)bindInternalAccountActions()}};
 new MutationObserver(records=>{
  if(queued)return;
  for(const record of records)for(const node of record.addedNodes){
   if((node.nodeType===3&&node.parentNode===document.body)||
      (node.nodeType===1&&(node.matches(watched)||node.querySelector(watched)))){
    queued=true;requestAnimationFrame(run);return;
   }
  }
 }).observe(document.documentElement,{childList:true,subtree:true});
})();