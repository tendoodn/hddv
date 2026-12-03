/* AutoTax 1.2.4.g: Web, PWA and Chrome Add-on share one authenticated session.
 * The Android WebView keeps its own isolated app data (never bridged). */
(()=>{
'use strict';
if(window.__AutoTaxExtensionAuthBridge||window.__autotaxSigninForwarding)return;
window.__AutoTaxExtensionAuthBridge=true;
const CONTRACT=window.AutoTaxContract;
const BASE=CONTRACT?.supabase?.url||'https://lggtdlxztweyyzdcjkbg.supabase.co';
const KEY=CONTRACT?.supabase.publishableKey||'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const SOURCE=CONTRACT?.auth?.webSource||'autotax-web-auth-v1';
const EXT_SOURCE=CONTRACT?.auth.addonSource||'autotax-extension-auth-v1';
const WEB_AT=CONTRACT?.auth.webAtKey||'autotax_auth_web_sync_at_v1';
const EXT_LOGOUT_SEEN=CONTRACT?.auth.logoutSeenKey||'autotax_ext_logout_seen_v12415';
const WEB_LOGOUT_FENCE=CONTRACT?.auth.webLogoutFenceKey||'autotax_web_logout_fence_v12415';
async function authFetch(input,options={}){
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,BASE);
 const method=options.method||input?.method||'GET';
 const interactiveRead=method==='GET'&&url.pathname==='/auth/v1/user';
 const passwordGrant=method==='POST'&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password';
 if(url.origin!==BASE||!(interactiveRead||passwordGrant))return fetch(input,options);
 const controller=new AbortController();
 const external=options.signal;
 const abort=()=>controller.abort();
 if(external?.aborted)abort();else external?.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(abort,8000);
 try{return await fetch(input,{...options,signal:controller.signal})}
 finally{clearTimeout(timeout);external?.removeEventListener('abort',abort)}
}
// Scope SDK refresh locks to the saved session. A newly verified login does
// not wait for a suspended Web tab or PWA that is holding the previous lock.
const lock=window.navigator.locks&&window.supabase?.navigatorLock;
const readLockScope=name=>{
 try{
  const scope=JSON.parse(localStorage.getItem(name.slice(5)))?.autotax_lock_scope;
  if(typeof scope==='string'&&/^[a-f0-9-]{36}$/.test(scope))return 'autotax-session-'+scope;
 }catch{}
 return 'autotax-handoff-v2';
};
const authOptions=lock?{lock:async(name,timeout,operation)=>{
 const changedScope=Symbol();
 while(true){
  const scope=readLockScope(name);
  const result=await lock(name+':'+scope,timeout,()=>
   readLockScope(name)===scope?operation():changedScope);
  if(result!==changedScope)return result;
 }
}}:{};
const client=window.AutoTaxSharedClient||(window.AutoTaxSharedClient=window.supabase?.createClient(BASE,KEY,{
 auth:authOptions,global:{fetch:authFetch}
}));
if(!client)return;
let applying=false,resolved=false,extensionState=null,extensionAuthority=null,lastSent='',lastObservedToken='',stateQueue=Promise.resolve();
let resolveReady;
window.AutoTaxAuthBridgeReady=new Promise(resolve=>{resolveReady=resolve});
const finish=()=>{if(resolved)return;resolved=true;resolveReady?.()};
const validSession=s=>!!(s&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'&&s.user?.id);
const compact=s=>validSession(s)?{
 access_token:s.access_token,refresh_token:s.refresh_token,token_type:s.token_type||'bearer',
 expires_in:Number(s.expires_in||0)||undefined,expires_at:Number(s.expires_at||0)||undefined,user:s.user
}:null;
const sessionFingerprint=s=>JSON.stringify([s?.user?.id||'',s?.access_token||'',s?.refresh_token||'']);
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
const LOGIN_AT='autotax_auth_explicit_login_at_v1';
const action=()=>{try{return localStorage.getItem(ACTION_KEY)||''}catch{return ''}};
const noteAction=()=>{try{localStorage.setItem(ACTION_KEY,crypto.randomUUID())}catch{}};
const lastLoginAt=()=>{try{return Number(localStorage.getItem(LOGIN_AT))||0}catch{return 0}};
const readSession=async()=>{
 try{return JSON.parse(await client.auth.storage.getItem(client.auth.storageKey))}
 catch{return null}
};
const sameTokens=(a,b)=>!a&&!b||!!a&&!!b&&a.user?.id===b.user?.id&&
 a.access_token===b.access_token&&a.refresh_token===b.refresh_token;
const changed=()=>new window.supabase.AuthRetryableFetchError('Phiên AutoTax đã thay đổi. Vui lòng thử lại.',0);
const auth=client.auth;
// Serialize only SDK storage writes across session generations. Network
// refresh and credential verification run before entering this lock.
const writeSession=operation=>lock?
 lock('lock:'+auth.storageKey+':autotax-write-v1',4000,operation):operation();
if(typeof auth._callRefreshToken==='function'&&typeof auth._refreshAccessToken==='function'){
 auth._callRefreshToken=async refreshToken=>{
  const epoch=action(),current=await readSession();
  if(!validSession(current)||current.refresh_token!==refreshToken)return {session:null,error:changed()};
  const {data,error}=await auth._refreshAccessToken(refreshToken);
  const result=await writeSession(async()=>{
   const latest=await readSession();
   if(action()!==epoch||!sameTokens(current,latest))return {session:null,error:changed()};
   if(error){
    if(error.name!=='AuthRetryableFetchError')await auth._removeSession();
    return {session:null,error};
   }
   const renewed=data?.session;
   if(!validSession(renewed)||renewed.user.id!==current.user.id)return {session:null,error:changed()};
   const session=current.autotax_lock_scope?
    {...renewed,autotax_lock_scope:current.autotax_lock_scope}:renewed;
   await auth._saveSession(session);
   return {session,error:null};
  });
  if(result.session&&action()===epoch)await auth._notifyAllSubscribers('TOKEN_REFRESHED',result.session);
  return result;
 };
}
const proofClient=()=>window.supabase.createClient(BASE,KEY,{auth:{
 storageKey:'autotax-signin-proof-'+crypto.randomUUID(),persistSession:false,
 autoRefreshToken:false,detectSessionInUrl:false
},global:{fetch:authFetch}});
window.AutoTaxFreshLogin=Object.freeze({
 generation:action,
 async isCurrent(session){return sameTokens(session,await readSession())},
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
  const persist=async()=>{
   const current=await readSession();
   if(action()!==ticket.epoch||current&&!sameTokens(current,ticket.prior))throw denied();
   const peerOwner=extensionState?.state==='signed_in'&&extensionState.session?.user?.id;
   if(peerOwner&&peerOwner!==verified.data.user.id)
    throw Error('AutoTax đang dùng tài khoản khác trên Add-on. Hãy đăng xuất trước khi đổi tài khoản.');
   const fresh={...session,user:verified.data.user};
   if(!Number.isFinite(fresh.expires_at)||fresh.expires_at*1000<=Date.now())throw denied();
   if(lock)fresh.autotax_lock_scope=crypto.randomUUID();
   noteAction();
   const committedAction=action();
   await auth._saveSession(fresh);
   return {fresh,committedAction};
  };
  const save=async()=>{
   if(lock)return writeSession(persist);
   let timer;
   try{
    await Promise.race([auth.initializePromise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new DOMException('', 'AbortError')),4000)})]);
   }finally{clearTimeout(timer)}
   return auth._acquireLock(4000,persist);
  };
  const {fresh,committedAction}=await save();
  if(action()!==committedAction)throw denied();
  await auth._notifyAllSubscribers('SIGNED_IN',fresh);
  if(action()!==committedAction)throw denied();
  return fresh;
 }
});
const post=(type,data={})=>window.postMessage({source:SOURCE,type,...data},location.origin);
const validAuthority=value=>value?.version===1&&!value.invalid&&typeof value.epoch==='string'&&
 value.epoch.length>0&&value.epoch.length<=160&&Number.isSafeInteger(value.revision)&&value.revision>0;
