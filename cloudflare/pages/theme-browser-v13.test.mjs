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

const themeHarness=(embedded=false,initialTheme='dark',saved='light')=>{
 const listeners=new Map(),storageWrites=[];
 const root={
  dataset:embedded?{atUiTheme:initialTheme}:{},
  classList:{contains:name=>embedded&&name==='at-user-embed'},
  style:{}
 };
 const document={
  documentElement:root,
  querySelector:()=>null,querySelectorAll:()=>[],
  addEventListener:(name,cb)=>listeners.set('document:'+name,cb)
 };
 const window={
  addEventListener:(name,cb)=>listeners.set('window:'+name,cb),
  dispatchEvent:()=>{}
 };
 const localStorage={
  getItem:()=>saved,
  setItem:(k,v)=>storageWrites.push([k,v])
 };
 runInNewContext(themeJS,{window,document,localStorage,CustomEvent:class{}});
 return {root,window,listeners,storageWrites};
};
test('top-level Web/Lite uses saved explicit theme and allows user switch',()=>{
 const {root,window,storageWrites}=themeHarness(false,'dark','light');
 assert.equal(root.dataset.atTheme,'light');
 assert.equal(root.dataset.atThemeSource,'user');
 window.AutoTaxTheme.set('dark');
 assert.equal(root.dataset.atTheme,'dark');
 assert.equal(root.style.colorScheme,'dark');
 assert.equal(storageWrites.at(-1)[1],'dark');
});
test('embedded account never overwrites parent dark theme with its own saved light',()=>{
 const {root,window,storageWrites}=themeHarness(true,'dark','light');
 assert.equal(root.dataset.atUiTheme,'dark');
 assert.equal(root.dataset.atTheme,'dark');
 assert.equal(root.dataset.atThemeSource,'parent');
 root.dataset.atUiTheme='light';
 window.AutoTaxTheme.apply();
 assert.equal(root.dataset.atTheme,'light');
 assert.equal(root.style.colorScheme,'light');
 root.dataset.atUiTheme='dark';
 window.AutoTaxTheme.apply();
 assert.equal(root.dataset.atTheme,'dark');
 assert.equal(storageWrites.length,0);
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
