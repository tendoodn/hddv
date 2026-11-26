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
 // R86: The mobile/desktop sidebar controller is the SOLE click owner.
 // This presentation module only observes the committed open/closed state.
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
  const available=greet.clientWidth;if(available<=0)return;
  const needed=Math.max(text.scrollWidth,text.offsetWidth);
  const excess=Math.max(0,needed-Math.max(0,available));
  greet.classList.toggle('is-long',excess>1);
  if(greet.dataset.travel!==String(excess)){greet.dataset.travel=String(excess);
  greet.style.setProperty('--at-side-greet-translate',(-excess)+'px');
  greet.style.setProperty('--at-side-greet-duration',Math.max(5,excess/24+2)+'s');
  }
  if(excess>1&&text.animate&&getComputedStyle(text).animationName==='none'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){text.style.setProperty('animation','atSideGreetingMarquee var(--at-side-greet-duration,11s) ease-in-out infinite alternate','important');}else if(excess<=1)text.style.removeProperty('animation');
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
 if('ResizeObserver'in window){const observer=new ResizeObserver(scheduleMeasure);observer.observe(greet);observer.observe(text);}
 if(document.fonts?.ready)document.fonts.ready.then(scheduleMeasure).catch(()=>{});
 syncAvatar();syncName();
 // HTML default open keeps the original native <details> interaction.
 // If other menus were initialized first, reopen settings once on startup.
 // One measurement loop for all four text-only Settings buttons.
 // Measure each button independently: long text moves only if clipped.
 let toolMeasureScheduled=false;
 const ensureThemeLabel=()=>{
   const theme=$('atSidebarThemeToggle');
   if(!theme||theme.querySelector(':scope > .at-side-copy'))return;
   const label=document.createElement('span');
   label.className='at-side-copy';
   label.textContent=theme.textContent||'Chế độ tối';
   theme.replaceChildren(label);
 };
 // Device-only visibility: an installed extension is independent of its login.
 const extension=$('extensionHeaderDownloadBtn'),shortcut=$('appsHeaderDownloadBtn');
 const mobileDevice=()=>navigator.userAgentData?.mobile===true||
  /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const pwa=()=>navigator.standalone===true||/AutoTaxApp\//i.test(navigator.userAgent)||
  ['standalone','fullscreen','minimal-ui','window-controls-overlay'].some(mode=>matchMedia('(display-mode: '+mode+')').matches);
 let extensionInstalled=false;
 function syncDeviceTools(){
  if(extension){
   extension.hidden=mobileDevice()||extensionInstalled;
   if(extension.hidden)extension.style.setProperty('display','none','important');
   else extension.style.removeProperty('display');
   if(!extension.querySelector('.at-side-copy')){
    const span=document.createElement('span');span.className='at-side-copy';span.textContent=extension.textContent.trim()||'Tải Extension Chrome';extension.replaceChildren(span);
   }
  }
  if(shortcut&&pwa()){shortcut.hidden=true;shortcut.style.setProperty('display','none','important');}
  scheduleTools();
 }
 function detectInstalled(){
  if(mobileDevice()){syncDeviceTools();return;}
  try{
   const runtime=window.chrome?.runtime;
   if(runtime?.sendMessage)runtime.sendMessage('mkiaplokedmdchiblhfgjgopbfnibhij',{type:'autotax-issuer-external-ping'},result=>{
    if(runtime.lastError)return;
    if(result?.installed===true&&result?.ok===true){extensionInstalled=true;syncDeviceTools();}
   });
  }catch{}
  // Passive existing bridge state is enough to detect installation, even signed out.
  window.postMessage({source:'autotax-web-auth-v1',type:'hello'},location.origin);
 }
 window.addEventListener('message',event=>{
  if(event.source!==window||event.origin!==location.origin||event.data?.source!=='autotax-extension-auth-v1'||event.data?.type!=='state')return;
  extensionInstalled=true;syncDeviceTools();
 });
 for(const mode of ['standalone','fullscreen','minimal-ui','window-controls-overlay'])matchMedia('(display-mode: '+mode+')').addEventListener?.('change',syncDeviceTools);
 window.addEventListener('pageshow',detectInstalled);
 window.addEventListener('appinstalled',syncDeviceTools);
 const measureTools=()=>{
   toolMeasureScheduled=false;
   ensureThemeLabel();
   for(const control of settings?.querySelectorAll('.at-side-settings-tools a,.at-side-settings-tools button')||[]){
     const label=control.querySelector('.at-side-copy');
     if(!label||!control.clientWidth){
       control.classList.remove('is-marquee');
       continue;
     }
     const cs=getComputedStyle(control);
     const padding=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
     const excess=Math.max(0,label.scrollWidth-(control.clientWidth-padding-2));
     control.style.setProperty('--at-action-translate',(-excess)+'px');
     control.classList.toggle('is-marquee',excess>2);
   }
 };
 const scheduleTools=()=>{
   if(toolMeasureScheduled)return;
   toolMeasureScheduled=true;
   requestAnimationFrame(measureTools);
 };
 window.addEventListener('resize',scheduleTools,{passive:true});
 if('ResizeObserver' in window&&settings){
   const observer=new ResizeObserver(scheduleTools);
   observer.observe(settings);
   for(const button of settings.querySelectorAll('.at-side-settings-tools a,.at-side-settings-tools button'))
     observer.observe(button);
 }
 if(settings)new MutationObserver(scheduleTools).observe(settings,{
   childList:true,subtree:true,characterData:true,
   attributes:true,attributeFilter:['hidden','aria-hidden']
 });
 settings?.addEventListener('toggle',scheduleTools);
 document.addEventListener('autotax-shortcut-installed',scheduleTools);
 document.fonts?.ready?.then(scheduleTools).catch(()=>{});
 syncDeviceTools();detectInstalled();

   // Only accounts owning an active MST package see the sidebar sharing entry.
 // Invitation membership alone never grants access to this menu.
 const shareEntry=document.querySelector('#atSettingsSection [data-at-go="settings-share"]');
 let shareGateSequence=0,knownUser='';
 const refreshShareEntry=async()=>{
  if(!shareEntry)return;
  const ticket=++shareGateSequence;
  const client=window.AutoTaxSharedClient;
  if(!client)return;
  try{
   const {data:{session}}=await client.auth.getSession();
   if(ticket!==shareGateSequence)return;
   const id=session?.user?.id||'';
   if(id!==knownUser){
    knownUser=id;
    // Never flash a previous account's MST menu during a new login.
    shareEntry.hidden=true;
   }
   if(!id){shareEntry.hidden=true;return}
   const {data,error}=await client.rpc('autotax_share_capacity_v1');
   if(ticket!==shareGateSequence)return;
   // Keep the last stable state during temporary API errors.
   if(!error)shareEntry.hidden=!(Number(data)>0)&&window.AutoTaxTier?.free_only!==true;
  }catch{
   // A transient focus/session read failure must not blink a visible menu.
  }
 };
 document.addEventListener('autotax-web-account-ready',()=>void refreshShareEntry());
 document.addEventListener('autotax-share-entitlement-changed',()=>void refreshShareEntry());
 document.addEventListener('autotax-tier-change',()=>{if(window.AutoTaxTier?.free_only===true&&shareEntry)shareEntry.hidden=false;else void refreshShareEntry()});
 window.AutoTaxSharedClient?.auth?.onAuthStateChange(event=>{
  if(event==='SIGNED_OUT'){
   shareGateSequence++;knownUser='';
   if(shareEntry)shareEntry.hidden=true;
  }else if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'){
   void refreshShareEntry();
  }
 });
 void refreshShareEntry();
})();
