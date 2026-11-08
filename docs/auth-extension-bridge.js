/* AutoTax 1.2.4.g: Web, PWA and Chrome Add-on share one authenticated session.
 * The Android WebView keeps its own isolated app data (never bridged). */
(()=>{
'use strict';
if(window.__AutoTaxExtensionAuthBridge)return;
window.__AutoTaxExtensionAuthBridge=true;
const BASE='https://ucqqjdsoyvvaxswzbhaw.supabase.co';
const KEY='sb_publishable_7zUjUap6EkHJZ0Gp12vesw_UY-yB7jJ';
const SOURCE='autotax-web-auth-v1',EXT_SOURCE='autotax-extension-auth-v1';
const WEB_AT='autotax_auth_web_sync_at_v1';
const client=window.AutoTaxSharedClient||(window.AutoTaxSharedClient=window.supabase?.createClient(BASE,KEY));
if(!client)return;
let applying=false,resolved=false,lastSent='',stateQueue=Promise.resolve();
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
const post=(type,data={})=>window.postMessage({source:SOURCE,type,...data},location.origin);
function pushState(state,session,syncedAt=Date.now()){
 const at=Math.max(syncedAt,webAt()+1);
 const payload={state,session:state==='signed_in'?compact(session):null,syncedAt:at};
 const fp=JSON.stringify([payload.state,payload.session?.access_token||'',payload.session?.refresh_token||'',at]);
 if(fp===lastSent)return;
 lastSent=fp;setWebAt(at);post('push',payload);
}
async function applyExtensionState(msg){
 const extAt=Number(msg.syncedAt)||0;
 const {data:{session:current}}=await client.auth.getSession();
 // Explicit user login takes precedence over an extension state arriving
 // during the password verification request.
 if(window.__autotaxLoginBusy){finish();return}
 const at=webAt();
 if(extAt<=at){
  // Two-way last-action-wins: relay the more recent Web session to Add-on.
  if(extAt<at)pushState(current?'signed_in':'signed_out',current);
  else if(extAt===0&&current)pushState('signed_in',current);
  finish();return;
 }
 if(msg.state==='signed_in'&&validSession(msg.session)){
  // Ignore an identical token; avoid repeated SIGNED_IN events and refresh loops.
  if(!current||current.user.id!==msg.session.user.id||current.access_token!==msg.session.access_token){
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
  // First-install bootstrap and explicit Add-on logout both revoke the local
  // browser session; Supabase propagates it to Web/PWA tabs of this origin.
  if(extAt<=webAt()){finish();return}
  if(current){
   applying=true;
   try{await client.auth.signOut({scope:'local'})}finally{applying=false}
  }
  setWebAt(Math.max(extAt,webAt()));
 }
 finish();
}
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const msg=event.data;
 if(!msg||msg.source!==EXT_SOURCE||msg.type!=='state')return;
 stateQueue=stateQueue.then(()=>applyExtensionState(msg)).catch(error=>{
  console.warn('AutoTax: chưa đồng bộ được phiên từ Add-on:',error?.message||error);
  finish();
 });
});
client.auth.onAuthStateChange((event,session)=>{
 queueMicrotask(()=>{
  if(applying)return;
  if(['SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'].includes(event)&&session)
   pushState('signed_in',session);
  else if(event==='SIGNED_OUT')pushState('signed_out',null);
 });
});
// Publish only explicit sign-in/out changes, not an initial snapshot that could
// overwrite a newer Add-on logout while the page is still starting.
post('pull');
setTimeout(finish,300);
})();
