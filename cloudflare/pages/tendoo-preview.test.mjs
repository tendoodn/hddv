import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const home=readFileSync(new URL('../../docs/index.html',import.meta.url),'utf8');
const clone=readFileSync(new URL('../../docs/tendoo/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../../docs/tendoo/tendoo.js',import.meta.url),'utf8');
const resultsRuntime=readFileSync(new URL('../../docs/web/web-results.js',import.meta.url),'utf8');
test('Tendoo route inherits full real AutoTax home UI and client',()=>{
 for(const id of ['searchForm','webLoginDialog','webUserBlock','mstFree','results','resultRows',
   'stockExport','stockSkuDialog','stockMapBtn','stockCreateProductsBtn','invoicePdfPreviewDialog']){
  assert.ok(home.includes('id="'+id+'"'),'Home missing '+id);
  assert.ok(clone.includes('id="'+id+'"'),'Clone missing '+id);
 }
 for(const file of ['/web/web.js','/web/web-results.js','/auth-extension-bridge.js',
   '/web/tendoo-import.js','/web/pdf.js']){
  assert.ok(clone.includes(file),'Missing existing Web runtime: '+file);
 }
 const homeIds=[...home.matchAll(/\\bid="([^"]+)"/g)].map(m=>m[1]);
 for(const id of homeIds) assert.ok(clone.includes('id="'+id+'"'),'Clone drift: '+id);
 const scripts=html=>[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
 for(const src of scripts(home))
  assert.ok(scripts(clone).includes(src),'Missing homepage runtime script '+src);
 assert.ok(clone.length>home.length);
});
test('Candidate stays isolated from production SEO, retains root-based scripts',()=>{
 assert.match(clone,/<base href="\/">/);
 assert.match(clone,/name="robots" content="noindex,nofollow,noarchive"/);
 assert.match(clone,/href="https:\/\/tracuuhoadon\.top\/tendoo\/"/);
 assert.match(clone,/class="autotax-web-main autotax-tendoo-candidate"/);
 assert.match(clone,/tendoo\.js\?v=12305clone1/);
 const ids=(html)=>{const counts=new Map();for(const m of html.matchAll(/\bid="([^"]+)"/g))
  counts.set(m[1],(counts.get(m[1])||0)+1);return counts;};
 const original=ids(home),candidate=ids(clone);
 for(const [id,count] of candidate){
  assert.ok(count<=(original.get(id)||0)||count===1,'new duplicate DOM id: '+id);
 }
});
test('Shared session, SKU mapping and invoice scope; direct Tendoo writes disabled',()=>{
 assert.match(resultsRuntime,/selectedRows:\(\)=>filterRows\(\)\.filter/);
 assert.match(source,/selectedRows/);
 assert.match(source,/String\(r\.nmmst\|\|''\)/);
 assert.match(source,/AutoTaxSharedClient/);
 assert.match(source,/WebResults\?\.exportRows/);
 for(const id of ['stockSkuOpen','stockMapBtn','stockCreateProductsBtn','stockDownloadBtn'])
  assert.ok(source.includes(id));
 assert.match(clone,/<button id="tendooWebDirectImport" type="button" disabled/);
 assert.match(clone,/<button id="tendooWebCancelStock" type="button" disabled/);
 assert.doesNotMatch(source,/\bfetch\s*\(|XMLHttpRequest|WebSocket|service_role|SUPABASE_SERVICE_ROLE/i);
 new Function(source);
});

test('MST safety guard blocks stale purchase rows with a different buyer tax ID',()=>{
 assert.match(source,/selectedPurchaseScope/);
 assert.match(source,/r\.nmmst/);
 assert.match(source,/purchaseScope\.mismatched>0/);
});

// DATA365 local-only regression — protects both home and cloned /tendoo.
test('DATA365 local-only regression: no purchase button, no SKU cloud writes',()=>{
 const storage=readFileSync(new URL('../../docs/web/stock-cache.js',import.meta.url),'utf8');
 assert.doesNotMatch(home,/id="stockSkuData365"/);
 assert.doesNotMatch(clone,/id="stockSkuData365"/);
 assert.doesNotMatch(resultsRuntime,/addon_user_sku_mappings/);
 assert.doesNotMatch(resultsRuntime,/AutoTaxData365Payment/);
 assert.doesNotMatch(storage,/client\.from\(/);
 assert.match(storage,/async function saveCloud\(\)\{return false\}/);
});
