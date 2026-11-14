// Candidate 1.2.30.5 — fake IndexedDB / AES runtime, no real network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const source=readFileSync(resolve(import.meta.dirname,'../../docs/web/stock-cache.js'),'utf8');
function sandbox(){
 const stores=new Map([['keys',new Map()],['catalogs',new Map()]]);
 let nextKey=0,writeQueue=Promise.resolve();
 const db={
  objectStoreNames:{contains:s=>stores.has(s)},
  createObjectStore:s=>stores.set(s,new Map()),
  transaction(store,mode){
   const tx={pending:0,done:false};let release,ready=Promise.resolve();
   if(mode==='readwrite'){ready=writeQueue;writeQueue=new Promise(r=>{release=r})}
   function request(op,key,value){
    const q={result:null};tx.pending++;
    ready.then(()=>Promise.resolve()).then(()=>{
     q.result=op==='get'?stores.get(store).get(key):(stores.get(store).set(key,value),key);
     q.onsuccess?.();tx.pending--;
     if(!tx.pending)Promise.resolve().then(()=>{
      if(tx.done||tx.pending)return;tx.done=true;tx.oncomplete?.();release?.();
     });
    }).catch(e=>{tx.error=e;tx.onerror?.();release?.()});
    return q;
   }
   tx.objectStore=()=>({get:k=>request('get',k),put:(v,k)=>request('put',k,v)});
   return tx;
  }
 };
 const indexedDB={open(){const q={result:db};Promise.resolve().then(()=>{
  q.onupgradeneeded?.();q.onsuccess?.()});return q}};
 const crypto={subtle:{
  generateKey:async()=>({id:++nextKey}),
  encrypt:async(_o,k,v)=>({id:k.id,text:v.text}),
  decrypt:async(_o,k,v)=>{if(k.id!==v.id)throw Error('wrong_key');return{text:v.text}}
 },getRandomValues:a=>(a.fill(3),a)};
 class TextEncoder{encode(s){return{text:s}}}
 class TextDecoder{decode(v){return v.text}}
 function load(){const window={};new Function(
  'window','indexedDB','crypto','TextEncoder','TextDecoder',source
 )(window,indexedDB,crypto,TextEncoder,TextDecoder);
 return window.AutoTaxWebStockCache;}
 return {load,stores};
}
const payload=(mst,name)=>({filename:'test.xlsx',mst,products:[{sku:'K',name}],
 updatedAt:'2026-11-14T00:00:00Z'});
test('atomic AES key selection across two contexts',async()=>{
 const h=sandbox(),a=h.load(),b=h.load();
 await Promise.all([a.saveLocal('u1','tendoo',payload('0123456789','A')),
  b.saveLocal('u2','tendoo',payload('0123456789','B'))]);
 const key=h.stores.get('keys').get('main');
 assert.ok(key);
 for(const row of h.stores.get('catalogs').values())assert.equal(row.data.id,key.id);
 assert.equal((await a.loadLocal('u2','tendoo','0123456789')).products[0].name,'B');
 assert.equal((await b.loadLocal('u1','tendoo','0123456789')).products[0].name,'A');
});
test('encrypted payload persists after fresh Web context',async()=>{
 const h=sandbox(),a=h.load();
 await a.saveLocal('u1','misa',payload('0123456789','Persisted'));
 assert.equal((await h.load().loadLocal('u1','misa','0123456789')).products[0].name,'Persisted');
});
test('user, MST and platform isolation',async()=>{
 const h=sandbox(),a=h.load();
 await a.saveLocal('u1','tendoo',payload('0123456789','Secret'));
 assert.equal(await a.loadLocal('u2','tendoo','0123456789'),null);
 assert.equal(await a.loadLocal('u1','tendoo','1123456789'),null);
 assert.equal(await a.loadLocal('u1','misa','0123456789'),null);
});
test('DATA365 cloud compatibility remains hard-disabled',async()=>{
 const h=sandbox(),a=h.load();
 assert.equal(await a.entitled(),false);
 assert.equal(await a.loadCloud(),null);
 assert.equal(await a.saveCloud(),false);
});
