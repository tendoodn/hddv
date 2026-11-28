/* AutoTax V1.1.7 shared accessible show/hide password controls. */
(()=>{
 'use strict';
 function attach(root=document){
  const find=selector=>[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)];
  for(const button of find('button[data-password-target],button.at-password-eye,button.autotax-eye-button,#atEditPasswordToggle,.password-wrap button,.demo-gdt-password button')){button.tabIndex=-1;}

  for(const input of find('input[type="password"]')){
   if(input.dataset.autotaxEye==='1'||input.id==='gdtPassword'||input.closest('.password-wrap,.demo-gdt-password,.at-edit-secret,.at-password-reveal'))continue;
   // A page-owned eye button already serves this input: never add a second one.
   if(input.parentElement?.querySelector(':scope>button.at-password-eye,:scope>button.autotax-eye-button,:scope>#atEditPasswordToggle')||
      (input.id&&document.querySelector('button[data-password-target="'+CSS.escape(input.id)+'"]'))){input.dataset.autotaxEye='1';continue;}
   input.dataset.autotaxEye='1';
   const wrapper=document.createElement('span');
   wrapper.className='autotax-password-eye';
   input.parentNode.insertBefore(wrapper,input);
   wrapper.appendChild(input);
   const button=document.createElement('button');
   button.type='button';button.tabIndex=-1;button.className='autotax-eye-button';
   button.textContent='Hiện';button.title='Hiện mật khẩu';
   button.setAttribute('aria-label','Hiện mật khẩu');
   button.setAttribute('aria-pressed','false');
   button.addEventListener('click',()=>{
    const revealed=input.type==='password';input.type=revealed?'text':'password';
    button.textContent=revealed?'Ẩn':'Hiện';button.title=revealed?'Ẩn mật khẩu':'Hiện mật khẩu';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-pressed',String(revealed));
   });
   wrapper.appendChild(button);
  }
 }
 const style=document.createElement('style');
 style.textContent='button.autotax-eye-button{font-size:9.1px!important}#atEditPasswordToggle{font-size:9.1px!important}.password-wrap button,.demo-gdt-password button{font-size:70%!important}button.at-password-eye{font-size:8.4px!important}.autotax-password-eye{display:grid!important;grid-template-columns:minmax(0,1fr) 54px;align-items:stretch;position:relative!important;max-width:100%;width:100%;vertical-align:middle}.autotax-password-eye>input{grid-area:1/1/2/3;box-sizing:border-box;width:100%!important;min-width:0;max-width:100%;margin:0!important;padding-right:64px!important}.autotax-password-eye>button.autotax-eye-button{grid-area:1/2;align-self:stretch;justify-self:stretch;z-index:1;display:grid!important;place-items:center!important;position:static!important;inset:auto!important;transform:none!important;translate:none!important;transition:none!important;animation:none!important;background:transparent!important;border:0!important;box-shadow:none!important;color:inherit!important;margin:0!important;padding:0!important;width:54px!important;min-width:54px!important;max-width:54px!important;height:auto!important;min-height:0!important;white-space:nowrap;font-size:13px!important;font-weight:700;cursor:pointer;line-height:1.3}';
 document.head.append(style);
 // R138 P0: DOMContentLoaded passes an Event; attach() must scan the document.
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>attach());else attach();
 // R138 P0: batch added nodes once per frame instead of scanning on every mutation record.
 let pending=new Set(),scheduled=false;
 const flush=()=>{scheduled=false;const nodes=[...pending];pending=new Set();
  for(const node of nodes)if(node.isConnected&&!nodes.some(other=>other!==node&&other.contains(node)))attach(node);};
 const observer=new MutationObserver(records=>{
  for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches('input[type="password"],button')||node.querySelector('input[type="password"],button')))pending.add(node);
  if(pending.size&&!scheduled){scheduled=true;requestAnimationFrame(flush);}
 });
 observer.observe(document.documentElement,{childList:true,subtree:true});
})();