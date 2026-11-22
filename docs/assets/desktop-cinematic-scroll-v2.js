/* AutoTax desktop cinematic scroll v2 — Chromium/Coc Coc compatible.
   Independent of the landing page's original inline animation script. */
(() => {
  'use strict';
  const media = window.matchMedia('(min-width: 820px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const stageMedia = window.matchMedia('(min-width: 820px) and (min-height: 580px)');
  const root = document.documentElement;
  const chapters = Array.from(document.querySelectorAll('#noi-dung > section.scene-section'));
  const reel = document.getElementById('story-reel');
  const sticky = reel?.querySelector('.story-sticky');
  const panels = Array.from(reel?.querySelectorAll('[data-story-panel]') || []);
  if (!chapters.length && !panels.length) return;

  const keys = ['--at-v2-x','--at-v2-y','--at-v2-yaw','--at-v2-scale','--at-v2-opacity','--at-v2-wipe','--at-v2-wipe-x'];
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
    root.classList.remove('at-desktop-scroll-v2');
    for (const chapter of chapters) {
      chapter.classList.remove('at-v2-near');
      for (const key of keys) chapter.style.removeProperty(key);
    }
    for (const panel of panels) {
      panel.style.removeProperty('--at-v2-panel-opacity');
      panel.style.removeProperty('--at-v2-panel-lift');
    }
  }
  function paint() {
    frame = 0;
    if (!media.matches) { reset(); return; }
    root.classList.add('at-desktop-scroll-v2');
    const h = Math.max(320, window.innerHeight || 800);
    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      const rect = chapter.getBoundingClientRect();
      const near = rect.bottom > -h * .30 && rect.top < h * 1.35;
      chapter.classList.toggle('at-v2-near', near);
      if (!near) continue;
      // Entry/exit on both scroll directions. Long sections stay readable in the middle.
      const enter = ease((h * .98 - rect.top) / (h * .72));
      const exit = ease((h * .30 - rect.bottom) / (h * .62));
      const phase = (1 - enter) - exit;
      const magnitude = Math.min(1, Math.abs(phase));
      chapter.style.setProperty('--at-v2-x', (phase * (i % 2 ? 95 : -95)).toFixed(1) + 'px');
      chapter.style.setProperty('--at-v2-y', (phase * 118).toFixed(1) + 'px');
      chapter.style.setProperty('--at-v2-yaw', (phase * (i % 2 ? -4 : 4)).toFixed(2) + 'deg');
      chapter.style.setProperty('--at-v2-scale', (1 - magnitude * .085).toFixed(4));
      chapter.style.setProperty('--at-v2-opacity', (1 - magnitude * .38).toFixed(3));
      chapter.style.setProperty('--at-v2-wipe', (Math.sin(Math.PI * enter) * (1 - exit) * .42).toFixed(3));
      chapter.style.setProperty('--at-v2-wipe-x', (-125 + 250 * enter).toFixed(2) + '%');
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
          panel.style.setProperty('--at-v2-panel-opacity', Math.pow(clamp(1-d), .70).toFixed(4));
          panel.style.setProperty('--at-v2-panel-lift', (delta * 78).toFixed(1) + 'px');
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
  media.addEventListener?.('change', schedule);
  stageMedia.addEventListener?.('change', schedule);
  schedule();
})();
