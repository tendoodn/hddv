/* AutoTax 1.1.8 – account-scoped encrypted MST password sync.
 * The server stores AES-GCM ciphertext ONLY. CryptoKey is non-exportable and
 * cached in this device's IndexedDB; other devices derive it at AutoTax login.
 * The Supabase table uses owner-only RLS; no service keys in clients.
 */
(()=>{
 'use strict';
 const BASE='https://lggtdlxztweyyzdcjkbg.supabase.co/rest/v1/addon_mst_password_v118';
 const APIKEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
 const DB='autotax_cloud_key_v118';
 const VALID=/^(?:\d{10}|\d{12}|\d{13})$/;
 const enc=new TextEncoder(),dec=new TextDecoder();
 const mstOf=v=>String(v||'').replace(/\D/g,'');
 const bytesToBase64=a=>{let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(s)};
 const base64ToBytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 let provider=null,opening=null;
 function db(){
  if(!opening)opening=new Promise((resolve,reject)=>{
   const r=indexedDB.open(DB,1);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('keys'))r.result.createObjectStore('keys')};
   r.onsuccess=()=>resolve(r.result);
   r.onerror=()=>reject(r.error||Error('Không mở được bộ nhớ khóa đồng bộ.'));
  }).catch(e=>{opening=null;throw e});
  return opening;
 }
 async function keyOp(user,action,value){
  const d=await db();
  return new Promise((resolve,reject)=>{
   const tx=d.transaction('keys',action==='get'?'readonly':'readwrite');
   const store=tx.objectStore('keys');
   const req=action==='get'?store.get(user):action==='set'?store.put(value,user):store.delete(user);
   tx.oncomplete=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
   tx.onerror=()=>reject(tx.error);
   tx.onabort=()=>reject(tx.error||Error('Giao dịch khóa MST bị hủy.'));
  });
 }
 async function derive(user,password){
  const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  const salt=enc.encode('AutoTax:cross-device:tax-mst:v118:'+user);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},base,
   {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }
 async function crypt(key,password){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(password)));
  return {iv:bytesToBase64(iv),ciphertext:bytesToBase64(ciphertext),key_version:1};
 }
 async function uncrypt(key,row){
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(row.iv)},
   key,base64ToBytes(row.ciphertext));
  return dec.decode(plain);
 }
 function setAuthProvider(fn){if(typeof fn!=='function')throw TypeError('auth provider');invalidateRowCache();provider=fn}
 async function context(){
  const obj=await provider?.();
  const userId=String(obj?.userId||''),token=String(obj?.token||'');
  if(!/^[0-9a-f-]{36}$/i.test(userId)||!token)throw Error('Vui lòng đăng nhập tài khoản AutoTax.');
  return {userId,token};
 }
 function headers(token){return {apikey:APIKEY,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
 async function cloud(ctx,method,query='',body=null,extra={}){
  const url=BASE+(query?'?'+query:'');
  const r=await fetch(url,{method,cache:'no-store',headers:{...headers(ctx.token),...extra},...(body!==null?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('Không đồng bộ được MST với Supabase (HTTP '+r.status+').');
  // PostgREST upserts with Prefer:return=minimal can return HTTP 201
  // with an empty body, not just HTTP 204. Treat both as success.
  if(method!=='GET')return null;
  return r.json();
 }

 // Shared cache holds owner-RLS ciphertext ONLY, never decrypted credentials.
 // Concurrent callers share one GET even when the optional contract script
 // has not loaded yet (or is omitted by a host such as the test harness).
 const MST_ROW_CACHE_MS=5000;
 function localCiphertextRowCache(){
  const entries=new Map(),maxItems=64;
  return Object.freeze({
   get(cacheKey,loader){
    if(typeof cacheKey!=='string'||!cacheKey||typeof loader!=='function')
     throw TypeError('Invalid MST ciphertext-cache request.');
    const now=Date.now(),hit=entries.get(cacheKey);
    if(hit&&(hit.pending||hit.expiresAt>now))
     return hit.pending||Promise.resolve(hit.value);
    if(entries.size>=maxItems)entries.clear();
    const entry={pending:null,value:null,expiresAt:0};
    const pending=Promise.resolve().then(loader);
    entry.pending=pending;entries.set(cacheKey,entry);
    return pending.then(rows=>{
     if(entries.get(cacheKey)===entry){
      entry.value=rows;entry.expiresAt=Date.now()+MST_ROW_CACHE_MS;entry.pending=null;
     }
     return rows;
    },error=>{
     if(entries.get(cacheKey)===entry)entries.delete(cacheKey);
     throw error;
    });
   },
   invalidate(){entries.clear()}
  });
 }
 const ciphertextCache=globalThis.AutoTaxContract?.createCiphertextRowCache?.({ttlMs:MST_ROW_CACHE_MS})
  ||localCiphertextRowCache();
 const invalidateRowCache=()=>ciphertextCache.invalidate();
 const readCachedRows=(ctx,mst)=>ciphertextCache.get(
  ctx.userId+'|'+mst,()=>getRows(ctx,mst));
 const ownerFilter=(user)=>'user_id=eq.'+encodeURIComponent(user);
 async function getRows(ctx,mst){
  const conditions=ownerFilter(ctx.userId)+(mst?'&mst=eq.'+encodeURIComponent(mst):'');
  return cloud(ctx,'GET',conditions+'&select=mst,iv,ciphertext,key_version,updated_at&order=mst.asc');
 }
 async function requireKey(user){
  const key=await keyOp(user,'get');
  if(!key)throw Error('Kho đồng bộ chưa mở khóa. Hãy đăng nhập AutoTax bằng email và mật khẩu của tài khoản này một lần.');
  return key;
 }
 async function unlock(user,password){
  if(!/^[0-9a-f-]{36}$/i.test(user)||typeof password!=='string'||!password)throw Error('Tài khoản không hợp lệ.');
  const ctx=await context();
  if(ctx.userId!==user)throw Error('Bạn đang đăng nhập tài khoản khác.');
  invalidateRowCache();
  const newKey=await derive(user,password),cached=await keyOp(user,'get');
  const rows=await getRows(ctx);
  if(rows?.length){
   try{await uncrypt(newKey,rows[0]);}
   catch{
    if(cached){
     try{
      await uncrypt(cached,rows[0]);
      // The user has successfully logged in with a newer AutoTax password,
      // but this device still holds the previous non-exportable vault key.
      // Automatically rewrap cloud records with the new account password.
      await rekey(password);
      return {unlocked:true,needsRekey:false,rekeyed:true};
     }catch(e){
      // Retain the old key rather than accidentally destroying recoverable data.
      console.warn('MST vault rekey deferred:',e.message);
      return {unlocked:true,needsRekey:true};
     }
    }
    throw Error('Mật khẩu đồng bộ đã thay đổi, không thể giải mã dữ liệu cũ. Hãy đăng nhập trên thiết bị từng lưu MST để khôi phục và cập nhật khóa.');
   }
  }
  await keyOp(user,'set',newKey);
  invalidateRowCache();
  return {unlocked:true,needsRekey:false};
 }
 async function get(mst){
  const m=mstOf(mst);
  if(!VALID.test(m))throw Error('MST không hợp lệ.');
  const ctx=await context(),key=await requireKey(ctx.userId);
  const rows=await readCachedRows(ctx,m);
  if(!rows?.length)return null;
  try{return await uncrypt(key,rows[0]);}
  catch{throw Error('Mật khẩu MST đã mã hóa bằng khóa khác. Vui lòng kiểm tra mật khẩu tài khoản AutoTax.')}
 }
 async function save(mst,password,expectedUser){
  const m=mstOf(mst);
  if(!VALID.test(m)||typeof password!=='string'||!password||password.length>256)
   throw Error('MST hoặc mật khẩu Thuế không hợp lệ.');
  const ctx=await context();
  if(expectedUser&&ctx.userId!==expectedUser)throw Error('Tài khoản MST đã thay đổi.');
  const key=await requireKey(ctx.userId);
  const payload={user_id:ctx.userId,mst:m,...await crypt(key,password),updated_at:new Date().toISOString()};
  await cloud(ctx,'POST','',payload,{Prefer:'resolution=merge-duplicates,return=minimal'});
  invalidateRowCache();
  return {stored:true};
 }
 async function remove(mst){
  const ctx=await context(),m=mstOf(mst);
  if(!VALID.test(m))return;
  await cloud(ctx,'DELETE',ownerFilter(ctx.userId)+'&mst=eq.'+encodeURIComponent(m),null,{Prefer:'return=minimal'});
  invalidateRowCache();
 }
 async function importLocal(mst,localPassword,expectedUser){
  const m=mstOf(mst);
  if(!localPassword||typeof localPassword!=='string'||localPassword.length>256||!VALID.test(m))return false;
  const ctx=await context();
  if(expectedUser&&ctx.userId!==expectedUser)throw Error('Tài khoản MST đã thay đổi.');
  const key=await requireKey(ctx.userId);
  // Never overwrite a newer credential, even if another device inserts after our read.
  if((await getRows(ctx,m))?.length)return false;
  const payload={user_id:ctx.userId,mst:m,...await crypt(key,localPassword),updated_at:new Date().toISOString()};
  await cloud(ctx,'POST','on_conflict=user_id%2Cmst',payload,{Prefer:'resolution=ignore-duplicates,return=minimal'});
  invalidateRowCache();
  return true;
 }
 async function unlockForLogin(client,session,password){
  if(!session?.user?.id||session.user.app_metadata?.autotax_force_password_change===true)return false;
  setAuthProvider(async()=>{
   const {data}=await client.auth.getSession();
   return {userId:data?.session?.user?.id,token:data?.session?.access_token};
  });
  const result=await window.AutoTaxSharedMstVault.unlock(session.user.id,password);
  if(!result?.unlocked||result.needsRekey)throw Error('Kho mật khẩu MST cần được khôi phục trên thiết bị cũ.');
  document.dispatchEvent(new CustomEvent('autotax-vault-unlocked',{detail:{userId:session.user.id}}));
  return true;
 }
 // Reauthenticate only to prove the current account password; do not replace
 // the active browser session or store the returned verification tokens.
 async function unlockCurrentAccount(client,expectedUser,password){
  if(typeof password!=='string'||!password)throw Error('Nhập mật khẩu tài khoản AutoTax để mở kho MST.');
  const {data:sessionData,error:sessionError}=await client.auth.getSession();
  const session=sessionData?.session;
  if(sessionError||session?.user?.id!==expectedUser)throw Error('Phiên AutoTax đã thay đổi hoặc hết hạn.');
  const {data:userData,error:userError}=await client.auth.getUser();
  const user=userData?.user;
  if(userError||user?.id!==expectedUser||!user.email)throw Error('Không xác thực được tài khoản AutoTax hiện tại.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  let verified;
  try{
   const response=await fetch(new URL('/auth/v1/token?grant_type=password',BASE),{
    method:'POST',cache:'no-store',credentials:'omit',signal:controller.signal,
    headers:{apikey:APIKEY,'Content-Type':'application/json'},
    body:JSON.stringify({email:user.email,password})
   });
   if(!response.ok){
    if(response.status===400||response.status===401)throw Error('Mật khẩu tài khoản AutoTax không đúng hoặc không xác thực được.');
    if(response.status===429)throw Error('Quá nhiều lần xác thực. Vui lòng thử lại sau.');
    throw Error('Máy chủ xác thực AutoTax chưa sẵn sàng.');
   }
   verified=await response.json();
   if(verified?.user?.id!==expectedUser)throw Error('Tài khoản xác thực không khớp.');
   if(verified.user.app_metadata?.autotax_force_password_change===true)
    throw Error('Cần đổi mật khẩu AutoTax tạm thời trong tài khoản trước.');
  }finally{clearTimeout(timer);verified=null;}
  const current=await context();
  if(current.userId!==expectedUser)throw Error('Tài khoản MST đã thay đổi.');
  return unlockForLogin(client,session,password);
 }
 async function rekey(newPassword){
  const ctx=await context(),old=await requireKey(ctx.userId);
  const rows=await getRows(ctx);
  const newKey=await derive(ctx.userId,newPassword);
  const payload=[];
  for(const row of rows||[]){
   const password=await uncrypt(old,row);
   payload.push({user_id:ctx.userId,mst:row.mst,...await crypt(newKey,password),updated_at:new Date().toISOString()});
  }
  if(payload.length)await cloud(ctx,'POST','',payload,{Prefer:'resolution=merge-duplicates,return=minimal'});
  await keyOp(ctx.userId,'set',newKey);
  invalidateRowCache();
  return {updated:payload.length};
 }
 async function unlocked(){try{const ctx=await context();return !!await keyOp(ctx.userId,'get')}catch{return false}}
 function lock(){invalidateRowCache()}
 const v2=globalThis.AutoTaxMstVaultV2?.create({context,derive,crypt,uncrypt,keyOp,rpc:async(ctx,name,params)=>{
  const r=await fetch(new URL('/rest/v1/rpc/'+name,BASE),{method:'POST',headers:headers(ctx.token),cache:'no-store',body:JSON.stringify(params)});
  const data=await r.json().catch(()=>null);if(!r.ok)throw Object.assign(Error(data?.message||'Không đồng bộ được kho MST.'),{status:r.status,code:data?.code});return data;
 }});
 const wrap=(name,legacy)=>async(...args)=>{const result=await v2?.run(name,args);return result?.handled?result.value:legacy(...args);};
 const unsupported=()=>{throw Error('Kho liên kết MST cần phiên bản mới.')};
 window.AutoTaxSharedMstVault=Object.freeze({setAuthProvider,lock(){v2?.lock();lock()},unlock:wrap('unlock',unlock),get:wrap('get',get),save:wrap('save',save),remove:wrap('remove',remove),importLocal:wrap('importLocal',importLocal),rekey:wrap('rekey',rekey),unlocked:wrap('unlocked',unlocked),getIdentity:wrap('getIdentity',unsupported),saveIdentity:wrap('saveIdentity',unsupported),unlockForLogin,unlockCurrentAccount});
})();