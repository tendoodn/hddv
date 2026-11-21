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
 assert.equal((footerSource.match(/0396\.888\.079/g)||[]).length,2,
  'Desktop and mobile static footer must use the correct support number');
 assert.equal((footerSource.match(/tel:0396888079/g)||[]).length,2);
 assert.doesNotMatch(footerSource,/0386\.888\.079/);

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
 // Gift/unlock-code UI was retired; preserve the current direct package grant flow.
 assert.match(adminHtml,/id="grantNow"/,'Admin must still show the grant action');
 assert.match(adminHtml,/autotax_admin_grant_selected_msts_v127/,'Admin must use the server-verified customer/MST package-grant RPC');
 assert.doesNotMatch(adminHtml,/unlockPackage/,'Retired unlock-code flow must not return');
});

// Redundant public-settings and announcement reads are optional to GDT invoice search.
const announcementSource=readFileSync(new URL('../../docs/release-notice-v128.js',import.meta.url),'utf8');
const extensionSource=readFileSync(new URL('../../docs/extension-link-v118.js',import.meta.url),'utf8');
const customerSource=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const webHtml=readFileSync(new URL('../../docs/index.html',import.meta.url),'utf8');
const userHtml=readFileSync(new URL('../../docs/web/account-embedded.html',import.meta.url),'utf8');
const liteHtml=readFileSync(new URL('../../docs/lite/index.html',import.meta.url),'utf8');

test('Official Extension folder uses static links without redundant polling or duplicate loaders',()=>{
 const officialFolder='https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF';
 const liteExtensionSource=readFileSync(new URL('../../docs/extension-link-v120.js',import.meta.url),'utf8');
 for(const source of [extensionSource,liteExtensionSource]){
  assert.ok(source.includes("const FOLDER='"+officialFolder+"'"),'Release URL must remain the approved Drive folder');
  assert.match(source,/a\.href=FOLDER/,'Official folder is applied to the download links');
  assert.match(source,/window\.AutoTaxExtensionLatest=Object\.freeze/);
  assert.doesNotMatch(source,/\bfetch\s*\(|\bsetInterval\s*\(/,'Static folder must not poll external services');
 }
 assert.ok(customerSource.includes("const EXTENSION_FOLDER_URL='"+officialFolder+"'"));
 assert.match(customerSource,/refreshExtensionDownloadLink/,'User account still initializes its official download action');
 const release=JSON.parse(readFileSync(new URL('../../docs/version.json',import.meta.url),'utf8')).version;
 assert.match(release,/^\d+\.\d+\.\d+(?:\.\d+)?$/,'Release version must have a valid form');
 assert.ok(userHtml.includes('customer.js?v='+release),
  'User must load the current release of Team Mode/payment code');
 assert.equal((userHtml.match(/customer\.js\?v=/g)||[]).length,1,
  'Do not load duplicate customer/account scripts');
 assert.match(customerSource,/team_invoice_remaining/,'Team quota logic must remain available');
 assert.match(customerSource,/function showPaymentSuccess/,'Payment confirmation UI must remain available');
 assert.doesNotMatch(webHtml,/extension-link-v120\.js/);
 assert.doesNotMatch(userHtml,/extension-link-v120\.js/);
 assert.match(liteHtml,/extension-link-v120\.js\?v=/,'Lite retains its static official-folder loader');
 for(const html of [webHtml,userHtml]){
  assert.equal((html.match(/extension-link-v118\.js\?v=/g)||[]).length,1,
   'Web/User must each load the compatibility reader exactly once');
  assert.ok(html.includes('href="'+officialFolder+'"'),
   'Web/User must have a working release-folder link even before JS runs');
 }
});
test('Admin announcements remain dynamic but no longer poll Supabase every 90 seconds',()=>{
 assert.match(announcementSource,/CHECK_INTERVAL_MS=5\*60\*1000/);
 assert.match(announcementSource,/Date\.now\(\)-lastCheckedAt<CHECK_INTERVAL_MS/);
 assert.doesNotMatch(announcementSource,/setInterval\(\(\)=>\{void refresh\(\)\},90000\)/);
 assert.match(announcementSource,/window\.addEventListener\('focus'/);
 assert.match(announcementSource,/visibilitychange/);
 for(const html of [webHtml,userHtml,liteHtml])
  assert.match(html,/release-notice-v128\.js\?v=20261111cost1/);
});

const stockCatalogSource=readFileSync(new URL('../../docs/web/stock-cache.js',import.meta.url),'utf8');
test('Stock catalog read uses server RLS without redundant entitlement RPC; writes still check paid plan',async()=>{
 const context={window:{}};
 runInNewContext(stockCatalogSource,context);
 const cache=context.window.AutoTaxWebStockCache;
 const catalog={mst:'0123456789',products:[{sku:'A',name:'Sample'}],updatedAt:'2026-11-11T00:00:00Z'};
 let checks=0,reads=0,writes=0,allowed=true;
 const chain={eq(){return this},maybeSingle:async()=>({data:allowed?{catalog}:null,error:null})};
 const client={
  rpc:async(name)=>{assert.equal(name,'addon_has_data_storage');checks++;return {data:allowed,error:null}},
  from:(name)=>{assert.equal(name,'addon_user_stock_catalogs');return {
   select:()=>{reads++;return chain},upsert:async()=>{writes++;return {error:null}}
  }}
 };
 assert.deepEqual(JSON.parse(JSON.stringify(await cache.loadCloud('user','misa',client,catalog.mst))),catalog);
 assert.equal(reads,1);assert.equal(checks,0,'RLS protects SELECT without a preflight RPC');
 assert.equal(await cache.saveCloud('user','misa',catalog,client),true);
 assert.equal(checks,1);assert.equal(writes,1);
 allowed=false;
 assert.equal(await cache.loadCloud('user','misa',client,catalog.mst),null);
 assert.equal(checks,1);
 assert.equal(await cache.saveCloud('user','misa',catalog,client),false);
 assert.equal(checks,2);assert.equal(writes,1,'Denied writes must not reach upsert');
});

test('Legacy footer entry points remain static and never re-enable Supabase polling',()=>{
 for(const file of ['site-footer-v123d.js','site-footer.js']){
  const source=readFileSync(new URL('../../docs/'+file,import.meta.url),'utf8');
  assert.match(source,/site-footer-v124\.js/);
  for(const forbidden of [/fetch\(/,/setInterval\(/,/BroadcastChannel/,/\/rest\/v1\//])
   assert.doesNotMatch(source,forbidden,file+' must not restore dynamic footer');
 }
});
