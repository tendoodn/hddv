/* AutoTax V5 cinematic scene director.
   Independent from legacy inline effects; Cốc Cốc / Chromium with touchscreens.
   Animation is presentation-only: no credentials, API calls, wheel interception or forms. */
(() => {
  'use strict';
  const root = document.documentElement;
  const desktop = matchMedia('(min-width: 820px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motionPreference = new URLSearchParams(location.search).get('motion');
  // Desktop scene motion is on by default. ?motion=off is the explicit
  // accessibility/performance opt-out; ?motion=on remains a testing alias.
  const forced = motionPreference === 'on';
  const enabled = () => desktop.matches && motionPreference !== 'off';
  const reel = document.getElementById('story-reel');
  const sticky = reel?.querySelector('.story-sticky');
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

  let frame = 0, activeKey = '';
  function wipeTo(key) {
    if (activeKey === key) return;
    const previous = activeKey;
    const first = !previous;
    activeKey = key;
    // Keep the 01-03 pinned theatre smooth: no 800ms curtain/reflow between
    // three scroll-linked panels, or when entering scene 04 from scene 03.
    const inSigninIntro = root.classList.contains('at-signin-page') &&
      (key.startsWith('story-') ||
       (previous.startsWith('story-') && key === 'section-tinh-nang'));
    if (inSigninIntro || root.classList.contains('at-directed-scroll')) {
      curtain?.classList.remove('at-cinema-sweep');
      return;
    }
    if (first || !curtain) return;
    curtain.classList.remove('at-cinema-sweep');
    // Re-trigger a single CSS keyframe only on chapter changes, never per scroll frame.
    void curtain.offsetWidth;
    curtain.classList.add('at-cinema-sweep');
  }
  curtain?.addEventListener('animationend', event => {
    if (event.animationName === 'at-cinema-wipe') curtain.classList.remove('at-cinema-sweep');
  });
  function clearMotion() {
    root.classList.remove('at-cinema-v5','at-cinema-forced');
    root.dataset.atCinema = 'off';
    activeKey = '';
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
    root.classList.add('at-cinema-v5');
    root.classList.toggle('at-cinema-forced',enabled());
    root.dataset.atCinema = 'running-v5';
    const height = Math.max(320,window.innerHeight||800);
    const reelRect = reel.getBoundingClientRect();
    const reelVisible = reelRect.bottom > 70 && reelRect.top < height * .83;
    // The existing desktop three-panel theatre remains sticky and uses native scroll.
    if (desktop.matches && window.innerHeight >= 580) {
      const travel=Math.max(1,reel.offsetHeight-sticky.offsetHeight);
      snapMarkers.forEach((marker,index) => {
        marker.style.top=(travel*index/Math.max(1,panels.length-1)).toFixed(1)+'px';
      });
      const progress=clamp((66-reelRect.top)/travel);
      const position=progress*(panels.length-1);
      const current=Math.max(0,Math.min(panels.length-1,Math.round(position)));
      const activeNow=reelVisible ? current : -1;
      panels.forEach((panel,index) => {
        const delta=index-position, distance=Math.abs(delta);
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
        const isCurrent=index===current;
        panel.classList.toggle('at-cinema-current',isCurrent);
        panel.classList.toggle('is-active-panel',isCurrent);
        panel.inert=!isCurrent;
        panel.setAttribute('aria-hidden',String(!isCurrent));
      });
      if (progressBar) progressBar.style.transform='scaleX('+progress.toFixed(4)+')';
      if (stepLabel) stepLabel.textContent=String(current+1).padStart(2,'0')+
        ' / '+String(panels.length).padStart(2,'0')+' · '+names[current];
      if (activeNow>=0) {
        wipeTo('story-'+activeNow);
      }
    } else {
      panels.forEach(panel=>{panel.inert=false;panel.removeAttribute('aria-hidden');});
    }

    // Non-sticky sections open like independent scenes. Their cards stagger in,
    // and the dashboard illustrations animate while they are in view.
    let dominant=null, best=Infinity;
    for (const section of sections) {
      const rect=section.getBoundingClientRect();
      const visible=rect.top < height*.86 && rect.bottom > height*.08;
      const near=rect.top < height*1.20 && rect.bottom > -height*.24;
      section.classList.toggle('at-cinema-near',near);
      section.classList.toggle('at-cinema-visible',visible);
      if (visible) {
        const distance=Math.abs((rect.top+rect.bottom)/2-height*.49);
        if (distance<best) {best=distance;dominant=section;}
      }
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
  reduced.addEventListener?.('change',requestPaint);
  document.addEventListener('visibilitychange',() => {
    root.classList.toggle('at-cinema-paused',document.hidden);
    if (!document.hidden) requestPaint();
  });
  paint();
})();