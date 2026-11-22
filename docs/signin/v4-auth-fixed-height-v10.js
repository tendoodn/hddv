/* AutoTax /signin R17: one fixed-height viewport for five auth screens.
 * Measure the tallest form once per viewport/font change; never hide or
 * resize the outer paper during a user-triggered switch. */
(() => {
  'use strict';
  const paper=document.getElementById('webLoginDialog');
  const panel=paper?.querySelector('.at-login-form-panel');
  if(!paper||!panel)return;
  const ids=['webLoginForm','webSignupDialog','webForgotDialog',
    'webResetSentDialog','webNewPasswordDialog'];
  const screens=ids.map(id=>document.getElementById(id));
  if(screens.some(screen=>!screen))return;
  const viewport=document.createElement('div');
  viewport.id='atAuthSwipeViewport';
  viewport.className='at-auth-swipe-viewport';
  viewport.setAttribute('aria-label','Nội dung tài khoản AutoTax');
  panel.insertBefore(viewport,screens[0]);
  screens.forEach(screen=>viewport.appendChild(screen));

  // The old height/spacer measuring routine caused full-paper flashes.
  paper.style.removeProperty('--at-v4-paper-height');
  let raf=0,measuring=false;
  const measure=()=>{
    raf=0;
    if(measuring||viewport.dataset.atAuthSwiping==='true')return;
    measuring=true;
    viewport.classList.add('at-auth-measuring');
    viewport.style.removeProperty('--at-auth-stage-height');
    const hidden=screens.map(screen=>screen.hidden);
    let maxHeight=0;
    try {
      for(const active of screens){
        screens.forEach(screen=>{screen.hidden=screen!==active;});
        const style=getComputedStyle(active);
        const h=active.getBoundingClientRect().height+
          (parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0);
        maxHeight=Math.max(maxHeight,h);
      }
    } finally {
      screens.forEach((screen,index)=>{screen.hidden=hidden[index];});
      viewport.classList.remove('at-auth-measuring');
      measuring=false;
    }
    // A small inset above and below the form ensures headings stay
    // within the border even during a full-height swipe.
    const fitted=Math.max(260,Math.ceil(maxHeight)+26);
    viewport.style.setProperty('--at-auth-stage-height',fitted+'px');
    paper.dataset.atSwipeReady='true';
  };
  const schedule=()=>{
    if(!raf)raf=requestAnimationFrame(measure);
  };
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('pageshow',schedule);
  document.fonts?.ready?.then(schedule).catch(()=>{});
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',schedule,{once:true});
  else schedule();
})();
