// UI-only storage plan cache tests. Never uses real Supabase or customer records.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const customer=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const stock=readFileSync(new URL('../../docs/web/stock-cache.js',import.meta.url),'utf8');
const uiFn=customer.match(/async function storageActiveForPlanUi\(userId\)\{[\s\S]*?\n\}/)?.[0];
assert.ok(uiFn,'DATA365 cache helper missing');

function makeCache(rpc,clock){
 const source=[
  'const STORAGE_PLAN_UI_TTL_MS=30000;',
  'const storagePlanUiCache=new Map();',
  'const Date={now:()=>clock.now};',
  'const console={warn:()=>{}};',
  'function clearStoragePlanUiCache(){storagePlanUiCache.clear()}',
  uiFn,
  'return {get:storageActiveForPlanUi,clear:clearStoragePlanUiCache};'
 ].join('\n');
 return new Function('rpc','clock',source)(rpc,clock);
}

test('25 simultaneous display checks for same user coalesce into one Supabase RPC',async()=>{
 let requests=0,release;
 const pending=new Promise(resolve=>{release=resolve});
 const clock={now:0};
 const cache=makeCache(name=>{
  assert.equal(name,'addon_has_data_storage');
  requests++;return pending;
 },clock);
 const results=Array.from({length:25},()=>cache.get('user-A'));
 assert.equal(requests,1);
 release(true);
 assert((await Promise.all(results)).every(Boolean));
 assert.equal(await cache.get('user-A'),true);
 assert.equal(requests,1,'Within 30 seconds, plan display makes no extra RPC');
 clock.now=30001;
 assert.equal(await cache.get('user-A'),true);
 assert.equal(requests,2,'After UI-only TTL, display status revalidates');
 cache.clear();
 assert.equal(await cache.get('user-A'),true);
 assert.equal(requests,3,'Payment must invalidate cached UI status');
});

test('Cache is user-scoped and a failed status request does not poison the next attempt',async()=>{
 let checks=0;
 const clock={now:500};
 const cache=makeCache(()=>{
  checks++;
  if(checks===1)return Promise.reject(Error('temporary network outage'));
  return Promise.resolve(checks===2);
 },clock);
 assert.equal(await cache.get('user-A'),false);
 assert.equal(await cache.get('user-A'),true,'Failure is not cached');
 assert.equal(await cache.get('user-B'),false,'User B cannot inherit user A status');
 assert.equal(checks,3);
 assert.equal(await cache.get('user-A'),true);
 assert.equal(checks,3);
});

test('Cached DATA365 display never substitutes for fresh server-side catalog permission',()=>{
 assert.match(customer,/loadPackages\(session\.user\.id\)/);
 assert.match(customer,/storageActiveForPlanUi\(userId\)/);
 assert.match(customer,/clearStoragePlanUiCache\(\);clearPackageCatalogUiCache\(\);await refresh\(\)/);
 assert.match(customer,/clearStoragePlanUiCache\(\);clearPackageCatalogUiCache\(\);\s*await refresh\(\)/);
 assert.match(stock,/if\(!client\|\|!await entitled\(client\)\)return false/);
 assert.match(stock,/client\.from\('addon_user_stock_catalogs'\)/);
});
