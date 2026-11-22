import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html'),intro=read('docs/gioi-thieu/index.html');
const auth=read('docs/signin/v8-motion-v4-auth-v10.css');
const authJs=read('docs/signin/v4-auth-fixed-height-v10.js');
const navJs=read('docs/assets/scene-navigation-v10.js');
const navCss=read('docs/assets/scene-navigation-v10.css');
for(const page of [html,intro]){
 assert(page.includes('desktop-cinematic-scenes-v5.js?v=20261122-sharp-scenes-v5'));
 assert(page.includes('desktop-cinematic-scenes-v5.css?v=20261122-sharp-scenes-v5'));
 assert(page.includes('scene-navigation-v10.js?v=20261122-anchor13'));
 assert(!page.includes('cinematic-rail-scene2-v7'));
}
assert.equal((html.match(/class="scene-dot/g)||[]).length,10);
assert.equal((intro.match(/class="scene-dot/g)||[]).length,9);
assert(auth.includes('translateX(24px) rotate(1.1deg)!important'));
assert(auth.includes('width:min(100%,433px)'));
assert(auth.includes('padding:24px'));
assert(auth.includes('font-size:11.55px'));
assert(auth.includes('backdrop-filter:none!important'));
assert(auth.includes('height:var(--at-v4-paper-height,auto)'));
assert(!auth.includes('.scene-rail'));
assert(authJs.includes('panel.insertBefore(spacer,footer);'));
assert(!authJs.includes('sheet.insertBefore(spacer,footer)'));
assert(navJs.includes("event.stopPropagation()"));
assert(navCss.includes('at-outside-intro-stages'));

function checkAuth(desktop){
 const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
 const heights=[475,646,331,402,394];
 const screens=ids.map((id,i)=>({id,hidden:i!==0})),classes=new Set();
 const vars={},gap={},frames=[];let observer;
 const footer={};
 const panel={insertBefore:(_,anchor)=>assert.equal(anchor,footer)};
 const paper={
  querySelector:q=>q==='.at-login-form-panel'?panel:q==='.signin-preview-foot'?footer:null,
  classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},
  style:{setProperty:(k,v)=>vars[k]=v,removeProperty:k=>delete vars[k]},
  get offsetHeight(){
   const i=Math.max(0,screens.findIndex(x=>!x.hidden));
   const actual=heights[i]+parseInt(gap['--at-v4-paper-spacer']||0);
   return classes.has('at-v4-measure')?actual:Math.max(actual,parseInt(vars['--at-v4-paper-height']||0));
  }
 };
 const doc={readyState:'complete',
  getElementById:id=>id==='webLoginDialog'?paper:screens.find(x=>x.id===id),
  createElement:()=>({className:'',setAttribute(){},style:{setProperty:(k,v)=>gap[k]=v,removeProperty:k=>delete gap[k]}}),
  addEventListener(){}};
 const win={addEventListener(){}};
 class MutationObserver {constructor(fn){observer=fn}observe(){}}
 runInNewContext(authJs,{document:doc,window:win,
  matchMedia:()=>({matches:desktop,addEventListener(){}}),
  MutationObserver,requestAnimationFrame:fn=>{frames.push(fn);return 1}});
 while(frames.length)frames.shift()();
 assert.deepEqual(screens.map(s=>s.hidden),[false,true,true,true,true]);
 if(desktop){
  assert.equal(vars['--at-v4-paper-height'],'648px');
  screens.forEach((s,i)=>s.hidden=i!==2);
  observer([{attributeName:'data-auth-screen'}]);
  while(frames.length)frames.shift()();
  assert.equal(vars['--at-v4-paper-height'],'648px');
  assert.equal(gap['--at-v4-paper-spacer'],'317px');
 }else assert.equal(vars['--at-v4-paper-height'],undefined);
}
checkAuth(true);checkAuth(false);

function checkNav(desktop){
 const panels=['dang-nhap','trang-chu','ai-tendoo'];
 const tops={ 'dang-nhap':0,'trang-chu':0,'ai-tendoo':0,'tinh-nang':2500,'goi':5100};
 const nodes=Object.fromEntries(Object.entries(tops).map(([id,top])=>[id,{
  id,matches:q=>q==='main section[id]',getBoundingClientRect:()=>({top})
 }]));
 const reel={offsetHeight:2360,getBoundingClientRect:()=>({top:0,bottom:2360}),
  querySelector:()=>({offsetHeight:740}),querySelectorAll:()=>panels.map(id=>nodes[id])};
 const header={getBoundingClientRect:()=>({height:66})};
 const events={},moves=[],classes=new Set();
 const doc={readyState:'complete',
  documentElement:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),
   toggle:(x,yes)=>yes?classes.add(x):classes.delete(x),
   contains:x=>classes.has(x)}},
  getElementById:id=>id==='story-reel'?reel:id==='site-header'?header:nodes[id],
  addEventListener:(ev,fn)=>events['doc'+ev]=fn};
 const win={scrollY:0,scrollTo:arg=>moves.push(arg),
  addEventListener:(ev,fn)=>events[ev]=fn};
 const loc={hash:'',search:'?motion=on'};
 const history={pushState:(_,__,hash)=>loc.hash=hash};
 runInNewContext(navJs,{document:doc,window:win,location:loc,history,
  matchMedia:q=>({matches:q.includes('min-width')?desktop:false}),
  requestAnimationFrame:cb=>cb(),decodeURIComponent});
 function click(id){
  let prevented=false,stopped=false;
  const e={button:0,defaultPrevented:false,
   target:{closest:()=>({getAttribute:()=> '#'+id})},
   preventDefault:()=>prevented=true,stopPropagation:()=>stopped=true};
  events.docclick(e);
  assert(prevented&&stopped);
  return moves.at(-1).top;
 }
 assert.equal(click('trang-chu'),desktop?744:0);
 assert.equal(click('tinh-nang'),2432);
 assert.equal(click('goi'),5032);
 assert.equal(loc.hash,'#goi');
 assert(classes.has('at-outside-intro-stages'));
}
checkNav(true);checkNav(false);
console.log('PASS: V8 animations, V4 auth fixed size, scene links on desktop/mobile');
