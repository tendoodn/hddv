/* AutoTax TEST28: MV3-compatible startup: no inline JS in extension HTML. */
(()=>{'use strict';
 if(new URLSearchParams(location.search).get('autotax-floating')!=='1')return;
 document.body.classList.add('autotax-floating-mode');
 document.body.dataset.autotaxRestore='pending';
})();