function pushAccountAction(payload,ownerId){
 const authority=extensionAuthority,logout=payload.explicitLogout===true;
 const requestId=crypto.randomUUID();
 const active=authority?.active===true;
 if(active&&(!validAuthority(authority)||
    (authority.state==='signed_in'&&authority.ownerId!==ownerId)||
    (logout&&authority.state!=='signed_in')))return Promise.resolve(false);
 if(!active&&extensionState?.session?.user?.id&&extensionState.session.user.id!==ownerId)return Promise.resolve(false);
 const message={...payload,requestId};
 if(active){
  message.userId=ownerId;
  message.p0={version:1,epoch:authority.epoch,baseRevision:authority.revision,actionId:requestId};
 }
 if(!logout||!extensionState){post('push',message);return Promise.resolve(false)}
 return new Promise(resolve=>{
  const done=ok=>{clearTimeout(timeout);window.removeEventListener('message',onReply);resolve(ok)};
  const onReply=event=>{
   if(event.source!==window||event.origin!==location.origin||event.data?.source!==EXT_SOURCE)return;
   const reply=event.data;
   if(active&&reply.type==='p0-ack'&&reply.actionId===requestId){
    const result=reply.authority;
    done(['applied','duplicate'].includes(reply.status)&&validAuthority(result)&&
     result.state==='signed_out'&&result.epoch!==authority.epoch&&result.revision>authority.revision);
   }
   if(!active&&reply.type==='auth-ack'&&reply.requestId===requestId)done(reply.ok===true);
  };
  const timeout=setTimeout(()=>done(false),1800);
  window.addEventListener('message',onReply);
  post('push',message);
 });
}
window.AutoTaxAuthBridgeExplicitLogin=session=>{
 if(!validSession(session))return;
 // The Web login form confirmed real credentials, not a focus/refresh event.
 noteAction();setLogoutFence(false);
 lastObservedToken=session.access_token;
 lastSent=sessionFingerprint(session);
 const at=Math.max(Date.now(),webAt()+1);
 setWebAt(at);
 try{localStorage.setItem(LOGIN_AT,String(at))}catch{}
 void pushAccountAction({state:'signed_in',session:compact(session),syncedAt:at,explicitLogin:true},session.user.id);
};
function revokeSession(session){
 if(!validSession(session))return;
 void fetch(new URL('/auth/v1/logout?scope=local',BASE),{
  method:'POST',keepalive:true,credentials:'omit',
  headers:{apikey:KEY,Authorization:'Bearer '+session.access_token}
 }).then(response=>{
  if(!response.ok&&![401,403,404].includes(response.status))console.warn('AutoTax logout HTTP',response.status);
 }).catch(error=>console.warn('AutoTax logout:',error?.message||error));
}
window.AutoTaxSignOut=async()=>{
 const at=Math.max(Date.now(),webAt()+1,Number(extensionState?.syncedAt||0)+1);
 noteAction();setLogoutFence(true,at);setWebAt(at);lastObservedToken='';lastSent='';
 const epoch=action(),session=await readSession();
 if(action()!==epoch)return;
 const relay=session?.user?.id?pushAccountAction({state:'signed_out',session:null,
  syncedAt:at,explicitLogout:true},session.user.id):Promise.resolve(false);
 revokeSession(session);
 await writeSession(async()=>{
  if(action()===epoch)await auth._removeSession();
 });
 await relay;
};

