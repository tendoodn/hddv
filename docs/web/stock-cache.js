/* AutoTax V1.2.4.2 Web: encrypted device-local catalog; paid cloud copy scoped by MST. */
(()=>{
'use strict';
const DB='autotax_web_stock_catalog_v113';
let dbPromise;
function db(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>{
   const database=req.result;
   if(!database.objectStoreNames.contains('keys'))database.createObjectStore('keys');
   if(!database.objectStoreNames.contains('catalogs'))database.createObjectStore('catalogs');
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||Error('IndexedDB không sẵn sàng'));
 });
 return dbPromise;
}
async function tx(store,mode,method,key,value){
 const d=await db();
 return new Promise((resolve,reject)=>{
  const transaction=d.transaction(store,mode);
  const objectStore=transaction.objectStore(store);
  const request=method==='get'?objectStore.get(key):objectStore.put(value,key);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
async function cryptoKey(){
 let key=await tx('keys','readonly','get','main');
 if(!key){
  key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  await tx('keys','readwrite','put','main',key);
 }
 return key;
}
const taxId=v=>String(v||'').replace(/\D/g,'');
const validMst=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(taxId(v));
const keyOf=(user,platform,mst)=>user+':'+platform+':'+taxId(mst);
const legacyKeyOf=(user,platform)=>user+':'+platform;
const valid=v=>!!v&&Array.isArray(v.products)&&v.products.length>0&&typeof v.updatedAt==='string'&&
 v.products.every(x=>x&&typeof x.sku==='string'&&typeof x.name==='string');
const scoped=(catalog,mst)=>catalog&&valid(catalog)&&validMst(mst)&&taxId(catalog.mst)===taxId(mst);
const bindMst=(catalog,mst)=>({...catalog,mst:taxId(mst)});

async function decode(saved){
 if(!saved)return null;
 try{
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(saved.iv)},await cryptoKey(),saved.data);
  const value=JSON.parse(new TextDecoder().decode(bytes));
  return valid(value)?value:null;
 }catch{return null}
}
async function saveLocal(user,platform,value){
 if(!user||!['misa','tendoo'].includes(platform)||!valid(value)||!validMst(value.mst))
  throw Error('Danh mục cần gắn với một hồ sơ MST hợp lệ.');
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},await cryptoKey(),
  new TextEncoder().encode(JSON.stringify(value)));
 await tx('catalogs','readwrite','put',keyOf(user,platform,value.mst),{iv:Array.from(iv),data:bytes});
 return value;
}
async function loadLocal(user,platform,mst){
 const current=taxId(mst);
 if(!user||!validMst(current))return null;
 let value=await decode(await tx('catalogs','readonly','get',keyOf(user,platform,current)));
 if(value)return scoped(value,current)?bindMst(value,current):null;
 // Legacy user+platform cache is migrated only if it already explicitly belongs to this MST.
 const legacy=await decode(await tx('catalogs','readonly','get',legacyKeyOf(user,platform)));
 if(scoped(legacy,current)){
  value=bindMst(legacy,current);
  await saveLocal(user,platform,value);
  return value;
 }
 return null;
}
async function entitled(client){
 if(!client)return false;
 const {data,error}=await client.rpc('addon_has_data_storage');
 return !error&&data===true;
}
async function loadCloud(user,platform,client,mst){
 const current=taxId(mst);
 // SELECT is protected by Supabase RLS (user_id + addon_has_data_storage).
 // Skip the redundant preflight RPC; saveCloud retains a fresh check and RLS.
 if(!client||!validMst(current))return null;
 const {data,error}=await client.from('addon_user_stock_catalogs')
  .select('catalog').eq('user_id',user).eq('platform',platform).eq('mst',current).maybeSingle();
 if(error)throw Error(error.message);
 return scoped(data?.catalog,current)?bindMst(data.catalog,current):null;
}
async function saveCloud(user,platform,value,client){
 if(!valid(value)||!validMst(value?.mst))throw Error('Danh mục chưa gắn với MST hợp lệ.');
 if(!client||!await entitled(client))return false;
 const mst=taxId(value.mst);
 const {error}=await client.from('addon_user_stock_catalogs')
  .upsert({user_id:user,platform,mst,catalog:bindMst(value,mst),updated_at:new Date().toISOString()},
   {onConflict:'user_id,platform,mst'});
 if(error)throw Error(error.message);
 return true;
}
async function restore(user,platform,client,mst){
 const current=taxId(mst);
 if(!validMst(current))return {catalog:null,source:'none'};
 const local=await loadLocal(user,platform,current);
 try{
  const remote=await loadCloud(user,platform,client,current);
  if(!remote){
   if(local){
    const synced=await saveCloud(user,platform,local,client);
    return {catalog:local,source:synced?'online':'local'};
   }
   return {catalog:null,source:'none'};
  }
  if(!local||Date.parse(remote.updatedAt)>Date.parse(local.updatedAt)){
   await saveLocal(user,platform,remote);
   return {catalog:remote,source:'online'};
  }
  if(Date.parse(local.updatedAt)>Date.parse(remote.updatedAt))await saveCloud(user,platform,local,client);
  return {catalog:local,source:'local'};
 }catch(error){
  return {catalog:local,source:local?'local':'none',warning:error.message};
 }
}
window.AutoTaxWebStockCache=Object.freeze({
 saveLocal,loadLocal,saveCloud,loadCloud,restore,entitled,
 makePayload:(name,products,mst)=>({
  filename:String(name||'catalog.xlsx').slice(0,180),products,mst:taxId(mst),updatedAt:new Date().toISOString()
 })
});
})();
