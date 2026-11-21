/* Regression checks for compact AutoTax desktop and shared Web/Lite invoice-kind style.
   node --test cloudflare/pages/css-cleanup-v22.test.mjs */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const urls=['docs/index.html','docs/lite/index.html'];
test('legacy invoice kind style blocks and dead controls were truly deleted',()=>{
 const legacy=read('docs/autotax-ui-v1249.css');
 assert.doesNotMatch(legacy,/background:#172334!important/);
 assert.doesNotMatch(legacy,/\.autotax-kind-row \.autotax-kind-options>label\.check/);
 for(const file of ['docs/web/web.css','docs/lite/lite.css']){
  const css=read(file);
  assert.doesNotMatch(css,/\.autotax-kind-row>#searchBtn/);
  assert.doesNotMatch(css,/\.autotax-kind-row>\.check/);
 }
 const lite=read('docs/lite/lite.css');
 assert.doesNotMatch(lite,/body\{background:#02040a/);
});
test('Web/Lite use a single theme-aware invoice kind tile definition',()=>{
 const css=read('docs/web/auth-glass-contrast-v18.css');
 assert.equal(css.split('SINGLE AUTHORITATIVE Web/Lite purchase/sales').length-1,1);
 assert.match(css,/data-at-theme="light".*body #searchForm \.autotax-kind-options>label\.check/);
 assert.match(css,/data-at-theme="dark".*body #searchForm \.autotax-kind-options>label\.check/);
 assert.match(css,/background:#eef1f5!important/);
 assert.match(css,/background:#fff0f2!important/);
 assert.match(css,/accent-color:#bd0a2b!important/);
 assert.doesNotMatch(css,/zoom:1!important/);
});
test('80 percent display density applies only on precise-pointer desktop',()=>{
 const css=read('docs/web/web.css');
 assert.match(css,/@supports \(zoom: \.8\) \{\s*@media \(min-width:1101px\) and \(pointer:fine\)/);
 assert.match(css,/zoom:\.8!important;min-height:125dvh!important/);
 assert.doesNotMatch(read('docs/lite/lite.css'),/body\{zoom:\.8\}/);
 assert.match(read('docs/web/workspace-ui-v11.css'),/font-size:clamp\(29px,2\.8vw,42px\)!important/);
 assert.doesNotMatch(read('docs/web/workspace-ui-v11.css'),/font-size:clamp\(43px,4\.4vw,71px\)/);
});
test('all entry pages and PWA caches reference changed CSS revisions',()=>{
 for(const p of urls){
  const html=read(p);
  assert.match(html,/web\.css\?v=20261121-css22/);
  assert.match(html,/autotax-ui-v1249\.css\?v=20261121-css22/);
  assert.match(html,/workspace-ui-v11\.css\?v=20261121-css22/);
  assert.match(html,/auth-glass-contrast-v18\.css\?v=20261121-css22/);
 }
 const lite=read('docs/lite/index.html');
 assert.match(lite,/lite\.css\?v=20261121-css22/);
 assert.match(read('docs/sw.js'),/autotax-root-static-v1230412-css22/);
 assert.match(read('docs/lite/sw.js'),/autotax-lite-static-v1230412-css22/);
 assert.match(read('docs/lite/sw.js'),/web\.css\?v=20261121-css22/);
});
