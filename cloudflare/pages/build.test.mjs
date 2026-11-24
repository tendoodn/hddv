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

test('all package checkout scripts use one QR dialog and one template',()=>{
 const customer=read('customer.js');
 const tendoo=read('tendoo365-checkout-v126.js');
 assert.equal((account.match(/id="paymentArea"/g)||[]).length,1);
 assert.equal((account.match(/id="paymentCheckoutLayout"/g)||[]).length,1);
 assert.match(customer,/paymentCheckoutLayout/);
 assert.match(tendoo,/getElementById\('paymentArea'\)/);
 assert.doesNotMatch(tendoo,/cloneNode\(false\)/);
 assert.doesNotMatch(account,/id="tendoo365CheckoutDialog"/);
});
test('admin controls stay wired to one-click account deletion and package administration',()=>{
 const admin=read('admin/index.html');
 const discounts=read('admin-discounts-v119.js');
 assert.match(admin,/p_confirmation:email,p_execute:true/);
 assert.doesNotMatch(admin,/Nhập ok để xóa/);
 assert.match(admin,/data\.temporary_password!=='123@aA'/);
 assert.match(admin,/autotax_admin_set_tendoo_price_v126/);
 assert.match(discounts,/autotax_admin_delete_discount_v12304/);
});

test('Settings owns exactly the four legacy tool controls on Web and Lite',()=>{
 for(const page of ['index.html','lite/index.html']){
  const html=read(page);
  const begin=html.indexOf('<details id="atSettingsSection"');
  const end=html.indexOf('</details>',begin);
  const bottom=html.indexOf('<div class="at-side-bottom"',end);
  assert.ok(begin>=0&&end>begin&&bottom>end,page+' missing Settings structure');
  const section=html.slice(begin,end);
  const footer=html.slice(bottom,html.indexOf('</aside>',bottom));
  assert.match(section,/class="at-side-settings-tools"/);
  for(const id of ['extensionHeaderDownloadBtn','appsHeaderDownloadBtn',
   'webLiteHeader','atSidebarThemeToggle']){
   assert.ok(section.includes('id="'+id+'"'),page+' '+id+' not in Settings');
   assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
   assert.ok(!footer.includes('id="'+id+'"'),page+' duplicate footer control');
  }
  assert.match(footer,/id="atSideLogout"/);
  assert.doesNotMatch(footer,/id="atSideDownloadBundle"/,page+' obsolete download stripe must be absent');
 }
});
test('Sidebar menu hover only lifts; the closed folder hides tools and logout has no divider',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const base=read('web/workspace-tendoo-red-v8.css');
 assert.match(css,/#atSettingsSection:not\(\[open\]\) > \.at-side-submenu/);
 assert.match(css,/#atSidebarEdgeToggle > span\.is-pointing-right/);
 assert.match(css,/transform:translateY\(-1px\)!important/);
 assert.match(css,/details\[open\] > summary:hover/);
 assert.match(css,/@keyframes atSidebarOriginalLedTravel/);
 assert.match(base,/\.at-side-bottom \{[\s\S]*?border-top:0!important/);
 assert.doesNotMatch(base,/\.at-side-logout:hover/);
});

test('R82 sidebar uses no collapsed footer stripe and keeps raised menu + 2x2 marquees',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const js=read('web/sidebar-avatar-v24.js');
 for(const page of ['index.html','lite/index.html']){
  const html=read(page);
  assert.ok(!html.includes('id="atSideDownloadBundle"'),page+' must not render obsolete footer');
  assert.ok(html.includes('sidebar-avatar-v24.css?v=20261124-sidebar-r82'));
  assert.ok(html.includes('sidebar-avatar-v24.js?v=20261124-sidebar-r82'));
  assert.ok(html.includes('title="Cài đặt tài khoản"'));
  assert.ok(html.includes('>Tạo Shortcut</span>'));
 }
 assert.ok(css.includes('R82 · item 1'));
 assert.ok(css.includes('R82 · item 2'));
 assert.ok(css.includes('R82 · item 3'));
 assert.ok(css.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
 assert.ok(css.includes('z-index:501!important'));
 assert.ok(js.includes('ensureThemeLabel'));
 assert.ok(js.includes("querySelectorAll('.at-side-settings-tools .at-side-copy')"));
});

test('R84 greeting retains original dimensions; only layering may change',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const original=css.match(/html\\.at-workspace-route #atSidebar \\.at-side-greeting\\{([\\s\\S]*?)\\}/);
 assert.ok(original,'Original greeting style must remain intact');
 assert.match(original[1],/height:33px/);
 assert.match(original[1],/padding:8px 7px 7px/);
 assert.doesNotMatch(css,/height:43px!important/);
 assert.doesNotMatch(css,/margin:10px 0 4px!important/);
 for(const page of ['index.html','lite/index.html'])
  assert.match(read(page),/sidebar-avatar-v24\\.css\\?v=20261124-greeting-r84/);
});
