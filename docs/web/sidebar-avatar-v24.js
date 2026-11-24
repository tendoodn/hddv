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

  /* R80: scroll only labels that do not fit inside their 2-column buttons. */
  const toolLabels=[...settings?.querySelectorAll('.at-side-settings-tools a .at-side-copy')||[]];
  let toolMeasureScheduled=false;
  const measureTools=()=>{
    toolMeasureScheduled=false;
    for(const label of toolLabels){
      const control=label.closest('a,button');
      if(!control)continue;
      const cs=getComputedStyle(control);
      const left=parseFloat(cs.paddingLeft)||0,right=parseFloat(cs.paddingRight)||0;
      const icon=control.querySelector('.at-side-icon');
      const iconWidth=icon?.getBoundingClientRect().width||0;
      const gap=iconWidth?parseFloat(cs.columnGap||cs.gap)||4:0;
      const available=Math.max(0,control.clientWidth-left-right-iconWidth-gap-2);
      const overflow=Math.max(0,label.scrollWidth-available);
      control.style.setProperty('--at-action-overflow',overflow+'px');
      control.classList.toggle('is-marquee',overflow>3);
    }
  };
  const scheduleTools=()=>{
    if(toolMeasureScheduled)return;
    toolMeasureScheduled=true;
    requestAnimationFrame(measureTools);
  };
  window.addEventListener('resize',scheduleTools,{passive:true});
  if('ResizeObserver' in window&&settings)
    new ResizeObserver(scheduleTools).observe(settings);
  new MutationObserver(scheduleTools).observe(settings,{childList:true,subtree:true,characterData:true});
  settings?.addEventListener('toggle',scheduleTools);
  document.fonts?.ready?.then(scheduleTools).catch(()=>{});
  scheduleTools();

  /* The share editor is offered to holders of a currently active MST package.
     It is not a security boundary; server RPCs also check permissions. */
  const shareAction=settings?.querySelector('[data-at-go="settings-team"]');
  let shareRequest=0,lastShareChecked=0,shareUser='';
  const refreshShareEntitlement=async(force=false)=>{
    if(!shareAction)return;
    const client=window.AutoTaxSharedClient;
    if(!client)return;
    const user=(await client.auth.getSession())?.data?.session?.user;
    const id=user?.id||'';
    if(!id){
      shareUser='';lastShareChecked=0;shareAction.hidden=true;
      return;
    }
    if(!force&&shareUser===id&&Date.now()-lastShareChecked<60000)return;
    const request=++shareRequest;
    const {data,error}=await client.rpc('autotax_my_entitlements_v118');
    if(request!==shareRequest)return;
    shareUser=id;lastShareChecked=Date.now();
    const capacity=Number(data?.packages?.mst?.active_quantity||0);
    let invitedOrMember=false;
    if(!error&&capacity<=0){
      const membership=await client.from('autotax_team_members_v118')
       .select('team_id').eq('user_id',id).in('status',['invited','active']).limit(1);
      if(request!==shareRequest)return;
      invitedOrMember=!membership.error&&Array.isArray(membership.data)&&membership.data.length>0;
    }
    // An invitation must remain accessible even before a member has any
    // personal MST package; only holders can create groups.
    shareAction.hidden=!!error||!(capacity>0||invitedOrMember);
  };
  document.addEventListener('autotax-web-user-ready',()=>void refreshShareEntitlement(true));
  document.addEventListener('autotax-sidebar-profile-changed',()=>void refreshShareEntitlement(false));
  window.addEventListener('focus',()=>void refreshShareEntitlement(false));
  void refreshShareEntitlement();
})();
