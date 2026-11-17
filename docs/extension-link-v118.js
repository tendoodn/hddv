/* AutoTax 1.2.30.4 compatibility */
(()=>{'use strict';
 const FOLDER='https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF';
 function apply(){for(const id of ['extensionDownloadBtn','extensionHeaderDownloadBtn']){
  const a=document.getElementById(id);if(!a)continue;
  a.href=FOLDER;a.target='_blank';a.rel='noopener noreferrer';a.removeAttribute('aria-disabled');
  a.textContent='Tải Extension Chrome';
 }}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
 window.AutoTaxExtensionLatest=Object.freeze({refresh:async()=>apply()});
})();
