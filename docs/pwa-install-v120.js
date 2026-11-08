/* AutoTax V1.2.3 PWA install controller.
 * Install controls are shown only when the browser exposes the native install prompt.
 * Installed PWA and Android WebView shells never show install controls again.
 */
(()=>{'use strict';
 const current=new URL(location.href);
 const scope=current.pathname.split('/').filter(Boolean)[0]||'';
 if(!['','lite','user','admin','baogia','pdf','hddt'].includes(scope))return;
 const base=scope?('/'+scope+'/'):'/';
 const apk=/\bAutoTaxApp\/1\.2\.3\b/i.test(navigator.userAgent);
 const standalone=()=>window.matchMedia?.('(display-mode: standalone)').matches||
  window.navigator.standalone===true||apk;

 if('serviceWorker' in navigator&&isSecureContext&&!apk)
  window.addEventListener('DOMContentLoaded',()=>navigator.serviceWorker.register(
    base+'sw.js'+(scope==='lite'?'?v=1232':scope===''?'?v=1232':''),
    {scope:base,updateViaCache:'none'}
  ).then(reg=>{if(scope==='lite'||scope==='')void reg.update().catch(()=>{})})
   .catch(error=>console.warn('Không thể đăng ký cài ứng dụng:',error.message)),{once:true});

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
  if(standalone()||!deferred)return;
  const event=deferred;
  deferred=null;
  try{event.prompt();await event.userChoice}catch{}
  hideAll();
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
  if(standalone()||!deferred){hideAll();return}
  const header=document.getElementById('appsHeaderDownloadBtn');
  if(header){header.textContent='Cài Apps';setHidden(header,false);bind(header)}
  if(scope==='lite'&&!document.getElementById('autotaxInstallApp')){
   const button=document.createElement('button');button.type='button';button.id='autotaxInstallApp';
   button.textContent='Cài ứng dụng';
   button.style.cssText='position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:900;min-height:38px;padding:8px 13px;border-radius:10px;background:#116b4b;border:1px solid #58d9a0;color:white;box-shadow:0 6px 22px #0005;font:700 12px system-ui;cursor:pointer';
   bind(button);document.body.append(button);
  }
 }
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();deferred=event;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
 });
 window.addEventListener('appinstalled',()=>{deferred=null;hideAll()});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',hideAll,{once:true});else hideAll();
})();