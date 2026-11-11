// Offline tests for UI-only, global public package catalog caching.
// Supabase remains authoritative for every order, price, plan and permission.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const user=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const start=user.indexOf('const PACKAGE_CATALOG_UI_TTL_MS=30000;');
const end=user.indexOf('const mstPackageMeta=new Map();',start);
assert(start>=0&&end>start,'Missing bounded package catalog helper');
const helper=user.slice(start,end);

function make(rpc,clock){
 return new Function('rpc','clock',[
  'const Date={now:()=>clock.now};',
  helper,
  'return {get:packageCatalogForUi,clear:clearPackageCatalogUiCache};'
 ].join('\n'))(rpc,clock);
}

test('25 concurrent package-card refreshes share one SQL RPC; 30s UI TTL',async()=>{
 const clock={now:1000};
 let requests=0,release;
 const gate=new Promise(resolve=>{release=resolve});
 const cache=make(async name=>{
  assert.equal(name,'addon_list_packages');
  requests++;
  return gate;
 },clock);
 const requestsInFlight=Array.from({length:25},()=>cache.get());
 await Promise.resolve();
 assert.equal(requests,1,'Only one public catalog RPC during concurrent refreshes');
 const rows=[{code:'MST1',family:'mst',price_vnd:20000}];
 release(rows);
 assert((await Promise.all(requestsInFlight)).every(r=>r===rows));
 assert.strictEqual(await cache.get(),rows);
 assert.equal(requests,1,'No repeat RPC before TTL expires');
 clock.now=31001;
 assert.strictEqual(await cache.get(),rows);
 assert.equal(requests,2,'Catalog is reloaded on TTL expiry');
 cache.clear();
 assert.strictEqual(await cache.get(),rows);
 assert.equal(requests,3,'Explicit payment success invalidates the catalog view');
});

test('Empty lists are valid, network errors never poison future refreshes',async()=>{
 const clock={now:500};
 let count=0;
 const cache=make(async()=>{
  count++;
  if(count===1)throw Error('temporary');
  if(count===2)return [];
  if(count===3)return {code:'invalid'};
  return [{code:'MST5'}];
 },clock);
 await assert.rejects(cache.get(),/temporary/);
 assert.deepEqual(await cache.get(),[]);
 assert.deepEqual(await cache.get(),[]);
 assert.equal(count,2,'An empty list is cacheable');
 clock.now=31000;
 await assert.rejects(cache.get(),/không hợp lệ/);
 assert.deepEqual(await cache.get(),[{code:'MST5'}]);
 assert.equal(count,4,'Invalid catalog response is never cached');
});

test('Package catalog cache never caches personal rights or determines checkout pricing',()=>{
 assert.match(user,/packageCatalogForUi\(\),\s*storageActiveForPlanUi\(userId\)/,
  'Personal DATA365 state must always use its separate account-scoped check');
 assert.match(user,/clearStoragePlanUiCache\(\);clearPackageCatalogUiCache\(\);await refresh\(\)/,
  'Successful DATA365 purchase must invalidate stale UI plan list');
 assert.match(user,/clearStoragePlanUiCache\(\);clearPackageCatalogUiCache\(\);\s*await refresh\(\)/);
 assert.match(user,/b\.addEventListener\("click",\(\)=>buy\(item\.code,b\)\)/,
  'UI must submit only plan code, not cached price');
 assert.match(user,/vnMoney\(item\.price_vnd\)/,
  'Cache supplies UI card text only');
});
