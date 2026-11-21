/* AutoTax v21: run with node --test cloudflare/pages/layout-regression-v21.test.mjs */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');

test('the retired /user route is absent and cannot be published',()=>{
 assert.equal(existsSync(resolve(root,'docs/user')),false);
 assert.match(read('cloudflare/pages/build.mjs'),/rel==='user'&&ent\.isDirectory\(\)/);
});
test('no global 80 percent page zoom in Web/Lite',()=>{
 for(const p of ['docs/web/web.css','docs/lite/lite.css']){
  assert.doesNotMatch(read(p),/body\{\s*(?:zoom:\.8|transform:scale\(\.8\))/);
 }
});
test('sidebar overview goes to top and retired search action is gone',()=>{
 for(const p of ['docs/index.html','docs/lite/index.html']){
  const html=read(p);
  assert.doesNotMatch(html,/data-at-go="search"/);
  assert.match(html,/data-at-go="overview"/);
  assert.match(html,/at-login-support-link/);
 }
 assert.match(read('docs/web/premium-shell-v2.js'),/type==='overview'.*window\.scrollTo/);
});
test('touch menu has right-hand close and full real viewport height',()=>{
 const css=read('docs/web/auth-glass-contrast-v18.css');
 const js=read('docs/mobile-sidebar-start-v19.js');
 assert.match(js,/inner\.textContent=mobile\(\)&&open/);
 assert.match(css,/#atSidebar #atSidebarToggle/);
 assert.match(css,/body #atSidebarTrigger/);
 assert.match(css,/height:100dvh!important/);
});
test('PWA cache assets are version-bumped after layout change',()=>{
 for(const p of ['docs/sw.js','docs/lite/sw.js']){
  const sw=read(p);
  assert.match(sw,/touchmenu20-fix21/);
  assert.match(sw,/no-user20-fix21/);
  assert.match(sw,/earlymobile19-fix21/);
 }
});
