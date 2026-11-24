/* AutoTax R25: best-effort browser/PWA interaction deterrents.
 * Context-menu suppression and PrintScreen key-event cancellation are NOT
 * screenshot protection: OS shortcuts, system recording, other devices,
 * developer tools, or direct network calls cannot be blocked by page JS.
 * Keep inputs, clipboard copy/paste, native PDF pinch zoom working. */
(function(){
  'use strict';
  // Only Home (/) and Lite (/lite) are in scope for browser deterrents.
  // Other AutoTax routes, account/pricing/admin and Add-on remain untouched.
  const path=location.pathname.replace(/\/+$/,'')||'/';
  if(path!=='/'&&path!=='/lite')return;
  if(window.__autotaxContextMenuGuardV1)return;
  window.__autotaxContextMenuGuardV1=true;
  let lastTouch=Number.NEGATIVE_INFINITY;
  document.addEventListener('touchstart',function(){lastTouch=Date.now()},{
    capture:true,passive:true
  });
  document.addEventListener('contextmenu',function(event){
    const node=event.target instanceof Element?event.target:null;
    const editable=node?.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]');
    // Keep native selection and accessibility tools in editable fields.
    if(editable && Date.now()-lastTouch<1700)return;
    event.preventDefault();
  },{capture:true});
  document.addEventListener('keydown',function(event){
    // Some desktop browsers deliver this key event; others/systems do not.
    if((event.ctrlKey||event.metaKey)&&String(event.key||'').toLowerCase()==='p'&&
       window.AutoTaxTier?.free_only===true){
      event.preventDefault();event.stopPropagation();
      return;
    }
    const key=String(event.key||'').toLowerCase();
    const modifier=event.ctrlKey||event.metaKey;
    const devtools=key==='f12'||event.code==='F12'||
      (modifier&&event.shiftKey&&['i','j','c','k'].includes(key))||
      (event.metaKey&&event.altKey&&['i','j','c'].includes(key))||
      (modifier&&key==='u');
    if(devtools||event.key==='PrintScreen'||event.code==='PrintScreen'){
      event.preventDefault();
      event.stopImmediatePropagation?.();
      event.stopPropagation();
    }
  },{capture:true});
})();
