/* AutoTax Sidebar V24 – presentation-only synchronization.
 * The authenticated account renderer remains the sole source for username
 * and avatar; no new auth requests, credentials, or data replication. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 const toggle=$('atSidebarToggle'),edge=$('atSidebarEdgeToggle');
 const avatar=$('atSideToggleAvatar'),greet=$('atSideGreeting'),text=$('atSideGreetingText');
 if(!toggle||!edge||!avatar||!greet||!text)return;
 // Kept as a direct body child in Web/Lite HTML, before the workspace main.
 // Never reparent after first paint (it made the control visibly jump on F5).

 const syncNavState=()=>{
  const expanded=root.dataset.atSidebar!=='collapsed';
  edge.setAttribute('aria-expanded',String(expanded));
  edge.setAttribute('aria-label',expanded?'Thu gọn sidebar AutoTax':'Mở rộng sidebar AutoTax');
  edge.title=expanded?'Thu gọn':'Mở rộng';
  const glyph=edge.querySelector('span');
  if(glyph){
   glyph.textContent='';
   glyph.classList.toggle('is-pointing-right',!expanded);
  }
  // The avatar is also a sidebar open/close control. Account editing remains
  // accessible through the dedicated 'Cập nhật thông tin' settings action.
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.setAttribute('aria-label',expanded?'Thu gọn thanh bên':'Mở rộng thanh bên');
  toggle.title=expanded?'Thu gọn thanh bên':'Mở rộng thanh bên';
 };
 // R86: The mobile/desktop sidebar controller is the SOLE click owner.
 // This presentation module only observes the committed open/closed state.
 new MutationObserver(syncNavState).observe(root,{
  attributes:true,attributeFilter:['data-at-sidebar']
 });
 syncNavState();

 const syncAvatar=()=>{
  const fallback='/assets/autotax-favicon-browser-'+
   (root.dataset.atTheme==='dark'?'dark':'light')+
   '-v13.png?v=20261123-avatar-r28';
  const src=window.AutoTaxWebAccount?.getProfile?.()?.avatar||fallback;
  if(avatar.getAttribute('src')!==src)avatar.setAttribute('src',src);
 };
 let measurePending=false;
 const measure=()=>{
  measurePending=false;
  // Only run when name/width changes, never during the marquee animation.
  const available=greet.clientWidth;if(available<=0)return;
  const needed=Math.max(text.scrollWidth,text.offsetWidth);
  const excess=Math.max(0,needed-Math.max(0,available));
  greet.classList.toggle('is-long',excess>1);
  if(greet.dataset.travel!==String(excess)){greet.dataset.travel=String(excess);
  greet.style.setProperty('--at-side-greet-translate',(-excess)+'px');
  greet.style.setProperty('--at-side-greet-duration',Math.max(5,excess/24+2)+'s');
  }
  if(excess>1&&text.animate&&getComputedStyle(text).animationName==='none'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){text.style.setProperty('animation','atSideGreetingMarquee var(--at-side-greet-duration,11s) ease-in-out infinite alternate','important');}else if(excess<=1)text.style.removeProperty('animation');
  greet.title=text.textContent;
 };
 const scheduleMeasure=()=>{
  if(measurePending)return;
  measurePending=true;
  requestAnimationFrame(measure);
 };
 const syncName=()=>{
  const raw=window.AutoTaxWebAccount?.getProfile?.()?.name||'Xin chào bạn';
  const next=raw.trim()||'Xin chào bạn';
  if(text.textContent!==next)text.textContent=next;
  scheduleMeasure();
 };
 document.addEventListener('autotax-sidebar-profile-changed',()=>{
  syncAvatar();syncName();
 });
 document.addEventListener('autotax-web-account-ready',()=>{
  syncAvatar();syncName();
 });
 window.addEventListener('autotax-theme-change',syncAvatar);
 window.addEventListener('resize',scheduleMeasure,{passive:true});
 if('ResizeObserver'in window){const observer=new ResizeObserver(scheduleMeasure);observer.observe(greet);observer.observe(text);}
 if(document.fonts?.ready)document.fonts.ready.then(scheduleMeasure).catch(()=>{});
 syncAvatar();syncName();
})();
