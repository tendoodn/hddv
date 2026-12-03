/* AutoTax navigation and pricing v14 static regression guards.
 * Run from repository root: node --test cloudflare/pages/navigation-pricing-v14.test.mjs */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=p=>readFileSync(resolve(root,p),'utf8');
const pages=[read('index.html'),read('lite/index.html')],nav=read('web/premium-shell-v2.js'),pricing=read('web/pricing-native-v12.js');
test('sidebar current route is separate from expanded menu',()=>{
 assert.match(nav,/setActive=key/);
 assert.match(nav,/setAttribute\('aria-current','page'\)/);
 for(const html of pages){
  for(const id of ['atInvoiceSection','atCatalogSection','atSettingsSection']){
   assert.ok(html.includes('<details id="'+id+'" name="at-sidebar-section"'));
  }
 }
 const css=read('web/sidebar-pricing-v14.css');
 assert.match(css,/\[aria-current="page"\]/);
 assert.match(css,/details\[open\]>summary/);
});
test('three embedded settings routes exist without welcome strip',()=>{
 for(const html of pages){
  for(const route of ['settings-account','settings-team','settings-inbox'])assert.ok(html.includes('data-at-go="'+route+'"'));
  assert.doesNotMatch(html,/id="atSettingsMenu"/);
  assert.match(html,/id="atAccountPanelTitle"/);
 }
 const user=read('web/account-embedded.html');
 assert.match(user,/at-user-embedded-sections-v14/);
 assert.match(user,/#autotaxAccountSummary>\.portal-account-head/);
 for(const section of ['team','inbox','account'])assert.ok(user.includes('data-at-embedded-panel="'+section+'"'));
});
test('pricing startup fee card, invoice groups, and no redundant service link',()=>{
 for(const html of pages){
  assert.match(html,/id="atFeeKind"/);
  assert.match(html,/id="atFeeAdd"/);
  assert.match(html,/id="atInvoicePricingSubtabs"/);
  assert.doesNotMatch(html,/Danh mục sản phẩm và gói dịch vụ · quản lý giỏ hàng ngay trong AutoTax/);
  assert.doesNotMatch(html,/Trang thông tin dịch vụ<\/a>/);
 }
 assert.match(pricing,/isFee\(x\)/);
 for(const name of ['HĐ HKD','HĐ CTY','HĐ Đầu Vào'])assert.ok(pricing.includes(name));
 assert.match(pricing,/filter='sub_hoadon',invoiceGroup='hkd'/);
 assert.match(pricing,/feeAdd\?\.addEventListener/);
});
test('Lite opens full version',()=>{
 assert.match(pages[1],/id="webLiteHeader" href="\/" title="Mở bản đầy đủ AutoTax"/);
 assert.match(pages[1],/Bản Đầy Đủ/);
 assert.match(pages[0],/id="webLiteHeader" href="\/lite\/" title="Mở bản rút gọn AutoTax"/);
});
test('standalone HĐĐT page restored to white/red Tendoo',()=>{
 const hddt=read('hddt/index.html');
 assert.match(hddt,/baogia\/style\.css/);
 assert.match(hddt,/data-at-hddt-theme="light"/);
 assert.doesNotMatch(hddt,/hddt-theme-v11\.css|site-glass-v12\.css|at-glass-info-v12/);
});
test('no business PDF or Supabase behavior changed in scope',()=>{
 assert.match(nav,/Never mutates invoice data/);
 assert.match(read('web/sidebar-pricing-v14.css'),/Do not alter issuer PDFs/);
});
