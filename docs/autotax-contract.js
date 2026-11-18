/* AutoTax shared release/auth/MST contract.
 * Generated identically for Web, Lite, PWA, Account, Admin, Chrome Add-on.
 * Keep storage keys stable when changing the release version.
 */
(()=>{'use strict';
 if(globalThis.AutoTaxContract)return;
 const VERSION='1.2.30.4.12';
 const supabase=Object.freeze({
  url:'https://lggtdlxztweyyzdcjkbg.supabase.co',
  publishableKey:'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn'
 });
 const auth=Object.freeze({
  sessionKey:'autotax_license_session_v1',
  syncKey:'autotax_auth_sync_v1',
  manualLogoutKey:'autotax_extension_explicit_logout_v12412',
  mstSyncKey:'autotax_selected_mst_sync_v124g',
  webSource:'autotax-web-auth-v1',
  addonSource:'autotax-extension-auth-v1',
  webAtKey:'autotax_auth_web_sync_at_v1',
  logoutSeenKey:'autotax_ext_logout_seen_v12415',
  webLogoutFenceKey:'autotax_web_logout_fence_v12415'
 });
 const mst=Object.freeze({
  normalize(value){return String(value||'').replace(/\D/g,'')},
  valid(value){return /^(?:\d{10}|\d{12}|\d{13})$/.test(String(value||''))}
 });
 const paths=Object.freeze({
  products:'https://seller-v3.tendoo.vn/products-v2',
  uploadHistory:'https://seller-v3.tendoo.vn/setting/upload-management'
 });
 function createCiphertextRowCache({ttlMs=5000,maxItems=64}={}){
  const entries=new Map();
  const invalidate=()=>entries.clear();
  async function get(key,loader){
   if(typeof key!=='string'||!key||typeof loader!=='function')
    throw TypeError('Cache chỉ nhận khóa và bộ đọc hợp lệ.');
   const now=Date.now(),hit=entries.get(key);
   if(hit&&(hit.pending||hit.expiresAt>now))return hit.pending||hit.value;
   if(entries.size>=maxItems)entries.clear();
   const entry={pending:null,expiresAt:0,value:null};
   const pending=Promise.resolve().then(loader);
   entry.pending=pending;entries.set(key,entry);
   try{
    const rows=await pending;
    if(entries.get(key)===entry){
     entry.value=rows;entry.expiresAt=Date.now()+ttlMs;entry.pending=null;
    }
    return rows;
   }catch(error){
    if(entries.get(key)===entry)entries.delete(key);
    throw error;
   }
  }
  return Object.freeze({get,invalidate});
 }
 globalThis.AutoTaxContract=Object.freeze({
  version:VERSION,
  protocolRevision:1,
  supabase,auth,mst,paths,createCiphertextRowCache
 });
})();