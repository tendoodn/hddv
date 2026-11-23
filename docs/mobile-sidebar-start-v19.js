/* AutoTax v19: mobile navigation starts before heavy account/PDF modules.
 * The premium shell remains the single owner of view navigation. */
(()=>{'use strict';
 const root=document.documentElement;
 const mobile=()=>matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
 const isGuest=()=>root.classList.contains('autotax-auth-gated');
 const aside=document.getElementById('atSidebar');
 const trigger=document.getElementById('atSidebarTrigger');
 const backdrop=document.getElementById('atSidebarBackdrop');
 const close=document.getElementById('atSidebarClose');
 if(!aside||!trigger||!backdrop)return;
 for(const el of [aside,backdrop,trigger])if(el.parentElement!==document.body)document.body.appendChild(el);
 function setExpanded(expanded){
  const open=Boolean(expanded);
  root.dataset.atSidebar=open?'expanded':'collapsed';
  trigger.setAttribute('aria-expanded',String(open));
  trigger.setAttribute('aria-label',open?'Đóng menu AutoTax':'Mở menu AutoTax');
  trigger.textContent=open?'×':'☰';
  if(close)close.setAttribute('aria-hidden',String(!open));
  const inner=document.getElementById('atSidebarToggle');
  if(inner){
   inner.setAttribute('aria-expanded',String(open));
   const glyph=inner.querySelector('.at-side-mobile-toggle-glyph');
   if(glyph)glyph.textContent=mobile()&&open?'×':'☰';
   else inner.textContent=mobile()&&open?'×':'☰';
   inner.title=mobile()&&open?'Đóng menu AutoTax':(open?'Thu gọn menu':'Mở menu AutoTax');
  }
  backdrop.hidden=!mobile()||!open;
  document.body.classList.toggle('at-mobile-drawer-open',mobile()&&open&&!isGuest());
 }
 window.AutoTaxMobileNav=Object.freeze({setExpanded,mobile});
 if(mobile())setExpanded(false);
 trigger.addEventListener('click',()=>setExpanded(root.dataset.atSidebar!=='expanded'));
 close?.addEventListener('click',event=>{
  event.preventDefault();event.stopPropagation();
  setExpanded(false);trigger.focus({preventScroll:true});
 });
 // Click-away closes the drawer only after the outside tap is delivered,
 // it also collapses an expanded Zalo contact dock without stopping the real tap.
 document.addEventListener('click',event=>{
  const target=event.target;
  if(mobile()&&root.dataset.atSidebar==='expanded'&&
     !aside.contains(target)&&!trigger.contains(target))setExpanded(false);
  const zalo=document.getElementById('autotaxZaloDock');
  if(zalo&&!zalo.classList.contains('collapsed')&&!zalo.contains(target)){
   zalo.classList.add('collapsed');
   const slide=document.getElementById('autotaxZaloSlide');
   if(slide){slide.setAttribute('aria-expanded','false');slide.textContent='Zalo ◀'}
  }
 },true);
 backdrop.addEventListener('click',()=>setExpanded(false));
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&mobile())setExpanded(false)});
 window.addEventListener('resize',()=>{if(mobile())setExpanded(false)});
})();
