/* AutoTax: one white/red wordmark in both themes; keep favicon preference independent. */
(()=>{'use strict';
 const logo='/assets/autotax-logo-browser-dark-v14.png';
 const pattern=/autotax-logo-(?:supplied|original|browser)-|autotax-wordmark-/;
 const themed=()=>document.documentElement.dataset.atTheme||document.documentElement.dataset.atUiTheme||document.documentElement.dataset.atHddtTheme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
 function apply(){
  if(!document.querySelector('link[href*="autotax-white-wordmark.css"]')){
   const css=document.createElement('link');css.rel='stylesheet';css.href='/assets/autotax-white-wordmark.css?v=20261128-white-logo';document.head.append(css);
  }
  for(const img of document.querySelectorAll('img')){
   if(!pattern.test(img.getAttribute('src')||''))continue;
   img.closest('picture')?.querySelectorAll('source').forEach(source=>source.remove());
   if(img.getAttribute('src')!==logo)img.src=logo;
   img.classList.add('at-unified-wordmark');
  }
  const favicon='/assets/autotax-favicon-browser-'+(themed()==='dark'?'dark':'light')+'-v14.png';
  for(const icon of document.querySelectorAll('link[rel~="icon"]')){icon.href=favicon;icon.type='image/png'}
  for(const touch of document.querySelectorAll('link[rel="apple-touch-icon"]')){touch.href='/icons/pwa-icon-192-v17.png';touch.type='image/png';touch.sizes='192x192'}
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
 window.addEventListener('pageshow',apply);window.addEventListener('autotax-theme-change',apply);
 const mq=matchMedia('(prefers-color-scheme:dark)');mq.addEventListener?.('change',apply);
 new MutationObserver(apply).observe(document.documentElement,{attributes:true,attributeFilter:['data-at-theme','data-at-ui-theme','data-at-hddt-theme']});
})();
