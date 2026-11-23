/* AutoTax Sidebar V24 – presentation-only synchronization.
 * The authenticated account renderer remains the sole source for username
 * and avatar; no new auth requests, credentials, or data replication. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 const toggle=$('atSidebarToggle'),edge=$('atSidebarEdgeToggle');
 const avatar=$('atSideToggleAvatar'),greet=$('atSideGreeting'),text=$('atSideGreetingText');
 const webAvatar=$('webAvatar'),webGreeting=$('webGreeting');
 const settings=$('atSettingsSection');
 const sidebar=$('atSidebar'),sidebarHead=sidebar?.querySelector('.at-side-head');
 // The edge toggle lives in <body>, outside the sidebar stacking context.
 // Use actual viewport geometry rather than 207/53px guesses: narrow collapsed
 // rails, zoom, theme, and responsive CSS can all change its right boundary.
 let anchorFrame=0,followFrames=0;
 const measureEdge=()=>{
  anchorFrame=0;
  const rail=sidebar?.getBoundingClientRect();
  const head=sidebarHead?.getBoundingClientRect();
  if(rail?.width>0&&head?.height>0){
   const x=(Math.round(rail.right*10)/10)+'px';
   const y=(Math.round(head.bottom*10)/10)+'px';
   if(edge.style.getPropertyValue('--at-side-edge-x')!==x)
    edge.style.setProperty('--at-side-edge-x',x);
   if(edge.style.getPropertyValue('--at-side-divider-y')!==y)
    edge.style.setProperty('--at-side-divider-y',y);
  }
  if(followFrames>0){
   followFrames--;
   anchorFrame=requestAnimationFrame(measureEdge);
  }
 };
 const followEdge=(frames=2)=>{
  followFrames=Math.max(followFrames,frames);
  if(!anchorFrame)anchorFrame=requestAnimationFrame(measureEdge);
 };
 if(!toggle||!edge||!avatar||!greet||!text)return;
 // The edge control must paint over the account/pricing view (z-index 90).
 // A child of the fixed sidebar cannot escape its lower stacking context.
 if(edge.parentElement!==document.body)document.body.appendChild(edge);

 const compact=()=>window.AutoTaxMobileNav?.mobile?.()||
  matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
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
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.setAttribute('aria-label',expanded?'Thu gọn menu AutoTax':'Mở rộng menu AutoTax');
  toggle.title=expanded?'Thu gọn menu':'Mở rộng menu';
  // Track each animation frame until the collapsed/expanded rail stops moving.
  followEdge(32);
 };
 const toggleSidebar=()=>{
  const expanded=root.dataset.atSidebar==='expanded';
  if(window.AutoTaxMobileNav?.setExpanded)
   window.AutoTaxMobileNav.setExpanded(!expanded);
  else root.dataset.atSidebar=expanded?'collapsed':'expanded';
  syncNavState();
 };
 edge.addEventListener('click',toggleSidebar);
 new MutationObserver(syncNavState).observe(root,{
  attributes:true,attributeFilter:['data-at-sidebar']
 });
 if('ResizeObserver'in window&&sidebar){
  const observer=new ResizeObserver(()=>followEdge(2));
  observer.observe(sidebar);
  if(sidebarHead)observer.observe(sidebarHead);
 }
 sidebar?.addEventListener('transitionend',()=>followEdge(2));
 window.addEventListener('resize',()=>followEdge(3),{passive:true});
 syncNavState();

 const syncAvatar=()=>{
  const fallback='/assets/autotax-favicon-browser-'+
   (root.dataset.atTheme==='dark'?'dark':'light')+
   '-v13.png?v=20261123-avatar-r28';
  const src=webAvatar?.getAttribute('src')||fallback;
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
  const raw=webGreeting?.querySelector('.web-greeting-text')?.textContent||
   webGreeting?.textContent||'Xin chào bạn';
  const next=raw.trim()||'Xin chào bạn';
  if(text.textContent!==next)text.textContent=next;
  scheduleMeasure();
 };
 if(webAvatar)new MutationObserver(syncAvatar).observe(webAvatar,{
  attributes:true,attributeFilter:['src']
 });
 if(webGreeting)new MutationObserver(syncName).observe(webGreeting,{
  childList:true,characterData:true,subtree:true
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
