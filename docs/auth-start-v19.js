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
 if(!workspace)return;
 const tokenKey='sb-lggtdlxztweyyzdcjkbg-auth-token';
 const base=pathname.startsWith('/lite')?'/lite/':'/';
 const params=new URLSearchParams(location.search);
 const allowedPanels=new Set(['account','team','inbox','plans','mst','feedback','pricing','profile']);
 const panel=allowedPanels.has(params.get('panel'))?params.get('panel'):'';
 const nextParams=new URLSearchParams();
 if(panel)nextParams.set('panel',panel);
 const requestedMst=params.get('mst');
 if(panel==='mst'&&/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(requestedMst||''))nextParams.set('mst',requestedMst);
 const next=base+(nextParams.toString()?'?'+nextParams:'');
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
