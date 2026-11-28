/* Mobile square opens the drawer; the shared edge chevron closes it. */
(()=>{'use strict';
 const root=document.documentElement;
 const mobile=()=>matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
 const guest=()=>root.classList.contains('autotax-auth-gated');
 const aside=document.getElementById('atSidebar');
 const edge=document.getElementById('atSidebarEdgeToggle');
 const square=document.getElementById('atSidebarTrigger');
 const backdrop=document.getElementById('atSidebarBackdrop');
 const avatar=document.getElementById('atSidebarToggle');
 if(!aside||!edge||!square||!backdrop)return;
 for(const el of [aside,backdrop,edge,square])
  if(el.parentElement!==document.body)document.body.appendChild(el);

 // The fixed button lives outside the clipped sidebar. Measure the actual
 // sidebar and header in their own CSS coordinate space (including zoom).
 const head=aside.querySelector('.at-side-head');
 const syncEdge=()=>{
  if(!head||!aside.offsetWidth||!head.offsetHeight)return;
  const x=aside.offsetLeft+aside.offsetWidth;
  const y=aside.offsetTop+head.offsetTop+head.offsetHeight;
  edge.style.setProperty('--at-edge-live-x',x+'px');
  edge.style.setProperty('--at-edge-live-y',y+'px');
 };
 const setExpanded=expanded=>{
  const open=Boolean(expanded);
  const onPhone=mobile();
  root.dataset.atSidebar=open?'expanded':'collapsed';
  for(const element of [edge,square,avatar].filter(Boolean)){
   element.setAttribute('aria-expanded',String(open));
   element.setAttribute('aria-label',open?'Đóng menu AutoTax':'Mở menu AutoTax');
   element.title=open?'Đóng menu AutoTax':'Mở menu AutoTax';
  }
  square.textContent='☰';
  edge.querySelector('span')?.classList.toggle('is-pointing-right',!open);
  backdrop.hidden=!onPhone||!open;
  // R138 P0: a closed phone drawer is off-screen; keep it out of focus/AT order.
  const off=onPhone&&!open;aside.inert=off;
  if(off)aside.setAttribute('aria-hidden','true');else aside.removeAttribute('aria-hidden');
  document.body.classList.toggle('at-mobile-drawer-open',onPhone&&open&&!guest());
  syncEdge();
  window.requestAnimationFrame?.(syncEdge);
 };
 window.AutoTaxMobileNav=Object.freeze({setExpanded,mobile});
 edge.setAttribute('aria-controls','atSidebar');
 if('ResizeObserver' in window){const observer=new ResizeObserver(syncEdge);observer.observe(aside);if(head)observer.observe(head);}
 if('MutationObserver' in window)new MutationObserver(syncEdge).observe(root,{attributes:true,attributeFilter:['class']});

 square.addEventListener('click',event=>{
  if(!mobile()||guest())return;
  event.preventDefault();event.stopPropagation();
  setExpanded(root.dataset.atSidebar!=='expanded');
 });
 edge.addEventListener('click',event=>{
  if(guest()||(mobile()&&root.dataset.atSidebar!=='expanded'))return;
  event.preventDefault();event.stopPropagation();
  setExpanded(root.dataset.atSidebar!=='expanded');
 });
 avatar?.addEventListener('click',event=>{
  if(guest())return;
  event.preventDefault();event.stopPropagation();
  setExpanded(root.dataset.atSidebar!=='expanded');
 });
 aside.addEventListener('transitionend',syncEdge);
 setExpanded(!mobile()&&root.dataset.atSidebar!=='collapsed');

 document.addEventListener('click',event=>{
  const target=event.target;
  if(mobile()&&root.dataset.atSidebar==='expanded'&&
    !aside.contains(target)&&!square.contains(target)&&
    !edge.contains(target)&&!backdrop.contains(target))setExpanded(false);
  const zalo=document.getElementById('autotaxZaloDock');
  if(zalo&&!zalo.classList.contains('collapsed')&&!zalo.contains(target)){
   zalo.classList.add('collapsed');
   const slide=document.getElementById('autotaxZaloSlide');
   if(slide){slide.setAttribute('aria-expanded','false');slide.textContent='Zalo ◀'}
  }
 },true);
 backdrop.addEventListener('click',()=>setExpanded(false));
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&mobile()&&root.dataset.atSidebar==='expanded')setExpanded(false);
 });
 // Mobile address bars and soft keyboards emit resize repeatedly.
 // Preserve an open drawer unless the actual desktop/mobile breakpoint changes.
 let wasMobile=mobile();
 window.addEventListener('resize',()=>{
  const nowMobile=mobile();
  if(nowMobile===wasMobile){syncEdge();return;}
  wasMobile=nowMobile;
  setExpanded(!nowMobile);
 },{passive:true});
})();
