/* AutoTax R25: type reduction only on handheld devices or when
   desktop window width is at or below 50% of available screen width.
   This changes font scaling, not page zoom, layout geometry or PDF canvas. */
(()=>{'use strict';
 const root=document.documentElement;
 const sync=()=>{
   const handheld=Boolean(navigator.userAgentData?.mobile)||
     /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
   const available=Math.max(1,Number(screen?.availWidth||window.innerWidth));
   const narrowDesktop=!handheld&&window.innerWidth/available<=.5;
   const compact=handheld||narrowDesktop;
   if(root.classList.contains('at-r25-compact-type')!==compact)root.classList.toggle('at-r25-compact-type',compact);
 };
 sync();
 window.addEventListener('resize',sync,{passive:true});
})();
