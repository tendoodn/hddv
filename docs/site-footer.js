/* AutoTax footer compatibility loader. Fresh footer lives in site-footer-v123d.js. */
(()=>{'use strict';if(window.AutoTaxSiteFooter)return;
 const current=document.currentScript;
 const src=new URL('site-footer-v123d.js?v=123d1',current?.src||location.href).href;
 if([...document.scripts].some(s=>s.src===src))return;
 const s=document.createElement('script');s.src=src;s.defer=true;document.head.append(s);
})();