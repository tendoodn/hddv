/* AutoTax auth bootstrap recovery v18 — security-preserving escape path.
 * Runs before remote authentication libraries. Never unlocks protected content,
 * never persists credentials, never treats timeout as successful login. */
(()=>{'use strict';
 const root=document.documentElement;
 const pathname=location.pathname;
 const signin=/^\/signin\/?$/.test(pathname);
 const workspace=pathname==='/'||/^\/lite\/?$/.test(pathname);
 if(!signin&&!workspace)return;
 const manual=new URLSearchParams(location.search).get('manual')==='1';
 const key='sb-lggtdlxztweyyzdcjkbg-auth-token';
 const bridgeFence='autotax_web_logout_fence_v12415';
 let warned=false;
 const showTimeout=()=>{
  if(warned||!root.classList.contains('autotax-auth-gated'))return;
  const gate=document.getElementById('atRouteChecking');
  if(!gate)return;
  warned=true;
  const status=document.getElementById('atAuthGateStatus');
  const rescue=document.getElementById('atAuthGateRecovery');
  if(status)status.textContent='Kiểm tra phiên quá lâu. Anh có thể mở trang đăng nhập hoặc chủ động đặt lại phiên trên thiết bị này.';
  if(rescue)rescue.hidden=false;
  gate.dataset.atAuthTimeout='true';
 };
 // The user must explicitly choose a recovery action. A slow valid session
 // must never be silently signed out or granted access by this timer.
 if(workspace)setTimeout(showTimeout,9000);
 function clearLocalSession(){
  for(const storage of [localStorage,sessionStorage]){
   try{storage.removeItem(key)}catch{}
  }
  try{localStorage.setItem(bridgeFence,'1')}catch{}
  // Preserve the original app's other local records (invoices, MSTs, SKUs).
  const requested=new URLSearchParams(location.search).get('next');
  const next=requested==='/lite/'||pathname==='/lite/'?'/lite/':'/';
  const target=new URL('/signin/',location.origin);
  target.searchParams.set('manual','1');
  target.searchParams.set('next',next);
  target.searchParams.set('reset','done');
  location.replace(target.pathname+target.search);
 }
 document.addEventListener('click',event=>{
  const trigger=event.target.closest('[data-at-reset-local-auth]');
  if(!trigger)return;
  event.preventDefault();
  if(!window.confirm('Đăng xuất phiên AutoTax bị kẹt trên trình duyệt này? Dữ liệu hóa đơn đã lưu trên máy sẽ được giữ nguyên.'))return;
  clearLocalSession();
 });
 if(signin&&manual){
  const reveal=()=>{
   const button=document.getElementById('atSigninRecoverSession');
   if(button)button.hidden=false;
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',reveal,{once:true});
  else reveal();
 }
 window.AutoTaxAuthRecovery=Object.freeze({manual,showTimeout});
})();
