/* AutoTax navigation v3: real workspace views, no popup overlay.
   Never mutates invoice data, permissions, quotas or PDF sources. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),root=document.documentElement;
 const aside=$('atSidebar'),account=$('atAccountPanel'),frame=$('atAccountFrame');
 const pricing=$('atPricingPanel'),priceFrame=$('atPricingFrame');
 const toggle=$('atSidebarToggle'),trigger=$('atSidebarTrigger'),invoice=$('atInvoiceSection');
 if(!aside||!account||!frame||!pricing||!priceFrame)return;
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
 const sendPricingTheme=()=>{
  if(priceFrame.contentWindow&&priceFrame.getAttribute('src')!=='about:blank')
   priceFrame.contentWindow.postMessage({type:'autotax:apply-ui-theme',theme:accountTheme()},location.origin);
 };
 const broadcastTheme=()=>{updateTheme();sendAccountTheme();sendPricingTheme()};
 colorQuery.addEventListener?.('change',broadcastTheme);
 window.addEventListener('autotax-theme-change',()=>{sendAccountTheme();sendPricingTheme()});
 const cycleTheme=()=>{
  const modes=['system','light','dark'];
  const current=window.AutoTaxTheme?.getChoice?.()||'system';
  const next=modes[(modes.indexOf(current)+1)%modes.length];
  window.AutoTaxTheme?.set?.(next);
  const mobileButton=$('atMobileThemeToggle');
  if(mobileButton){
   mobileButton.title='Giao diện: '+(next==='system'?'theo hệ thống':next==='light'?'sáng':'tối');
   mobileButton.setAttribute('aria-label','Đổi giao diện, hiện '+(next==='system'?'theo hệ thống':next==='light'?'sáng':'tối'));
  }
 };
 $('atThemeToggle')?.addEventListener('click',cycleTheme);
 $('atMobileThemeToggle')?.addEventListener('click',cycleTheme);
 frame.addEventListener('load',sendAccountTheme);
 priceFrame.addEventListener('load',sendPricingTheme);
 const setExpanded=expanded=>{
  root.dataset.atSidebar=expanded?'expanded':'collapsed';
  for(const el of [toggle,trigger])if(el)el.setAttribute('aria-expanded',String(expanded));
  if(toggle)toggle.title=expanded?'Thu gọn menu':'Mở rộng menu';
  const backdrop=$('atSidebarBackdrop');
  if(backdrop)backdrop.hidden=!mobile()||!expanded;
 };
 const closeMobile=()=>{if(mobile())setExpanded(false)};
 let view='workspace';
 function showView(next='workspace',panel=''){
  if(guest()&&next!=='workspace')return;
  view=next;
  root.dataset.atView=next;
  root.classList.toggle('at-account-open',next==='settings');
  root.classList.toggle('at-pricing-open',next==='pricing');
  account.hidden=next!=='settings';
  pricing.hidden=next!=='pricing';
  if(next==='settings'){
   const src='/user/?embedded=1&ui_theme='+accountTheme()+(panel?'&panel='+encodeURIComponent(panel):'');
   if(frame.getAttribute('src')!==src)frame.src=src;
  }
  if(next==='pricing'){
   const src='/hddt/?autotax_panel=hddt&embedded=1&ui_theme='+accountTheme();
   if(priceFrame.getAttribute('src')!==src)priceFrame.src=src;
   else sendPricingTheme();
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
  else if(!invoice.dataset.atOpened){invoice.open=true;invoice.dataset.atOpened='1'}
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
  // Reuse the existing Supabase signOut logic; never duplicate token handling.
  const existing=$('webLogout');
  if(existing&&!guest()){closeMobile();existing.click()}
 });
 trigger?.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 toggle?.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 $('atSidebarBackdrop')?.addEventListener('click',()=>closeMobile());
 document.addEventListener('click',event=>{
  const btn=event.target.closest('[data-at-go]');
  if(btn&&aside.contains(btn)){
   const type=btn.dataset.atGo;
   if(type==='settings')showView('settings');
   else if(type==='pricing')showView('pricing');
   else if(type==='profile')showView('settings','mst');
   else if(type==='purchase')goResults('purchase');
   else if(type==='sold')goResults('sold');
   else if(type==='search')goResults('all');
   else if(type==='overview'){showView('workspace');$('searchForm')?.scrollIntoView({behavior:'smooth',block:'start'})}
   else if(type==='utils'){showView('workspace');$('stockExport')?.scrollIntoView({behavior:'smooth',block:'start'})}
   return;
  }
  const a=event.target.closest('a[href]');
  if(!a||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||a.target==='_blank')return;
  let url;try{url=new URL(a.href,location.href)}catch{return}
  if(url.origin!==location.origin||!/^\/user\/?$/.test(url.pathname)||guest())return;
  event.preventDefault();
  showView('settings',url.searchParams.get('panel')|| (url.hash==='#planSection'?'plans':''));
 },true);
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin)return;
  if(event.source===frame.contentWindow){
   if(event.data?.type==='autotax:close-account-panel')showView('workspace');
   if(event.data?.type==='autotax:account-signed-out')location.replace('/');
  }
  if(event.source===priceFrame.contentWindow&&event.data?.type==='autotax:pricing-height'){
   const height=Math.max(300,Math.min(12000,Number(event.data.height)||600));
   priceFrame.style.height=height+'px';
  }
 });
 window.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(mobile()&&root.dataset.atSidebar==='expanded'){closeMobile();event.preventDefault()}
 });
 window.addEventListener('resize',()=>setExpanded(!mobile()&&root.dataset.atSidebar!=='collapsed'));
 setExpanded(!mobile());
 window.AutoTaxPremiumUI={openAccount:panel=>showView('settings',panel),closeAccount:()=>showView('workspace'),openPricing:()=>showView('pricing')};
})();