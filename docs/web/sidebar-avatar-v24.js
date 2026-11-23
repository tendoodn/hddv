/* AutoTax Sidebar V24 – presentation-only synchronization.
 * The authenticated account renderer remains the sole source for username
 * and avatar; no new auth requests, credentials, or data replication. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 const toggle=$('atSidebarToggle'),edge=$('atSidebarEdgeToggle');
 const avatar=$('atSideToggleAvatar'),greet=$('atSideGreeting'),text=$('atSideGreetingText');
 const settings=$('atSettingsSection');
 if(!toggle||!edge||!avatar||!greet||!text)return;
 // Kept as a direct body child in Web/Lite HTML, before the workspace main.
 // Never reparent after first paint (it made the control visibly jump on F5).

 const syncNavState=()=>{
  const expanded=root.dataset.atSidebar!=='collapsed';
  if(expanded&&settings&&!settings.open)settings.open=true;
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
 const toggleSidebar=()=>{
  const expanded=root.dataset.atSidebar==='expanded';
  if(window.AutoTaxMobileNav?.setExpanded)
   window.AutoTaxMobileNav.setExpanded(!expanded);
  else root.dataset.atSidebar=expanded?'collapsed':'expanded';
  syncNavState();
 };
 edge.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();toggleSidebar();});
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
  const available=greet.clientWidth-14;
  const needed=text.scrollWidth;
  const excess=Math.max(0,needed-Math.max(0,available));
  greet.style.setProperty('--at-side-greet-overflow',excess+'px');
  greet.classList.toggle('is-long',excess>3);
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
 if('ResizeObserver'in window)new ResizeObserver(scheduleMeasure).observe(greet);
 if(document.fonts?.ready)document.fonts.ready.then(scheduleMeasure).catch(()=>{});
 syncAvatar();syncName();
 // HTML default open keeps the original native <details> interaction.
 // If other menus were initialized first, reopen settings once on startup.
 if(settings&&!settings.open)settings.open=true;
})();
