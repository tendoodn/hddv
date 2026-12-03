/* AutoTax 1.2.4.g: Web, PWA and Chrome Add-on share one authenticated session.
 * The Android WebView keeps its own isolated app data (never bridged). */
(()=>{
'use strict';
if(window.__AutoTaxExtensionAuthBridge)return;
window.__AutoTaxExtensionAuthBridge=true;
const CONTRACT=window.AutoTaxContract;
const BASE=CONTRACT?.supabase?.url||'https://lggtdlxztweyyzdcjkbg.supabase.co';
const KEY=CONTRACT?.supabase.publishableKey||'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const SOURCE=CONTRACT?.auth?.webSource||'autotax-web-auth-v1';
const EXT_SOURCE=CONTRACT?.auth.addonSource||'autotax-extension-auth-v1';
const WEB_AT=CONTRACT?.auth.webAtKey||'autotax_auth_web_sync_at_v1';
const EXT_LOGOUT_SEEN=CONTRACT?.auth.logoutSeenKey||'autotax_ext_logout_seen_v12415';
const WEB_LOGOUT_FENCE=CONTRACT?.auth.webLogoutFenceKey||'autotax_web_logout_fence_v12415';
const client=window.AutoTaxSharedClient||(window.AutoTaxSharedClient=window.supabase?.createClient(BASE,KEY));
if(!client)return;
let applying=false,resolved=false,lastSent='',lastObservedToken='',stateQueue=Promise.resolve();
let resolveReady;
window.AutoTaxAuthBridgeReady=new Promise(resolve=>{resolveReady=resolve});
const finish=()=>{if(resolved)return;resolved=true;resolveReady?.()};
const validSession=s=>!!(s&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'&&s.user?.id);
const compact=s=>validSession(s)?{
 access_token:s.access_token,refresh_token:s.refresh_token,token_type:s.token_type||'bearer',
 expires_in:Number(s.expires_in||0)||undefined,expires_at:Number(s.expires_at||0)||undefined,user:s.user
}:null;
const webAt=()=>{try{return Number(localStorage.getItem(WEB_AT)||0)||0}catch{return 0}};
const setWebAt=value=>{try{localStorage.setItem(WEB_AT,String(value))}catch{}};
const seenExtensionLogout=()=>{try{return Number(localStorage.getItem(EXT_LOGOUT_SEEN)||0)||0}catch{return 0}};
const logoutFenced=()=>{try{return localStorage.getItem(WEB_LOGOUT_FENCE)==='1'}catch{return false}};
const setLogoutFence=(on,at=0)=>{
 try{
  if(on){localStorage.setItem(WEB_LOGOUT_FENCE,'1');
   if(at>seenExtensionLogout())localStorage.setItem(EXT_LOGOUT_SEEN,String(at));
  }else localStorage.removeItem(WEB_LOGOUT_FENCE);
 }catch{}
};
// The SDK storage lock serializes ordinary refresh, while password and OTP
// grants can complete independently. Do not let an in-flight refresh write
// or remove a credential that has changed while the request was outstanding.
const ACTION_KEY='autotax_auth_action_v1';
const action=()=>{try{return localStorage.getItem(ACTION_KEY)||''}catch{return ''}};
const noteAction=()=>{try{localStorage.setItem(ACTION_KEY,crypto.randomUUID())}catch{}};
const readSession=async()=>{
 try{return JSON.parse(await client.auth.storage.getItem(client.auth.storageKey))}
 catch{return null}
};
const sameTokens=(a,b)=>!a&&!b||!!a&&!!b&&a.user?.id===b.user?.id&&
 a.access_token===b.access_token&&a.refresh_token===b.refresh_token;
const changed=()=>new window.supabase.AuthRetryableFetchError('Phiên AutoTax đã thay đổi. Vui lòng thử lại.',0);
const auth=client.auth;
if(typeof auth._callRefreshToken==='function'&&typeof auth._refreshAccessToken==='function'){
 auth._callRefreshToken=async refreshToken=>{
  const epoch=action(),current=await readSession();
  if(!validSession(current)||current.refresh_token!==refreshToken)return {session:null,error:changed()};
  const {data,error}=await auth._refreshAccessToken(refreshToken);
  const latest=await readSession();
  if(action()!==epoch||!sameTokens(current,latest))return {session:null,error:changed()};
  if(error){
   if(error.name!=='AuthRetryableFetchError')await auth._removeSession();
   return {session:null,error};
  }
  const renewed=data?.session;
  if(!validSession(renewed)||renewed.user.id!==current.user.id)return {session:null,error:changed()};
  await auth._saveSession(renewed);
  await auth._notifyAllSubscribers('TOKEN_REFRESHED',renewed);
  return {session:renewed,error:null};
 };
}
const proofClient=()=>window.supabase.createClient(BASE,KEY,{auth:{
 storageKey:'autotax-signin-proof-'+crypto.randomUUID(),persistSession:false,
 autoRefreshToken:false,detectSessionInUrl:false
}});
window.AutoTaxFreshLogin=Object.freeze({
 async begin(){
  const epoch=action(),prior=await readSession();
  return {epoch,prior,client:proofClient()};
 },
 verify(session){return proofClient().auth.getUser(session.access_token);},
 async commit(ticket,session){
  const denied=()=>Error('Phiên AutoTax đã thay đổi. Vui lòng đăng nhập lại.');
  if(!validSession(session)||action()!==ticket.epoch)throw denied();
  const verified=await ticket.client.auth.getUser(session.access_token);
  if(verified.error)throw verified.error;
  if(verified.data?.user?.id!==session.user.id)throw denied();
  await auth.initializePromise;
  return auth._acquireLock(-1,async()=>{
   const current=await readSession();
   if(action()!==ticket.epoch||current&&!sameTokens(current,ticket.prior))throw denied();
   const fresh={...session,user:verified.data.user};
   if(!Number.isFinite(fresh.expires_at)||fresh.expires_at*1000<=Date.now())throw denied();
   noteAction();
   await auth._saveSession(fresh);
   await auth._notifyAllSubscribers('SIGNED_IN',fresh);
   return fresh;
  });
 }
});
window.AutoTaxAuthBridgeExplicitLogin=session=>{
 if(!validSession(session))return;
 // The Web login form confirmed real credentials, not a focus/refresh event.
 noteAction();setLogoutFence(false);
 lastObservedToken=session.access_token;
 pushState('signed_in',session,Date.now(),true);
};
const post=(type,data={})=>window.postMessage({source:SOURCE,type,...data},location.origin);
window.AutoTaxAuthBridgeExplicitLogout=()=>{
 const at=Math.max(Date.now(),webAt()+1);
 noteAction();setLogoutFence(true,at);setWebAt(at);lastObservedToken='';
 const requestId=crypto.randomUUID();
 return new Promise(resolve=>{
  let settled=false;
  const finishAck=ok=>{if(settled)return;settled=true;clearTimeout(timeout);
   window.removeEventListener('message',onReply);resolve(ok)};
  const onReply=event=>{
   if(event.source!==window||event.origin!==location.origin)return;
   if(event.data?.source===EXT_SOURCE&&event.data?.type==='auth-ack'&&
      event.data.requestId===requestId)finishAck(event.data.ok===true);
  };
  const timeout=setTimeout(()=>finishAck(false),1800);
  window.addEventListener('message',onReply);
  post('push',{state:'signed_out',session:null,syncedAt:at,
   explicitLogout:true,requestId});
 });
};

function pushState(state,session,syncedAt=Date.now(),explicitLogin=false,explicitLogout=false){
 if(state==='signed_in'&&logoutFenced()&&!explicitLogin)return;
 const at=Math.max(syncedAt,webAt()+1);
 const payload={state,session:state==='signed_in'?compact(session):null,syncedAt:at,
  ...(explicitLogin?{explicitLogin:true}:{}),...(explicitLogout?{explicitLogout:true}:{})};
 const fp=JSON.stringify([payload.state,payload.session?.access_token||'',payload.session?.refresh_token||'',at,explicitLogin,explicitLogout]);
 if(fp===lastSent)return;
 lastSent=fp;setWebAt(at);post('push',payload);
}
async function applyExtensionState(msg){
 const extAt=Number(msg.syncedAt)||0;
 const {data:{session:current}}=await client.auth.getSession();
 // Explicit user login takes precedence over an extension state arriving
 // during the password verification request.
 if(window.__autotaxLoginBusy){finish();return}
 // A click on Add-on "Đăng xuất" beats all old Web tokens and timestamps.
 // Apply it once, across every Web tab, even if webAt was artificially newer.
 const authoritativeLogout=msg.state==='signed_out'&&msg.explicitLogout===true&&
  ['extension','web'].includes(msg.authSource);
 if(authoritativeLogout&&(extAt>seenExtensionLogout()||(logoutFenced()&&!!current))){
  noteAction();setLogoutFence(true,extAt);
  setWebAt(Math.max(extAt,webAt()));
  lastObservedToken='';
  applying=true;
  try{
   if(current)await client.auth.signOut({scope:'local'});
  }finally{applying=false}
  finish();return;
 }
 // A passive or uninitialized Add-on snapshot must never sign the Web out.
 // Only a deliberate user logout from the Add-on is authoritative here.
 if(msg.state==='unknown'||(msg.state==='signed_out'&&
    !['extension','web'].includes(msg.authSource))){
  if(current)pushState('signed_in',current,Math.max(Date.now(),extAt+1));
  finish();return;
 }
 // Initial extension install is not a user logout: let the active Web
 // account seed the extension instead of signing Web out.
 if((msg.initialInstall===true||msg.state==='unknown')&&current){
  pushState('signed_in',current,Math.max(Date.now(),extAt+1));finish();return;
 }
 // A confirmed login in the Add-on wins over a previously cached Web
 // account. A silent token refresh is not a user account switch.
 if(msg.state==='signed_in'&&msg.authSource==='extension'&&
    msg.explicitLogin===true&&validSession(msg.session)){
  setLogoutFence(false);
  applying=true;
  try{
   if(!current||current.user.id!==msg.session.user.id||
      current.access_token!==msg.session.access_token){
    const {error}=await client.auth.setSession({
     access_token:msg.session.access_token,refresh_token:msg.session.refresh_token
    });
    if(error)throw error;
   }
  }finally{applying=false}
  lastObservedToken=msg.session.access_token;
  setWebAt(Math.max(extAt,webAt()));
  finish();return;
 }
 const at=webAt();
 if(extAt<=at){
  // Two-way last-action-wins: relay the more recent Web session to Add-on.
  if(extAt<at&&current)pushState('signed_in',current);
  else if(extAt===0&&current)pushState('signed_in',current);
  finish();return;
 }
 if(msg.state==='signed_in'&&validSession(msg.session)){
  if(logoutFenced()){finish();return}
  // Ignore an identical token; avoid repeated SIGNED_IN events and refresh loops.
  if(!current||current.user.id!==msg.session.user.id){
   if(extAt<=webAt()){finish();return}
   applying=true;
   try{
    const {error}=await client.auth.setSession({
     access_token:msg.session.access_token,refresh_token:msg.session.refresh_token
    });
    if(error)throw error;
   }finally{applying=false}
  }
  setWebAt(Math.max(extAt,webAt()));
 }else if(msg.state==='signed_out'){
  // Passive Add-on snapshots must not terminate a live Web session.
  if(msg.explicitLogout!==true){finish();return}
  // Only explicit user logout can revoke the Web session.
  if(extAt<=webAt()){finish();return}
  if(current){
   applying=true;
   try{await client.auth.signOut({scope:'local'})}finally{applying=false}
  }
  setWebAt(Math.max(extAt,webAt()));
 }
 finish();
}
const MST_AT_PREFIX='autotax_mst_web_sync_at_v124g:';
const normalizeMst=value=>String(value||'').replace(/\D/g,'');
const validMst=mst=>/^(?:\d{10}|\d{12}|\d{13})$/.test(mst);
const mstAt=user=>{try{return Number(localStorage.getItem(MST_AT_PREFIX+user)||0)||0}catch{return 0}};
const setMstAt=(user,at)=>{try{localStorage.setItem(MST_AT_PREFIX+user,String(at))}catch{}};
const selectedWebMst=()=>normalizeMst(document.getElementById('mstFree')?.value||
 document.getElementById('mst')?.value||'');
let pendingMst=null;
function sendWebMst(user,mst,at=Math.max(Date.now(),mstAt(user)+1)){
 if(!user||!validMst(mst))return;
 setMstAt(user,at);
 post('mst-push',{userId:user,mst,syncedAt:at});
}
function applyPendingMst(userId){
 const item=pendingMst;
 if(!item||item.userId!==userId)return;
 const localAt=mstAt(userId),current=selectedWebMst();
 if(item.syncedAt>localAt){
  setMstAt(userId,item.syncedAt);
  document.dispatchEvent(new CustomEvent('autotax-sync-selected-mst',{detail:item}));
 }else if(validMst(current)&&localAt>item.syncedAt){
  sendWebMst(userId,current);
 }
 pendingMst=null;
}
document.addEventListener('autotax-web-user-ready',event=>{
 if(event.detail?.userId)applyPendingMst(event.detail.userId);
});
document.addEventListener('autotax-web-mst-selected',event=>{
 const {userId,mst}=event.detail||{};
 if(userId&&validMst(mst))sendWebMst(userId,mst);
});
async function receiveMstState(msg){
 const mst=normalizeMst(msg.mst),userId=String(msg.userId||'');
 if(!validMst(mst)||!/^[0-9a-f-]{36}$/i.test(userId))return;
 const {data:{session}}=await client.auth.getSession();
 if(session?.user?.id!==userId)return;
 pendingMst={userId,mst,syncedAt:Number(msg.syncedAt)||0};
 // The vault also checks its owner ID; replay after the account picker loads.
 if(window.GdtVault?.getOwner?.()===userId)applyPendingMst(userId);
}
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const msg=event.data;
 if(!msg||msg.source!==EXT_SOURCE)return;
 if(msg.type==='mst-state'){void receiveMstState(msg).catch(()=>{});return}
 if(msg.type!=='state')return;
 stateQueue=stateQueue.then(()=>applyExtensionState(msg)).catch(error=>{
  console.warn('AutoTax: chưa đồng bộ được phiên từ Add-on:',error?.message||error);
  finish();
 });
});
client.auth.onAuthStateChange((event,session)=>{
 setTimeout(()=>{
  if(event==='INITIAL_SESSION'){lastObservedToken=session?.access_token||'';return}
  if(applying)return;
  if(['SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'].includes(event)&&session){
   if(logoutFenced())return;
   // Supabase also emits SIGNED_IN on tab focus. A focus event is NOT
   // a fresh login and must not override a newer Add-on logout.
   if(event==='SIGNED_IN'&&lastObservedToken===session.access_token)return;
   lastObservedToken=session.access_token;
   pushState('signed_in',session);
  }else if(event==='SIGNED_OUT'){
   lastObservedToken='';
   // A failed refresh can also emit SIGNED_OUT. Only manual Web logout
   // propagates the durable sign-out fence to Add-on and other tabs.
   if(logoutFenced())pushState('signed_out',null,Date.now(),false,true);
  }
 });
});
// Publish only explicit sign-in/out changes, not an initial snapshot that could
// overwrite a newer Add-on logout while the page is still starting.
post('pull');
setTimeout(finish,300);
})();
