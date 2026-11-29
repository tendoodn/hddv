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
  if(!cachedToken){signIn();return}
  // Never authorize a cached identity. Only the SDK session releases the gate.
  // Show a small neutral startup state, not a failure screen or timed logout.
  const recoveryId='atWorkspaceSessionRecovery';
  function clearRecovery(){document.getElementById(recoveryId)?.remove()}
  function showRecovery(){
   if(!document.documentElement.classList.contains('autotax-auth-gated')||!document.body||document.getElementById(recoveryId))return;
   const box=document.createElement('section');box.id=recoveryId;box.setAttribute('role','status');
   box.style.cssText='position:fixed;inset:0;z-index:2147483000;display:grid;place-content:center;justify-items:center;gap:12px;padding:24px;background:var(--at-bg,#f5f7fa);color:var(--at-ink,#19232d);text-align:center;font:15px system-ui';
   const brand=document.createElement('strong');brand.textContent='AutoTax';
   const title=document.createElement('span');title.textContent='Đang khôi phục phiên…';
   const retry=document.createElement('button');retry.type='button';retry.textContent='Tải lại';retry.hidden=true;
   retry.addEventListener('click',()=>location.reload());
   box.append(brand,title,retry);document.body.append(box);
   setTimeout(()=>{if(box.isConnected)retry.hidden=false},12000);
  }
  const checkGate=()=>{if(document.documentElement.classList.contains('autotax-auth-gated'))showRecovery();else clearRecovery()};
  new MutationObserver(checkGate).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  if(document.body)checkGate();else document.addEventListener('DOMContentLoaded',checkGate,{once:true});
  window.addEventListener('pageshow',checkGate);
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