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
  let lastUserJump=-Infinity,navRelease=0,firstSceneFrame=0;
  let firstSceneToken=0;
  const firstSceneIds=new Set(['dang-nhap','trang-chu','ai-tendoo']);
  function syncSnapMode() {
    const after=reel.getBoundingClientRect().bottom<=headerHeight()+4;
    root.classList.toggle('at-outside-intro-stages',after||navigatingOutsideStory);
  }
  function cancelFirstSceneScroll(){
    ++firstSceneToken;
    if(firstSceneFrame && typeof window.cancelAnimationFrame==='function')
      window.cancelAnimationFrame(firstSceneFrame);
    firstSceneFrame=0;
    root.classList.remove('at-r13-animated-scroll');
  }
  function animateToFirstScene(destination) {
    cancelFirstSceneScroll();
    const token=firstSceneToken;
    const from=window.scrollY||0;
    const distance=destination-from;
    if(Math.abs(distance)<2){
      window.scrollTo({top:destination,behavior:'instant'});
      root.classList.remove('at-r13-animated-scroll');
      return;
    }
    if(typeof window.requestAnimationFrame!=='function'){
      window.scrollTo({top:destination,behavior:'smooth'});
      return;
    }
    // Disable native snap *only* during this requested 01-03 movement.
    // The other scenes retain their existing R11 scroll implementation.
    root.classList.add('at-r13-animated-scroll');
    const duration=Math.min(1500,Math.max(600,Math.abs(distance)*.22+450));
    let started=null;
    const easing=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    const tick=timestamp=>{
      if(token!==firstSceneToken)return;
      if(started===null)started=timestamp;
      const t=Math.min(1,(timestamp-started)/duration);
      window.scrollTo({top:from+distance*easing(t),behavior:'instant'});
      if(t<1)firstSceneFrame=window.requestAnimationFrame(tick);
      else{
        firstSceneFrame=0;
        root.classList.remove('at-r13-animated-scroll');
      }
    };
    firstSceneFrame=window.requestAnimationFrame(tick);
  }
  function go(id,behavior,updateUrl) {
    const node=valid(id);
    if(!node)return false;
    if(navRelease && typeof clearTimeout==='function')clearTimeout(navRelease);
    const now=typeof performance!=='undefined' && typeof performance.now==='function'
      ? performance.now() : Date.now();
    const rapidlyRepeated=updateUrl && now-lastUserJump<750;
    if(updateUrl)lastUserJump=now;
    navigatingOutsideStory=true;
    root.classList.add('at-outside-intro-stages');
    if(root.classList.contains('at-signin-page') && firstSceneIds.has(id) && behavior!=='instant'){
      root.classList.remove('at-navigation-jump');
      animateToFirstScene(getTargetY(node));
      if(typeof setTimeout==='function')navRelease=setTimeout(()=>{
        navigatingOutsideStory=false;
        syncSnapMode();
      },1700);
    }else{
      // Preserve the already-accepted original R11 behaviour of 04-10.
      cancelFirstSceneScroll();
      root.classList.toggle('at-navigation-jump',rapidlyRepeated);
      window.scrollTo({top:getTargetY(node),behavior:rapidlyRepeated?'instant':behavior});
      if(typeof setTimeout==='function')navRelease=setTimeout(()=>{
        navigatingOutsideStory=false;
        root.classList.remove('at-navigation-jump');
        syncSnapMode();
      },rapidlyRepeated||behavior==='instant'?140:900);
    }
    if(updateUrl&&location.hash!==('#'+id))history.pushState(null,'','#'+id);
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