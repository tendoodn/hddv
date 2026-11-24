/* One device classification for Web/Lite. Desktop stays desktop above half of screen width. */
(()=>{'use strict';
 const root=document.documentElement;
 const mobile=()=>{
  const handheld=Boolean(navigator.userAgentData?.mobile)||/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const available=Math.max(1,Number(window.screen?.availWidth||window.innerWidth));
  return handheld||window.innerWidth/available<=.5;
 };
 const sync=()=>root.classList.toggle('at-r25-compact-type',mobile());
 window.AutoTaxDisplay=Object.freeze({mobile});
 sync();window.addEventListener('resize',sync,{passive:true});window.visualViewport?.addEventListener('resize',sync,{passive:true});
})();