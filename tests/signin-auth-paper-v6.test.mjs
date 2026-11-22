import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const css=read('docs/signin/auth-paper-v6.css');
const js=read('docs/signin/auth-paper-v6.js');
const html=read('docs/signin/index.html');
const auth=read('docs/signin/signin-auth-v1.js');
assert(html.includes('/signin/auth-paper-v6.css?v=20261122-paper-v6'));
assert(html.includes('/signin/auth-paper-v6.js?v=20261122-paper-v6'));
assert(!html.includes('/signin/auth-crisp-type-v1.css'));
assert(css.includes('height:var(--auth-paper-height,600px)'));
assert(css.includes('width:min(100%,433px)'));
assert(css.includes('filter:none!important'));
assert(css.includes('font-size:11.55px') && css.includes('font-size:12.6px'));
assert(['at-auth-paper-enter-left','at-auth-paper-enter-right','at-auth-paper-enter-up']
 .every(name=>css.includes(name)));
assert(auth.includes('function showScreen(id,focus=true)'));

function checkScreenSize(desktop){
 const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
 const heights=[480,645,330,406,385];
 const children=ids.map((id,i)=>({id,hidden:i!==0}));
 const styles={};
 const classes=new Set();
 const dialog={
  classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},
  style:{setProperty:(k,v)=>{styles[k]=v},removeProperty:k=>{delete styles[k]}},
  get scrollHeight(){const idx=children.findIndex(c=>!c.hidden);return heights[idx<0?0:idx]},
  getBoundingClientRect(){return {height:this.scrollHeight}},
  setAttribute:(key,value)=>{styles[key]=value},
  removeAttribute:key=>{delete styles[key]}
 };
 const nodes=Object.fromEntries([...children.map(n=>[n.id,n]),['webLoginDialog',dialog]]);
 const frames=[];
 const document={
  readyState:'complete',
  getElementById:id=>nodes[id],
  addEventListener(){}
 };
 const window={
  matchMedia:()=>({matches:desktop,addEventListener(){}}),
  requestAnimationFrame:fn=>{frames.push(fn);return frames.length},
  addEventListener(){}
 };
 runInNewContext(js,{window,document});
 frames.forEach(fn=>fn());
 assert.deepEqual(children.map(n=>n.hidden),[false,true,true,true,true]);
 assert(!classes.has('auth-paper-measuring'));
 return styles['--auth-paper-height'];
}
assert.equal(checkScreenSize(true),'647px');
assert.equal(checkScreenSize(false),undefined);
console.log('Auth V6 fixed paper, restored visibility and typography regression: PASS');
