/* Landing scenes V10: links work from desktop Cốc Cốc and mobile.
 * Keep V8 motion director intact. Correct pinned scenes 01–03 anchors and
 * align sections 04–10 directly under the fixed header, with no ghost strip.
 * No wheel listener, no loop, no navigation away from the page. */
(() => {
  'use strict';
  const reel=document.getElementById('story-reel');
  const header=document.getElementById('site-header');
  if(!reel||!header)return;
  const sticky=reel.querySelector('.story-sticky');
  const panels=Array.from(reel.querySelectorAll('[data-story-panel]'));
  const desktop=matchMedia('(min-width:820px) and (min-height:580px)');
  const root=document.documentElement;
  const headerHeight=()=>Math.ceil(header.getBoundingClientRect().height||66);
  const docTop=node=>node.getBoundingClientRect().top+window.scrollY;
  const valid=id=>{
    if(!id || !/^[a-z0-9-]+$/i.test(id))return null;
    const node=document.getElementById(id);
    return node?.matches('main section[id]')?node:null;
  };
  function getTargetY(node) {
    const idx=panels.indexOf(node);
    const offset=headerHeight();
    if(idx>=0 && desktop.matches && sticky) {
      const travel=Math.max(1,reel.offsetHeight-sticky.offsetHeight);
      return Math.max(0,docTop(reel)+travel*idx/Math.max(1,panels.length-1)-offset);
    }
    // Do not use scrollIntoView: native scroll-margin and proximity snap can
    // leave 03's sticky footer showing above sections 04–10.
    return Math.max(0,docTop(node)-offset-2);
  }
  let navigatingOutsideStory=false;
  let frame=0, navigationToken=0;
  function syncSnapMode() {
    const after=reel.getBoundingClientRect().bottom<=headerHeight()+4;
    root.classList.toggle('at-outside-intro-stages',after||navigatingOutsideStory);
  }
  // A single cancelable scroll director owns anchor movement.
  // It is intentionally limited to explicit clicks/hash targets, not the
  // user's wheel, touch scrolling, or the already-working scenes 04-10.
  function go(id,behavior,updateUrl) {
    const node=valid(id);
    if(!node)return false;
    const destination=getTargetY(node);
    const token=++navigationToken;
    const raf=window.requestAnimationFrame?.bind(window);
    if(frame&&typeof window.cancelAnimationFrame==='function')
      window.cancelAnimationFrame(frame);
    frame=0;
    navigatingOutsideStory=true;
    root.classList.add('at-directed-scroll','at-outside-intro-stages');
    const finish=()=>{
      if(token!==navigationToken)return;
      frame=0;
      navigatingOutsideStory=false;
      root.classList.remove('at-directed-scroll');
      syncSnapMode();
    };
    const instant=behavior==='instant'||matchMedia('(prefers-reduced-motion:reduce)').matches;
    const origin=window.scrollY||0;
    const distance=destination-origin;
    if(instant||Math.abs(distance)<2){
      window.scrollTo({top:destination,behavior:'instant'});
      finish();
    }else if(!raf){
      window.scrollTo({top:destination,behavior:'smooth'});
      finish();
    }else{
      const duration=Math.min(1100,Math.max(460,Math.abs(distance)*.19+340));
      let started=null;
      const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
      const tick=timestamp=>{
        if(token!==navigationToken)return;
        if(started===null)started=timestamp;
        const ratio=Math.min(1,(timestamp-started)/duration);
        window.scrollTo({top:origin+distance*ease(ratio),behavior:'instant'});
        if(ratio<1)frame=raf(tick);
        else finish();
      };
      frame=raf(tick);
    }
    if(updateUrl&&location.hash!==('#'+id))
      history.pushState(null,'','#'+id);
    return true;
  }
  document.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button>0||
       event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const anchor=event.target.closest?.('a[href^="#"]');
    if(!anchor)return;
    const id=anchor.getAttribute('href')?.slice(1);
    if(!valid(id))return;
    event.preventDefault();
    // Original inline controller binds bubble listeners that use scrollIntoView.
    // Run once in capture phase to avoid two competing scroll destinations.
    event.stopPropagation();
    go(id,matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth',true);
  },true);
  function alignInitialHash(){
    const id=decodeURIComponent(location.hash.slice(1));
    if(valid(id)) requestAnimationFrame(()=>go(id,'instant',false));
  }
  window.addEventListener('hashchange',alignInitialHash);
  window.addEventListener('pageshow',alignInitialHash);
  window.addEventListener('scroll',syncSnapMode,{passive:true});
  window.addEventListener('resize',syncSnapMode,{passive:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',alignInitialHash,{once:true});
  else alignInitialHash();
  syncSnapMode();
})();