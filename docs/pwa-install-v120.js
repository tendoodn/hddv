/* AutoTax service-worker registration and safe update. */
(()=>{'use strict';
 const current=new URL(location.href);
 const scope=current.pathname.split('/').filter(Boolean)[0]||'';
 if(!['','lite','user','admin','baogia','pdf','hddt'].includes(scope))return;
 const base=scope?('/'+scope+'/'):'/';
 const apk=/\bAutoTaxApp\/[0-9.]+\b/i.test(navigator.userAgent);

 if('serviceWorker' in navigator&&isSecureContext&&!apk)
  window.addEventListener('DOMContentLoaded',()=>navigator.serviceWorker.register(
    base+'sw.js'+(scope==='lite'?'?v=20261124-clean-r89':scope===''?'?v=20261124-clean-r89':''),
    {scope:base,updateViaCache:'none'}
  ).then(reg=>{
   // Do not trigger a second update check or reload an active workspace.
   if(scope==='lite'||scope==='')return;
   // Reload once after a newly activated worker takes control, only when the
   // user is not entering information or performing a scan/payment.
   const marker='autotax-updated-sw-r89-clean';
   navigator.serviceWorker.addEventListener('controllerchange',()=>{
    try{
     if(sessionStorage.getItem(marker)||document.hidden||document.querySelector('dialog[open]')||
       document.body.classList.contains('autotax-scanning')||
       document.activeElement?.matches('input,select,textarea,[contenteditable="true"]'))return;
     sessionStorage.setItem(marker,'1');
     location.reload();
    }catch(error){console.warn('AutoTax PWA cập nhật:',error.message)}
   });
  })
   .catch(error=>console.warn('Không thể đăng ký cài ứng dụng:',error.message)),{once:true});

})();
