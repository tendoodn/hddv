/* AutoTax V1.2.2: sensitive account dialogs close only through explicit UI controls. */
(()=>{
 'use strict';
 const selector=[
  'dialog.web-account-dialog',
  '#webLoginDialog','#webSignupDialog','#webForgotDialog','#webResetDialog',
  '#webRecoveryDialog','#profileDialog','#passwordDialog'
 ].join(',');
 const lock=dialog=>{
  if(!dialog||dialog.dataset.autotaxExplicitClose==='1')return;
  dialog.dataset.autotaxExplicitClose='1';
  dialog.addEventListener('cancel',event=>event.preventDefault());
  dialog.addEventListener('click',event=>{
   if(event.target===dialog){event.preventDefault();event.stopImmediatePropagation()}
  },true);
 };
 // R138 gói 3: event delegation (capture on document) instead of a whole-page
 // MutationObserver rescan on every DOM change. `cancel` does not bubble but is
 // still seen in the capture phase.
 void lock;
 document.addEventListener('cancel',event=>{
  if(event.target?.matches?.(selector))event.preventDefault();
 },true);
 document.addEventListener('click',event=>{
  const dialog=event.target;
  if(dialog?.tagName==='DIALOG'&&dialog.matches(selector)){event.preventDefault();event.stopImmediatePropagation()}
 },true);
})();
