/* AutoTax v15: explicit user light/dark choice shared across same-origin pages.
 * Browser/OS preference never overrides an explicit choice. No Supabase writes. */
(()=>{'use strict';
 const root=document.documentElement,key='autotax-theme-choice';
 let selected='light';
 try{const saved=localStorage.getItem(key);if(saved==='light'||saved==='dark')selected=saved}catch{}
 // An embedded account page inherits Web/Lite's explicit theme.
 // Never replace the parent's color with this iframe's stored preference.
 const embedded=()=>root.classList?.contains('at-user-embed')===true;
 const effective=()=>{
  let inherited=root.dataset.atUiTheme;
  if(embedded()&&window.parent!==window){try{
   inherited=window.parent.document.documentElement.dataset.atTheme||inherited;
  }catch{}}
  return embedded()&&(inherited==='light'||inherited==='dark')?inherited:selected;
 };
 const apply=()=>{
  const current=effective();
  const before=root.dataset.atTheme;
  root.dataset.atTheme=current;
  root.dataset.atUiTheme=current;
  root.dataset.atThemeChoice=current;
  root.dataset.atThemeSource=embedded()?'parent':'user';
  root.style.setProperty('color-scheme',current==='light'?'only light':'dark','important');
  const scheme=document.querySelector('meta[name="color-scheme"]');
  if(scheme)scheme.content=current==='light'?'only light':'dark';
  const meta=document.querySelector('meta[name="theme-color"]:not([media])');
  if(meta)meta.content=current==='light'?'#f3f5f7':'#101114';
  if(before!==current)window.dispatchEvent(new CustomEvent('autotax-theme-change',{detail:{theme:current}}));
  document.querySelectorAll('[data-at-theme-toggle]').forEach(btn=>{
   btn.textContent=current==='light'?'Chế độ tối':'Chế độ sáng';
   btn.setAttribute('aria-label','Chuyển sang '+(current==='light'?'chế độ tối':'chế độ sáng'));
   btn.setAttribute('aria-pressed',String(current==='dark'));
   btn.dataset.atThemeState=current;
  });
  return current;
 };
 const set=theme=>{
  if(theme!=='light'&&theme!=='dark')return apply();
  if(embedded()){
   root.dataset.atUiTheme=theme;
   return apply();
  }
  selected=theme;
  try{localStorage.setItem(key,selected)}catch{}
  return apply();
 };
 window.AutoTaxTheme={effective,apply,getChoice:effective,set,toggle:()=>set(effective()==='light'?'dark':'light')};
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