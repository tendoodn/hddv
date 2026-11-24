/* AutoTax mobile drawer: single edge chevron shared with desktop.
 * One button opens/closes in both states; no extra hamburger, no inner toggle.
 */
(()=>{'use strict';
 const root=document.documentElement;
 const mobile=()=>matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
 const isGuest=()=>root.classList.contains('autotax-auth-gated');
 const aside=document.getElementById('atSidebar');
 const edge=document.getElementById('atSidebarEdgeToggle');
 const backdrop=document.getElementById('atSidebarBackdrop');
 if(!aside||!edge||!backdrop)return;
 // Move once, ahead of the heavy UI. No body-transformed containing block.
 for(const el of [aside,backdrop,edge])if(el.parentElement!==document.body)document.body.appendChild(el);
 function setExpanded(expanded){
   const open=Boolean(expanded);
   root.dataset.atSidebar=open?'expanded':'collapsed';
   const onPhone=mobile();
   edge.setAttribute('aria-expanded',String(open));
   edge.setAttribute('aria-label',open?'Đóng thanh menu AutoTax':'Mở thanh menu AutoTax');
   edge.title=open?'Đóng menu':'Mở menu';
   const glyph=edge.querySelector('span');
   glyph?.classList.toggle('is-pointing-right',!open);
   if(onPhone){
     // The same fixed button rides the drawer boundary when open.
     // With drawer closed it remains visible at the screen's left edge.
     edge.style.setProperty('--at-side-edge-x',open?(Math.round(aside.offsetWidth)+'px'):'18px');
   }else edge.style.removeProperty('--at-side-edge-x');
   backdrop.hidden=!onPhone||!open;
   document.body.classList.toggle('at-mobile-drawer-open',onPhone&&open&&!isGuest());
 }
 window.AutoTaxMobileNav=Object.freeze({setExpanded,mobile});
 // One physical chevron is the only open/close control on desktop and mobile.
 edge.addEventListener('click',event=>{
  event.preventDefault();event.stopPropagation();
  if(isGuest())return;
  setExpanded(root.dataset.atSidebar!=='expanded');
 });
 if(mobile())setExpanded(false);
 document.addEventListener('click',event=>{
   const target=event.target;
   if(mobile()&&root.dataset.atSidebar==='expanded'&&
     !aside.contains(target)&&!edge.contains(target)&&!backdrop.contains(target))
     setExpanded(false);
   const zalo=document.getElementById('autotaxZaloDock');
   if(zalo&&!zalo.classList.contains('collapsed')&&!zalo.contains(target)){
     zalo.classList.add('collapsed');
     const slide=document.getElementById('autotaxZaloSlide');
     if(slide){slide.setAttribute('aria-expanded','false');slide.textContent='Zalo ◀'}
   }
 },true);
 backdrop.addEventListener('click',()=>setExpanded(false));
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&mobile())setExpanded(false)});
 window.addEventListener('resize',()=>{if(mobile())setExpanded(false);else setExpanded(root.dataset.atSidebar!=='collapsed')});
})();
