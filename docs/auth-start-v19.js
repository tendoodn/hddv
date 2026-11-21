/* AutoTax v19: fail-closed, direct navigation to the dedicated sign-in page.
 * No intermediate full-screen "checking session" view, no auth/permission bypass.
 * Early head script, zero network requests, no application data deletion. */
(()=>{'use strict';
 const pathname=location.pathname;
 const workspace=pathname==='/'||/^\/lite\/?$/.test(pathname);
 const signin=/^\/signin\/?$/.test(pathname);
 if(!workspace&&!signin)return;
 const tokenKey='sb-lggtdlxztweyyzdcjkbg-auth-token';
 const bridgeFence='autotax_web_logout_fence_v12415';
 const next=pathname.startsWith('/lite/')?'/lite/':'/';
 const params=new URLSearchParams(location.search);
 const manual=params.get('manual')==='1';
 const signIn=(manualMode=false)=>{
  const target=new URL('/signin/',location.origin);
  target.searchParams.set('next',next);
  if(manualMode)target.searchParams.set('manual','1');
  location.replace(target.pathname+target.search);
 };
 // A missing session must never enter the protected workspace, even briefly.
 if(workspace){
  let cachedToken=false;
  try{cachedToken=!!localStorage.getItem(tokenKey)}catch{}
  if(!cachedToken){signIn();return}
  // A stale cached token is not proof of authentication. Existing Supabase
  // session listeners alone grant access. Fallback to a usable sign-in form
  // when a network/script failure leaves the root's auth gate unresolved.
  setTimeout(()=>{
   if(document.documentElement.classList.contains('autotax-auth-gated'))signIn(true);
  },2600);
 }
 function resetLocalSession(){
  for(const store of [localStorage,sessionStorage]){
   try{store.removeItem(tokenKey)}catch{}
  }
  try{localStorage.setItem(bridgeFence,'1')}catch{}
  const requested=params.get('next');
  const destination=requested==='/lite/'||next==='/lite/'?'/lite/':'/';
  location.replace('/signin/?manual=1&reset=done&next='+encodeURIComponent(destination));
 }
 document.addEventListener('click',event=>{
  const reset=event.target.closest('[data-at-reset-local-auth]');
  if(!reset)return;
  event.preventDefault();
  if(window.confirm('Đăng xuất phiên AutoTax bị kẹt trên thiết bị này? Dữ liệu hóa đơn đã lưu vẫn được giữ nguyên.'))resetLocalSession();
 });
 if(signin&&manual){
  const show=()=>{const el=document.getElementById('atSigninRecoverSession');if(el)el.hidden=false};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show,{once:true});
  else show();
 }
})();