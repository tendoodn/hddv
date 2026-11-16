/* AutoTax 1.2.30.4: fixed official Extension releases folder. */
(()=>{'use strict';
 const FOLDER='https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF';
 function apply(){
  for(const a of document.querySelectorAll('#extensionHeaderDownloadBtn,#extensionDownloadBtn,[data-autotax-extension-latest]')){
   a.href=FOLDER;a.target='_blank';a.rel='noopener noreferrer';
   a.removeAttribute('aria-disabled');a.textContent='Tải Extension Chrome';
   a.title='Mở thư mục phát hành chính thức AutoTax';
  }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
 window.AutoTaxExtensionLatest=Object.freeze({refresh:async()=>apply()});
})();
