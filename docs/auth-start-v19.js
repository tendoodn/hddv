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
 const base=pathname.startsWith('/lite/')?'/lite/':'/';
 const params=new URLSearchParams(location.search);
 const allowedPanels=new Set(['account','team','inbox','plans','mst','feedback','pricing','profile']);
 const panel=allowedPanels.has(params.get('panel'))?params.get('panel'):'';
 const nextParams=new URLSearchParams();
 if(panel)nextParams.set('panel',panel);
 const requestedMst=params.get('mst');
 if(panel==='mst'&&/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(requestedMst||''))nextParams.set('mst',requestedMst);
 const next=base+(nextParams.toString()?'?'+nextParams:'');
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
  // A successful sign-in can be followed by a cold 40+ script reload. Give
  // that first navigation time to initialize instead of bouncing back to login.
  let freshLogin=false;
  try{freshLogin=Date.now()-Number(sessionStorage.getItem('autotax_auth_login_grace_v19')||0)<20000}catch{}
  const hardLimit=freshLogin?16000:7000;
  setTimeout(()=>{
   if(document.documentElement.classList.contains('autotax-auth-gated'))signIn(true);
  },hardLimit);
 }
 function resetLocalSession(){
  for(const store of [localStorage,sessionStorage]){
   try{store.removeItem(tokenKey)}catch{}
  }
  try{localStorage.setItem(bridgeFence,'1')}catch{}
  const requested=params.get('next');
  const destination=requested&&(requested==='/'||requested==='/lite/'||requested.startsWith('/?panel=')||requested.startsWith('/lite/?panel='))?requested:next;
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