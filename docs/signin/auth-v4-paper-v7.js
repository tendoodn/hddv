/*
 * AutoTax V4 auth paper height stabilizer.
 * Measures the real native V4 block layout; does not create flex/grid,
 * resize inputs, read credentials or alter login / signup / reset handlers.
 */
(() => {
  'use strict';
  const sheet = document.getElementById('webLoginDialog');
  const panel = sheet?.querySelector('.at-login-form-panel');
  const links = sheet?.querySelector('.signin-preview-links');
  const footer = sheet?.querySelector('.signin-preview-foot');
  if (!sheet || !panel || !links || !footer) return;
  const ids = [
    'webLoginForm','webSignupDialog','webForgotDialog',
    'webResetSentDialog','webNewPasswordDialog'
  ];
  const screens = ids.map(id=>document.getElementById(id)).filter(Boolean);
  if (screens.length !== ids.length) return;

  const desktop = window.matchMedia('(min-width:820px)');
  const spacer = document.createElement('div');
  spacer.className = 'auth-v4-paper-spacer';
  spacer.setAttribute('aria-hidden','true');
  // Preserve V4 form and action-link positions; only push the footer down.
  sheet.insertBefore(spacer,footer);

  let measuring=false, frame=0, targetHeight=0;
  function measureNatural(){
    sheet.classList.add('auth-v4-measuring');
    spacer.style.setProperty('--auth-v4-spacer-height','0px');
    // offsetHeight measures the native V4 box, excluding 1.1deg rotation
    // (getBoundingClientRect().height grows with tilt and changes card height).
    const height=sheet.offsetHeight;
    sheet.classList.remove('auth-v4-measuring');
    return height;
  }
  function setSpacer(){
    if (!desktop.matches || !targetHeight) return;
    // The native block-flow form and footer stay in exactly their V4 order.
    const natural=measureNatural();
    spacer.style.setProperty('--auth-v4-spacer-height',
      Math.max(0, Math.ceil(targetHeight-natural))+'px');
  }
  function measureAll(){
    frame=0;
    if(!desktop.matches){
      sheet.style.removeProperty('--auth-v4-paper-height');
      spacer.style.removeProperty('--auth-v4-spacer-height');
      sheet.removeAttribute('data-auth-paper-version');
      targetHeight=0;
      return;
    }
    measuring=true;
    const old=screens.map(screen=>screen.hidden);
    try{
      spacer.style.setProperty('--auth-v4-spacer-height','0px');
      let max=0;
      for(const visible of screens){
        screens.forEach(screen=>{screen.hidden=screen!==visible});
        max=Math.max(max,measureNatural());
      }
      targetHeight=Math.ceil(max+2);
    }finally{
      screens.forEach((screen,i)=>{screen.hidden=old[i]});
      measuring=false;
    }
    sheet.style.setProperty('--auth-v4-paper-height',targetHeight+'px');
    sheet.setAttribute('data-auth-paper-version','v4-restored-v7');
    setSpacer();
  }
  function requestMeasure(){
    if(!frame) frame=window.requestAnimationFrame(measureAll);
  }
  const observer=new MutationObserver(records=>{
    if(measuring) return;
    // Actual screen switches set data-auth-screen in signin-auth-v1.js.
    if(records.some(r=>r.attributeName==='data-auth-screen')){
      window.requestAnimationFrame(setSpacer);
    }
  });
  observer.observe(panel,{attributes:true,attributeFilter:['data-auth-screen']});
  window.addEventListener('resize',requestMeasure,{passive:true});
  window.addEventListener('pageshow',requestMeasure);
  desktop.addEventListener?.('change',requestMeasure);
  if(document.fonts?.ready) document.fonts.ready.then(requestMeasure).catch(()=>{});
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',requestMeasure,{once:true});
  else requestMeasure();
})();