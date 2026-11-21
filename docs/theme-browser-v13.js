/* AutoTax theme v13. Desktop follows browser-exposed color preference;
 * installed PWA follows the device's system preference via the same standard
 * media query. Proprietary browser force-dark features that do not update
 * prefers-color-scheme cannot be detected by a website. */
(()=>{'use strict';
 const root=document.documentElement;
 const query=matchMedia('(prefers-color-scheme: dark)');
 const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const effective=()=>query.matches?'dark':'light';
 const apply=()=>{
  const next=effective(),before=root.dataset.atTheme;
  root.dataset.atTheme=next;
  root.dataset.atThemeChoice='system';
  root.dataset.atThemeSource=standalone()?'system-pwa':'browser-preference';
  const meta=document.querySelector('meta[name="theme-color"]:not([media])');
  if(meta)meta.content=next==='light'?'#f3f5f7':'#101114';
  if(before&&before!==next)window.dispatchEvent(new Event('autotax-theme-change'));
  return next;
 };
 window.AutoTaxTheme=Object.freeze({effective,apply,getChoice:()=> 'system',set:apply});
 try{localStorage.removeItem('autotax-theme-choice')}catch{}
 apply();
 query.addEventListener?.('change',apply);
 if(!query.addEventListener)query.addListener?.(apply);
 window.addEventListener('focus',apply);
 window.addEventListener('pageshow',apply);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)apply()});
 document.addEventListener('DOMContentLoaded',apply,{once:true});
})();
