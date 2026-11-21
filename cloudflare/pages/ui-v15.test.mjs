/* AutoTax v15 user-selectable theme, mobile navigation, pricing details and checkout.
   Run from repository root: node --test cloudflare/pages/ui-v15.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=p=>readFileSync(resolve(docs,p),'utf8');
const web=read('index.html'),lite=read('lite/index.html'),signin=read('signin/index.html'),user=read('web/account-embedded.html');
const theme=read('theme-browser-v13.js'),ui=read('ui-v15.css');
const shell=read('web/premium-shell-v2.js'),pricing=read('web/pricing-native-v12.js'),customer=read('customer.js');
test('manual theme persists across pages and is not tied to system media preference',()=>{
 assert.match(theme,/localStorage\.setItem\(key,selected\)/);
 assert.match(theme,/localStorage\.getItem\(key\)/);
 assert.match(theme,/selected==='light'\?'dark':'light'/);
 assert.doesNotMatch(theme,/matchMedia\(\s*['"]\(prefers-color-scheme/);
 for(const page of [web,lite,signin,user]){
  assert.match(page,/data-at-theme-toggle/);
  assert.match(page,/ui-v15\.css/);
 }
 assert.doesNotMatch(signin,/<meta name="theme-color" media=/);
});
test('collapsed sidebar routes categories directly to their destinations',()=>{
 for(const route of ['atInvoiceSection','atCatalogSection','atSettingsSection'])assert.ok(shell.includes("id==='"+route+"'"));
 assert.match(shell,/data\.atActiveSection/);
 assert.match(ui,/details\[data-at-active-section="true"\]/);
});
test('mobile/PWA has fixed sidebar, two-line centered heading and locked pinch',()=>{
 for(const page of [web,lite]){
  assert.match(page,/class="at-hero-first"/);
  assert.match(page,/class="at-hero-second"/);
  assert.match(page,/atSidebarThemeToggle/);
 }
 assert.match(ui,/position:fixed!important;inset:0 auto 0 0/);
 assert.match(ui,/header\.hero \.at-hero-first/);
 const mobile=read('mobile-rules-v126.js');
 assert.match(mobile,/user-scalable=no/);
 assert.match(mobile,/text-size-adjust:130%/);
 assert.doesNotMatch(mobile,/closest\?\.\('#invoicePdfCanvasPages'\)/);
});
test('MST packages first and usage-card highlight follows actual quota',()=>{
 assert.match(customer,/const defaults=\['MST1','MST5','MST10','MST20','MST50','T100'/);
 assert.match(customer,/classList\.toggle\('is-exhausted',!spendableInvoice\)/);
 assert.match(customer,/classList\.toggle\('is-exhausted',!spendableMst\)/);
 assert.match(ui,/\.is-selected-mode:not\(\.is-exhausted\)/);
});
test('permissions popup is theme-aware and gear has no circular border',()=>{
 assert.match(ui,/#autotaxTeamPermissionDialog/);
 assert.match(ui,/#autotaxTeamMembersBody \.autotax-permission-gear/);
 assert.match(ui,/border-radius:0!important/);
 assert.match(user,/autotaxTeamPermissionDialog/);
});
test('product descriptions open an accessible dialog and do not expand card height',()=>{
 assert.match(pricing,/openProductDetail\(x\)/);
 assert.match(pricing,/productDialog\.showModal\(\)/);
 assert.match(pricing,/const detailsButton=create\('button'/);
 assert.doesNotMatch(pricing,/create\('details','at-catalog-details'/);
 assert.match(ui,/#atProductDetailDialog/);
});
test('payment QR is capped and usable within the viewport',()=>{
 assert.match(ui,/#atProductDetailDialog/);
 assert.match(ui,/\.autotax-payment-modal/);
 assert.match(ui,/--qr-available-height:clamp\(/);
});
test('original asset switching does not get overwritten by fallback contrast loader',()=>{
 assert.match(read('autotax-brand-contrast-v126.js'),/autotax-logo-browser-\(light\|dark\)-v13/);
});
