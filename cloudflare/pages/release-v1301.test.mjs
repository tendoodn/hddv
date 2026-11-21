/* AutoTax 1.3.0.1 source-only regression checks.
 * Run: node --test cloudflare/pages/release-v1301.test.mjs
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
test('source releases use consistent 1.3.0.1 contract and metadata',()=>{
 assert.equal(JSON.parse(read('docs/version.json')).version,'1.3.0.1');
 assert.match(read('docs/autotax-contract.js'),/const VERSION='1\.3\.0\.1'/);
 for(const p of ['docs/index.html','docs/lite/index.html','docs/web/account-embedded.html'])
  assert.match(read(p),/name="application-version" content="1\.3\.0\.1"/);
 assert.match(read('android-lite/app/build.gradle'),/versionName '1\.3\.0\.1'/);
});
test('sidebar theme is last full-width action and Lite logo is not navigation',()=>{
 for(const p of ['docs/index.html','docs/lite/index.html']){
  const html=read(p);
  const download=html.indexOf('id="extensionHeaderDownloadBtn"');
  const toggle=html.indexOf('id="atSidebarThemeToggle"');
  assert.ok(download>=0&&toggle>download,p);
  assert.match(read('docs/web/theme-unified-v12.css'),/\.at-side-theme-bottom > button/);
 }
 const lite=read('docs/lite/index.html');
 assert.doesNotMatch(lite,/id="liteHome"/);
 assert.doesNotMatch(lite,/class="logo at-premium-brand" href="\//);
 assert.doesNotMatch(lite,/class="at-side-brand-link" href="\//);
});
test('payment popup has responsive square QR without forced zoom',()=>{
 const css=read('docs/web/account-embedded.html');
 assert.match(css,/--qr-available-height:clamp\(160px/);
 assert.match(css,/aspect-ratio:1;object-fit:contain/);
 assert.doesNotMatch(css,/\.autotax-payment-modal\{zoom:1\.25\}/);
});
test('viewer is light/dark popup with 2px margin and preserved pdf engine',()=>{
 const css=read('docs/web/theme-unified-v12.css');
 assert.match(css,/body #invoicePdfPreviewDialog\[open\]/);
 assert.match(css,/inset:2px!important/);
 assert.match(css,/data-at-theme="light"/);
 assert.match(css,/data-at-theme="dark"/);
 const viewer=read('docs/web/pdf-preview-v120a.js');
 assert.match(viewer,/window\.Pdf\.buildInvoicePdf/);
});
test('cached details are attempted ahead of network requests',()=>{
 const src=read('docs/web/web.js');
 const idx=src.indexOf('async fetchDetail(row)');
 const cache=src.indexOf('const cachedDetail=await window.AutoTaxInvoiceCache',idx);
 const remote=src.indexOf('await loadDetails([row])',idx);
 assert.ok(idx>=0&&cache>idx&&remote>cache,'view must attempt scoped cache before online details');
 assert.match(src,/restoreLatestLocalResults\(true\)/);
 assert.match(src,/Danh sách tóm tắt không đủ để dựng PDF/);
});
test('PWA static caches invalidate after 1.3.0.1',()=>{
 assert.match(read('docs/sw.js'),/autotax-root-static-v1301/);
 assert.match(read('docs/lite/sw.js'),/autotax-lite-static-v1301/);
 const main=read('docs/index.html'),lite=read('docs/lite/index.html');
 for(const html of [main,lite]){
  assert.match(html,/mobile-rules-v126\.js\?v=20261121-v1301/);
  assert.match(html,/theme-unified-v12\.css\?v=20261121-v1301/);
 }
});
