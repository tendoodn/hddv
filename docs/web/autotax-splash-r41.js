/* AutoTax R41 — browser-installed PWA launch overlay only.
 * Android APK has its own native overlay; never show two splash screens. */
(()=>{'use strict';
 const ua=navigator.userAgent||'';
 const installed=(window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true);
 if(!installed||/AutoTaxApp\//.test(ua))return;
 try{
  if(sessionStorage.getItem('autotax-splash-r41')==='1')return;
  sessionStorage.setItem('autotax-splash-r41','1');
 }catch{}
 const show=()=>{
  if(document.getElementById('autotaxLaunchSplash'))return;
  const splash=document.createElement('div');
  splash.id='autotaxLaunchSplash';
  splash.setAttribute('role','status');
  splash.setAttribute('aria-label','Đang mở AutoTax');
  splash.innerHTML=`<div class="at-launch-center">
   <img class="at-launch-logo at-unified-wordmark" src="/assets/autotax-logo-browser-dark-v14.png" alt="AutoTax">
   <div class="at-launch-title">Tải Hoá Đơn Điện Tử<br>Hàng Loạt</div>
  </div>
  <div class="at-launch-footer">Copyright © 2026 AutoTax<br>Phương Thảo Florist. All rights reserved.</div>`;
  document.body.appendChild(splash);
  const hide=()=>{splash.classList.add('is-ending');setTimeout(()=>splash.remove(),320)};
  setTimeout(hide,1450);
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show,{once:true});
 else show();
})();
