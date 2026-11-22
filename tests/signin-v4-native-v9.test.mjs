import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const intro=read('docs/gioi-thieu/index.html');
const css=read('docs/signin/v4-auth-only-v9.css');
const motion=read('docs/assets/scene2-idle-only-v9.css');
const js=read('docs/signin/v4-paper-size-v9.js');

assert.match(html,/\.scene-rail\s*\{\s*position:\s*fixed;\s*right:\s*15px;\s*top:\s*50%;\s*transform:\s*translateY\(-50%\);\s*display:\s*flex;/);
const rail=html.match(/<nav class="scene-rail"[\s\S]+?<\/nav>/)?.[0];
assert(rail);
assert.equal((rail.match(/class="scene-dot/g)||[]).length,10);
for(let i=1;i<=10;i++)assert(rail.includes('>'+String(i).padStart(2,'0')+'</span>'));
assert(!html.includes('cinematic-rail-scene2-v7'));
assert(!intro.includes('cinematic-rail-scene2-v7'));
assert(!css.includes('.scene-rail')&&!motion.includes('.scene-rail'));

assert(html.includes('/assets/desktop-cinematic-scenes-v4.js?v=20261122-real-scenes-v4'));
assert(html.includes('/assets/desktop-cinematic-scenes-v4.css?v=20261122-real-scenes-v4'));
assert(!html.includes('desktop-cinematic-scenes-v5'));
assert(!html.includes('auth-v4-restored-v7'));
assert(html.includes('/signin/v4-auth-only-v9.css?v=20261122-v4-native9'));
assert(html.includes('/signin/v4-paper-size-v9.js?v=20261122-v4-native9'));
assert(intro.includes('desktop-cinematic-scenes-v5'));
for(const src of [html,intro]){
 assert(src.includes('/assets/scene2-idle-only-v9.css?v=20261122-scene2only9'));
}
assert(html.includes('class="signin-preview" open aria-labelledby="webLoginTitle"'));
assert(html.includes('id="webSignupForm"')&&html.includes('id="webForgotForm"'));
assert(html.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
assert(html.includes('transform: translateX(24px) rotate(1.1deg)'));
assert(css.includes('backdrop-filter:none !important'));
assert(css.includes('height:var(--at-v4-paper-height,auto)'));
assert(!/#webLoginDialog\.signin-preview\s*\{[^}]*transform\s*:/s.test(css));
assert(css.includes('font-size:11.55px'));
assert(!css.includes('overflow-y:auto'));

function simulate(isDesktop){
 const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
 const originalHeights=[475,642,340,406,391];
 const screen=ids.map((id,i)=>({id,hidden:i!==0}));
 const style={},gapStyle={},classes=new Set(),queue=[];
 let observerCallback;
 const sheet={
  classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},
  querySelector:q=>q==='.at-login-form-panel'?panel:q==='.signin-preview-foot'?footer:null,
  insertBefore:(node,before)=>{assert.equal(node.className,'at-v4-paper-spacer');assert.equal(before,footer)},
  style:{setProperty:(k,v)=>{style[k]=v},removeProperty:k=>delete style[k]},
  get offsetHeight(){
   const i=Math.max(0,screen.findIndex(x=>!x.hidden));
   let h=originalHeights[i]+parseInt(gapStyle['--at-v4-paper-spacer']||0);
   if(!classes.has('at-v4-measure')&&style['--at-v4-paper-height'])
     h=Math.max(h,parseInt(style['--at-v4-paper-height']));
   return h;
  }
 };
 const panel={},footer={};
 const document={
  readyState:'complete',
  getElementById:id=>id==='webLoginDialog'?sheet:screen.find(x=>x.id===id),
  createElement:()=>({className:'',setAttribute(){},style:{setProperty:(k,v)=>{gapStyle[k]=v},removeProperty:k=>delete gapStyle[k]}}),
  addEventListener(){}
 };
 const media={matches:isDesktop,addEventListener(){}};
 const window={addEventListener(){}};
 class MutationObserver{constructor(cb){observerCallback=cb}observe(){}}
 const raf=callback=>{queue.push(callback);return queue.length};
 runInNewContext(js,{document,window,matchMedia:()=>media,
  MutationObserver,requestAnimationFrame:raf});
 while(queue.length)queue.shift()();
 if(isDesktop){
  assert.equal(style['--at-v4-paper-height'],'644px');
  assert.equal(gapStyle['--at-v4-paper-spacer'],'169px');
  screen.forEach((s,i)=>{s.hidden=i!==2});
  observerCallback([{attributeName:'data-auth-screen'}]);
  while(queue.length)queue.shift()();
  assert.equal(style['--at-v4-paper-height'],'644px');
  assert.equal(gapStyle['--at-v4-paper-spacer'],'304px');
  assert.deepEqual(screen.map(s=>s.hidden),[true,true,false,true,true]);
 } else assert.equal(style['--at-v4-paper-height'],undefined);
}
simulate(true);simulate(false);
console.log('V4 native rail/layout + fixed auth sheet + separate scene2 animation: PASS');
