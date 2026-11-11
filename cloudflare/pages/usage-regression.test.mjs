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

const adminHtml=readFileSync(new URL('../../docs/admin/index.html',import.meta.url),'utf8');

test('All enabled footer links are frozen in the static source without Supabase read traffic',()=>{
 const expected=[
  'Giới thiệu AutoTax','Cổng Thuế','Tra cứu MST','Thiết bị & HĐĐT Viettel',
  'Gói AutoTax – Mua và Gia hạn','Motel Nam Mỹ','Công cụ PDF','Trang tính K',
  'Tra cứu hóa đơn Web','Chính sách bảo mật','Tải APK cho Android'
 ];
 const labels=[...footerSource.matchAll(/\{label:'([^']+)',url:'([^']+)'\}/g)];
 assert.deepEqual(labels.map(m=>m[1]),expected);
 for(const [,label,url] of labels){
  assert(url.startsWith('https://'),label+' must link over HTTPS');
 }
 assert.match(footerSource,/setLinks\(section,fallback,'static'\)/);
 for(const forbidden of [/fetch\(/,/setInterval\(/,/BroadcastChannel/,/localStorage/,/\/rest\/v1\//,/autotax-site-links-updated/]){
  assert.doesNotMatch(footerSource,forbidden,'Footer must not access Supabase or refresh in background');
 }
});
test('Admin footer editing UI and client are no longer loaded',()=>{
 for(const forbidden of [/siteLinkAdmin/,/siteLinkAdd/,/AdminSiteLinks/,/admin-site-links\.js/,/Quản lý liên kết chân trang/])
  assert.doesNotMatch(adminHtml,forbidden);
 assert.match(adminHtml,/issuerRegistryPanel/,'Do not disturb issuer admin function');
 assert.match(adminHtml,/unlockPackage/,'Do not disturb grant code function');
});
