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
      // Use the same rendered coordinate space as window.scrollY after
      // /signin body zoom .95. offsetHeight is unzoomed and causes drift.
      const travel=Math.max(1,
        reel.getBoundingClientRect().height-sticky.getBoundingClientRect().height);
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
  const sceneRail=document.querySelector('.scene-rail');
  const sceneRailLinks=Array.from(sceneRail?.querySelectorAll('.scene-dot')||[]);
  // An explicit click must highlight the requested scene immediately.
  // The R19 inline painter also calls this same function when scrolling.
  function markScene(id){
    const fallback=id==='giai-phap'?'tinh-nang':id==='faq'?'goi':id;
    if(typeof window.AutoTaxMarkSceneActive==='function'){
      window.AutoTaxMarkSceneActive(fallback);
      return;
    }
    sceneRailLinks.forEach(link=>{
      const active=link.getAttribute('href')==='#'+fallback;
      link.classList.toggle('is-active',active);
      if(active)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
  }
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
  // R21 controlled wheel steps only for desktop scenes 01-04.
  const doorIds=['dang-nhap','trang-chu','ai-tendoo','tinh-nang'];
  let doorWheelSum=0,doorWheelDriving=false,doorWheelLockedUntil=0;
  const clock=()=>typeof performance!=='undefined'&&performance.now
    ?performance.now():Date.now();
  const doorMode=()=>desktop.matches &&
    root.classList.contains('at-cinema-door-r21') &&
    new URLSearchParams(location.search).get('motion')!=='off';
  function cancelDirected(){
    ++directedToken;
    if(directedFrame&&typeof window.cancelAnimationFrame==='function')
      window.cancelAnimationFrame(directedFrame);
    directedFrame=0;
    doorWheelDriving=false;doorWheelSum=0;
    if(!directedActive)return;
    directedActive=false;
    root.classList.remove('at-r17-link-scrolling');
    root.classList.remove('at-navigation-jump');
    navigatingOutsideStory=false;
    syncSnapMode();
  }
  function guidedGo(id,node,updateUrl,customTargetY,options){
    cancelDirected();
    cancelFirstSceneScroll();
    if(navRelease&&typeof clearTimeout==='function')clearTimeout(navRelease);
    const token=directedToken,from=window.scrollY||0;
    const destination=Number.isFinite(customTargetY)?Math.max(0,customTargetY):
      (id==='dang-nhap'?0:getTargetY(node));
    const distance=destination-from;
    const slowDoor=doorMode()&&doorIds.includes(id);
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
      if(doorWheelDriving){
        doorWheelDriving=false;
        doorWheelLockedUntil=clock()+260;
      }
      if(typeof options?.onDone==='function')options.onDone();
    };
    if(Math.abs(distance)<2){
      window.scrollTo({top:destination,behavior:'instant'});end();return true;
    }
    if(typeof window.requestAnimationFrame!=='function'){
      window.scrollTo({top:destination,behavior:'smooth'});end();return true;
    }
    // Scene doors deliberately take longer than the old ~700ms scroll.
    // A cosine curve reduces the start/end jerk without opacity flashes.
    const duration=Number.isFinite(options?.duration)?options.duration:
      slowDoor
        ?Math.max(1140,Math.min(1690,1140+Math.sqrt(Math.abs(distance))*7))
        :Math.max(680,Math.min(1350,510+Math.sqrt(Math.abs(distance))*9));
    const ease=slowDoor
      ?t=>(1-Math.cos(Math.PI*t))/2
      :t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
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
    markScene(id);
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
    if(tourActive)stopTour();
    markScene(id);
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
  // Hidden easter egg: click the EXISTING "CUỘN ĐỂ CHUYỂN CẢNH"
  // caption to watch the entire site from the opening scene to its footer.
  // Reuse guidedGo's single RAF; do not create a second scroll animator.
  const tourButton=document.getElementById('at-story-auto-tour');
  const tourStops=[
    'dang-nhap','trang-chu','ai-tendoo','tinh-nang','giai-phap',
    'pdf-source','he-sinh-thai','quy-trinh','tinh-huong','goi',
    'faq','lien-he'
  ];
  let tourActive=false,tourToken=0,tourHold=0;
  function stopTour(){
    if(!tourActive)return;
    tourActive=false;++tourToken;
    if(tourHold){clearTimeout(tourHold);tourHold=0;}
    tourButton?.setAttribute('aria-pressed','false');
    tourButton?.removeAttribute('data-touring');
    tourButton?.setAttribute('aria-label','Tự động trình diễn chậm các cảnh từ đầu đến cuối trang');
    if(tourButton)tourButton.title='Bấm để xem trình diễn tự động; bấm lần nữa hoặc thao tác thủ công để dừng';
    cancelDirected();
  }
  function endTour(){
    tourActive=false;++tourToken;
    if(tourHold){clearTimeout(tourHold);tourHold=0;}
    tourButton?.setAttribute('aria-pressed','false');
    tourButton?.removeAttribute('data-touring');
    tourButton?.setAttribute('aria-label','Tự động trình diễn chậm các cảnh từ đầu đến cuối trang');
    if(tourButton)tourButton.title='Bấm để xem trình diễn tự động; bấm lần nữa hoặc thao tác thủ công để dừng';
  }
  function tourStep(index,token){
    if(!tourActive||token!==tourToken)return;
    if(index>=tourStops.length){
      // Finish BELOW the last scene, so the footer is revealed as well.
      const bottom=Math.max(0,
        document.documentElement.getBoundingClientRect().bottom+
        window.scrollY-window.innerHeight);
      const node=valid('lien-he');
      if(!node){endTour();return;}
      guidedGo('lien-he',node,false,bottom,{
        duration:Math.max(1900,Math.min(3000,1600+Math.abs(bottom-window.scrollY)*1.1)),
        onDone:()=>{if(token===tourToken)endTour();}
      });
      return;
    }
    const id=tourStops[index],node=valid(id);
    if(!node){tourStep(index+1,token);return;}
    markScene(id);
    const distance=Math.abs(getTargetY(node)-window.scrollY);
    // Cinematic, deliberate pace. Hold every scene to show its animation;
    // the page's existing motion driver uses this scroll progress directly.
    const duration=Math.max(2000,Math.min(3400,1750+distance*.62));
    guidedGo(id,node,false,undefined,{
      duration,
      onDone:()=>{
        if(!tourActive||token!==tourToken)return;
        tourHold=setTimeout(()=>{
          tourHold=0;
          if(token===tourToken)tourStep(index+1,token);
        },id==='dang-nhap'?450:700);
      }
    });
  }
  function startTour(){
    if(tourActive){stopTour();return;}
    if(!tourButton)return;
    // This mode is explicitly OPTED INTO by a real click. Previously Cốc Cốc
    // silently rejected it when Windows/browser preferred reduced motion.
    // No automatic tour starts on page load or from a scroll event.
    tourActive=true;
    const token=++tourToken;
    tourButton.setAttribute('aria-pressed','true');
    tourButton.setAttribute('data-touring','true');
    tourButton.setAttribute('aria-label','Đang trình diễn tự động. Bấm lần nữa để dừng');
    tourButton.title='Đang trình chiếu — bấm lần nữa để dừng';
    tourStep(0,token);
  }
  tourButton?.addEventListener('click',event=>{
    // Handle the actual caption/button at capture phase to avoid unrelated
    // inline navigation handlers from swallowing the click.
    event.preventDefault();
    event.stopPropagation();
    if(tourActive)stopTour();else startTour();
  },{capture:true});
  // Respect real user intent. Programmatic scroll events from the tour are
  // deliberately NOT cancel events; wheel/touch/click/keyboard actions are.
  window.addEventListener('wheel',()=>{if(tourActive)stopTour();},
    {capture:true,passive:true});
  window.addEventListener('touchstart',()=>{if(tourActive)stopTour();},
    {capture:true,passive:true});
  document.addEventListener('pointerdown',event=>{
    if(tourActive&&!event.target?.closest?.('#at-story-auto-tour'))stopTour();
  },true);
  document.addEventListener('keydown',event=>{
    if(tourActive&&['Escape','ArrowDown','ArrowUp','PageDown','PageUp',
      'Home','End',' ','Tab'].includes(event.key))stopTour();
  },true);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&tourActive)stopTour();
  });

  function alignInitialHash(){
    const id=decodeURIComponent(location.hash.slice(1));
    if(valid(id)) requestAnimationFrame(()=>go(id,'instant',false));
  }
  // Desktop scene 01-04 use one deliberate wheel movement per scene.
  // Let content scroll naturally on mobile, for motion=off, outside this area,
  // or when interacting with native scrollable editors.
  document.addEventListener('wheel',event=>{
    if(!doorMode()||event.ctrlKey||event.defaultPrevented ||
       event.target?.closest?.('textarea,select,[contenteditable="true"]'))
      return;
    const nodes=doorIds.map(valid);
    if(nodes.some(node=>!node))return;
    const targets=nodes.map((node,i)=>i===0?0:getTargetY(node));
    const y=window.scrollY||0;
    if(y>targets[3]+70||y<targets[0]-35)return;
    const nearest=targets.reduce((best,target,i)=>
      Math.abs(target-y)<Math.abs(targets[best]-y)?i:best,0);
    const dy=(event.deltaY||0)*(event.deltaMode===1?18:
      event.deltaMode===2?Math.max(400,window.innerHeight):1);
    const sign=Math.sign(dy);
    if(!sign)return;
    if((nearest===0&&sign<0)||(nearest===3&&sign>0))return;
    // Do not steal a wheel gesture from a nested scrollable area.
    for(let el=event.target;el&&el!==document.body;el=el.parentElement){
      if(el.scrollHeight>el.clientHeight+3 &&
         /^(auto|scroll)$/.test(getComputedStyle(el).overflowY||''))return;
    }
    event.preventDefault();
    if(directedActive||doorWheelDriving||clock()<doorWheelLockedUntil)return;
    doorWheelSum+=dy;
    if(Math.abs(doorWheelSum)<48)return;
    const move=Math.sign(doorWheelSum);
    doorWheelSum=0;
    const next=nearest+move;
    if(next<0||next>=doorIds.length)return;
    const node=nodes[next];
    if(guidedGo(doorIds[next],node,true)){
      doorWheelDriving=true;
    }
  },{capture:true,passive:false});
  // Preserve R17 cancellation for free-scrolling sections 05-10.
  window.addEventListener('wheel',()=>{
    if(directedActive&&!doorWheelDriving)cancelDirected();
  },{passive:true});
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