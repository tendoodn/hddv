// 1.2.30.5 Candidate: DATA365 retirement and device-only SKU guardrails.
// Offline/static: no real Supabase credentials, payment requests or customer data.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const customer=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const stock=readFileSync(new URL('../../docs/web/stock-cache.js',import.meta.url),'utf8');
const payment=readFileSync(new URL('../../docs/data365-payment.js',import.meta.url),'utf8');

test('retired DATA365 cannot appear in package cards or start an order',()=>{
 assert.match(customer,/p\.code!=='DATA365'/);
 assert.match(customer,/if\(packageCode==="DATA365"\)\{\s*showMessage\(/);
 assert.doesNotMatch(customer,/addon_has_data_storage/);
 assert.doesNotMatch(customer,/AutoTaxData365Payment\.open/);
 assert.doesNotMatch(payment,/fetch\(|\.rpc\(|addon-create-order|sepay|vietqr/i);
});
test('Web SKU catalog is AES-GCM encrypted in IndexedDB, account+MST scoped',()=>{
 assert.match(stock,/indexedDB\.open\(/);
 assert.match(stock,/crypto\.subtle\.encrypt/);
 assert.match(stock,/crypto\.subtle\.decrypt/);
 assert.match(stock,/keyOf\(user,platform,value\.mst\)/);
 assert.match(stock,/keyOf\(user,platform,current\)/);
 assert.match(stock,/async function loadCloud\(\)\{return null\}/);
 assert.match(stock,/async function saveCloud\(\)\{return false\}/);
 assert.doesNotMatch(stock,/\.from\('addon_user_stock_catalogs'\)/);
});
test('retired payment compatibility API denies even when no DOM is available',async()=>{
 const context={window:{},console};
 vm.runInNewContext(payment,context,{filename:'data365-payment.js'});
 const response=await context.window.AutoTaxData365Payment.open();
 assert.equal(response.available,false);
 assert.equal(response.localOnly,true);
});
