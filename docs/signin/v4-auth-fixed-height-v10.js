/* One sheet, original V4 layout under V8 scenes: registration-sized height for all auth views.
 * Does not alter forms, user values, login actions, width, tilt or grid. */
(() => {
  'use strict';
  const sheet=document.getElementById('webLoginDialog');
  const panel=sheet?.querySelector('.at-login-form-panel');
  const footer=sheet?.querySelector('.signin-preview-foot');
  if(!sheet||!panel||!footer) return;
  const ids=['webLoginForm','webSignupDialog','webForgotDialog',
             'webResetSentDialog','webNewPasswordDialog'];
  const screens=ids.map(id=>document.getElementById(id));
  if(screens.some(x=>!x))return;
  const desktop=matchMedia('(min-width:820px)');
  const spacer=document.createElement('div');
  spacer.className='at-v4-paper-spacer';
  spacer.setAttribute('aria-hidden','true');
  // The footer lives INSIDE .at-login-form-panel, not directly in <dialog>.
  // Inserting relative to a non-child throws NotFoundError and stops sizing.
  panel.insertBefore(spacer,footer);
  let raf=0,measuring=false,target=0;
  const naturalHeights=new Map();

  function naturalHeight(){
    sheet.classList.add('at-v4-measure');
    spacer.style.setProperty('--at-v4-paper-spacer','0px');
    const height=sheet.offsetHeight; // unchanged by V4's 1.1deg rotation
    sheet.classList.remove('at-v4-measure');
    return height;
  }
  function adjustSpacer(){
    if(!desktop.matches||!target)return;
    // Never hide/show the complete sheet while switching between forms.
    // Previous naturalHeight() here toggled visibility:hidden on the card,
    // producing a visible flash on each auth-screen mutation.
    const active=panel.dataset.authScreen||screens.find(s=>!s.hidden)?.id||ids[0];
    const normal=naturalHeights.get(active)||target;
    spacer.style.setProperty('--at-v4-paper-spacer',
      Math.max(0,Math.ceil(target-normal))+'px');
  }
  function measure(){
    raf=0;
    if(!desktop.matches){
      target=0;
      sheet.style.removeProperty('--at-v4-paper-height');
      spacer.style.removeProperty('--at-v4-paper-spacer');
      return;
    }
    const original=screens.map(x=>x.hidden);
    measuring=true;
    let largest=0;
    try{
      for(const active of screens){
        screens.forEach(s=>{s.hidden=s!==active});
        const height=naturalHeight();
        naturalHeights.set(active.id,height);
        largest=Math.max(largest,height);
      }
    }finally{
      screens.forEach((s,i)=>{s.hidden=original[i]});
      measuring=false;
    }
    target=Math.ceil(largest+2);
    sheet.style.setProperty('--at-v4-paper-height',target+'px');
    adjustSpacer();
  }
  function schedule(){
    if(!raf)raf=requestAnimationFrame(measure);
  }
  const observer=new MutationObserver(records=>{
    if(!measuring&&records.some(r=>r.attributeName==='data-auth-screen'))
      requestAnimationFrame(adjustSpacer);
  });
  observer.observe(panel,{attributes:true,attributeFilter:['data-auth-screen']});
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('pageshow',schedule);
  desktop.addEventListener?.('change',schedule);
  document.fonts?.ready?.then(schedule).catch(()=>{});
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',schedule,{once:true});
  else schedule();
})();