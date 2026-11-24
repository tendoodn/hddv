/* AutoTax sidebar controller R86.
 * Exactly one click owner: mobile red square; desktop boundary chevron.
 * The two controls are never simultaneously visible or active.
 */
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

 // Keep the last desktop rail preference when crossing mobile breakpoints.
 // A resize inside the same layout must never undo a user's manual close.
 let previousMobile=mobile(),desktopExpanded=root.dataset.atSidebar!=='collapsed';
 const setExpanded=expanded=>{
  const open=Boolean(expanded);
  const onPhone=mobile();
  if(!onPhone)desktopExpanded=open;
  root.dataset.atSidebar=open?'expanded':'collapsed';
  for(const element of [edge,square]){
   element.setAttribute('aria-expanded',String(open));
   element.setAttribute('aria-label',open?'Đóng menu AutoTax':'Mở menu AutoTax');
   element.title=open?'Đóng menu AutoTax':'Mở menu AutoTax';
  }
  square.textContent=open?'×':'☰';
  edge.querySelector('span')?.classList.toggle('is-pointing-right',!open);
  backdrop.hidden=!onPhone||!open;
  document.body.classList.toggle('at-mobile-drawer-open',onPhone&&open&&!guest());
 };
 window.AutoTaxMobileNav=Object.freeze({setExpanded,mobile});

 square.addEventListener('click',event=>{
  if(!mobile()||guest())return;
  event.preventDefault();event.stopPropagation();
  setExpanded(root.dataset.atSidebar!=='expanded');
 });
 edge.addEventListener('click',event=>{
  if(mobile()||guest())return;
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
 window.addEventListener('resize',()=>{
  const nextMobile=mobile();
  if(nextMobile===previousMobile)return;
  previousMobile=nextMobile;
  setExpanded(nextMobile?false:desktopExpanded);
 });
})();
