// Cloudflare Pages no-cost smoke test for the high-volume Supabase read paths.
// No outbound requests, production credentials or writes are used.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const mstSource=readFileSync(new URL('../../docs/mst-sync.js',import.meta.url),'utf8');
const footerSource=readFileSync(new URL('../../docs/site-footer-v124.js',import.meta.url),'utf8');

test('Web/Addon MST AES-GCM vault coalesces 30 simultaneous reads, caches ciphertext only, invalidates on delete',async()=>{
 let reads=0,writes=0;
 const index={
  open(){
   const request={};
   const database={transaction:()=>({objectStore:()=>({
    get:()=>{const q={};queueMicrotask(()=>{q.result={mockKey:true};q.onsuccess?.()});return q},
    put:()=>{const q={};queueMicrotask(()=>{q.onsuccess?.()});return q},
    delete:()=>{const q={};queueMicrotask(()=>{q.onsuccess?.()});return q}
   })})};
   queueMicrotask(()=>{request.result=database;request.onsuccess?.()});
   return request;
  }
 };
 const crypto={
  subtle:{
   decrypt:async()=>new TextEncoder().encode('mock-password').buffer,
   encrypt:async()=>new TextEncoder().encode('ciphertext').buffer
  },
  getRandomValues:array=>array.fill(1)
 };
 const context={
  window:{},indexedDB:index,crypto,TextEncoder,TextDecoder,
  atob:s=>Buffer.from(s,'base64').toString('binary'),
  btoa:s=>Buffer.from(s,'binary').toString('base64'),
  console,
  fetch:async(url,init)=>{
   if(init.method==='GET')reads++;
   else writes++;
   return {ok:true,status:200,json:async()=>[{iv:'AAAAAAAAAAAAAAAA',ciphertext:'Y2lwaGVy'}]};
  }
 };
 runInNewContext(mstSource,context);
 const vault=context.window.AutoTaxSharedMstVault;
 vault.setAuthProvider(async()=>({userId:'11111111-1111-1111-1111-111111111111',token:'test-supabase-token'}));
 const first=await Promise.all(Array.from({length:30},()=>vault.get('0101234567')));
 assert(first.every(x=>x==='mock-password'));
 assert.equal(reads,1,'30 overlapping requests should share a single GET');
 assert.equal(await vault.get('0101234567'),'mock-password');
 assert.equal(reads,1,'fresh ciphertext is reused briefly');
 await vault.remove('0101234567');
 assert.equal(writes,1);
 assert.equal(await vault.get('0101234567'),'mock-password');
 assert.equal(reads,2,'delete invalidates cached ciphertext immediately');
 assert.match(mstSource,/MST_ROW_CACHE_MS=5000/);
 assert.match(mstSource,/invalidateRowCache\(\)/);
 assert.doesNotMatch(mstSource,/localStorage\.setItem/);
});

test('Footer uses 3-minute refresh instead of 10-second polling and still updates on Admin broadcasts',()=>{
 assert.match(footerSource,/REFRESH_MS=3\*60\*1000/);
 assert.match(footerSource,/autotax-site-links-updated/);
 assert.match(footerSource,/channel\.addEventListener\('message'/);
 assert.match(footerSource,/if\(!document\.hidden\)void refresh\(\)/);
 assert.doesNotMatch(footerSource,/setInterval\([^;]*10000/);
});
