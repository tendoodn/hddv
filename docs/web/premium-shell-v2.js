/* AutoTax premium workspace shell. Navigation only; core invoice/auth is unchanged. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 const aside=$('atSidebar'),panel=$('atAccountPanel'),frame=$('atAccountFrame'),menu=$('atSidebarToggle');
 if(!aside||!panel||!frame)return;
 const mobile=()=>window.matchMedia('(max-width:900px)').matches;
 const setExpanded=expanded=>{
   root.dataset.atSidebar=expanded?'expanded':'collapsed';
   if(menu){menu.setAttribute('aria-expanded',String(expanded));menu.title=expanded?'Thu gọn thanh menu':'Mở rộng thanh menu'}
   $('atSidebarTrigger')?.setAttribute('aria-expanded',String(expanded));
   $('atSidebarBackdrop').hidden=!(expanded&&mobile());
 };
 const closeMenu=()=>{if(mobile())setExpanded(false)};
 function openAccount(fragment=''){
   if(root.classList.contains('autotax-auth-gated'))return;
   const route='/user/?embedded=1'+(fragment?'&panel='+encodeURIComponent(fragment):'');
   panel.hidden=false;
   root.classList.add('at-account-open');
   if(frame.getAttribute('src')!==route) frame.setAttribute('src',route);
   $('atAccountClose')?.focus({preventScroll:true});
   closeMenu();
 }
 function closeAccount(){
   panel.hidden=true;root.classList.remove('at-account-open');
   $('atSettingsMenu')?.focus({preventScroll:true});
 }
 $('atAccountClose')?.addEventListener('click',closeAccount);
 $('atSidebarTrigger')?.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 menu?.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 $('atSidebarBackdrop')?.addEventListener('click',closeMenu);
 $('atSettingsMenu')?.addEventListener('click',()=>openAccount());
 window.addEventListener('message',e=>{
   if(e.origin!==location.origin||e.source!==frame.contentWindow)return;
   if(e.data?.type==='autotax:close-account-panel')closeAccount();
 });
 document.addEventListener('click',e=>{
   const btn=e.target.closest('[data-at-go]');if(btn&&aside.contains(btn)){
     const type=btn.dataset.atGo;
     if(type==='settings'){openAccount();return}
     if(type==='pricing'){openAccount('plans');return}
     if(type==='profile'){openAccount('mst');return}
     if(type==='utils'){$('stockExport')?.scrollIntoView({behavior:'smooth',block:'start'});closeMenu();return}
     if(type==='search'||type==='overview'){$('searchForm')?.scrollIntoView({behavior:'smooth',block:'start'});closeMenu();return}
     if(type==='purchase'||type==='sold'){
       const wanted=type==='purchase'?'purchase':'sold';
       document.querySelectorAll('#searchForm input[name="kind"]').forEach(input=>{
         const newVal=input.value===wanted;if(input.checked!==newVal){input.checked=newVal;input.dispatchEvent(new Event('change',{bubbles:true}))}
       });
       $('searchForm')?.scrollIntoView({behavior:'smooth',block:'start'});
       closeMenu();return;
     }
   }
   const a=e.target.closest('a[href]');if(!a||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
   let url;try{url=new URL(a.href,location.href)}catch{return}
   if(url.origin!==location.origin||!/^\/user\/?$/.test(url.pathname)||a.closest('#atAccountPanel'))return;
   if(root.classList.contains('autotax-auth-gated'))return;
   e.preventDefault();
   let fragment='';
   if(url.searchParams.has('panel'))fragment=url.searchParams.get('panel')||'';
   else if(url.hash==='#planSection')fragment='plans';
   openAccount(fragment);
 },true);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!panel.hidden){closeAccount();e.preventDefault()}else closeMenu()}});
 window.addEventListener('resize',()=>{if(!mobile())$('atSidebarBackdrop').hidden=true;else $('atSidebarBackdrop').hidden=root.dataset.atSidebar!=='expanded'});
 setExpanded(!mobile());
 window.AutoTaxPremiumUI={openAccount,closeAccount};
})();