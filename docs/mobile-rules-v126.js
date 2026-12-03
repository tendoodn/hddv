/* AutoTax V1.2.6 — unified mobile/tablet interaction rules for all site routes. */
(()=>{'use strict';
 const ua=navigator.userAgent||'';
 const touch=Number(navigator.maxTouchPoints||0);
 const coarse=!!window.matchMedia?.('(pointer:coarse)').matches;
 const mobileToken=/Mobile/i.test(ua);
 const android=/Android/i.test(ua);
 const ipadLike=/Macintosh/i.test(ua)&&touch>1;
 // Respect "Desktop site" on mobile browsers: Android Chromium exposes
 // userAgentData.mobile=false; iPad desktop mode drops the Mobile token.
 const uaDataMobile=navigator.userAgentData?.mobile;
 const installed=window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
 const desktopRequested=!installed&&touch>0&&!mobileToken&&(
  uaDataMobile===false||ipadLike||
  !/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua)
 );
 if(desktopRequested){
  document.documentElement.classList.add('autotax-desktop-request');
  return;
 }
 const namedMobile=/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua);
 const minScreen=Math.min(Number(screen.width||0),Number(screen.height||0));
 const touchTablet=touch>0&&coarse&&minScreen>0&&minScreen<=1366;
 if(!(namedMobile||ipadLike||touchTablet))return;
 const root=document.documentElement;
 root.classList.add('autotax-mobile-lock');
 const lockViewport=()=>{
  const viewport=document.querySelector('meta[name="viewport"]');
  if(viewport)viewport.setAttribute('content',
   'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
 };
 lockViewport();
 if(!document.querySelector('meta[name="viewport"]'))
  document.addEventListener('DOMContentLoaded',lockViewport,{once:true});
 const style=document.createElement('style');
 style.id='autotax-mobile-lock-style';
 style.textContent='html.autotax-mobile-lock,html.autotax-mobile-lock body{touch-action:pan-x pan-y;-webkit-text-size-adjust:94%!important;text-size-adjust:94%!important}html.autotax-mobile-lock.autotax-lite-no-pinch,html.autotax-mobile-lock.autotax-lite-no-pinch body{-webkit-text-size-adjust:94%!important;text-size-adjust:94%!important}';
 (document.head||root).append(style);
 const block=e=>{
  const multi=!!e.touches&&e.touches.length>1;
  const gesture=e.type.startsWith('gesture');
  if(!multi&&!gesture)return;
  // The PDF viewer owns its own touch gestures; never intercept inside it.
  // Its canvas has touch-action:none and prevents browser page zoom locally.
  if(e.target?.closest?.('#invoicePdfCanvasPages'))return;
  if(e.cancelable)e.preventDefault();
 };
 document.addEventListener('touchmove',block,{passive:false,capture:true});
 document.addEventListener('gesturestart',block,{passive:false,capture:true});
 document.addEventListener('gesturechange',block,{passive:false,capture:true});
 document.addEventListener('gestureend',block,{passive:false,capture:true});
})();
