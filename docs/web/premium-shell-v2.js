/* AutoTax navigation v3: real workspace views, no popup overlay.
   Never mutates invoice data, permissions, quotas or PDF sources. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),root=document.documentElement;
 const aside=$('atSidebar'),account=$('atAccountPanel'),frame=$('atAccountFrame');
 const pricing=$('atPricingPanel');
 const toggle=$('atSidebarToggle'),trigger=$('atSidebarTrigger'),invoice=$('atInvoiceSection');
 const inboxDialog=$('atInboxDialog'),inboxFrame=$('atInboxFrame');
 let returnFocus=null;
 const closeInbox=()=>{
  if(!inboxDialog?.open)return;
  inboxDialog.close();
 };
 function openInbox(){
  if(guest()||!inboxDialog||!inboxFrame)return;
  returnFocus=document.activeElement;
  closeMobile();
  const src='/web/account-embedded.html?build=20261124-checkout-r67&embedded=1&panel=inbox&ui_theme='+accountTheme();
  if(inboxFrame.getAttribute('src')==='about:blank')inboxFrame.src=src;
  else inboxFrame.contentWindow?.postMessage(
   {type:'autotax:show-account-panel',panel:'inbox'},location.origin);
  if(!inboxDialog.open)inboxDialog.showModal();
  $('atInboxClose')?.focus();
 }
 inboxFrame?.addEventListener('load',()=>{
  if(inboxFrame.getAttribute('src')==='about:blank')return;
  inboxFrame.contentWindow?.postMessage(
   {type:'autotax:apply-ui-theme',theme:accountTheme()},location.origin);
 });
 $('atInboxClose')?.addEventListener('click',closeInbox);
 inboxDialog?.addEventListener('click',event=>{
  if(event.target===inboxDialog)closeInbox();
 });
 inboxDialog?.addEventListener('close',()=>{
  const el=returnFocus;returnFocus=null;
  if(el?.isConnected&&el.getClientRects().length)el.focus();
 });

 if(!aside||!account||!frame||!pricing)return;
 // Keep the same complete navigation tree on desktop, phone, installed PWA and
 // APK. Hosting it at body level prevents transformed ancestors from scrolling
 // the fixed drawer and hamburger out of the visible viewport.
 const menuBackdrop=$('atSidebarBackdrop');
 for(const node of [aside,menuBackdrop,trigger]){
  if(node&&node.parentElement!==document.body)document.body.appendChild(node);
 }
 const mobile=()=>matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
 const guest=()=>root.classList.contains('autotax-auth-gated');
 const colorQuery=matchMedia('(prefers-color-scheme:light)');
 const accountTheme=()=>window.AutoTaxTheme?.effective?.() || (colorQuery.matches?'light':'dark');
 const updateTheme=()=>{if(window.AutoTaxTheme?.apply)window.AutoTaxTheme.apply();else root.dataset.atTheme=accountTheme()};
 updateTheme();
 const sendAccountTheme=()=>{
  if(frame.contentWindow&&frame.getAttribute('src')!=='about:blank')
   frame.contentWindow.postMessage({type:'autotax:apply-ui-theme',theme:accountTheme()},location.origin);
 };
 const broadcastTheme=()=>{
  updateTheme();sendAccountTheme();
  if(inboxFrame?.contentWindow&&inboxFrame.getAttribute('src')!=='about:blank')
   inboxFrame.contentWindow.postMessage(
    {type:'autotax:apply-ui-theme',theme:accountTheme()},location.origin);
 };
 colorQuery.addEventListener?.('change',broadcastTheme);
 window.addEventListener('autotax-theme-change',sendAccountTheme);
 // Reuse one authenticated iframe for all three sidebar account views.
 let accountFrameLoaded=false,selectedAccountPanel='account';
 const updateAccountPanel=()=>{
  if(accountFrameLoaded&&frame.contentWindow)
   frame.contentWindow.postMessage({type:'autotax:show-account-panel',panel:selectedAccountPanel},location.origin);
 };
 frame.addEventListener('load',()=>{
  if(frame.getAttribute('src')==='about:blank')return;
  accountFrameLoaded=true;
  sendAccountTheme();
  updateAccountPanel();
 });
 const sections=[...aside.querySelectorAll('.at-side-nav > details')];
 const setActive=key=>{
  for(const el of aside.querySelectorAll('.at-side-nav [data-at-go]')){
   const active=el.dataset.atGo===key;
   el.classList.toggle('is-active',active);
   if(active)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
  }
  // In rail mode the active parent summary is the visible navigation target.
  for(const group of sections)group.dataset.atActiveSection=String(!!group.querySelector('[data-at-go].is-active'));
 };
 for(const detail of sections)detail.addEventListener('toggle',()=>{
  if(detail.open)for(const other of sections)if(other!==detail)other.open=false;
 });
 const setExpanded=expanded=>{
  if(window.AutoTaxMobileNav?.setExpanded){window.AutoTaxMobileNav.setExpanded(expanded);return}
  root.dataset.atSidebar=expanded?'expanded':'collapsed';
  for(const el of [toggle,trigger])if(el)el.setAttribute('aria-expanded',String(expanded));
  if(toggle)toggle.title=expanded?'Thu gọn menu':'Mở rộng menu';
   if(trigger){
    trigger.textContent=expanded?'×':'☰';
    trigger.setAttribute('aria-label',expanded?'Đóng menu AutoTax':'Mở menu AutoTax');
    trigger.title=expanded?'Đóng menu':'Mở menu';
   }
   document.body.classList.toggle('at-mobile-drawer-open',mobile()&&expanded&&!guest());
  const backdrop=$('atSidebarBackdrop');
  if(backdrop)backdrop.hidden=!mobile()||!expanded;
 };
 const closeMobile=()=>{if(mobile())setExpanded(false)};
 // Collapsed sidebar exposes one-click destinations rather than hidden submenus.
 aside.querySelectorAll('.at-side-nav > details > summary').forEach(summary=>{
  summary.addEventListener('click',event=>{
   if(mobile()||root.dataset.atSidebar!=='collapsed')return;
   event.preventDefault();
   const id=summary.parentElement?.id;
   if(id==='atInvoiceSection'){showView('workspace');goResults('all');setActive('search')}
   else if(id==='atSettingsSection')showView('settings','account');
   else if(id==='atCatalogSection'){showView('pricing');setActive('pricing')}
  });
 });
 let view='workspace';
 function showView(next='workspace',panel=''){
  if(guest()&&next!=='workspace')return;
  if(next==='settings'&&panel==='inbox'){openInbox();return;}
  if(inboxDialog?.open)closeInbox();
  view=next;
  root.dataset.atView=next;
  root.classList.toggle('at-account-open',next==='settings');
  root.classList.toggle('at-pricing-open',next==='pricing');
  account.hidden=next!=='settings';
  pricing.hidden=next!=='pricing';
  const active=next==='pricing'?'pricing':next==='settings'
   ?(panel==='team'?'settings-team':panel==='inbox'?'settings-inbox':'settings-account')
   :'overview';
  setActive(active);
  if(next==='settings'){
   const headings={team:'Chế độ nhóm',account:'Mua gói & cấp quyền'};
   const title=$('atAccountPanelTitle');
   if(title)title.textContent=headings[panel]||'Mua gói & cấp quyền';
  }
  if(next==='settings'){
   const mst=new URLSearchParams(location.search).get('mst');
   const safeMst=panel==='mst'&&/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(mst||'')?mst:'';
   selectedAccountPanel=['account','team'].includes(panel)?panel:'account';
   const special=panel&&!['account','team'].includes(panel);
   const src='/web/account-embedded.html?build=20261124-checkout-r67&embedded=1&ui_theme='+accountTheme()
    +(panel?'&panel='+encodeURIComponent(panel):'')
    +(safeMst?'&mst='+encodeURIComponent(safeMst):'');
   if(frame.getAttribute('src')==='about:blank'||(special&&frame.getAttribute('src')!==src)){
    accountFrameLoaded=false;
    frame.src=src;
   }else updateAccountPanel();
  }
  closeMobile();
  window.scrollTo({top:0,behavior:'instant'});
 }
 function goResults(kind='all'){
  showView('workspace');
  const filter=$('visibleKind');
  if(filter){
   if([...filter.options].some(option=>option.value===kind)){
    filter.value=kind;filter.dispatchEvent(new Event('change',{bubbles:true}));
   }
  }
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   const results=$('results'),target=results&&!results.hidden?results:$('searchForm');
   target?.scrollIntoView({behavior:'smooth',block:'start'});
  }));
 }
 function resultsInMemory(){
  const results=$('results'),body=$('resultRows');
  if(!results||results.hidden||!body)return false;
  return [...body.rows].some(row=>!!row.dataset.key);
 }
 function showInvoice(available){
  if(!invoice)return;
  invoice.hidden=!available;
  if(!available)invoice.open=false;
  else if(!invoice.dataset.atOpened){if(!sections.some(d=>d!==invoice&&d.open))invoice.open=true;invoice.dataset.atOpened='1'}
 }
 let cacheCheckSeq=0,knownCached=false;
 async function checkCached(){
  if(guest()){knownCached=false;showInvoice(false);return}
  if(resultsInMemory()){knownCached=true;showInvoice(true);return}
  const user=window.WebInvoiceApp?.getAccount?.()?.id;
  const mst=String($('mstFree')?.value||$('mst')?.value||'').replace(/\D/g,'');
  const cache=window.AutoTaxInvoiceCache;
  if(!user||!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst)||!cache?.getLatestSearch){
   showInvoice(knownCached);return;
  }
  const seq=++cacheCheckSeq;
  try{
   const entry=await cache.getLatestSearch({userId:String(user),mst});
   if(seq!==cacheCheckSeq||guest())return;
   if(Array.isArray(entry?.rows)&&entry.rows.length)knownCached=true;
  }catch{}
  showInvoice(knownCached);
 }
 showInvoice(false);
 document.addEventListener('autotax-lite-results',()=>void checkCached());
 document.addEventListener('autotax-web-account-ready',()=>void checkCached());
 for(const id of ['mstFree','mst'])$(id)?.addEventListener('change',()=>void checkCached());
 setTimeout(()=>void checkCached(),500);
 setTimeout(()=>void checkCached(),1600);
 const observer=new MutationObserver(()=>{
  if(guest()){
   if(view!=='workspace')showView('workspace');
   knownCached=false;showInvoice(false);
  }else void checkCached();
 });
 observer.observe(root,{attributes:true,attributeFilter:['class']});
 $('atSideLogout')?.addEventListener('click',()=>{
  // Reuse the existing Supabase signOut logic without retaining a hidden menu.
  if(!guest()){closeMobile();void window.AutoTaxWebAccount?.logout?.()}
 });
 if(!window.AutoTaxMobileNav)trigger?.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 // Search action always returns the sidebar to the compact rail.
 $('searchBtn')?.addEventListener('click',()=>{if(!guest())setExpanded(false)});
 toggle?.addEventListener('click',event=>{
  if(guest())return;
  event.preventDefault();
  setExpanded(root.dataset.atSidebar!=='expanded');
 });

 if(!window.AutoTaxMobileNav)$('atSidebarBackdrop')?.addEventListener('click',()=>closeMobile());
 // Sidebar logo must return to the invoice workspace even when current URL
 // is already '/', where a plain href would merely reload the same route.
 aside.querySelector('.at-side-brand-link')?.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  if(guest())return;
  const href=event.currentTarget.getAttribute('href')||'/';
  const target=new URL(href,location.href);
  if(target.origin!==location.origin)return;
  if(location.pathname!=='/'&&location.pathname!=='/index.html')return; // Lite navigates to full home
  event.preventDefault();
  if(inboxDialog?.open)closeInbox();
  showView('workspace');
  setActive('overview');
  window.scrollTo({top:0,behavior:'instant'});
 });
 document.addEventListener('click',event=>{
  // Run at the existing document-capture entry, BEFORE any nested rail actions.
  // The first click anywhere on collapsed sidebar expands it and does nothing else.
  if(!mobile()&&!guest()&&root.dataset.atSidebar==='collapsed'&&aside.contains(event.target)){
   event.preventDefault();event.stopPropagation();setExpanded(true);return;
  }
  const btn=event.target.closest('[data-at-go]');
  if(btn&&aside.contains(btn)){
   const parent=btn.closest('.at-side-nav > details');
   for(const section of sections)if(section!==parent)section.open=false;
   const type=btn.dataset.atGo;
   if(type==='settings-profile'){closeMobile();if(!guest())window.AutoTaxWebAccount?.openProfile?.();}
   else if(type==='settings'||type==='settings-account')showView('settings','account');
   else if(type==='settings-team')showView('settings','team');
   else if(type==='settings-inbox')showView('settings','inbox');
   else if(type==='pricing')showView('pricing');
   else if(type==='profile')showView('settings','mst');
   else if(type==='purchase'){goResults('purchase');setActive('purchase')}
   else if(type==='sold'){goResults('sold');setActive('sold')}
   else if(type==='search'){goResults('all');setActive('search');setExpanded(false)}
   else if(type==='overview'){showView('workspace');window.scrollTo({top:0,behavior:'instant'});setExpanded(false)}
   else if(type==='utils'){showView('workspace');setActive('utils');$('stockExport')?.scrollIntoView({behavior:'smooth',block:'start'})}
   return;
  }
  const a=event.target.closest('a[href]');
  if(!a||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||a.target==='_blank')return;
  let url;try{url=new URL(a.href,location.href)}catch{return}
  const panelRoute=(url.pathname==='/'||url.pathname==='/lite/')
    ?url.searchParams.get('panel'):null;
  if(url.origin!==location.origin||!panelRoute||guest())return;
  event.preventDefault();
  if(panelRoute==='pricing')showView('pricing');
  else showView('settings',panelRoute);
 },true);
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin)return;
  if(event.source===inboxFrame?.contentWindow){
   if(event.data?.type==='autotax:close-account-panel')closeInbox();
   if(event.data?.type==='autotax:account-signed-out')location.replace('/');
   return;
  }
  if(event.source===frame.contentWindow){
   if(event.data?.type==='autotax:close-account-panel')showView('workspace');
   if(event.data?.type==='autotax:account-signed-out')location.replace('/');
  }
 });
 window.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(inboxDialog?.open){closeInbox();event.preventDefault();return;}
  if(mobile()&&root.dataset.atSidebar==='expanded'){closeMobile();event.preventDefault()}
 });
 window.addEventListener('resize',()=>setExpanded(!mobile()&&root.dataset.atSidebar!=='collapsed'));
 setExpanded(!mobile());
 setActive('overview');
 // Direct links now open the relevant account panel within the Web/Lite
 // workspace. Authentication is still verified before the panels can render.
 const requestedPanel=new URLSearchParams(location.search).get('panel');
 const knownPanel=new Set(['account','team','inbox','mst','plans','feedback','pricing','profile']);
 let initializedDeepLink=false;
 const openRequestedPanel=()=>{
   if(initializedDeepLink||guest()||!knownPanel.has(requestedPanel))return;
   initializedDeepLink=true;
   if(requestedPanel==='pricing')showView('pricing');
   else showView('settings',requestedPanel);
 };
 document.addEventListener('autotax-web-account-ready',openRequestedPanel);
 if(!guest())queueMicrotask(openRequestedPanel);
 const deepLinkObserver=new MutationObserver(openRequestedPanel);
 deepLinkObserver.observe(root,{attributes:true,attributeFilter:['class']});
 window.AutoTaxPremiumUI={
  openAccount:panel=>showView('settings',panel),
  closeAccount:()=>{if(inboxDialog?.open)closeInbox();else showView('workspace')},
  openPricing:()=>showView('pricing'),
  openInbox
 };
})();