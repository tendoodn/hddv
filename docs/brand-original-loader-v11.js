/* AutoTax exact original PNG assets v11.
 * Only swap when all four byte-identical user images are actually deployed.
 * Never silently use approximated/re-traced vector logos as substitutes.
 */
(()=>{'use strict';
 const prefix='/assets/autotax-';
 const files={
  logoLight:prefix+'logo-original-light-v11.png',
  logoDark:prefix+'logo-original-dark-v11.png',
  iconLight:prefix+'favicon-original-light-v11.png',
  iconDark:prefix+'favicon-original-dark-v11.png'
 };
 const ready=()=>Promise.all(Object.values(files).map(async url=>{
  try{
   const res=await fetch(url,{method:'HEAD',cache:'no-cache'});
   return res.ok&&/^image\/png(?:;|$)/i.test(res.headers.get('content-type')||'');
  }catch{return false}
 })).then(states=>states.every(Boolean));
 const theme=()=>{
  const root=document.documentElement;
  return root.dataset.atTheme||root.dataset.atUiTheme||root.dataset.atHddtTheme||
   (matchMedia('(prefers-color-scheme:light)').matches?'light':'dark');
 };
 function apply(){
  const light=theme()==='light';
  for(const pic of document.querySelectorAll('picture')){
   const img=pic.querySelector('img');
   if(!img||!(/autotax-logo-supplied-|autotax-logo-original-/).test(img.getAttribute('src')||''))continue;
   const source=pic.querySelector('source');
   if(source){
    source.srcset=files.logoLight;
    source.media=light?'all':'not all';
   }
   if(img.getAttribute('src')!==files.logoDark)img.src=files.logoDark;
  }
  for(const icon of document.querySelectorAll('link[rel~="icon"]')){
   icon.href=light?files.iconLight:files.iconDark;
   icon.type='image/png';
  }
  for(const touch of document.querySelectorAll('link[rel="apple-touch-icon"]')){
   touch.href=light?files.iconLight:files.iconDark;
  }
 }
 ready().then(ok=>{
  if(!ok)return; // Keep existing working assets; no broken logo if files absent.
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});
  else apply();
  const query=matchMedia('(prefers-color-scheme:light)');
  query.addEventListener?.('change',apply);
  window.addEventListener('autotax-theme-change',apply);
  new MutationObserver(apply).observe(document.documentElement,{
   attributes:true,attributeFilter:['data-at-theme','data-at-ui-theme','data-at-hddt-theme']
  });
 });
})();
