/* AutoTax v15: explicit user light/dark choice shared across same-origin pages.
 * Browser/OS preference never overrides an explicit choice. No Supabase writes. */
(()=>{'use strict';
 const root=document.documentElement,key='autotax-theme-choice';
 let selected='light';
 try{const saved=localStorage.getItem(key);if(saved==='light'||saved==='dark')selected=saved}catch{}
 const effective=()=>selected;
 const apply=()=>{
  const before=root.dataset.atTheme;
  root.dataset.atTheme=selected;
  root.dataset.atUiTheme=selected;
  root.dataset.atThemeChoice=selected;
  root.dataset.atThemeSource='user';
  root.style.colorScheme=selected;
  const meta=document.querySelector('meta[name="theme-color"]:not([media])');
  if(meta)meta.content=selected==='light'?'#f3f5f7':'#101114';
  if(before!==selected)window.dispatchEvent(new CustomEvent('autotax-theme-change',{detail:{theme:selected}}));
  document.querySelectorAll('[data-at-theme-toggle]').forEach(btn=>{
   btn.textContent=selected==='light'?'Chế độ tối':'Chế độ sáng';
   btn.setAttribute('aria-label','Chuyển sang '+(selected==='light'?'chế độ tối':'chế độ sáng'));
   btn.setAttribute('aria-pressed',String(selected==='dark'));
   btn.dataset.atThemeState=selected;
  });
  return selected;
 };
 const set=theme=>{
  if(theme!=='light'&&theme!=='dark')return apply();
  selected=theme;
  try{localStorage.setItem(key,selected)}catch{}
  return apply();
 };
 window.AutoTaxTheme={effective,apply,getChoice:effective,set,toggle:()=>set(selected==='light'?'dark':'light')};
 apply();
 document.addEventListener('click',event=>{
  const toggle=event.target.closest('[data-at-theme-toggle]');
  if(toggle){event.preventDefault();window.AutoTaxTheme.toggle()}
 });
 document.addEventListener('DOMContentLoaded',apply,{once:true});
 window.addEventListener('pageshow',apply);
 window.addEventListener('storage',event=>{
  if(event.key===key&&(event.newValue==='light'||event.newValue==='dark')){
   selected=event.newValue;apply();
  }
 });
})();