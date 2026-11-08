/* AutoTax V1.2.3 runtime behavior for browser/PWA/APK shells. */
(()=>{'use strict';
 const ua=navigator.userAgent||'';
 const match=/\bAutoTaxApp\/1\.2\.3\s+(Full|Lite)\b/i.exec(ua);
 const apk=!!match;
 const pwa=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;
 const edition=match?.[1]?.toLowerCase()||'';
 document.documentElement.dataset.autotaxRuntime=apk?'apk':pwa?'pwa':'web';
 if(edition)document.documentElement.dataset.autotaxEdition=edition;

 function apply(){
  if(apk||pwa){
   const install=document.getElementById('appsHeaderDownloadBtn');if(install){install.hidden=true;install.style.setProperty('display','none','important')}
   document.getElementById('autotaxInstallApp')?.remove();
  }
  if(!apk)return;
  // APK already has edition-aware native navigation; avoid duplicate Web controls.
  const lite=document.getElementById('webLiteNow');if(lite){lite.hidden=true;lite.style.setProperty('display','none','important')}
  const back=document.getElementById('returnSearchLink');if(back){back.hidden=true;back.style.setProperty('display','none','important')}
  for(const link of document.querySelectorAll('a[href^="/user"],a[href^="https://tracuuhoadon.top/user"]')){
   link.removeAttribute('target');link.removeAttribute('rel');
  }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
})();
