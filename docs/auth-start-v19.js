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
  // A cached token never grants access. On slow/offline startup keep the gate
  // closed, but provide recovery instead of an automatic redirect/login loop.
  let timer;
  const recoveryId='atWorkspaceSessionRecovery';
  function clearRecovery(){clearTimeout(timer);timer=null;document.getElementById(recoveryId)?.remove()}
  function showRecovery(){
   if(!document.documentElement.classList.contains('autotax-auth-gated')||!document.body)return;
   if(document.getElementById(recoveryId))return;
   const box=document.createElement('section');box.id=recoveryId;box.setAttribute('role','status');
   box.style.cssText='position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;padding:24px;background:#f5f7fa;color:#19232d;text-align:center;font:16px system-ui';
   const title=document.createElement('strong');title.textContent='Chưa kết nối được AutoTax';
   const info=document.createElement('p');info.textContent='Kiểm tra mạng rồi thử lại. Dữ liệu hóa đơn và phiên lưu trên thiết bị không bị xóa.';
   const retry=document.createElement('button');retry.type='button';retry.textContent='Thử lại';retry.addEventListener('click',()=>location.reload());
   const login=document.createElement('button');login.type='button';login.textContent='Mở trang đăng nhập';login.addEventListener('click',()=>signIn(true));
   box.append(title,info,retry,login);document.body.append(box);
  }
  function checkGate(){
   if(!document.documentElement.classList.contains('autotax-auth-gated')){clearRecovery();return}
   if(!timer)timer=setTimeout(()=>{timer=null;showRecovery()},10000);
  }
  const watch=new MutationObserver(checkGate);
  watch.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  document.addEventListener('DOMContentLoaded',checkGate,{once:true});
  window.addEventListener('pageshow',checkGate);
  checkGate();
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