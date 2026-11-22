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
  let lastUserJump=-Infinity,navRelease=0;
  function syncSnapMode() {
    const after=reel.getBoundingClientRect().bottom<=headerHeight()+4;
    root.classList.toggle('at-outside-intro-stages',after||navigatingOutsideStory);
  }
  function go(id,behavior,updateUrl) {
    const node=valid(id);
    if(!node)return false;
    // Release native snap while a click-driven journey is in flight. Keeping
    // it enabled makes rapid 02 -> 09 -> 04 taps snap back to old sections.
    if(navRelease && typeof clearTimeout==='function')clearTimeout(navRelease);
    const now=typeof performance!=='undefined' && typeof performance.now==='function' ? performance.now() : Date.now();
    const rapidlyRepeated=updateUrl && now-lastUserJump<750;
    if(updateUrl)lastUserJump=now;
    navigatingOutsideStory=true;
    root.classList.add('at-outside-intro-stages');
    root.classList.toggle('at-navigation-jump',rapidlyRepeated);
    window.scrollTo({top:getTargetY(node),behavior:rapidlyRepeated?'instant':behavior});
    if(updateUrl&&location.hash!==('#'+id))history.pushState(null,'','#'+id);
    if(typeof setTimeout==='function')navRelease=setTimeout(()=>{
      navigatingOutsideStory=false;
      root.classList.remove('at-navigation-jump');
      syncSnapMode();
    },rapidlyRepeated||behavior==='instant'?140:900);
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