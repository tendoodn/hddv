/* AutoTax signin fixed-paper V6: match the tallest auth screen without
   modifying the authentication code, inputs, or submitted credentials. */
(() => {
  'use strict';
  const dialog=document.getElementById('webLoginDialog');
  if(!dialog)return;
  const screens=[
    'webLoginForm',
    'webSignupDialog',
    'webForgotDialog',
    'webResetSentDialog',
    'webNewPasswordDialog'
  ].map(id=>document.getElementById(id)).filter(Boolean);
  if(!screens.length)return;
  const desktop=window.matchMedia('(min-width:820px)');
  let scheduled=0;
  function updatePaperHeight(){
    scheduled=0;
    if(!desktop.matches){
      dialog.style.removeProperty('--auth-paper-height');
      dialog.removeAttribute('data-auth-paper-fixed');
      return;
    }
    // All views are measured in their V4 native layout, without painting.
    // Their original hidden flags are restored in the same JS task.
    const original=screens.map(screen=>screen.hidden);
    let tallest=0;
    dialog.classList.add('auth-paper-measuring');
    try {
      for(const candidate of screens){
        for(const other of screens)other.hidden=other!==candidate;
        // CSS height:auto during measurement; include header, links and footer.
        tallest=Math.max(tallest,dialog.scrollHeight,dialog.getBoundingClientRect().height);
      }
    } finally {
      screens.forEach((screen,i)=>{screen.hidden=original[i]});
      dialog.classList.remove('auth-paper-measuring');
    }
    const height=Math.ceil(Math.max(600,tallest+2));
    dialog.style.setProperty('--auth-paper-height',height+'px');
    dialog.setAttribute('data-auth-paper-fixed','v6');
  }
  function schedule(){
    if(scheduled)return;
    scheduled=window.requestAnimationFrame(updatePaperHeight);
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',schedule,{once:true});
  } else schedule();
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('pageshow',schedule);
  desktop.addEventListener?.('change',schedule);
  if(document.fonts?.ready)document.fonts.ready.then(schedule).catch(()=>{});
})();
