/* AutoTax v20: retire /user as a route without losing account/teams/inbox.
 * Run from repo root: node --test cloudflare/pages/remove-user-route-v20.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const docs=resolve(root,'docs');
const read=path=>readFileSync(resolve(docs,path),'utf8');
const html=read('web/account-embedded.html');
const web=read('index.html'),lite=read('lite/index.html');
const nav=read('web/premium-shell-v2.js');
test('all five previous /user files are physically removed',()=>{
 for(const old of ['index.html','manifest.webmanifest','sw.js','user-theme-v11.css','route-panels.js'])
  assert.equal(existsSync(resolve(docs,'user',old)),false,old+' must not be published');
 assert.equal(existsSync(resolve(docs,'user')),false);
});
test('account/team/inbox functionality survives inside Web module',()=>{
 for(const token of ['id="dashboard"','id="autotaxAccountSummary"','id="autotaxTeamPanel"','id="customerInbox"','id="planSection"','accountProfileDialog'])
  assert.ok(html.includes(token),token);
 for(const asset of ['web/account-theme-v11.css','web/account-route-panels.js'])
  assert.equal(existsSync(resolve(docs,asset)),true,asset);
 assert.match(html,/window\.self===window\.top/);
 assert.match(html,/\/web\/account-theme-v11\.css/);
 assert.match(html,/\/web\/account-route-panels\.js/);
 assert.doesNotMatch(html,/\/user\//);
});
test('all homepage and Lite account links stay inside same workspace',()=>{
 for(const page of [web,lite]){
  assert.match(page,/id="atAccountFrame"/);
  assert.match(page,/settings-account/);
  assert.match(page,/settings-team/);
  assert.match(page,/settings-inbox/);
  assert.doesNotMatch(page,/\/user\/?(?:[?"'#/]|$)/);
  assert.match(page,/\?panel=account/);
 }
 assert.match(nav,/\/web\/account-embedded\.html\?embedded=1/);
 assert.match(nav,/knownPanel/);
 assert.match(nav,/document\.addEventListener\('autotax-web-account-ready',openRequestedPanel\)/);
 assert.doesNotMatch(nav,/\/user\//);
});
test('safe deep links are preserved after login, but cross-origin redirects blocked',()=>{
 const auth=read('auth-start-v19.js'),signin=read('signin/signin-auth-v1.js');
 assert.match(auth,/allowedPanels=new Set/);
 assert.match(signin,/parsed\.origin===location\.origin/);
 assert.match(signin,/\['\/','\/lite\/','\/lite'\]/);
 assert.doesNotMatch(signin,/(?:lite\|user|\/user\/)/);
});
test('Cloudflare build forbids shipping retired route',()=>{
 const pack=readFileSync(resolve(root,'cloudflare/pages/build.mjs'),'utf8');
 assert.match(pack,/web\/account-embedded\.html/);
 assert.match(pack,/Retired \/user route must not be published/);
 for(const route of ['functions/user/index.js','functions/user/[[path]].js'])
  assert.match(readFileSync(resolve(root,route),'utf8'),/status:404/);
 const required=pack.match(/const REQUIRED=\[([\s\S]*?)\];/)?.[1]||'';
 assert.doesNotMatch(required,/['"]user\/index\.html['"]/);
});
test('fixed Android sidebar has fully scrollable touch hit boxes',()=>{
 const css=read('web/auth-glass-contrast-v18.css');
 assert.match(css,/details:not\(\[open\]\)>\.at-side-submenu/);
 assert.match(css,/details\[open\]>\.at-side-submenu/);
 assert.match(css,/pointer-events:none!important/);
 assert.match(css,/touch-action:manipulation!important/);
 assert.match(css,/min-height:100dvh!important/);
 assert.match(css,/-webkit-overflow-scrolling:touch!important/);
});
test('Web and Lite PWA caches invalidate route and menu JS',()=>{
 for(const sw of ['sw.js','lite/sw.js']){
  const body=read(sw);
  assert.match(body,/account-routes20/);
  assert.match(body,/ux23/);
  assert.match(body,/earlymobile19-fix21/);
 }
});
