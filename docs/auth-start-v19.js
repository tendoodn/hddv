/* AutoTax v19: fail-closed, direct navigation to the dedicated sign-in page.
 * No intermediate full-screen "checking session" view, no auth/permission bypass.
 * Early head script, zero network requests, no application data deletion. */
(()=>{'use strict';
 const pathname=location.pathname;
 if(/^\/login\/?$/.test(pathname)){
  location.replace('/signin/'+location.search+location.hash);
  return;
 }
 const workspace=pathname==='/'||/^\/lite\/?$/.test(pathname);
 const signin=/^\/signin\/?$/.test(pathname);
 if(!workspace&&!signin)return;
 const tokenKey='sb-lggtdlxztweyyzdcjkbg-auth-token';
 const params=new URLSearchParams(location.search);
 const allowedPanels=new Set(['account','team','inbox','plans','mst','feedback','pricing','profile','share','guide']);
 function workspacePath(requested){
  let parsed;
  try{parsed=new URL(requested,location.origin)}catch{return '/'}
  if(parsed.origin!==location.origin||!['/','/lite','/lite/'].includes(parsed.pathname))return '/';
  const nextParams=new URLSearchParams();
  const panel=parsed.searchParams.get('panel');
  if(allowedPanels.has(panel))nextParams.set('panel',panel);
  const mst=parsed.searchParams.get('mst');
  if(panel==='mst'&&/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(mst||''))nextParams.set('mst',mst);
  const base=parsed.pathname.startsWith('/lite')?'/lite/':'/';
  return base+(nextParams.toString()?'?'+nextParams:'');
 }
 if(signin){
  window.AutoTaxOpenWorkspace=user=>{
   let destination=workspacePath(params.get('next')||'/');
   if(user?.app_metadata?.autotax_force_password_change===true)destination='/?panel=account';
   window.__autotaxSigninForwarding=true;
   location.replace(destination);
  };
  const hash=new URLSearchParams(location.hash.slice(1));
  const callback=['code','token_hash','access_token','refresh_token','error','error_code'];
  if(params.has('type')||hash.has('type')||params.get('otp_reset')==='done'||params.get('reset')==='done'||
     callback.some(key=>params.has(key)||hash.has(key)))return;
  try{
   if(params.get('manual')==='1'&&sessionStorage.getItem('autotax_auth_pause_restore_v1')==='1')return;
   if(localStorage.getItem('autotax_web_logout_fence_v12415')==='1')return;
   const cached=JSON.parse(localStorage.getItem(tokenKey));
   // Navigation only. The workspace initializes the SDK and owns all session
   // restoration; opening the sign-in URL never refreshes these credentials.
   if(cached?.user?.id&&typeof cached.access_token==='string'&&cached.access_token&&
      typeof cached.refresh_token==='string'&&cached.refresh_token)window.AutoTaxOpenWorkspace(cached.user);
  }catch{}
  return;
 }
 const next=workspacePath(location.href);
 const signIn=(manualMode=false)=>{
  if(window.__autotaxLoginRedirecting)return;
  window.__autotaxLoginRedirecting=true;
  const target=new URL('/signin/',location.origin);
  target.searchParams.set('next',next);
  if(manualMode){
   try{sessionStorage.setItem('autotax_auth_pause_restore_v1','1')}catch{}
   target.searchParams.set('manual','1');
  }
  if(params.get('type')==='recovery')target.searchParams.set('type','recovery');
  location.replace(target.pathname+target.search+(location.hash.includes('type=recovery')?location.hash:''));
 };
 window.AutoTaxWorkspaceSignIn=signIn;
 let cachedToken=false;
 try{cachedToken=!!localStorage.getItem(tokenKey)}catch{}
 if(!cachedToken){signIn();return}
 // Start in the head so this also covers an SDK or account script that never loads.
 setTimeout(()=>{
  if(document.documentElement.classList.contains('autotax-auth-gated'))signIn(true);
 },8000);
})();
