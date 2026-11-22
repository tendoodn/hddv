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
  // R17: visible frame-by-frame scroll only for explicit /signin navigation.
  let directedFrame=0,directedToken=0,directedActive=false;
  function cancelDirected(){
    ++directedToken;
    if(directedFrame&&typeof window.cancelAnimationFrame==='function')
      window.cancelAnimationFrame(directedFrame);
    directedFrame=0;
    if(!directedActive)return;
    directedActive=false;
    root.classList.remove('at-r17-link-scrolling');
    root.classList.remove('at-navigation-jump');
    navigatingOutsideStory=false;
    syncSnapMode();
  }
  function guidedGo(id,node,updateUrl,customTargetY){
    cancelDirected();
    cancelFirstSceneScroll();
    if(navRelease&&typeof clearTimeout==='function')clearTimeout(navRelease);
    const token=directedToken,from=window.scrollY||0;
    const destination=Number.isFinite(customTargetY)?Math.max(0,customTargetY):
      (id==='dang-nhap'?0:getTargetY(node));
    const distance=destination-from;
    directedActive=true;navigatingOutsideStory=true;
    root.classList.add('at-outside-intro-stages');
    root.classList.add('at-r17-link-scrolling');
    root.classList.add('at-navigation-jump');
    root.classList.remove('scene-transitioning');
    document.getElementById('scene-curtain')?.classList.remove('at-cinema-sweep');
    if(updateUrl&&location.hash!==('#'+id))
      history.pushState(null,'','#'+id);
    const end=()=>{
      if(token!==directedToken)return;
      directedFrame=0;directedActive=false;
      root.classList.remove('at-r17-link-scrolling');
      root.classList.remove('at-navigation-jump');
      navigatingOutsideStory=false;syncSnapMode();
    };
    if(Math.abs(distance)<2){
      window.scrollTo({top:destination,behavior:'instant'});end();return true;
    }
    if(typeof window.requestAnimationFrame!=='function'){
      window.scrollTo({top:destination,behavior:'smooth'});end();return true;
    }
    // A fast deliberate phone-like swipe: intermediate sections stay visible.
    const duration=Math.max(680,Math.min(1350,510+Math.sqrt(Math.abs(distance))*9));
    const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    let started=null;
    const frame=timestamp=>{
      if(token!==directedToken)return;
      if(started===null)started=timestamp;
      const t=Math.min(1,(timestamp-started)/duration);
      window.scrollTo({top:from+distance*ease(t),behavior:'instant'});
      if(t<1)directedFrame=window.requestAnimationFrame(frame);
      else{
        window.scrollTo({top:Number.isFinite(customTargetY)?Math.max(0,customTargetY):
          (id==='dang-nhap'?0:getTargetY(node)),behavior:'instant'});
        end();
      }
    };
    directedFrame=window.requestAnimationFrame(frame);
    return true;
  }
  function go(id,behavior,updateUrl) {
    const node=valid(id);
    if(!node)return false;
    if(root.classList.contains('at-signin-page') && behavior!=='instant')
      return guidedGo(id,node,updateUrl);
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
    const explicitOff=new URLSearchParams(location.search).get('motion')==='off';
    const chosen=root.classList.contains('at-signin-page')
      ? explicitOff?'instant':'smooth'
      : matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth';
    go(id,chosen,true);
  },true);
  function alignInitialHash(){
    const id=decodeURIComponent(location.hash.slice(1));
    if(valid(id)) requestAnimationFrame(()=>go(id,'instant',false));
  }
  // Let manual scrolling immediately cancel automated movement.
  window.addEventListener('wheel',()=>{if(directedActive)cancelDirected()},{passive:true});
  window.addEventListener('touchstart',()=>{if(directedActive)cancelDirected()},{passive:true});
  document.getElementById('back-to-top')?.addEventListener('click',event=>{
    if(!root.classList.contains('at-signin-page'))return;
    event.preventDefault();event.stopImmediatePropagation();
    const node=valid('dang-nhap');
    if(node){
      if(new URLSearchParams(location.search).get('motion')==='off')go('dang-nhap','instant',true);
      else guidedGo('dang-nhap',node,true);
    }
  },true);
  // "Xem luồng AI đồng bộ" keeps its step-02 demo action. On phones,
  // guide the user down to the actual step viewer instead of flashing the page.
  // Desktop already shows the viewer beside this button.
  document.querySelector?.('#ai-tendoo .story-actions [data-ai-step]')?.addEventListener('click',()=>{
    if(!root.classList.contains('at-signin-page')||desktop.matches)return;
    const panel=valid('ai-tendoo');
    const steps=document.querySelector?.('#ai-tendoo .ai-flow-steps');
    if(panel&&steps){
      const target=Math.max(0,docTop(steps)-headerHeight()-12);
      if(new URLSearchParams(location.search).get('motion')==='off')
        window.scrollTo({top:target,behavior:'instant'});
      else guidedGo('ai-tendoo',panel,false,target);
    }
  },true);
  window.addEventListener('hashchange',alignInitialHash);
  window.addEventListener('pageshow',alignInitialHash);
  window.addEventListener('scroll',syncSnapMode,{passive:true});
  window.addEventListener('resize',syncSnapMode,{passive:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',alignInitialHash,{once:true});
  else alignInitialHash();
  syncSnapMode();
})();