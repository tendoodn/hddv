/* AutoTax Web/Lite v19 regression guards
 * Run: node --test cloudflare/pages/ui-auth-mobile-v19.test.mjs
 * Verifies that the spinner was removed WITHOUT unlocking unauthenticated data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=p=>readFileSync(resolve(docs,p),'utf8');
const root=read('index.html'),lite=read('lite/index.html'),login=read('signin/index.html');
const auth=read('auth-start-v19.js'),mobile=read('mobile-sidebar-start-v19.js');
const css=read('web/auth-glass-contrast-v18.css');
const theme=read('admin/admin-theme-v11.css'),admin=read('admin/index.html'),hddt=read('hddt/index.html');

function authStartup({path='/',token='',grace=0,manual=false}={}){
 const entries=new Map();if(token)entries.set('sb-lggtdlxztweyyzdcjkbg-auth-token',token);
 if(grace)entries.set('autotax_auth_login_grace_v19',String(grace));
 const storage={getItem:k=>entries.get(k)||null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
 const timers=[],links={},rootElement={classList:{contains:k=>k==='autotax-auth-gated'}};
 const elements={atSigninRecoverSession:{hidden:true}};
 const document={documentElement:rootElement,readyState:'complete',addEventListener:(k,fn)=>{links[k]=fn},
 getElementById:k=>elements[k]};
 let redirected='';
 const location={pathname:path,search:manual?'?manual=1':'',origin:'https://tracuuhoadon.top',replace:u=>redirected=u};
 const context={document,location,window:{confirm:()=>true},localStorage:storage,
  sessionStorage:storage,URL,URLSearchParams,Date,setTimeout:(fn,delay)=>timers.push({fn,delay})};
 vm.runInNewContext(auth,context);
 return {entries,timers,links,elements,get redirected(){return redirected}};
}
test('guest without cached session goes straight to sign-in, no full-page gate',()=>{
 const e=authStartup();
 assert.match(e.redirected,/^\/signin\/\?next=%2F$/);
 for(const html of [root,lite]){
  assert.doesNotMatch(html,/id="atRouteChecking"/);
  assert.match(html,/autotax-auth-gated body>main\.wrap\s*\{display:none!important\}/);
  assert.match(html,/auth-start-v19\.js/);
 }
});
test('cached session still requires real Supabase confirmation',()=>{
 const e=authStartup({token:'unverified-token'});
 assert.equal(e.redirected,'');
 assert.equal(e.timers[0].delay,7000);
 e.timers[0].fn();
 assert.match(e.redirected,/\/signin\/\?next=%2F&manual=1/);
 assert.match(root,/web\/account-modal\.js/);
});
test('fresh login gets extra time rather than an immediate redirect loop',()=>{
 const e=authStartup({token:'new-session',grace:Date.now()});
 assert.equal(e.timers[0].delay,16000);
 assert.match(read('signin/signin-auth-v1.js'),/autotax_auth_login_grace_v19/);
});
test('session reset only happens after explicit confirmation and preserves invoice cache',()=>{
 const e=authStartup({path:'/signin/',manual:true,token:'old'});
 e.entries.set('autotax_invoice_cache','keep');
 assert.equal(e.elements.atSigninRecoverSession.hidden,false);
 e.links.click({target:{closest:()=>({})},preventDefault:()=>{}});
 assert.equal(e.entries.has('sb-lggtdlxztweyyzdcjkbg-auth-token'),false);
 assert.equal(e.entries.get('autotax_invoice_cache'),'keep');
 assert.equal(e.entries.get('autotax_web_logout_fence_v12415'),'1');
});
test('Web and Lite both initialize the mobile menu immediately after the trigger',()=>{
 for(const html of [root,lite]){
  const pos=html.indexOf('id="atSidebarTrigger"');
  const early=html.indexOf('mobile-sidebar-start-v19.js');
  const heavy=html.indexOf('web/web.js');
  assert.ok(pos>0&&early>pos&&heavy>early);
  for(const name of ['settings-team','settings-inbox','settings-account','pricing']){
   assert.ok(html.includes('data-at-go="'+name+'"'));
  }
 }
 assert.match(mobile,/document\.body\.appendChild\(el\)/);
 assert.match(mobile,/keydown/);
 assert.match(read('web/premium-shell-v2.js'),/window\.AutoTaxMobileNav/);
});
test('single consolidated active stylesheet supplies same purchase/sales palette',()=>{
 assert.match(css,/#searchForm \.autotax-kind-options>label\.check>span/);
 assert.match(css,/\[data-at-theme="light"\]/);
 assert.match(css,/\[data-at-theme="dark"\]/);
 assert.match(css,/background:#fff0f2!important/);
 assert.match(css,/background:#3b2028!important/);
 assert.doesNotMatch(read('lite/lite.css'),/#172334!important/);
 assert.doesNotMatch(root,/mobile-sidebar-lite-kind-v16\.css/);
 assert.doesNotMatch(lite,/mobile-sidebar-lite-kind-v16\.css/);
});
test('sign-in legal row is reachable, aligned, and not clipped',()=>{
 assert.match(css,/\.at-login-form-panel\{\s*overflow-y:auto!important/);
 assert.match(css,/\.at-login-legal-row\{\s*display:flex!important;flex-direction:row!important/);
 assert.match(login,/atSigninThemeToggle/);
 assert.match(login,/chinh-sach-bao-mat/);
});
test('collapsed sidebar headings show original logo without changing PNG bytes',()=>{
 for(const html of [root,lite]){
  assert.match(html,/at-panel-heading-logo/);
  assert.match(html,/autotax-logo-browser-light-v13\.png/);
  assert.match(html,/autotax-logo-browser-dark-v13\.png/);
 }
 assert.match(css,/\[data-at-sidebar="collapsed"\]/);
});
test('Admin always uses dark palette and /hddt has no redundant top logo',()=>{
 assert.doesNotMatch(theme,/@media\(prefers-color-scheme:dark\)/);
 assert.match(theme,/--at-liquid-base:#111012!important/);
 assert.ok(admin.indexOf('liquid-glass-v17.css')<admin.indexOf('admin-theme-v11.css'));
 assert.doesNotMatch(hddt,/class="at-service-brand"/);
 assert.match(hddt,/id="blossoms"/);
});
test('PWA cache version is current, old full-screen gate and old CSS removed',()=>{
 for(const sw of [read('sw.js'),read('lite/sw.js')]){
  assert.match(sw,/authmobile19/);
  assert.match(sw,/auth-start-v19/);
  assert.match(sw,/mobile-sidebar-start-v19/);
  assert.doesNotMatch(sw,/mobile-sidebar-lite-kind-v16\.css/);
 }
 assert.doesNotMatch(read('ui-v15.css'),/@keyframes atGlassDrift/);
 assert.doesNotMatch(read('lite/lite.css'),/background:#172334!important/);
});
