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
 const base=pathname.startsWith('/lite')?'/lite/':'/';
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
  if(!cachedToken){
   let recent=false;
   try{const age=Date.now()-Number(sessionStorage.getItem('autotax_auth_login_grace_v19')||0);recent=age>=0&&age<15000}catch{}
   if(recent){
    const target=new URL('/signin/',location.origin);
    target.searchParams.set('next',next);
    target.searchParams.set('manual','1');
    target.searchParams.set('auth','interrupted');
    location.replace(target.pathname+target.search);
   }else signIn();
   return;
  }
  // The normal account flow handles the SDK session. No recovery overlay.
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