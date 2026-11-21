/* Hotfix v18 regression and recovery contract.
 * node --test cloudflare/pages/auth-hotfix-v18.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=p=>readFileSync(resolve(docs,p),'utf8');
const js=read('auth-gate-recovery-v18.js');
const css=read('web/auth-glass-contrast-v18.css');

function boot({path='/',search='',authenticated=false,manual=false}={}){
 const records=new Map([['sb-lggtdlxztweyyzdcjkbg-auth-token','old-token'],
  ['autotax_invoice_cache','must-stay']]);
 const timers=[],listeners={};
 const gate={dataset:{}},status={textContent:'Đang kiểm tra phiên'},recovery={hidden:true};
 const reset={hidden:true};
 const nodes={atRouteChecking:gate,atAuthGateStatus:status,atAuthGateRecovery:recovery,atSigninRecoverSession:reset};
 const document={
  readyState:'complete',
  documentElement:{classList:{contains:name=>name==='autotax-auth-gated'&&!authenticated}},
  getElementById:id=>nodes[id]||null,
  addEventListener:(event,callback)=>{listeners[event]=callback}
 };
 let replaced=null,confirmed=false;
 const storage={
  getItem:key=>records.get(key)||null,
  removeItem:key=>records.delete(key),
  setItem:(key,value)=>records.set(key,value)
 };
 const location={pathname:path,search:manual?'?manual=1':search,origin:'https://tracuuhoadon.top',replace:url=>replaced=url};
 const window={confirm:()=>{confirmed=true;return true}};
 vm.runInNewContext(js,{document,localStorage:storage,sessionStorage:storage,location,window,
  URL,URLSearchParams,setTimeout:(callback,delay)=>timers.push({callback,delay})});
 return {gate,status,recovery,reset,timers,listeners,records,location,window,
  get replaced(){return replaced},get confirmed(){return confirmed}};
}

test('auth gate is bounded and never unlocks protected content',()=>{
 const e=boot();
 assert.equal(e.recovery.hidden,true);
 assert.equal(e.timers.length,1);
 assert.equal(e.timers[0].delay,9000);
 e.timers[0].callback();
 assert.equal(e.recovery.hidden,false);
 assert.equal(e.gate.dataset.atAuthTimeout,'true');
 assert.match(e.status.textContent,/quá lâu/i);
 assert.equal(e.replaced,null);
 assert.equal(e.records.get('sb-lggtdlxztweyyzdcjkbg-auth-token'),'old-token');
});
test('a verified session never offers unsafe reset on timeout',()=>{
 const e=boot({authenticated:true});
 e.timers[0].callback();
 assert.equal(e.recovery.hidden,true);
 assert.equal(e.gate.dataset.atAuthTimeout,undefined);
});
test('only explicit recovery click clears auth token, not invoice cache',()=>{
 const e=boot({path:'/lite/'});
 let prevented=false;
 e.listeners.click({target:{closest:()=>({})},preventDefault:()=>{prevented=true}});
 assert.equal(prevented,true);
 assert.equal(e.confirmed,true);
 assert.equal(e.records.has('sb-lggtdlxztweyyzdcjkbg-auth-token'),false);
 assert.equal(e.records.get('autotax_invoice_cache'),'must-stay');
 assert.equal(e.records.get('autotax_web_logout_fence_v12415'),'1');
 assert.match(e.replaced,/\/signin\/\?manual=1&next=%2Flite%2F&reset=done/);
});
test('manual sign-in mode exposes recovery without redirecting existing session',()=>{
 const e=boot({path:'/signin/',manual:true});
 assert.equal(e.reset.hidden,false);
 assert.equal(e.timers.length,0);
 const signin=read('signin/signin-auth-v1.js');
 assert.match(signin,/if\(manualRecovery\)/);
 assert.match(signin,/!passwordRecovery&&!manualRecovery/);
});
test('both protected pages provide a non-destructive manual login link',()=>{
 for(const path of ['index.html','lite/index.html']){
  const html=read(path);
  assert.match(html,/auth-gate-recovery-v18\.js/);
  assert.match(html,/id="atAuthGateStatus"/);
  assert.match(html,/id="atAuthGateRecovery"/);
  assert.match(html,/data-at-reset-local-auth/);
  assert.match(html,/\/signin\/\?manual=1/);
  assert.match(html,/auth-glass-contrast-v18\.css/);
 }
});
test('original auth, PDF and data paths remain in Web and Lite',()=>{
 for(const page of ['index.html','lite/index.html']){
  const html=read(page);
  assert.match(html,/web\/account-modal\.js/);
  assert.match(html,/web\/web\.js/);
  assert.match(html,/web\/pdf\.js/);
 }
});
test('Lite/Web labels are readable in both manual themes',()=>{
 assert.match(css,/\[data-at-theme="light"\]/);
 assert.match(css,/\[data-at-theme="dark"\]/);
 assert.match(css,/label\.check>span/);
 assert.match(css,/color:#1e2938!important/);
 assert.match(css,/color:#f6f7f9!important/);
 assert.match(css,/:has\(input:checked\)/);
});
test('sign-in pill/link contrast and reduced-cost animation',()=>{
 assert.match(css,/#webLoginDialog \.at-login-tag/);
 assert.match(css,/a\.web-dialog-button:hover/);
 assert.match(css,/filter:none!important/);
 assert.match(css,/atGlassV18DriftA/);
 assert.match(css,/atGlassV18DriftB/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(css,/at-workspace-route\.autotax-auth-gated body>#atLiquidGlass/);
});
test('PWA assets are revved without caching private responses',()=>{
 for(const path of ['sw.js','lite/sw.js']){
  const sw=read(path);
  assert.match(sw,/authfix18/);
  assert.match(sw,/auth-gate-recovery-v18\.js/);
  assert.match(sw,/auth-glass-contrast-v18\.css/);
  assert.doesNotMatch(sw,/cache\.put\([^)]*\/api\//);
 }
});
