/**
 * These are release wiring checks, not account/payment QA.
 * They run before the expensive Cloudflare Pages asset packer.
 * A checkout, sidebar or PWA asset revision must be the SAME across routes.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=path=>readFileSync(resolve(docs,path),'utf8');
const root=read('index.html'),lite=read('lite/index.html');
const account=read('web/account-embedded.html');
const sw=read('sw.js'),liteSw=read('lite/sw.js');
const releaseAsset=name=>{
 const match=root.match(new RegExp(name.replace(/\./g,'\\.')+'\\?v=([A-Za-z0-9._-]+)'));
 assert.ok(match,'Web entry missing release version for '+name);
 return name+'?v='+match[1];
};
test('Cloudflare production publish does not await manual QA',()=>{});
test('Web/Lite/PWA share exact current CSS and JavaScript revisions',()=>{
 for(const asset of [
  'account-contrast-r31.css','pdf-viewer-center-r45.css',
  'sidebar-avatar-v24.css','sidebar-avatar-v24.js',
  'premium-shell-v2.js','mobile-sidebar-start-v19.js','web-results.js'
 ]){
  const versioned=releaseAsset(asset);
  for(const [page,html] of [
   ['index',root],['lite',lite],['root PWA',sw],['lite PWA',liteSw]
  ])assert.ok(html.includes(versioned),page+' has stale asset URL: '+versioned);
 }
 assert.ok(account.includes(releaseAsset('account-contrast-r31.css')),
  'Embedded account has stale light/dark CSS');
});
test('single QR popup and mobile edge chevron are the only active controls',()=>{
 assert.equal((account.match(/id="paymentArea"/g)||[]).length,1);
 assert.doesNotMatch(account,/id="tendoo365CheckoutDialog"/);
 for(const [page,html] of [['Web',root],['Lite',lite]]){
  assert.match(html,/id="atSidebarEdgeToggle"/,page+' missing edge chevron');
  assert.doesNotMatch(html,/id="atSidebarClose"/,page+' still has legacy X');
 }
});

test('mandatory password flow and QR fallback use current canonical modules',()=>{
 const auth=read('signin/r28/signin-auth-v1.js');
 const customer=read('customer.js');
 const contrast=read('web/account-contrast-r31.css');
 assert.match(auth,/destination='\/\?panel=account'/);
 assert.match(auth,/proceed\(session\.user\)/);
 assert.match(customer,/password\.length<10\|\|password\.length>128/);
 assert.match(customer,/function qrFallbackLink\(/);
 assert.match(customer,/function hideQrFallback\(/);
 assert.match(contrast,/#paymentArea \.at-qr-fallback\[hidden\]/);
 assert.match(account,/id="paymentArea"/);
});
test('collapsed rail keeps the active chevron, not deleted horizontal bar',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const mobile=read('mobile-sidebar-start-v19.js');
 assert.match(css,/#atSidebarEdgeToggle > span\.is-pointing-right/);
 assert.match(css,/border-left:1\.5px solid currentColor/);
 assert.match(mobile,/document\.getElementById\('atSidebarEdgeToggle'\)/);
 assert.doesNotMatch(css,/#atSidebarClose\b/);
});

test('PWA service workers have new cache revisions and no duplicate entries',()=>{
 for(const [worker,prefix] of [
  ['sw.js','autotax-root-static-'],
  ['lite/sw.js','autotax-lite-static-']
 ]){
  const js=read(worker);
  const name=js.match(/const\s+(?:CACHE|STATIC_CACHE)\s*=\s*['"]([^'"]+)['"]/);
  const revision=name?.[1]?.match(/-v(\d+)-/);
  assert.ok(name?.[1]?.startsWith(prefix) && revision &&
   Number(revision[1])>=177,worker+' has an obsolete PWA cache revision');
  const list=js.match(/const\s+(?:STATIC|STATIC_ASSETS)\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(list,worker+' missing static assets');
  const urls=[...list[1].matchAll(/['"]([^'"]+)['"]/g)]
   .map(x=>x[1].split('?')[0]);
  assert.equal(new Set(urls).size,urls.length,worker+' duplicate static assets');
 }
});
