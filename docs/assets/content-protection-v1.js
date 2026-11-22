/* AutoTax interface context-menu guard v1.
 * This guards the browser's right-click menu. It is NOT screenshot/DRM
 * protection: OS screenshot keys, external cameras and DevTools remain
 * outside the control of normal Web, Lite and PWA pages.
 * Allow touch long-press selection to preserve mobile copy/paste and
 * invoice data entry. No changes to downloads, PDF viewers or clipboard. */
(function(){
  'use strict';
  if(window.__autotaxContextMenuGuardV1)return;
  window.__autotaxContextMenuGuardV1=true;
  let lastTouch=Number.NEGATIVE_INFINITY;
  document.addEventListener('touchstart',function(){
    lastTouch=Date.now();
  },{capture:true,passive:true});
  document.addEventListener('contextmenu',function(event){
    // Browser touch selection is not a desktop right-click. Leave native
    // edit/copy handles usable on Android even in standalone PWA mode.
    if(Date.now()-lastTouch<1700)return;
    event.preventDefault();
  },{capture:true});
})();
