import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=path=>readFileSync(resolve(root,path),'utf8');
const html=read('docs/signin/index.html');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const cinema=read('docs/assets/desktop-cinematic-scenes-v5.js');
const auth=read('docs/signin/signin-auth-v1.js');
const fixed=read('docs/signin/v4-auth-fixed-height-v10.js');
const build=read('cloudflare/pages/build.mjs');
for(const js of [cinema,auth,fixed])new Script(js);
assert.equal(html.split('CUỘN ĐỂ CHUYỂN CẢNH').length-1,1,
 'One hint only: the footer progress stays, the caption moves to the top');
assert(html.includes('class="at-story-scroll-hint"'));
assert(html.includes('<span id="story-step-label">'));
assert(html.includes('signin-swipe-nav-r17.css?v=20261123-fit0506footer'));
assert(html.includes('desktop-cinematic-scenes-v5.js?v=20261122-clean28'));
assert(build.includes("signin-swipe-nav-r17.css?v=20261123-fit0506footer"));
assert(css.includes('[data-at-theme="light"]'));
assert(css.includes('[data-at-theme="dark"]'));
assert(css.includes('button#atAuthPinnedBack'));
assert(css.includes('-webkit-text-fill-color:#18202b!important'));
assert(css.includes('-webkit-text-fill-color:#f4f4f5!important'));
assert(css.includes('.at-story-scroll-hint'));
assert(css.includes('position:fixed;top:calc(66px + 2px);right:12px'));
assert(auth.includes('duration:570'),'Keep R17 570ms internal auth swipe');
assert(fixed.includes("setScreen:setPinnedScreen"),'Keep the four anchored auth controls');
assert(!html.includes('signin-auth-r18.css'),'Do not load obsolete full-paper R18 overrides');
assert(html.includes('signin-scene2-active-motion-r16.js?v=20261122-gentle17'),
 'Original gentle four-illustration animation must remain unchanged');
assert(cinema.includes("wipeAnimation=curtain.animate"),'Use compositor for /signin scene wipe');
assert(cinema.includes('deepIntro'),'Skip distant sections during the first two scenes');
assert(html.includes("storyGeometryCache"),'Reuse static stage measurements');
assert(html.includes("if(!cinema)"),'Keep legacy mode for non-V5 browsers');

const classes=new Set(['at-signin-page']);
const classList={
 contains:k=>classes.has(k),
 add:(...names)=>names.forEach(n=>classes.add(n)),
 remove:(...names)=>names.forEach(n=>classes.delete(n)),
 toggle:(name,on)=>{if(on===undefined)on=!classes.has(name);if(on)classes.add(name);else classes.delete(name);return on}
};
const docRoot={dataset:{},classList};
let rect={top:0,bottom:2400},sectionReads=0,attrWrites=0,
 curtainFrames=[],snapWrites=0;
const handlers={},frames=[];
const makePanel=i=>({
 dataset:{storyName:['ĐĂNG NHẬP','TRA CỨU','AI TENDOO'][i]},
 inert:false,style:{setProperty(){},removeProperty(){}},
 classList:{toggle(){},remove(){}},
 setAttribute(){attrWrites++},removeAttribute(){}
});
const panels=[0,1,2].map(makePanel);
const sticky={offsetHeight:800,getBoundingClientRect:()=>({height:800})};
const reel={
 offsetHeight:3000,getBoundingClientRect:()=>({...rect,height:rect.bottom-rect.top}),querySelector:()=>sticky,
 querySelectorAll:()=>panels,appendChild(){}
};
const sections=Array.from({length:7},(_,i)=>({
 id:'section-'+i,querySelectorAll:()=>[],
 getBoundingClientRect(){sectionReads++;return {top:2700+i*400,bottom:3000+i*400}},
 classList:{toggle(){},remove(){}}
}));
const curtain={
 classList:{add(){},remove(){}},
 addEventListener(){},
 animate(keyframes,options){
  curtainFrames.push({keyframes,options});
  return {cancel(){}};
 },
 get offsetWidth(){throw Error('Forced layout read during /signin wipe')}
};
const stageLabel={dataset:{},textContent:''};
const progress={style:{transform:''}};
const document={
 documentElement:docRoot,hidden:false,
 getElementById(id){
  return ({
   'story-reel':reel,'scene-curtain':curtain,
   'story-progress-line':progress,'story-step-label':stageLabel
  })[id]||null;
 },
 querySelectorAll:()=>sections,
 createElement:()=>({className:'',setAttribute(){},
  style:{set top(v){snapWrites++}}}),
 addEventListener(){}
};
const window={
 innerHeight:800,get scrollY(){return -rect.top},
 addEventListener:(k,cb)=>{handlers[k]=cb}
};
const matchMedia=()=>({matches:true,addEventListener(){}});
const requestAnimationFrame=cb=>{frames.push(cb);return frames.length};
runInNewContext(cinema,{
 document,window,location:{search:'?motion=on'},
 URLSearchParams,matchMedia,requestAnimationFrame
});
assert.equal(sectionReads,0,'Scene 01 must not measure 7 offscreen sections');
assert.equal(attrWrites,3,'Initial scene writes accessibility state once');
assert.equal(snapWrites,3,'Compute three snap offsets once');
rect={top:-900,bottom:1500};
reel.getBoundingClientRect=()=>({...rect,height:rect.bottom-rect.top});
handlers.scroll();
while(frames.length)frames.shift()();
assert.equal(sectionReads,0,'Scene 02 must not measure offscreen sections');
assert.equal(attrWrites,6,'Only scene change updates ARIA/class state');
assert.equal(snapWrites,3,'Unchanged rail snap dimensions must not be rewritten');
assert.equal(curtainFrames.length,0,'Door chapters must not trigger a competing curtain wipe');
assert(classes.has('at-cinema-door-r21'),'Flat horizontal door mode must activate on /signin');
handlers.scroll();
while(frames.length)frames.shift()();
assert.equal(attrWrites,6,'Scrolling inside one scene must not rewrite ARIA attributes');
assert.equal(snapWrites,3,'Scrolling should not repeatedly rewrite snap markers');
console.log('PASS: R20 light/dark auth, single top hint, R17 swipe, lower scroll DOM work, compositor wipe');
