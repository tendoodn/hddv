import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=path=>readFileSync(resolve(docs,path),'utf8');
const themeJS=read('theme-browser-v13.js');
const login=read('signin/index.html');
const web=read('index.html'),lite=read('lite/index.html');

test('desktop browser-exposed dark preference changes both UI and browser theme',()=>{
 let dark=false,listener=()=>{},dispatches=0;
 const root={dataset:{}},meta={content:''};
 const mq={get matches(){return dark},addEventListener:(event,callback)=>{if(event==='change')listener=callback}};
 const window={addEventListener:()=>{},dispatchEvent:()=>{dispatches++}};
 const document={documentElement:root,querySelector:()=>meta,addEventListener:()=>{},hidden:false};
 const matchMedia=query=>query.includes('prefers-color-scheme')?mq:{matches:false};
 runInNewContext(themeJS,{window,document,matchMedia,navigator:{},Event:class{},localStorage:{removeItem:()=>{}}});
 assert.equal(root.dataset.atTheme,'light');
 assert.equal(root.dataset.atThemeSource,'browser-preference');
 dark=true;listener();
 assert.equal(root.dataset.atTheme,'dark');
 assert.equal(meta.content,'#101114');
 assert.equal(dispatches,1);
 dark=false;listener();assert.equal(root.dataset.atTheme,'light');
 assert.equal(dispatches,2);
});
test('standalone PWA uses system-reported theme and retains no manual switch',()=>{
 const root={dataset:{}};
 runInNewContext(themeJS,{
  document:{documentElement:root,querySelector:()=>null,addEventListener:()=>{},hidden:false},
  window:{addEventListener:()=>{},dispatchEvent:()=>{}},
  navigator:{standalone:true},Event:class{},
  matchMedia:expr=>({matches:expr.includes('prefers-color-scheme'),addEventListener:()=>{}}),
  localStorage:{removeItem:()=>{}}
 });
 assert.equal(root.dataset.atTheme,'dark');
 assert.equal(root.dataset.atThemeSource,'system-pwa');
 for(const page of [web,lite]){
  assert.match(page,/theme-browser-v13\.js/);
  assert.doesNotMatch(page,/id="atThemeToggle"|id="atMobileThemeToggle"/);
 }
});
test('login layout uses a single explicit theme to color left AND right panes',()=>{
 assert.match(login,/theme-browser-v13\.js/);
 assert.match(login,/signin-browser-theme-v13\.css/);
 const css=read('signin/signin-browser-theme-v13.css');
 assert.match(css,/\[data-at-theme="light"\] #webLoginDialog \.at-login-story/);
 assert.match(css,/\[data-at-theme="dark"\] #webLoginDialog \.at-login-story/);
 assert.match(css,/\[data-at-theme="light"\] #webLoginDialog \.at-login-form-panel/);
 assert.match(css,/\[data-at-theme="dark"\] #webLoginDialog \.at-login-form-panel/);
 assert.match(css,/color-scheme:only light/);
});
test('expanded sidebar has the only Web/Lite header logo',()=>{
 const css=read('web/theme-unified-v12.css');
 assert.match(css,/\[data-at-sidebar="expanded"\][\s\S]*?a\.logo\.at-premium-brand\{[\s\S]*?display:none!important/);
 assert.match(css,/\.at-premium-sidebar \.at-side-head picture img/);
 for(const page of [web,lite])assert.match(page,/class="logo at-premium-brand"/);
});
test('all four PNG assets match original user-provided SHA-256 and byte sizes',()=>{
 const expected=JSON.parse(read('assets/autotax-browser-v13.SHA256.json'));
 assert.equal(Object.keys(expected).length,4);
 for(const [name,info] of Object.entries(expected)){
  const file=resolve(docs,'assets',name);
  assert.ok(existsSync(file),'missing '+name);
  const bytes=readFileSync(file);
  assert.equal(bytes.length,info.bytes,name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,name);
 }
 for(const page of [login,web,lite]){
  assert.match(page,/brand-browser-v13\.js/);
 }
});
