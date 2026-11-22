/* AutoTax V5 cinematic scene director.
   Independent from legacy inline effects; Cốc Cốc / Chromium with touchscreens.
   Animation is presentation-only: no credentials, API calls, wheel interception or forms. */
(() => {
  'use strict';
  const root = document.documentElement;
  const desktop = matchMedia('(min-width: 820px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const doorViewport = matchMedia('(min-width: 820px) and (min-height: 580px)');
  const isSignin = root.classList.contains('at-signin-page');
  const motionPreference = new URLSearchParams(location.search).get('motion');
  // Desktop scene motion is on by default. ?motion=off is the explicit
  // accessibility/performance opt-out; ?motion=on remains a testing alias.
  const forced = motionPreference === 'on';
  const enabled = () => desktop.matches && motionPreference !== 'off';
  const reel = document.getElementById('story-reel');
  const sticky = reel?.querySelector('.story-sticky');
  const header = document.getElementById('site-header');
  const panels = Array.from(reel?.querySelectorAll('[data-story-panel]') || []);
  const sections = Array.from(document.querySelectorAll('#noi-dung > section.scene-section'));
  const curtain = document.getElementById('scene-curtain');
  const progressBar = document.getElementById('story-progress-line');
  const stepLabel = document.getElementById('story-step-label');
  if (!reel || !sticky || !panels.length || !sections.length) return;
  // Native proximity snap points: discrete scroll destinations for the first
  // three chapters without trapping the wheel or short/long content sections.
  const snapMarkers = panels.map(() => {
    const marker=document.createElement('span');
    marker.className='at-cinema-snap-marker';
    marker.setAttribute('aria-hidden','true');
    reel.appendChild(marker);
    return marker;
  });
  const clamp = n => Math.max(0, Math.min(1, n));
  const smooth = n => { const t=clamp(n); return t*t*(3-2*t); };
  const names = panels.map((p,i) => p.dataset.storyName || 'CẢNH '+(i+1));
  const cards = '.feature-card,.ecosystem-card,.process-card,.case-card,.plan-card,.benefit-row,.pipeline,.faq-list details,.pdf-demo .flow-node';
  sections.forEach(section => {
    section.querySelectorAll(cards).forEach((node,index) => node.style.setProperty('--cinema-delay',String(Math.min(index,9)*105)+'ms'));
  });

  let frame = 0, activeKey = '', lastSnapTravel = -1, lastActivePanel = -1;
  let wipeAnimation = null, sectionMode = '';
  let lastDoorScrollY = null, reverseDoor23 = false;
  // R26: one direction-aware controller, with cached compositor-only writes.
  const r26Cache=panels.map(()=>Object.create(null));
  const r26Set=(index,name,value)=>{
    const cache=r26Cache[index],next=String(value);
    if(cache[name]===next)return;
    cache[name]=next;
    panels[index].style.setProperty(name,next);
  };
  function wipeTo(key) {
    if (activeKey === key) return;
    const first = !activeKey;
    activeKey = key;
    if (root.classList.contains('at-navigation-jump')) {
      wipeAnimation?.cancel();
      curtain?.classList.remove('at-cinema-sweep');
      return;
    }
    if (first || !curtain) return;
    if(isSignin && doorViewport.matches &&
       (key.startsWith('story-')||key==='section-tinh-nang')){
      wipeAnimation?.cancel();
      curtain.classList.remove('at-cinema-sweep');
      return;
    }
    // /signin: animate on the compositor, without forced layout at a
    // chapter boundary. Other routes and older engines keep the CSS wipe.
    if(root.classList.contains('at-signin-page')&&typeof curtain.animate==='function'){
      wipeAnimation?.cancel();
      curtain.classList.remove('at-cinema-sweep');
      wipeAnimation=curtain.animate([
        {offset:0,opacity:0,transform:'translateX(-110%) skewX(-11deg)'},
        {offset:.28,opacity:.75},
        {offset:.51,opacity:.97,transform:'translateX(-2%) skewX(-11deg)'},
        {offset:.78,opacity:.70},
        {offset:1,opacity:0,transform:'translateX(110%) skewX(-11deg)'}
      ],{duration:800,easing:'cubic-bezier(.15,.78,.15,1)',fill:'none'});
    }else{
      curtain.classList.remove('at-cinema-sweep');
      void curtain.offsetWidth;
      curtain.classList.add('at-cinema-sweep');
    }
  }
  curtain?.addEventListener('animationend', event => {
    if (event.animationName === 'at-cinema-wipe') curtain.classList.remove('at-cinema-sweep');
  });
  function clearMotion() {
    root.classList.remove('at-cinema-v5','at-cinema-forced','at-cinema-door-r21','at-r21-door-early');
    root.dataset.atCinema = 'off';
    activeKey = '';
    wipeAnimation?.cancel();wipeAnimation=null;
    lastSnapTravel=-1;lastActivePanel=-1;sectionMode='';
    lastDoorScrollY=null;reverseDoor23=false;
    root.classList.remove('at-r25-reverse-23','at-r25-door23-active',
      'at-r26-split-active','at-r26-reverse-12');
    for(const panel of panels){
      panel.style.removeProperty('--at-door-x');
      panel.style.removeProperty('--at-door-y');
      panel.style.removeProperty('--at-door-opacity');
      panel.style.removeProperty('--at-r22-left-offset');
      panel.style.removeProperty('--at-r22-right-offset');
      panel.style.removeProperty('--at-r24-right-zoom');
      panel.style.removeProperty('--at-r24-right-visible');
      panel.style.removeProperty('--at-r24-dust-opacity');
      panel.style.removeProperty('--at-r24-shatter');
      for(const key of ['--at-r26-root-opacity','--at-r26-root-scale',
        '--at-r26-left-x','--at-r26-left-opacity','--at-r26-left-scale',
        '--at-r26-right-x','--at-r26-right-opacity','--at-r26-dust-opacity',
        '--at-r26-dust-scatter','--at-r27-right-opacity','--at-r27-right-blur',
        '--at-r27-right-y','--at-r27-mote-opacity',
        '--at-r27-mote-scatter'])panel.style.removeProperty(key);
      for(const key of ['--at-r25-first-opacity','--at-r25-first-dust','--at-r25-first-scatter',
        '--at-r25-page-zoom','--at-r25-page-opacity',
        '--at-r25-three-left','--at-r25-three-right'])panel.style.removeProperty(key);
      delete panel.dataset.atR24;
      delete panel.dataset.atR25;
      delete panel.dataset.atDoorMode;
      delete panel.dataset.atDoorVisible;
      delete panel.dataset.atDoorX;
      delete panel.dataset.atDoorY;
      delete panel.dataset.atDoorHalf;
    }
    sections.find(section=>section.id==='tinh-nang')?.style.removeProperty('--at-door-four-x');
    r26Cache.forEach(cache=>{for(const k of Object.keys(cache))delete cache[k]});
    for (const panel of panels) {
      panel.classList.remove('at-cinema-current');
      if (!desktop.matches) { panel.inert=false; panel.removeAttribute('aria-hidden'); }
      for (const key of ['--cinema-alpha','--cinema-x','--cinema-z','--cinema-yaw',
        '--cinema-scale','--cinema-clip-left','--cinema-clip-right',
        '--cinema-copy-x','--cinema-visual-x','--cinema-inner-opacity']) panel.style.removeProperty(key);
    }
    for (const section of sections) section.classList.remove('at-cinema-visible','at-cinema-near');
    curtain?.classList.remove('at-cinema-sweep');
  }

  function paint() {
    frame = 0;
    if (!enabled()) { clearMotion(); return; }
    if(root.dataset.atCinema!=='running-v5'){
      root.classList.add('at-cinema-v5');
      root.classList.toggle('at-cinema-forced',enabled());
      root.dataset.atCinema='running-v5';
    }
    // R21 replaces only /signin chapters 01-04 with flat sliding doors.
    // The intro route and mobile retain the exact R20 scene renderer.
    const doors=isSignin&&doorViewport.matches;
    if(root.classList.contains('at-cinema-door-r21')!==doors)
      root.classList.toggle('at-cinema-door-r21',doors);
    const height = Math.max(320,window.innerHeight||800);
    const reelRect = reel.getBoundingClientRect();
    const headerHeight = header?.getBoundingClientRect().height || 66;
    const reelVisible = reelRect.bottom > (doors?headerHeight:headerHeight+4) && reelRect.top < height * .83;
    if(doors && reelVisible)root.classList.add('at-r21-door-early');
    // The existing desktop three-panel theatre remains sticky and uses native scroll.
    if (desktop.matches && window.innerHeight >= 580) {
      // Both rect heights are zoom-adjusted visual pixels; offsetHeight
      // is NOT, and mixing them skips/overshoots scenes at 95% page zoom.
      const travel=Math.max(1,reelRect.height-sticky.getBoundingClientRect().height);
      if(travel!==lastSnapTravel){
        snapMarkers.forEach((marker,index)=>{
          marker.style.top=(travel*index/Math.max(1,panels.length-1)).toFixed(1)+'px';
        });
        lastSnapTravel=travel;
      }
      // Align exact door endpoints to native /signin anchors, including the
      // fixed 66px header. The old 66px offset left a visible gap at scene 01.
      const absoluteY=window.scrollY||0;
      const reelTop=reelRect.top+absoluteY;
      const firstAnchor=Math.max(0,reelTop);
      const middleAnchor=Math.max(firstAnchor+1,
        reelTop+travel/Math.max(1,panels.length-1)-headerHeight);
      const lastAnchor=Math.max(middleAnchor+1,reelTop+travel-headerHeight);
      const doorPosition=absoluteY<=middleAnchor
        ?clamp((absoluteY-firstAnchor)/Math.max(1,middleAnchor-firstAnchor))
        :1+clamp((absoluteY-middleAnchor)/Math.max(1,lastAnchor-middleAnchor));
      const progress=doors?doorPosition/Math.max(1,panels.length-1)
        :clamp((headerHeight-reelRect.top)/travel);
      const position=progress*(panels.length-1);
      const current=Math.max(0,Math.min(panels.length-1,Math.round(position)));
      const activeNow=reelVisible ? current : -1;
      const fourth=doors?clamp((absoluteY-lastAnchor)/
        Math.max(1,sticky.offsetHeight-2)):0;
      // Direction is read only from native scroll delta; no new RAF, layout
      // measurement, scroll hijack or event listener is introduced.
      if(doors){
        if(lastDoorScrollY!==null && Math.abs(absoluteY-lastDoorScrollY)>.2)
          reverseDoor23=absoluteY<lastDoorScrollY;
        lastDoorScrollY=absoluteY;
        const between=position>=1 && position<=2;
        const firstSplit=position>=0 && position<1;
        const reverse12=reverseDoor23&&firstSplit;
        if(root.classList.contains('at-r26-split-active')!==firstSplit)
          root.classList.toggle('at-r26-split-active',firstSplit);
        if(root.classList.contains('at-r26-reverse-12')!==reverse12)
          root.classList.toggle('at-r26-reverse-12',reverse12);
        const reverse=reverseDoor23 && between;
        if(root.classList.contains('at-r25-reverse-23')!==reverse)
          root.classList.toggle('at-r25-reverse-23',reverse);
        if(root.classList.contains('at-r25-door23-active')!==between)
          root.classList.toggle('at-r25-door23-active',between);
      }
      if(reelVisible)panels.forEach((panel,index) => {
        const delta=index-position, distance=Math.abs(delta);
        if(doors){
          // R26 accepted spec. Every scene has two real, un-cloned halves:
          // 01/02: outgoing LEFT shrinks + fades + exits LEFT; incoming
          // LEFT enters from LEFT. Outgoing RIGHT dissolves into fine dust;
          // incoming RIGHT only fades to full opacity (no new zoom).
          // 02/03 (both directions): outgoing left leaf slides RIGHT, right
          // leaf slides LEFT; incoming scene zooms/fades from the CENTER.
          // 03/04 remains exactly the original R25 horizontal movement.
          const p=clamp(position);
          const segment23=position>=1, t=clamp(position-1);
          const reverse=reverseDoor23;
          const ease=smooth;
          const pct=value=>value.toFixed(3)+'vw';
          const set=(name,value)=>r26Set(index,name,value);
          const resetSide=()=>{
            set('--at-r26-left-x','0vw');
            set('--at-r26-right-x','0vw');
            set('--at-r26-left-opacity','1');
            set('--at-r26-left-scale','1');
            set('--at-r26-right-opacity','1');
            set('--at-r26-dust-opacity','0');
            set('--at-r26-dust-scatter','0');
          };
          let x=0,shown=true;
          // The old R25 whole-panel dust/zoom is superseded by per-half R26.
          // These neutral values also prevent stale state at a scene boundary.
          if(index===0){
            shown=position<.999;
            set('--at-r25-first-opacity','1');
            set('--at-r26-root-opacity','1');
            set('--at-r26-root-scale','1');
            if(!segment23){
              const exit=reverse?0:ease(p);
              set('--at-r26-left-x',pct(reverse?-110*p:-110*p));
              set('--at-r26-left-opacity',reverse?'1':(1-exit).toFixed(4));
              set('--at-r26-left-scale',reverse?'1':(1-.14*exit).toFixed(4));
              set('--at-r26-right-opacity',(1-ease(p)).toFixed(4));
              set('--at-r26-dust-opacity',
                reverse?'0':(.90*Math.sin(Math.PI*p)).toFixed(4));
              set('--at-r26-dust-scatter',reverse?'0':ease(p).toFixed(4));
            }else{
              resetSide();
            }
          }else if(index===1){
            shown=position>.001 && position<2.001;
            x=0;
            set('--at-r26-root-opacity',segment23&&reverse?
              ease(1-t).toFixed(4):'1');
            set('--at-r26-root-scale',segment23&&reverse?
              (.78+.22*ease(1-t)).toFixed(4):'1');
            if(!segment23){
              const outgoing=reverse;
              const fade=ease(p);
              // Scene 02 enters from left in forward travel; on reverse,
              // the same left half exits toward left while shrinking.
              set('--at-r26-left-x',pct(-110*(1-p)));
              set('--at-r26-left-opacity',
                outgoing?fade.toFixed(4):'1');
              set('--at-r26-left-scale',outgoing?
                (.86+.14*fade).toFixed(4):'1');
              set('--at-r26-right-x','0vw');
              set('--at-r26-right-opacity',fade.toFixed(4));
              set('--at-r26-dust-opacity',outgoing?
                (.90*Math.sin(Math.PI*p)).toFixed(4):'0');
              set('--at-r26-dust-scatter',outgoing?
                ease(1-p).toFixed(4):'0');
            }else if(!reverse){
              const opening=ease(t);
              set('--at-r26-left-x',pct(110*opening));
              set('--at-r26-right-x',pct(-110*opening));
              set('--at-r26-left-opacity','1');
              set('--at-r26-left-scale','1');
              set('--at-r26-right-opacity','1');
              set('--at-r26-dust-opacity','0');
              set('--at-r26-dust-scatter','0');
            }else{
              resetSide();
            }
          }else{
            shown=position>1.001||fourth>0;
            x=fourth>0?-fourth*100:0;
            set('--at-r26-root-opacity',segment23&&!reverse&&t<1?
              ease(t).toFixed(4):'1');
            set('--at-r26-root-scale',segment23&&!reverse&&t<1?
              (.78+.22*ease(t)).toFixed(4):'1');
            if(segment23&&reverse){
              const opening=ease(1-t);
              set('--at-r26-left-x',pct(110*opening));
              set('--at-r26-right-x',pct(-110*opening));
              set('--at-r26-left-opacity','1');
              set('--at-r26-left-scale','1');
              set('--at-r26-right-opacity','1');
              set('--at-r26-dust-opacity','0');
              set('--at-r26-dust-scatter','0');
            }else{
              resetSide();
            }
            if(panel.dataset.atDoorY!=='0vh'){
              panel.dataset.atDoorY='0vh';
              panel.style.setProperty('--at-door-y','0vh');
            }
          }
          // R27 preview: match the approved auth-title dissolve on the
          // RIGHT halves of 01↔02. Exit = tiny motes rising ±8px / 12px,
          // 225ms-equivalent ease-in; entry = 4px blur / 5px rise with a
          // 300ms-equivalent ease-out. This is scroll-progress driven,
          // reversible and does not introduce timers, WAAPI or extra RAFs.
          if(index<=1){
            const setRight=(name,value)=>r26Set(index,name,value);
            if(!segment23){
              const outgoing=index===0?!reverse:reverse;
              const phase=outgoing
                ?(index===0?clamp(p/.44):clamp((1-p)/.44))
                :(index===0?clamp((.56-p)/.56):clamp((p-.44)/.56));
              const eased=outgoing?phase*phase:1-Math.pow(1-phase,3);
              const opacity=outgoing?1-eased:eased;
              const blur=outgoing?3*eased:4*(1-eased);
              const travel=outgoing?-9*eased:5*(1-eased);
              const motes=outgoing?.70*Math.sin(Math.PI*phase):0;
              setRight('--at-r27-right-opacity',opacity.toFixed(4));
              setRight('--at-r27-right-blur',blur.toFixed(3)+'px');
              setRight('--at-r27-right-y',travel.toFixed(3)+'px');
              setRight('--at-r27-mote-opacity',motes.toFixed(4));
              setRight('--at-r27-mote-scatter',outgoing?eased.toFixed(4):'0');
            }else{
              setRight('--at-r27-right-opacity','1');
              setRight('--at-r27-right-blur','0px');
              setRight('--at-r27-right-y','0px');
              setRight('--at-r27-mote-opacity','0');
              setRight('--at-r27-mote-scatter','0');
            }
          }
          const nextX=x.toFixed(3)+'%';
          if(panel.dataset.atDoorX!==nextX){
            panel.dataset.atDoorX=nextX;
            panel.style.setProperty('--at-door-x',nextX);
          }
          // Visibility switches only when fully beyond an edge, never fades.
          // The two halves themselves are fully opaque while moving.
          // Opacity is an on/off visibility gate only while the pane is
          // completely offscreen; no fading during a door transition.
          const visible=shown?'1':'0';
          if(panel.dataset.atDoorVisible!==visible){
            panel.dataset.atDoorVisible=visible;
            panel.style.setProperty('--at-door-opacity',visible);
          }
        }else{
          const alpha=Math.pow(clamp(1-distance),.67);
          panel.style.setProperty('--cinema-alpha',alpha.toFixed(4));
          panel.style.setProperty('--cinema-x',(delta*205).toFixed(1)+'px');
          panel.style.setProperty('--cinema-z',(-Math.min(1,distance)*210).toFixed(1)+'px');
          panel.style.setProperty('--cinema-yaw',(-delta*17).toFixed(2)+'deg');
          panel.style.setProperty('--cinema-scale',(1-Math.min(1,distance)*.115).toFixed(4));
          panel.style.setProperty('--cinema-copy-x',(-delta*105).toFixed(1)+'px');
          panel.style.setProperty('--cinema-visual-x',(delta*125).toFixed(1)+'px');
          panel.style.setProperty('--cinema-inner-opacity',clamp(1-distance*.8).toFixed(3));
          panel.style.setProperty('--cinema-clip-left',delta>0?(Math.min(distance*52,100)).toFixed(1)+'%':'0%');
          panel.style.setProperty('--cinema-clip-right',delta<0?(Math.min(distance*52,100)).toFixed(1)+'%':'0%');
        }
        // Commit class/ARIA changes only when crossing a scene boundary,
        // not on every scroll pixel. Continuous CSS variables still animate.
        if(current!==lastActivePanel){
          const isCurrent=index===current;
          panel.classList.toggle('at-cinema-current',isCurrent);
          panel.classList.toggle('is-active-panel',isCurrent);
          if(panel.inert===isCurrent)panel.inert=!isCurrent;
          panel.setAttribute('aria-hidden',String(!isCurrent));
        }
      });
      if(reelVisible)lastActivePanel=current;
      if (reelVisible&&progressBar) progressBar.style.transform='scaleX('+progress.toFixed(4)+')';
      if (reelVisible&&stepLabel&&stepLabel.dataset.activeIndex!==String(current)){
        stepLabel.textContent=String(current+1).padStart(2,'0')+
          ' / '+String(panels.length).padStart(2,'0')+' · '+names[current];
        stepLabel.dataset.activeIndex=String(current);
      }
      if (activeNow>=0) {
        wipeTo('story-'+activeNow);
      }
    } else {
      panels.forEach(panel=>{panel.inert=false;panel.removeAttribute('aria-hidden');});
    }

    // Non-sticky sections open like independent scenes. Their cards stagger in,
    // and the dashboard illustrations animate while they are in view.
    let dominant=null, best=Infinity, fourthRect=null;
    // The remaining 7 sections cannot be visible while scenes 01-02
    // occupy the viewport; omit their rect reads and style invalidations.
    const deepIntro=root.classList.contains('at-signin-page')&&reelVisible&&reelRect.bottom>height*1.15;
    if(deepIntro){
      if(sectionMode!=='intro'){
        for(const section of sections)section.classList.remove('at-cinema-visible','at-cinema-near');
        sectionMode='intro';
      }
    }else{
      sectionMode='sections';
    for (const section of sections) {
      const rect=section.getBoundingClientRect();
      if(section.id==='tinh-nang')fourthRect=rect;
      const visible=rect.top < height*.86 && rect.bottom > height*.08;
      const near=rect.top < height*1.20 && rect.bottom > -height*.24;
      section.classList.toggle('at-cinema-near',near);
      section.classList.toggle('at-cinema-visible',visible);
      if (visible) {
        const distance=Math.abs((rect.top+rect.bottom)/2-height*.49);
        if (distance<best) {best=distance;dominant=section;}
      }
    }
    }
    if(doors){
      // Scene 04 is a regular document section. Reuse its rect from the
      // already-running section observer, not a second forced layout read.
      const fourth=sections.find(section=>section.id==='tinh-nang');
      if(fourth && fourthRect){
        const offset=headerHeight+2;
        const total=Math.max(1,height*.90-offset);
        const entering=clamp((height*.90-fourthRect.top)/total);
        fourth.style.setProperty('--at-door-four-x',
          ((1-entering)*100).toFixed(3)+'vw');
      }
      const early=reelVisible||!!(fourthRect &&
        fourthRect.top<height*.9 && fourthRect.bottom>headerHeight);
      if(root.classList.contains('at-r21-door-early')!==early)
        root.classList.toggle('at-r21-door-early',early);
    }
    if (!reelVisible && dominant) wipeTo('section-'+dominant.id);
  }
  function requestPaint() {
    if (!frame) frame=requestAnimationFrame(paint);
  }
  window.addEventListener('scroll',requestPaint,{passive:true});
  window.addEventListener('resize',requestPaint,{passive:true});
  window.addEventListener('pageshow',requestPaint);
  desktop.addEventListener?.('change',requestPaint);
  doorViewport.addEventListener?.('change',requestPaint);
  reduced.addEventListener?.('change',requestPaint);
  document.addEventListener('visibilitychange',() => {
    root.classList.toggle('at-cinema-paused',document.hidden);
    if (!document.hidden) requestPaint();
  });
  paint();
})();