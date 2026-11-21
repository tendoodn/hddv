/* AutoTax v16: desktop-equivalent mobile navigation and Lite kind style.
 Run: node --test cloudflare/pages/mobile-sidebar-lite-kind-v16.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=path=>readFileSync(resolve(docs,path),'utf8');
const web=read('index.html'),lite=read('lite/index.html');
const css=read('web/mobile-sidebar-lite-kind-v16.css');
const shell=read('web/premium-shell-v2.js');
test('Lite uses Web-like selected/unselected invoice tiles in both themes',()=>{
 for(const theme of ['light','dark']){
  assert.ok(css.includes('data-at-theme="'+theme+'"'));
 }
 assert.match(css,/autotax-kind-options>\.check:has\(input\[type="checkbox"\]:checked\)/);
 assert.match(css,/autotax-kind-options>\.check>span/);
 assert.match(css,/border:1px solid #d41940!important/);
 assert.match(css,/background:#f0f3f7!important/);
 assert.match(css,/accent-color:#d7193f!important/);
 assert.match(lite,/value="purchase" checked/);
 assert.match(lite,/value="sold"/);
});
test('Full Web keeps all sidebar entries on mobile, PWA and APK',()=>{
 assert.match(web,/id="atSidebar"/);
 assert.match(web,/id="atSidebarTrigger"/);
 assert.match(web,/id="atSidebarBackdrop"/);
 for(const kind of ['purchase','sold','search','pricing','settings-account','settings-team','settings-inbox']){
  assert.ok(web.includes('data-at-go="'+kind+'"'),kind);
 }
 assert.match(shell,/for\(const node of \[aside,menuBackdrop,trigger\]\)/);
 assert.match(shell,/document\.body\.appendChild\(node\)/);
 assert.match(shell,/at-mobile-drawer-open/);
 assert.match(css,/position:fixed!important;inset:0 auto 0 0!important/);
 assert.match(css,/#atSidebarTrigger\.at-sidebar-trigger/);
 assert.match(css,/translateX\(0\)!important/);
 assert.match(css,/z-index:1013!important/);
});
test('New CSS and shell revisions are loaded in Web and Lite and cached by PWA',()=>{
 for(const page of [web,lite]){
  assert.match(page,/mobile-sidebar-lite-kind-v16\.css\?v=20261121-mobilekind16/);
  assert.match(page,/premium-shell-v2\.js\?v=20261121-mobilekind-v16/);
 }
 for(const cache of [read('sw.js'),read('lite/sw.js')]){
  assert.match(cache,/mobilekind16/);
  assert.match(cache,/mobile-sidebar-lite-kind-v16\.css\?v=20261121-mobilekind16/);
 }
});
