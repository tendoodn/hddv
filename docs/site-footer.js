/* AutoTax footer compatibility loader. Static footer lives in site-footer-v124.js. */
(()=>{'use strict';if(window.AutoTaxSiteFooter)return;
 const current=document.currentScript;
 const src=new URL('site-footer-v124.js?v=20261111staticfooter1',current?.src||location.href).href;
 if([...document.scripts].some(s=>s.src===src))return;
 const s=document.createElement('script');s.src=src;s.defer=true;document.head.append(s);
})();
