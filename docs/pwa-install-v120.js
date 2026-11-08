/* AutoTax PWA install controller: root Web and scoped sub-apps. */
(()=>{'use strict';
 const current=new URL(location.href);
 const scope=current.pathname.split('/').filter(Boolean)[0]||'';
 if(!['','lite','user','admin','baogia','pdf','hddt'].includes(scope))return;
 const base=scope?('/'+scope+'/'):'/';
 if('serviceWorker' in navigator&&isSecureContext)
  window.addEventListener('DOMContentLoaded',()=>navigator.serviceWorker.register(
    base+'sw.js'+(scope==='lite'?'?v=132-install1':scope===''?'?v=132-install1':''),
    {scope:base,updateViaCache:'none'}
  ).then(reg=>{if(scope==='lite'||scope==='')void reg.update().catch(()=>{})})
   .catch(error=>console.warn('Không thể đăng ký cài ứng dụng:',error.message)),{once:true});

 const showInstallButton=scope===''||scope==='lite';
 if(!showInstallButton)return;
 let deferred=null;
 const controls=new Set();
 const standalone=()=>window.matchMedia?.('(display-mode: standalone)').matches||
  window.navigator.standalone===true;

 async function install(){
  if(standalone())return;
  if(deferred){
   const event=deferred;deferred=null;
   event.prompt();
   await event.userChoice.catch(()=>{});
   return;
  }
  alert(/iPhone|iPad/i.test(navigator.userAgent)?
   'Trong Safari, bấm Chia sẻ → Thêm vào Màn hình chính.':
   'Trong trình duyệt, mở menu ⋮ → Thêm vào màn hình chính hoặc Cài đặt ứng dụng.');
 }
 function bind(control){
  if(!control||control.dataset.autotaxInstallBound==='1')return;
  control.dataset.autotaxInstallBound='1';
  if(control.tagName==='A'){
   control.removeAttribute('href');control.removeAttribute('target');control.removeAttribute('rel');
   control.setAttribute('role','button');control.tabIndex=0;
  }
  control.title='Cài AutoTax lên màn hình chính';
  control.addEventListener('click',event=>{event.preventDefault();void install()});
  control.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();void install()}
  });
  controls.add(control);
 }
 function attach(){
  if(standalone())return;
  const header=document.getElementById('appsHeaderDownloadBtn');
  if(header){header.textContent='Cài ứng dụng';bind(header)}
  if(scope==='lite'&&!document.getElementById('autotaxInstallApp')){
   const button=document.createElement('button');button.type='button';button.id='autotaxInstallApp';
   button.textContent='Cài ứng dụng';
   button.style.cssText='position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:900;min-height:38px;padding:8px 13px;border-radius:10px;background:#116b4b;border:1px solid #58d9a0;color:white;box-shadow:0 6px 22px #0005;font:700 12px system-ui;cursor:pointer';
   bind(button);document.body.append(button);
  }
 }
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;attach()});
 window.addEventListener('appinstalled',()=>{
  deferred=null;for(const control of controls)control.hidden=true;
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
})();