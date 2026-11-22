/* AutoTax 2% mobile type adjustment: a desktop browser uses the compact
 * font only when its viewport is below HALF the available screen width.
 * At 51% or above, desktop typography remains unchanged. */
(()=>{'use strict';
 const root=document.documentElement;
 const isPhone=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||
   (matchMedia('(pointer:coarse)').matches&&Math.min(screen.width,screen.height)<=1200);
 let pending=false;
 const sync=()=>{
  pending=false;
  const avail=screen.availWidth||screen.width||innerWidth;
  const isNarrowDesktop=!isPhone() && innerWidth<avail*.5;
  root.toggleAttribute('data-at-type-compact',isPhone()||isNarrowDesktop);
 };
 const enqueue=()=>{if(!pending){pending=true;requestAnimationFrame(sync)}};
 sync();
 window.addEventListener('resize',enqueue,{passive:true});
 window.visualViewport?.addEventListener('resize',enqueue,{passive:true});
})();
