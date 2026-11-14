/* AutoTax 1.2.30.5 Candidate — DATA365 retired; zero payment/cloud traffic.
 * Compatibility window.AutoTaxData365Payment for older Web/PWA callers.
 */
(()=>{'use strict';
let dialog=null,onClose=()=>{};
const message='DATA365 đã ngừng bán. Danh mục và ánh xạ SKU chỉ được lưu mã hóa trên thiết bị hiện tại.';
function close(){
 if(dialog?.open)dialog.close();
 try{onClose()}catch(error){console.warn('DATA365 dialog:',error)}
 onClose=()=>{};
}
async function open(options={}){
 onClose=typeof options.onClose==='function'?options.onClose:()=>{};
 if(typeof document==='undefined')return {available:false,localOnly:true};
 if(!dialog){
  dialog=document.createElement('dialog');dialog.id='data365PaymentDialog';
  dialog.style.cssText='max-width:min(440px,calc(100vw - 32px));border:1px solid #cbd5e1;border-radius:14px;padding:20px;background:#fff;color:#111827';
  const h=document.createElement('h2');h.textContent='DATA365 đã ngừng cung cấp';
  const p=document.createElement('p');p.textContent=message;
  const button=document.createElement('button');button.type='button';button.textContent='Đóng';
  button.addEventListener('click',close);
  dialog.append(h,p,button);document.body.append(dialog);
 }
 if(!dialog.open)dialog.showModal();
 return {available:false,localOnly:true};
}
window.AutoTaxData365Payment=Object.freeze({open,close});
})();
