/* AutoTax UI v12 regression checks; run manually with:
 * node --test cloudflare/pages/theme-pricing-v12.test.mjs
 * This does not gate Cloudflare production. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const dir=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=path=>readFileSync(resolve(dir,path),'utf8');
const main=read('index.html'),lite=read('lite/index.html');
const calendar=read('web/date-slide-picker.js');
const catalog=read('web/pricing-native-v12.js');
const shell=read('web/premium-shell-v2.js');
test('theme follows operating system and has no manual toggle in Web/Lite',()=>{
 for(const page of [main,lite]){
  assert.match(page,/id="at-theme-init-v12"/);
  assert.match(page,/prefers-color-scheme:light/);
  assert.doesNotMatch(page,/id="atThemeToggle"|id="atMobileThemeToggle"/);
  assert.match(page,/theme-unified-v12.css/);
 }
 assert.doesNotMatch(shell,/cycleTheme|priceFrame|sendPricingTheme/);
});
test('native pricing card replaces /hddt iframe on Web/Lite',()=>{
 for(const page of [main,lite]){
  assert.match(page,/id="atPricingCards"/);
  assert.match(page,/id="atCartDock"/);
  assert.match(page,/id="atCartZalo"/);
  assert.match(page,/pricing-native-v12.js/);
  assert.doesNotMatch(page,/id="atPricingFrame"/);
 }
 assert.match(catalog,/const catalog=\[/);
 assert.match(catalog,/function buildQuote/);
 assert.match(catalog,/textContent=/);
});
test('calendar dropdown follows the focused from/to date field',()=>{
 assert.match(calendar,/closest\('\.vn-date-field'\)/);
 assert.match(calendar,/popup\.dataset\.atDateAnchor=which/);
 assert.match(calendar,/anchor\.appendChild\(popup\)/);
 const css=read('web/theme-unified-v12.css');
 assert.match(css,/\[data-at-date-anchor="to"\]/);
 assert.match(css,/right:0!important/);
});
test('legacy burgundy CSS removed, control-only CSS retained',()=>{
 assert.equal(existsSync(resolve(dir,'web/workspace-burgundy-v7.css')),false);
 assert.doesNotMatch(main,/workspace-burgundy-v7\.css/);
 assert.doesNotMatch(lite,/workspace-burgundy-v7\.css/);
 assert.match(read('web/ui-clean-v10.css'),/Do not render a duplicate arrow/);
 assert.match(read('web/workspace-tendoo-red-v8.css'),/Bottom\/sidebar actions/);
});
test('SKU feedback no longer hardcodes pale mint inline',()=>{
 assert.match(read('web/web-results.js'),/classList\.toggle\('is-error',!!error\)/);
 assert.match(read('web/theme-unified-v12.css'),/#stockStatus:not\(\.is-error\)/);
});

// Intentionally fails until all FOUR exact original PNGs are committed to GitHub.
// This gate prevents falsely declaring the logo / favicon task complete.
test('original user PNG assets exist and have exact SHA-256 (never transform)',()=>{
 const expected=JSON.parse(read('assets/autotax-original-v11.SHA256.json'));
 for(const [name,info] of Object.entries(expected)){
  const file=resolve(dir,'assets',name);
  assert.ok(existsSync(file),'Missing original PNG '+name);
  const bytes=readFileSync(file);
  assert.equal(bytes.length,info.bytes,'Byte length changed for '+name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,
    'Source image changed during upload for '+name);
 }
});
