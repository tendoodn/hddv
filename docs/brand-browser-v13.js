/* AutoTax logo set: v14 = the user-supplied v13 PNGs downscaled only (Lanczos,
 * same artwork/aspect; owner approved 28/11/2026 to cut decoded RAM ~4.6 MB per
 * logo). Never redraw, vectorize or recolour. v13 originals stay for og:image/signin. */
(()=>{'use strict';
 const files={
  light:'/assets/autotax-logo-browser-light-v14.png',
  dark:'/assets/autotax-logo-browser-dark-v14.png',
  faviconLight:'/assets/autotax-favicon-browser-light-v14.png',
  faviconDark:'/assets/autotax-favicon-browser-dark-v14.png'
 };
 const themed=()=>document.documentElement.dataset.atTheme||
    document.documentElement.dataset.atUiTheme||
    document.documentElement.dataset.atHddtTheme||
    (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
 const fallbackPattern=/autotax-logo-(?:supplied|original|browser)-|autotax-wordmark-/;
 let verified=false,last='';
 const useFile=(img,src)=>{
  if(img.getAttribute('src')!==src)img.setAttribute('src',src);
 };
 function apply(){
  if(!verified)return;
  const t=themed()==='dark'?'dark':'light';
  const logo=files[t],favicon=t==='dark'?files.faviconDark:files.faviconLight;
  for(const pic of document.querySelectorAll('picture')){
   const img=pic.querySelector('img');
   if(!img||!fallbackPattern.test(img.getAttribute('src')||''))continue;
   for(const source of pic.querySelectorAll('source'))source.setAttribute('srcset',logo);
   useFile(img,logo);
  }
  for(const img of document.querySelectorAll('img')){
   if(img.closest('picture'))continue;
   if(fallbackPattern.test(img.getAttribute('src')||''))useFile(img,logo);
  }
  for(const icon of document.querySelectorAll('link[rel~="icon"]')){
   icon.href=favicon;icon.type='image/png';
  }
  for(const touch of document.querySelectorAll('link[rel="apple-touch-icon"]')){
   touch.href='/icons/pwa-icon-192-v17.png';touch.type='image/png';touch.sizes='192x192';
  }
  last=t;
 }
 const ready=async()=>{
  const states=await Promise.all(Object.values(files).map(async url=>{
   try{
    // HEAD is efficient online; GET can be served from the PWA cache offline.
    let res;
    try{res=await fetch(url,{method:'HEAD',cache:'no-cache'})}catch{}
    if(!res?.ok)res=await fetch(url,{method:'GET',cache:'force-cache'});
    return res.ok&&/^image\/png(?:;|$)/i.test(res.headers.get('content-type')||'');
   }catch{return false}
  }));
  verified=states.every(Boolean);
  if(!verified){console.warn('[AutoTax] Brand images missing; retaining existing assets.');return}
  apply();
  document.addEventListener('DOMContentLoaded',apply,{once:true});
  const mq=matchMedia('(prefers-color-scheme:dark)');
  mq.addEventListener?.('change',apply);
  if(!mq.addEventListener)mq.addListener?.(apply);
  window.addEventListener('autotax-theme-change',apply);
  window.addEventListener('pageshow',apply);
  window.addEventListener('focus',()=>{if(themed()!==last)apply()});
  new MutationObserver(()=>{if(themed()!==last)apply()}).observe(document.documentElement,{
   attributes:true,attributeFilter:['data-at-theme','data-at-ui-theme','data-at-hddt-theme']
  });
 };
 void ready();
})();
