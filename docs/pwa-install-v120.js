/* AutoTax shortcut controller.
 * If a native install prompt is unavailable, show browser-specific shortcut instructions.
 * Installed PWA and Android WebView shells never show install controls again.
 */
(()=>{'use strict';
 const current=new URL(location.href);
 const scope=current.pathname.split('/').filter(Boolean)[0]||'';
 if(!['','lite','user','admin','baogia','pdf','hddt'].includes(scope))return;
 const base=scope?('/'+scope+'/'):'/';
 const apk=/\bAutoTaxApp\/[0-9.]+\b/i.test(navigator.userAgent);
 const standalone=()=>window.matchMedia?.('(display-mode: standalone)').matches||
  window.navigator.standalone===true||apk;

 if('serviceWorker' in navigator&&isSecureContext&&!apk)
  window.addEventListener('DOMContentLoaded',()=>navigator.serviceWorker.register(
    base+'sw.js'+(scope==='lite'?'?v=20261121-authmobile19':scope===''?'?v=20261121-authmobile19':''),
    {scope:base,updateViaCache:'none'}
  ).then(reg=>{
   if(scope==='lite'||scope==='')void reg.update().catch(()=>{});
   // Reload once after a newly activated worker takes control, only when the
   // user is not entering information or performing a scan/payment.
   const marker='autotax-updated-sw-v17-glassbrand';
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

 const shortcutFlag='autotax-shortcut-installed-v1';
 const knownInstalled=()=>{
   if(standalone())return true;
   try{return localStorage.getItem(shortcutFlag)==='1'}catch{return false}
 };
 const persistInstalled=()=>{try{localStorage.setItem(shortcutFlag,'1')}catch{}};
 const showInstallButton=scope===''||scope==='lite';
 if(!showInstallButton)return;
 let deferred=null;
 const controls=new Set();

 function setHidden(control,hidden){
  if(!control)return;
  control.hidden=hidden;
  if(hidden)control.style.setProperty('display','none','important');
  else control.style.removeProperty('display');
 }
 function hideAll(){
  const header=document.getElementById('appsHeaderDownloadBtn');
  setHidden(header,true);
  document.getElementById('autotaxInstallApp')?.remove();
  for(const control of controls)setHidden(control,true);
 }
 async function install(){
  if(knownInstalled())return;
  if(deferred){
   const event=deferred;deferred=null;
   try{await event.prompt();await event.userChoice}catch{}
   attach();return;
  }
  // Browsers cannot programmatically create arbitrary OS shortcuts.
  // Use an explicit manual fallback rather than a button that does nothing.
  let dialog=document.getElementById('autotaxShortcutHelp');
  if(!dialog){
   dialog=document.createElement('dialog');dialog.id='autotaxShortcutHelp';
   dialog.style.cssText='width:min(400px,calc(100vw - 32px));border-radius:15px;padding:20px;border:1px solid #bb5667;background:var(--at-surface,#202229);color:var(--at-ink,#fff);box-shadow:0 20px 60px #0006;line-height:1.6';
   const heading=document.createElement('h3');heading.textContent='Tạo Shortcut AutoTax';
   const body=document.createElement('p');
   const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent);
   body.textContent=isIOS?'Safari: nhấn Chia sẻ rồi chọn Thêm vào Màn hình chính.':
    /Android/.test(navigator.userAgent)?'Chrome: mở menu ba chấm và chọn Thêm vào Màn hình chính hoặc Cài đặt ứng dụng.':
    'Chrome trên máy tính: mở menu ba chấm, chọn Truyền, lưu và chia sẻ → Tạo lối tắt (hoặc Cài đặt trang này dưới dạng ứng dụng).';
   const close=document.createElement('button');close.type='button';close.textContent='Đóng';
   close.style.cssText='border:1px solid #c40d2c;border-radius:9px;background:#c40d2c;color:#fff;padding:8px 16px;cursor:pointer';
   close.addEventListener('click',()=>dialog.close());
   dialog.append(heading,body,close);document.body.append(dialog);
  }
  if(!dialog.open)dialog.showModal();
 }
 function bind(control){
  if(!control||control.dataset.autotaxInstallBound==='1')return;
  control.dataset.autotaxInstallBound='1';
  if(control.tagName==='A'){
   control.removeAttribute('href');control.removeAttribute('target');control.removeAttribute('rel');
   control.setAttribute('role','button');control.tabIndex=0;
  }
  control.title='Tạo Shortcut AutoTax trên thiết bị';
  control.addEventListener('click',event=>{event.preventDefault();void install()});
  control.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();void install()}
  });
  controls.add(control);
 }
 function attach(){
  if(knownInstalled()){if(standalone())persistInstalled();hideAll();return}
  const header=document.getElementById('appsHeaderDownloadBtn');
  if(header){
   const copy=header.querySelector('.at-side-copy');
   if(copy)copy.textContent='Tạo Shortcut';
   setHidden(header,false);bind(header);
  }
 }
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();deferred=event;
  // A new install prompt after an uninstall proves the previous marker is stale.
  try{localStorage.removeItem(shortcutFlag)}catch{}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
 });
 window.addEventListener('appinstalled',()=>{deferred=null;persistInstalled();hideAll()});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
})();