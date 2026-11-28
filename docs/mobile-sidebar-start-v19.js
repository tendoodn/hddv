/* Mobile square opens the drawer; the shared edge chevron closes it. */
(()=>{'use strict';
 const root=document.documentElement;
 const mobile=()=>matchMedia('(max-width:900px), (max-width:1100px) and (pointer:coarse)').matches;
 const guest=()=>root.classList.contains('autotax-auth-gated');
 const aside=document.getElementById('atSidebar');
 const edge=document.getElementById('atSidebarEdgeToggle');
 const square=document.getElementById('atSidebarTrigger');
 const backdrop=document.getElementById('atSidebarBackdrop');
 if(!aside||!edge||!square||!backdrop)return;
 for(const el of [aside,backdrop,edge,square])
  if(el.parentElement!==document.body)document.body.appendChild(el);

 const setExpanded=expanded=>{
  const open=Boolean(expanded);
  const onPhone=mobile();
  root.dataset.atSidebar=open?'expanded':'collapsed';
  for(const element of [edge,square]){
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
 };
 window.AutoTaxMobileNav=Object.freeze({setExpanded,mobile});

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
 if(mobile())setExpanded(false);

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
  if(nowMobile===wasMobile)return;
  wasMobile=nowMobile;
  setExpanded(!nowMobile);
 },{passive:true});
})();
