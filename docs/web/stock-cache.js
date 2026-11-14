/* AutoTax 1.2.30.5 Web Candidate: encrypted device-local SKU only; no DATA365 cloud sync. */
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
 }).catch(error=>{dbPromise=null;throw error});
 return dbPromise;
}
// Do not report a saved catalog until the IndexedDB transaction commits.
async function tx(store,mode,method,key,value){
 const d=await db();
 return new Promise((resolve,reject)=>{
  const transaction=d.transaction(store,mode);
  const objectStore=transaction.objectStore(store);
  let result;
  const request=method==='get'?objectStore.get(key):objectStore.put(value,key);
  request.onsuccess=()=>{result=request.result};
  request.onerror=()=>reject(request.error||Error('IndexedDB request thất bại'));
  transaction.oncomplete=()=>resolve(result);
  transaction.onerror=()=>reject(transaction.error||Error('IndexedDB giao dịch thất bại'));
  transaction.onabort=()=>reject(transaction.error||Error('IndexedDB giao dịch đã hủy'));
 });
}
// Multiple tabs may initialize the first AES key simultaneously. Creating the
// non-extractable key INSIDE an async IndexedDB transaction would auto-close it.
// Generate outside, then atomically get-or-put within one readwrite transaction:
// the losing tab uses the winning tab's key instead of overwriting ciphertext.
let keyPromise;
async function cryptoKey(){
 if(!keyPromise)keyPromise=(async()=>{
  const existing=await tx('keys','readonly','get','main');
  if(existing)return existing;
  const generated=await crypto.subtle.generateKey(
   {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const d=await db();
  return new Promise((resolve,reject)=>{
   const transaction=d.transaction('keys','readwrite');
   const store=transaction.objectStore('keys');
   let selected=null;
   const request=store.get('main');
   request.onsuccess=()=>{
    if(request.result){selected=request.result;return}
    const write=store.put(generated,'main');
    write.onsuccess=()=>{selected=generated};
    write.onerror=()=>reject(write.error||Error('Không lưu được khóa AES'));
   };
   request.onerror=()=>reject(request.error||Error('Không đọc được khóa AES'));
   transaction.oncomplete=()=>selected?resolve(selected):
    reject(Error('Không ghi được khóa mã hóa cục bộ'));
   transaction.onerror=()=>reject(transaction.error||Error('Lỗi giao dịch AES'));
   transaction.onabort=()=>reject(transaction.error||Error('Giao dịch AES đã hủy'));
  });
 })().catch(error=>{keyPromise=null;throw error});
 return keyPromise;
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
// 1.2.30.5 Candidate: DATA365 permanently retired; SKU data is encrypted
// inside this browser's IndexedDB, scoped by user and MST. No cloud copies.
async function entitled(){return false}
async function loadCloud(){return null}
async function saveCloud(){return false}
async function restore(user,platform,client,mst){
 const current=taxId(mst);
 if(!validMst(current))return {catalog:null,source:'none'};
 const local=await loadLocal(user,platform,current);
 return {catalog:local,source:local?'local':'none'};
}
window.AutoTaxWebStockCache=Object.freeze({
 saveLocal,loadLocal,saveCloud,loadCloud,restore,entitled,
 makePayload:(name,products,mst)=>({
  filename:String(name||'catalog.xlsx').slice(0,180),products,mst:taxId(mst),updatedAt:new Date().toISOString()
 })
});
})();
