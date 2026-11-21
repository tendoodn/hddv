/* AutoTax v23 regression checks: node --test cloudflare/pages/ux-mobile-account-v23.test.mjs */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
test('retired /user and all subpaths return HTTP 404 through Pages Functions',()=>{
 assert.equal(existsSync(resolve(root,'docs/user')),false);
 for(const p of ['functions/user/index.js','functions/user/[[path]].js']){
  const s=read(p);
  assert.match(s,/export function onRequest/);
  assert.match(s,/status:404/);
  assert.match(s,/cache-control':'no-store'/);
 }
});
test('purchase and renewal footer entry is completely removed',()=>{
 for(const p of ['docs/site-footer-v124.js','docs/site-footer.js','docs/site-footer-v123d.js']){
  assert.doesNotMatch(read(p),/Gói AutoTax – Mua và Gia hạn/);
 }
});
test('sidebar account, team, inbox reuse one iframe',()=>{
 const ui=read('docs/web/premium-shell-v2.js');
 assert.match(ui,/autotax:show-account-panel/);
 assert.match(ui,/accountFrameLoaded/);
 assert.match(ui,/else updateAccountPanel\(\)/);
 const frame=read('docs/web/account-embedded.html');
 assert.match(frame,/event\.source!==window\.parent\|\|event\.origin!==location\.origin/);
 assert.match(frame,/autotax:show-account-panel/);
 assert.match(frame,/autotaxTeamTab/);
 assert.match(frame,/autotaxBasicTab/);
 for(const p of ['docs/index.html','docs/lite/index.html']){
  assert.match(read(p),/id="atAccountFrame"[^>]*loading="eager"/);
  if(p==='docs/index.html')assert.match(read(p),/at-side-brand-link" href="\/"/);
  else {assert.doesNotMatch(read(p),/at-side-brand-link" href="\/"/);assert.doesNotMatch(read(p),/id="liteHome"/)}
 }
});
test('mobile drawer header and footer are stationary, only menu list scrolls',()=>{
 const css=read('docs/web/auth-glass-contrast-v18.css');
 assert.match(css,/#atSidebar \.at-side-nav\{\s*display:flex!important;flex:1 1 auto!important/);
 assert.match(css,/overflow-x:hidden!important;overflow-y:auto!important;overscroll-behavior:contain!important/);
 assert.match(css,/overflow:hidden!important;overscroll-behavior:contain!important;touch-action:auto!important/);
});
test('phone sign-in fits small viewport without outer scroll',()=>{
 const css=read('docs/signin/signin-framed-v3.css');
 assert.match(css,/height:100svh!important/);
 assert.match(css,/max-height:calc\(100svh - 12px\)!important/);
 const markup=read('docs/signin/index.html');
 assert.match(markup,/at-login-mobile-home" aria-label="Về trang chủ AutoTax"/);
});
test('password has one wrapper border; Lite desktop first date is narrower',()=>{
 const css=read('docs/web/theme-unified-v12.css');
 assert.match(css,/#searchForm \.password-wrap #gdtPassword/);
 assert.match(css,/border:0!important;outline:0!important;box-shadow:none!important/);
 const lite=read('docs/lite/lite.css');
 assert.match(lite,/min-width:901px/);
 assert.match(lite,/minmax\(0,46fr\) minmax\(0,54fr\)/);
});
test('Zalo starts at the top edge of the mobile viewport',()=>{
 for(const p of ['docs/index.html','docs/lite/index.html']){
  assert.match(read(p),/#autotaxZaloDock\{top:max\(4px,env\(safe-area-inset-top,0px\)\);right:2px\}/);
 }
});
test('PWA cache keys and asset URLs updated after mobile CSS changes',()=>{
 assert.match(read('docs/sw.js'),/autotax-root-static-v1301/);
 assert.match(read('docs/lite/sw.js'),/autotax-lite-static-v1301/);
 for(const p of ['docs/index.html','docs/lite/index.html']){
  for(const name of ['premium-shell-v2.js','auth-glass-contrast-v18.css','workspace-refine-v6.css']){
   assert.match(read(p),new RegExp(name.replace(/\./g,'\\.')+'\\?v=20261121-ux23'));
  }
 }
});
