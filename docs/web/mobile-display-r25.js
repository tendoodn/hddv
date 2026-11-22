/* AutoTax R25: type reduction only on handheld devices or when
   desktop window width is strictly less than 50% of available screen width.
   This changes font scaling, not page zoom, layout geometry or PDF canvas. */
(()=>{'use strict';
 const root=document.documentElement;
 const sync=()=>{
   const coarse=window.matchMedia?.('(pointer:coarse)').matches===true;
   const available=Math.max(1,Number(screen?.availWidth||window.innerWidth));
   const narrowDesktop=!coarse&&window.innerWidth/available<.5;
   root.classList.toggle('at-r25-compact-type',coarse||narrowDesktop);
 };
 sync();
 window.addEventListener('resize',sync,{passive:true});
 window.visualViewport?.addEventListener('resize',sync,{passive:true});
})();
