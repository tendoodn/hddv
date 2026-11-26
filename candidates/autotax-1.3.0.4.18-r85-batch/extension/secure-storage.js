/* AutoTax Demo: encrypted device-local Supabase auth session.
 * No service-role keys or tax passwords sync to Supabase.
 */
(()=>{
'use strict';
const DB='autotax_demo_auth_v1';let opening=null;
function open(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains('keys'))db.createObjectStore('keys');
   if(!db.objectStoreNames.contains('values'))db.createObjectStore('values');
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||Error('Không truy cập được IndexedDB.'));
 });
 return opening;
}
async function action(store,mode,method,key,value){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(store,mode),ref=tx.objectStore(store);
  const req=method==='get'?ref.get(key):method==='put'?ref.put(value,key):ref.delete(key);
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
}
async function deviceKey(){
 let k=await action('keys','readonly','get','main');
 if(!k){
  k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  await action('keys','readwrite','put','main',k);
 }
 return k;
}
async function setItem(name,value){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},
  await deviceKey(),new TextEncoder().encode(String(value)));
 await action('values','readwrite','put',name,{iv:Array.from(iv),data:Array.from(new Uint8Array(cipher))});
}
async function getItem(name){
 const saved=await action('values','readonly','get',name);
 if(!saved)return null;
 try{
  const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(saved.iv)},
   await deviceKey(),new Uint8Array(saved.data));
  return new TextDecoder().decode(value);
 }catch{await removeItem(name);return null}
}
const removeItem=name=>action('values','readwrite','delete',name);
globalThis.DemoSecureStorage=Object.freeze({getItem,setItem,removeItem});
})();