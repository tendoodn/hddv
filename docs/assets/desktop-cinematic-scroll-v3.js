/* AutoTax desktop cinematic scroll v3 — Chromium/Coc Coc compatible.
   Independent of the landing page's original inline animation script. */
(() => {
  'use strict';
  const desktopMedia = window.matchMedia('(min-width: 820px)');
  const reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Explicit ?motion=on lets the site owner test Coc Coc even if Windows
  // reports reduced motion. Without the opt-in, respect the OS preference.
  const forced = new URLSearchParams(window.location.search).get('motion') === 'on';
  const motionEnabled = () => desktopMedia.matches && (!reducedMedia.matches || forced);
  const stageMedia = window.matchMedia('(min-width: 820px) and (min-height: 580px)');
  const root = document.documentElement;
  // Cốc Cốc/Chromium on touchscreen Windows may report pointer:coarse and hover:none.
  // A desktop-width viewport is sufficient to activate the effect.
  // The reduced-motion OS preference continues to be respected.
  const chapters = Array.from(document.querySelectorAll('#noi-dung > section.scene-section'));
  const reel = document.getElementById('story-reel');
  const sticky = reel?.querySelector('.story-sticky');
  const panels = Array.from(reel?.querySelectorAll('[data-story-panel]') || []);
  if (!chapters.length && !panels.length) return;

  const keys = ['--at-v3-x','--at-v3-y','--at-v3-yaw','--at-v3-scale','--at-v3-opacity','--at-v3-wipe','--at-v3-wipe-x'];
  const clamp = x => Math.max(0, Math.min(1, x));
  const ease = x => { const t = clamp(x); return t * t * (3 - 2 * t); };
  for (const chapter of chapters) {
    if (!chapter.querySelector(':scope > .chapter-wipe')) {
      const wipe = document.createElement('span');
      wipe.className = 'chapter-wipe';
      wipe.setAttribute('aria-hidden', 'true');
      chapter.appendChild(wipe);
    }
  }

  let frame = 0;
  function reset() {
    root.classList.remove('at-desktop-scroll-v3');
    root.dataset.atDesktopMotion = 'disabled';
    for (const chapter of chapters) {
      chapter.classList.remove('at-v3-near');
      for (const key of keys) chapter.style.removeProperty(key);
    }
    for (const panel of panels) {
      panel.style.removeProperty('--at-v3-panel-opacity');
      panel.style.removeProperty('--at-v3-panel-lift');
    }
  }
  function paint() {
    frame = 0;
    if (!motionEnabled()) { reset(); return; }
    root.classList.add('at-desktop-scroll-v3');
    root.dataset.atDesktopMotion = forced ? 'forced-v3' : 'active-v3';
    const h = Math.max(320, window.innerHeight || 800);
    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      const rect = chapter.getBoundingClientRect();
      const near = rect.bottom > -h * .30 && rect.top < h * 1.35;
      chapter.classList.toggle('at-v3-near', near);
      if (!near) continue;
      // Entry/exit on both scroll directions. Long sections stay readable in the middle.
      const enter = ease((h * .98 - rect.top) / (h * .72));
      const exit = ease((h * .30 - rect.bottom) / (h * .62));
      const phase = (1 - enter) - exit;
      const magnitude = Math.min(1, Math.abs(phase));
      chapter.style.setProperty('--at-v3-x', (phase * (i % 2 ? 145 : -145)).toFixed(1) + 'px');
      chapter.style.setProperty('--at-v3-y', (phase * 165).toFixed(1) + 'px');
      chapter.style.setProperty('--at-v3-yaw', (phase * (i % 2 ? -5 : 5)).toFixed(2) + 'deg');
      chapter.style.setProperty('--at-v3-scale', (1 - magnitude * .10).toFixed(4));
      chapter.style.setProperty('--at-v3-opacity', (1 - magnitude * .45).toFixed(3));
      chapter.style.setProperty('--at-v3-wipe', (Math.sin(Math.PI * enter) * (1 - exit) * .48).toFixed(3));
      chapter.style.setProperty('--at-v3-wipe-x', (-125 + 250 * enter).toFixed(2) + '%');
    }

    // A separate rendering path keeps the opening 3-panel theatre responsive even
    // if the legacy inline controller fails in an extension-modified Chromium tab.
    if (stageMedia.matches && reel && sticky && panels.length > 1) {
      const rect = reel.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < h) {
        const travel = Math.max(1, reel.offsetHeight - sticky.offsetHeight);
        const progress = clamp((66 - rect.top) / travel);
        const position = progress * (panels.length - 1);
        const active = Math.round(position);
        panels.forEach((panel, i) => {
          const delta = i - position;
          const d = Math.abs(delta);
          panel.style.setProperty('--at-v3-panel-opacity', Math.pow(clamp(1-d), .70).toFixed(4));
          panel.style.setProperty('--at-v3-panel-lift', (delta * 78).toFixed(1) + 'px');
          const isActive = i === active;
          panel.classList.toggle('is-active-panel', isActive);
          panel.inert = !isActive;
          panel.setAttribute('aria-hidden', String(!isActive));
        });
        const line = document.getElementById('story-progress-line');
        if (line) line.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
      }
    }
  }
  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(paint);
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  desktopMedia.addEventListener?.('change', schedule);
  reducedMedia.addEventListener?.('change', schedule);
  stageMedia.addEventListener?.('change', schedule);
  // Independent reveal fallback for browsers where the older inline observer
  // did not run. Keep observing only until an element first becomes visible.
  const reveals = Array.from(document.querySelectorAll('#noi-dung .reveal'));
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries, io) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    }, {threshold: 0.07, rootMargin: '0px 0px 24px 0px'});
    reveals.forEach(node => observer.observe(node));
  } else {
    reveals.forEach(node => node.classList.add('is-visible'));
  }
  schedule();
})();
