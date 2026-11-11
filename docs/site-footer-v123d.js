/* Compatibility loader: legacy footer no longer performs Supabase reads or background polling. */
(()=>{'use strict';if(window.AutoTaxSiteFooter)return;
 const current=document.currentScript;
 const src=new URL('site-footer-v124.js?v=20261111staticfooter1',current?.src||location.href).href;
 if([...document.scripts].some(s=>s.src===src))return;
 const script=document.createElement('script');script.src=src;script.defer=true;document.head.append(script);
})();