function pushState(state,session,syncedAt=Date.now()){
 if(extensionAuthority?.active===true||logoutFenced())return;
 const at=Math.max(syncedAt,webAt()+1);
 const payload={state,session:compact(session),syncedAt:at};
 const fp=sessionFingerprint(payload.session);
 if(fp===lastSent)return;
 lastSent=fp;setWebAt(at);post('push',payload);
}
async function applyExtensionState(msg,epoch){
 if(action()!==epoch){finish();return}
 const extAt=Number(msg.syncedAt)||0;
 const current=await readSession();
 // Explicit user login takes precedence over an extension state arriving
 // during the password verification request.
 if(window.__autotaxLoginBusy||action()!==epoch){finish();return}
 // A click on Add-on "Đăng xuất" beats all old Web tokens and timestamps.
 // Apply it once, across every Web tab, even if webAt was artificially newer.
 const authoritativeLogout=msg.state==='signed_out'&&msg.explicitLogout===true&&
  ['extension','web'].includes(msg.authSource);
 if(authoritativeLogout&&extAt<=lastLoginAt()){finish();return}
 if(authoritativeLogout&&(extAt>seenExtensionLogout()||(logoutFenced()&&!!current))){
  await writeSession(async()=>{
   if(action()!==epoch)return;
   noteAction();setLogoutFence(true,extAt);
   setWebAt(Math.max(extAt,webAt()));
   lastObservedToken='';
   applying=true;
   try{
    const latest=await readSession();
    if(latest){revokeSession(latest);await auth._removeSession()}
   }finally{applying=false}
  });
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
  if(extAt<=Math.max(lastLoginAt(),seenExtensionLogout())){finish();return}
  if(msg.authority?.active&&(!validAuthority(msg.authority)||msg.authority.ownerId!==msg.session.user.id)){
   finish();return;
  }
  if(validSession(current)&&current.user.id!==msg.session.user.id){finish();return}
  if(sameTokens(current,msg.session)&&!logoutFenced()){finish();return}
  applying=true;
  try{
   const ticket=await window.AutoTaxFreshLogin.begin();
   if(ticket.epoch!==epoch||window.__autotaxLoginBusy){finish();return}
   const session=await window.AutoTaxFreshLogin.commit(ticket,msg.session);
   setLogoutFence(false);
   lastObservedToken=session.access_token;
   setWebAt(Math.max(extAt,webAt()));
   try{localStorage.setItem(LOGIN_AT,String(extAt))}catch{}
  }finally{applying=false}
  finish();return;
 }
 if(current&&sameTokens(current,msg.session)){finish();return}
 const at=webAt();
 if(extAt<=at){
  // Two-way last-action-wins: relay the more recent Web session to Add-on.
  if(extAt<at&&current)pushState('signed_in',current);
  else if(extAt===0&&current)pushState('signed_in',current);
  finish();return;
 }
 if(msg.state==='signed_in'&&validSession(msg.session)){
  if(logoutFenced()){finish();return}
  if(msg.authority?.active&&current){finish();return}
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
   try{revokeSession(current);await auth._removeSession()}finally{applying=false}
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
 if(msg.type==='p0-authority'){extensionAuthority=msg.authority;return}
 if(msg.type==='mst-state'){void receiveMstState(msg).catch(()=>{});return}
 if(msg.type!=='state')return;
 extensionState=msg;
 extensionAuthority=msg.authority||null;
 const epoch=action();
 stateQueue=stateQueue.then(()=>applyExtensionState(msg,epoch)).catch(error=>{
  console.warn('AutoTax: chưa đồng bộ được phiên từ Add-on:',error?.message||error);
  finish();
 });
});
client.auth.onAuthStateChange((event,session)=>{
 const epoch=action();
 setTimeout(()=>{
  if(action()!==epoch)return;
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
   // Explicit logout was already sent with its original action timestamp.
  }
 });
});
// Publish only explicit sign-in/out changes, not an initial snapshot that could
// overwrite a newer Add-on logout while the page is still starting.
post('pull');
setTimeout(finish,300);
})();
