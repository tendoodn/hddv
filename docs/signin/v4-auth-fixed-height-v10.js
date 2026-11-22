/* AutoTax /signin R19: R17 fixed-height swipe with registration-anchored header.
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
  // Four fixed anchors: title/back follow the registration header's actual
  // geometry; the existing lower two links remain OUTSIDE the swipe viewport.
  // No paper size, transform, scene or opacity property is changed.
  const registrationHeader=document.querySelector('#webSignupDialog .web-dialog-head');
  const registrationTitle=registrationHeader?.querySelector('h2');
  const registrationBack=registrationHeader?.querySelector('[data-auth-back]');
  const firstVisible=screens.find(screen=>!screen.hidden)?.id||ids[0];
  const names=Object.fromEntries(screens.map(screen=>[
    screen.id,screen.querySelector('h2')?.textContent?.trim()||
      screen.querySelector('.web-dialog-head h2')?.textContent?.trim()||
      (screen.id==='webResetSentDialog'?'Kiểm tra email':'Tài khoản AutoTax')
  ]));
  const pinned=document.createElement('div');
  pinned.id='atAuthPinnedHead';
  pinned.className='web-dialog-head at-auth-pinned-head';
  const heading=document.createElement('h2');
  heading.id='atAuthPinnedTitle';
  const words=document.createElement('span');
  words.className='at-auth-pinned-words';
  words.textContent=names[firstVisible];
  const dust=document.createElement('span');
  dust.className='at-auth-title-dust';
  dust.setAttribute('aria-hidden','true');
  heading.append(words,dust);
  const back=document.createElement('button');
  back.id='atAuthPinnedBack';
  back.type='button';
  back.setAttribute('aria-label','Quay lại đăng nhập');
  back.textContent='←';
  back.hidden=firstVisible===ids[0];
  back.addEventListener('click',()=>{
    // Reuse the existing recovery/sign-up return handler, once only.
    registrationBack?.click();
  });
  pinned.append(heading,back);
  viewport.insertBefore(pinned,screens[0]);
  paper.setAttribute('aria-labelledby','atAuthPinnedTitle');
  let currentScreen=firstVisible,titleMotion=null;
  const cancelTitleMotion=()=>{
    if(!titleMotion)return;
    clearTimeout(titleMotion.timer);
    titleMotion.animations.forEach(animation=>animation.cancel());
    dust.replaceChildren();
    words.textContent=names[currentScreen];
    titleMotion=null;
  };
  function setPinnedScreen(screenId,animate=true){
    if(!ids.includes(screenId))return;
    const previous=currentScreen;
    cancelTitleMotion();
    currentScreen=screenId;
    back.hidden=screenId===ids[0];
    const next=names[screenId];
    if(previous===screenId||!animate||typeof words.animate!=='function'){
      words.textContent=next;
      return;
    }
    const particles=[],animations=[];
    words.replaceChildren();
    Array.from(names[previous]||'').forEach((letter,index)=>{
      const glyph=document.createElement('span');
      glyph.className='at-auth-title-glyph';
      glyph.textContent=letter;
      words.appendChild(glyph);
      if(letter===' ')return;
      const dx=(index%5-2)*4;
      animations.push(glyph.animate([
        {opacity:1,transform:'translate3d(0,0,0)',filter:'blur(0)'},
        {opacity:0,transform:'translate3d('+dx+'px,-9px,0)',filter:'blur(3px)'}
      ],{duration:225,delay:index%6*4,fill:'forwards',easing:'ease-in'}));
    });
    for(let index=0;index<12;index++){
      const mote=document.createElement('i');
      mote.className='at-auth-title-mote';
      mote.style.left=(8+(index*29)%83)+'%';
      mote.style.top=(18+(index*17)%58)+'%';
      dust.appendChild(mote);
      particles.push(mote);
      animations.push(mote.animate([
        {opacity:.7,transform:'translate3d(0,0,0) scale(1)'},
        {opacity:0,transform:'translate3d('+((index%2?1:-1)*8)+'px,-12px,0) scale(.2)'}
      ],{duration:245,delay:index%5*5,fill:'forwards'}));
    }
    const transition={animations,timer:null};
    titleMotion=transition;
    transition.timer=setTimeout(()=>{
      if(titleMotion!==transition)return;
      animations.forEach(animation=>animation.cancel());
      dust.replaceChildren();
      words.textContent=next;
      const entry=words.animate([
        {opacity:0,filter:'blur(4px)',transform:'translate3d(0,5px,0)'},
        {opacity:1,filter:'blur(0)',transform:'translate3d(0,0,0)'}
      ],{duration:300,fill:'both',easing:'ease-out'});
      transition.animations=[entry];
      entry.finished.catch(()=>{}).then(()=>{
        if(titleMotion===transition){entry.cancel();titleMotion=null;}
      });
    },235);
  }
  window.AutoTaxAuthPinnedHeader={setScreen:setPinnedScreen};


  // The old height/spacer measuring routine caused full-paper flashes.
  paper.style.removeProperty('--at-v4-paper-height');
  let raf=0,measuring=false;
  const measure=()=>{
    raf=0;
    if(measuring||viewport.dataset.atAuthSwiping==='true')return;
    measuring=true;
    // Measure using exact R17 typography first, then enable +5% for display.
    // This locks the original card/viewport length while allowing larger text.
    delete paper.dataset.atAuthPinned;
    viewport.classList.add('at-auth-measuring');
    viewport.style.removeProperty('--at-auth-stage-height');
    const hidden=screens.map(screen=>screen.hidden);
    // getBoundingClientRect returns VISUAL pixels after global body zoom;
    // custom property widths/heights below still use unzoomed CSS pixels.
    const bodyZoom=parseFloat(getComputedStyle(document.body||paper).zoom)||1;
    let maxHeight=0;
    try {
      for(const active of screens){
        screens.forEach(screen=>{screen.hidden=screen!==active;});
        const style=getComputedStyle(active);
        const h=active.getBoundingClientRect().height/bodyZoom+
          (parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0);
        maxHeight=Math.max(maxHeight,h);
        if(active.id==='webSignupDialog'&&registrationHeader&&
           registrationTitle&&registrationBack){
          const screenRect=active.getBoundingClientRect();
          const headerRect=registrationHeader.getBoundingClientRect();
          // The measuring form temporarily has top:0, while R17 renders
          // every screen at top:13px within the same fixed viewport.
          pinned.style.left=Math.max(0,(headerRect.left-screenRect.left)/bodyZoom)+'px';
          pinned.style.top=(13+Math.max(0,(headerRect.top-screenRect.top)/bodyZoom))+'px';
          pinned.style.width=(headerRect.width/bodyZoom)+'px';
          pinned.style.minHeight=(headerRect.height/bodyZoom)+'px';
        }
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
    paper.dataset.atAuthPinned='true';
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
