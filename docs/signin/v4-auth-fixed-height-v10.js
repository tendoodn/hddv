/* AutoTax /signin R18: fixed header/footer, swipable form body only.
   The outer paper is never hidden or remeasured on a screen switch. */
(() => {
  'use strict';
  const paper=document.getElementById('webLoginDialog');
  const panel=paper?.querySelector('.at-login-form-panel');
  if(!paper||!panel)return;
  const ids=['webLoginForm','webSignupDialog','webForgotDialog',
    'webResetSentDialog','webNewPasswordDialog'];
  const screens=ids.map(id=>document.getElementById(id));
  if(screens.some(screen=>!screen))return;
  const firstVisible=screens.find(screen=>!screen.hidden)?.id||ids[0];
  const titleByScreen=Object.fromEntries(screens.map(screen=>[
    screen.id,screen.querySelector('h2')?.textContent?.trim()||'Tài khoản AutoTax'
  ]));

  const header=document.createElement('div');
  header.id='atAuthFixedHeader';
  header.className='at-auth-fixed-header';
  const headline=document.createElement('h2');
  headline.id='atAuthSharedTitle';
  headline.className='at-auth-shared-title';
  const surface=document.createElement('span');
  surface.className='at-auth-title-surface';
  surface.setAttribute('aria-hidden','true');
  surface.textContent=titleByScreen[firstVisible];
  const dust=document.createElement('span');
  dust.className='at-auth-title-dust';
  dust.setAttribute('aria-hidden','true');
  headline.append(surface,dust);
  headline.setAttribute('aria-label',titleByScreen[firstVisible]);
  const back=document.createElement('button');
  back.type='button';
  back.id='atAuthFixedBack';
  back.className='at-auth-fixed-back';
  // Do not set data-auth-back here: the pre-existing form back handler
  // must execute exactly once, via the proxy below.
  back.setAttribute('aria-label','Quay lại đăng nhập');
  back.textContent='←';
  back.hidden=firstVisible==='webLoginForm';
  header.append(headline,back);

  const viewport=document.createElement('div');
  viewport.id='atAuthSwipeViewport';
  viewport.className='at-auth-swipe-viewport';
  viewport.setAttribute('aria-label','Nội dung tài khoản AutoTax');
  panel.insertBefore(header,screens[0]);
  panel.insertBefore(viewport,screens[0]);
  screens.forEach(screen=>viewport.appendChild(screen));
  paper.setAttribute('aria-labelledby','atAuthSharedTitle');
  paper.dataset.atAuthR18='true';
  paper.style.removeProperty('--at-v4-paper-height');

  back.addEventListener('click',()=>{
    // The original (hidden) back control has the account/recovery logic.
    document.querySelector('#webSignupDialog [data-auth-back]')?.click();
  });
  let titleTransition=null, currentTitle=titleByScreen[firstVisible];
  const closeTitleTransition=()=>{
    if(!titleTransition)return;
    clearTimeout(titleTransition.timer);
    for(const animation of titleTransition.animations)animation.cancel();
    surface.textContent=currentTitle;
    dust.replaceChildren();
    titleTransition=null;
  };
  function setTitle(screenId,shouldAnimate=true){
    const next=titleByScreen[screenId]||titleByScreen[ids[0]];
    back.hidden=screenId==='webLoginForm';
    closeTitleTransition();
    if(next===currentTitle){
      surface.textContent=next;
      headline.setAttribute('aria-label',next);
      return;
    }
    const previous=currentTitle;
    currentTitle=next;
    headline.setAttribute('aria-label',next);
    if(!shouldAnimate||typeof surface.animate!=='function'){
      surface.textContent=next;
      return;
    }
    // Letter fragments dissolve while small particles scatter. The header
    // itself never moves; new title materializes at the identical coordinates.
    const animations=[];
    const glyphs=Array.from(previous);
    surface.replaceChildren();
    glyphs.forEach((letter,i)=>{
      const part=document.createElement('span');
      part.className='at-auth-title-glyph';
      part.textContent=letter;
      surface.appendChild(part);
      if(letter===' ')return;
      const dx=((i*13)%17)-8,dy=-5-(i%5)*2;
      animations.push(part.animate([
        {opacity:1,transform:'translate3d(0,0,0)',filter:'blur(0)'},
        {opacity:0,transform:`translate3d(${dx}px,${dy}px,0) scale(.75)`,filter:'blur(3px)'}
      ],{duration:210,delay:(i%7)*4,easing:'ease-in',fill:'forwards'}));
    });
    for(let i=0;i<16;i++){
      const mote=document.createElement('i');
      mote.className='at-auth-title-mote';
      mote.style.left=(6+((i*37)%84))+'%';
      mote.style.top=(14+((i*19)%60))+'%';
      dust.appendChild(mote);
      animations.push(mote.animate([
        {opacity:.75,transform:'translate3d(0,0,0) scale(1)'},
        {opacity:0,transform:`translate3d(${(i%2?1:-1)*(8+i%9)}px,${-9-i%13}px,0) scale(.2)`}
      ],{duration:230,delay:(i%6)*7,easing:'ease-out',fill:'forwards'}));
    }
    const transition={animations,timer:null};
    titleTransition=transition;
    transition.timer=setTimeout(()=>{
      if(titleTransition!==transition)return;
      animations.forEach(animation=>animation.cancel());
      dust.replaceChildren();
      surface.textContent=next;
      const entry=surface.animate([
        {opacity:0,filter:'blur(5px)',transform:'translate3d(0,6px,0)'},
        {opacity:1,filter:'blur(0)',transform:'translate3d(0,0,0)'}
      ],{duration:300,easing:'cubic-bezier(.17,.7,.2,1)'});
      transition.animations=[entry];
      entry.finished.catch(()=>{}).then(()=>{
        if(titleTransition===transition)closeTitleTransition();
      });
    },235);
  }
  window.AutoTaxAuthFixedHeader={setScreen:setTitle,readTitle:()=>currentTitle};

  let raf=0,measuring=false;
  const measure=()=>{
    raf=0;
    if(measuring||viewport.dataset.atAuthSwiping==='true')return;
    measuring=true;
    viewport.classList.add('at-auth-measuring');
    viewport.style.removeProperty('--at-auth-stage-height');
    const hidden=screens.map(screen=>screen.hidden);
    let maximum=0;
    try{
      for(const active of screens){
        screens.forEach(screen=>{screen.hidden=screen!==active;});
        const style=getComputedStyle(active);
        const height=active.getBoundingClientRect().height+
          (parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0);
        maximum=Math.max(maximum,height);
      }
    }finally{
      screens.forEach((screen,i)=>{screen.hidden=hidden[i];});
      viewport.classList.remove('at-auth-measuring');
      measuring=false;
    }
    viewport.style.setProperty('--at-auth-stage-height',
      Math.max(378,Math.ceil(maximum)+28)+'px');
    paper.dataset.atSwipeReady='true';
  };
  const schedule=()=>{if(!raf)raf=requestAnimationFrame(measure);};
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('pageshow',schedule);
  document.fonts?.ready?.then(schedule).catch(()=>{});
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',schedule,{once:true});
  else schedule();
})();