import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=file=>readFileSync(resolve(root,file),'utf8');
const html=read('docs/signin/index.html');
const css=read('docs/assets/desktop-cinematic-scenes-v5.css');
const authCss=read('docs/assets/signin-swipe-nav-r17.css');
const cinema=read('docs/assets/desktop-cinematic-scenes-v5.js');
const nav=read('docs/assets/scene-navigation-v10.js');
const build=read('cloudflare/pages/build.mjs');
for(const source of [cinema,nav])new Script(source);
for(const asset of [
 'desktop-cinematic-scenes-v5.js?v=20261122-title-dust27',
 'desktop-cinematic-scenes-v5.css?v=20261122-title-dust27',
 'scene-navigation-v10.js?v=20261122-easter26',
 'signin-swipe-nav-r17.css?v=20261122-motion26'
])assert(html.includes(asset),'Missing scoped R26 asset: '+asset);
assert(build.includes('20261122-motion26'));
assert(css.includes('R26 approved spec'));
assert(css.includes('R27 PREVIEW ONLY'));
assert(css.includes('width:3px!important'));
assert(css.includes('height:3px!important'));
assert(css.includes('var(--at-r27-right-opacity,1)'));
assert(css.includes('var(--at-r27-right-blur,0px)'));
assert(css.includes('var(--at-r27-mote-scatter,0)'));
assert(cinema.includes('R27 preview: match the approved auth-title dissolve'));
assert(cinema.includes('const phase=outgoing'));
assert(cinema.includes('outgoing?phase*phase:1-Math.pow(1-phase,3)'));
const override=css.slice(css.indexOf('/* R26 approved spec'));
for(const selector of [
  '#dang-nhap.story-panel .story-layout > .story-copy',
  '#trang-chu.story-panel .story-layout > .story-copy',
  '#ai-tendoo.story-panel .story-layout > .story-copy',
  '#trang-chu.story-panel .story-layout > .story-visual',
  '#ai-tendoo.story-panel .story-layout > .ai-console',
  '#trang-chu.story-panel .story-layout > .story-visual > .hero-visual'
]){
 assert(override.includes(selector),'R26 must outrank old R22/R25 selector: '+selector);
}
assert(!override.includes('#trang-chu .story-layout > .story-copy'),
 'Do not drop .story-panel specificity; this hides the whole scene02 copy');
assert(html.includes('desktop-cinematic-scenes-v5.css?v=20261122-title-dust27'),
 'Direct #trang-chu route must load the fixed CSS, not cached R26');
assert(css.includes('var(--at-r26-root-opacity,1)'));
assert(css.includes('var(--at-r26-left-x,0vw)'));
assert(css.includes('var(--at-r26-right-x,0vw)'));
assert(css.includes('var(--at-r26-right-opacity,1)'));
assert(css.includes('var(--at-r26-dust-opacity,0)'));
assert(css.includes('clamp(2px,calc(var(--r25-size,13px) * .30),6px)'));
assert(css.includes('clamp(2px,calc(var(--at-r24-size,14px) * .30),6px)'));
assert.equal((html.match(/--r25-x:/g)||[]).length,28);
assert.equal((html.match(/--at-r24-x:/g)||[]).length,24);
assert(!cinema.includes("panel.style.setProperty('--at-r25-page-zoom'"),
 'Old R25 whole-panel paint loop must not compete with R26');
assert(!cinema.includes("panel.style.setProperty('--at-r24-right-zoom'"),
 'Incoming 01↔02 right half must fade only, not zoom');
assert(nav.includes("Math.cos(Math.PI*t)"),'Approved smooth navigation duration remains');
assert(html.includes('signin-auth-v1.js?v=20261122-authswipe17-r19'));
assert(html.includes('signin-scene2-active-motion-r16.js?v=20261122-gentle17'));

const classes=new Set(['at-signin-page']);
const classList={
 contains:key=>classes.has(key),
 add:(...keys)=>keys.forEach(key=>classes.add(key)),
 remove:(...keys)=>keys.forEach(key=>classes.delete(key)),
 toggle:(key,active)=>{if(active)classes.add(key);else classes.delete(key)}
};
const vars=()=>({values:{},setProperty(key,value){this.values[key]=value},
 removeProperty(key){delete this.values[key]}});
let scrollY=0,animations=0,styleWrites=0;
const panels=Array.from({length:3},(_,i)=>({
 dataset:{storyName:['Đăng nhập','Tra cứu','AI Tendoo'][i]},
 style:{values:{},setProperty(key,value){this.values[key]=value;styleWrites++},
  removeProperty(key){delete this.values[key]}},
 inert:false,classList:{toggle(){},remove(){}},
 setAttribute(){},removeAttribute(){}
}));
const sticky={offsetHeight:750,getBoundingClientRect:()=>({height:750})};
const reel={offsetHeight:2500,
 getBoundingClientRect(){return {top:-scrollY,bottom:2500-scrollY,height:2500}},
 querySelector:()=>sticky,querySelectorAll:()=>panels,appendChild(){}};
const sections=Array.from({length:7},(_,i)=>({
 id:i===0?'tinh-nang':'other-'+i,style:vars(),querySelectorAll:()=>[],
 getBoundingClientRect(){return {top:2500-scrollY+i*900,bottom:3400-scrollY+i*900}},
 classList:{toggle(){},remove(){}}
}));
const curtain={classList:{remove(){},add(){}},addEventListener(){},
 animate(){animations++;return {cancel(){}}}};
const handlers={},pending=[];
const document={
 documentElement:{classList,dataset:{}},hidden:false,
 getElementById:id=>id==='story-reel'?reel:id==='scene-curtain'?curtain:
  id==='site-header'?{getBoundingClientRect:()=>({height:66})}:null,
 querySelectorAll:()=>sections,
 createElement:()=>({style:{},setAttribute(){}}),addEventListener(){}
};
const window={innerHeight:800,get scrollY(){return scrollY},
 addEventListener:(name,handler)=>handlers[name]=handler};
runInNewContext(cinema,{
 document,window,location:{search:'?motion=on'},
 URLSearchParams,matchMedia:()=>({matches:true,addEventListener(){}}),
 requestAnimationFrame:callback=>{pending.push(callback);return pending.length}
});
function move(y){
 scrollY=y;handlers.scroll();
 while(pending.length)pending.shift()();
 return panels.map(panel=>panel.style.values);
}
let v=move(0);
assert.equal(v[0]['--at-r26-left-x'],'0.000vw');
assert.equal(v[0]['--at-r26-left-opacity'],'1.0000');
assert.equal(v[1]['--at-r26-left-x'],'-110.000vw');
assert.equal(v[1]['--at-r26-right-opacity'],'0.0000');
v=move(177.98);
assert.equal(v[0]['--at-r27-right-opacity'],'0.7500',
 '01 RIGHT exits with the same ease-in dissolve rhythm as auth titles');
assert.equal(v[0]['--at-r27-mote-opacity'],'0.7000');
assert.equal(v[1]['--at-r27-right-opacity'],'0.0000');
v=move(404.5);
assert.equal(v[0]['--at-r26-left-x'],'-55.000vw');
assert.equal(v[0]['--at-r26-left-opacity'],'0.5000');
assert.equal(v[0]['--at-r26-left-scale'],'0.9300');
assert.equal(v[0]['--at-r26-dust-opacity'],'0.9000');
assert.equal(v[0]['--at-r26-right-opacity'],'0.5000');
assert.equal(v[1]['--at-r26-left-x'],'-55.000vw');
assert.equal(v[1]['--at-r26-left-scale'],'1');
assert.equal(v[1]['--at-r26-right-opacity'],'0.5000');
assert.equal(v[1]['--at-r26-dust-opacity'],'0');
v=move(582.48);
assert.equal(v[1]['--at-r27-right-opacity'],'0.8750',
 '02 RIGHT reappears with the auth-title ease-out rhythm');
assert.equal(v[1]['--at-r27-right-blur'],'0.500px');
v=move(809);
assert.equal(v[1]['--at-r26-left-x'],'0.000vw');
assert.equal(v[1]['--at-r26-left-opacity'],'1',
 'Scene02 copy must be fully opaque at #trang-chu, including direct navigation');
assert.equal(v[1]['--at-r26-left-scale'],'1',
 'Scene02 copy must be full-size when settled');
assert.equal(v[1]['--at-door-opacity'],'1',
 'The whole Scene02 panel must be visible at its anchor');
assert.equal(v[1]['--at-door-x'],'0.000%',
 'Scene02 must not inherit an offscreen translation');
assert.equal(v[1]['--at-r26-right-opacity'],'1.0000');
v=move(1246.5);
assert.equal(v[1]['--at-r26-left-x'],'55.000vw',
 '02 left door MUST move left→right');
assert.equal(v[1]['--at-r26-right-x'],'-55.000vw',
 '02 right door MUST move right→left');
assert.equal(v[2]['--at-r26-root-scale'],'0.8900',
 '03 must zoom FROM CENTER');
assert.equal(v[2]['--at-r26-root-opacity'],'0.5000',
 '03 must fade in during centered zoom');
v=move(1684);
assert.equal(v[1]['--at-r26-left-x'],'110.000vw');
assert.equal(v[1]['--at-r26-right-x'],'-110.000vw');
assert.equal(v[2]['--at-r26-root-scale'],'1');
v=move(2058);
assert.equal(v[2]['--at-door-x'],'-50.000%',
 '03→04 must keep its original horizontal exit');
v=move(2432);
assert.equal(sections[0].style.values['--at-door-four-x'],'0.000vw');
move(1684);
v=move(1246.5);
assert(classes.has('at-r25-reverse-23'));
assert.equal(v[2]['--at-r26-left-x'],'55.000vw',
 '03 left door must open left→right on 03→02');
assert.equal(v[2]['--at-r26-right-x'],'-55.000vw',
 '03 right door must open right→left on 03→02');
assert.equal(v[1]['--at-r26-root-scale'],'0.8900',
 '02 must zoom from center on reverse 03→02');
assert.equal(v[1]['--at-r26-root-opacity'],'0.5000');
move(809);
v=move(631.02);
assert.equal(v[1]['--at-r27-right-opacity'],'0.7500',
 '02 RIGHT must dissolve on 02→01');
assert.equal(v[1]['--at-r27-mote-opacity'],'0.7000');
v=move(404.5);
assert(classes.has('at-r26-reverse-12'));
assert.equal(v[1]['--at-r26-left-x'],'-55.000vw');
assert.equal(v[1]['--at-r26-left-opacity'],'0.5000');
assert.equal(v[1]['--at-r26-left-scale'],'0.9300');
assert.equal(v[1]['--at-r26-dust-opacity'],'0.9000',
 '02 outgoing RIGHT dissolves only on reverse');
assert.equal(v[0]['--at-r26-right-opacity'],'0.5000',
 '01 incoming RIGHT only fades to clear');
v=move(226.52);
assert.equal(v[0]['--at-r27-right-opacity'],'0.8750',
 '01 RIGHT must reappear on 02→01');
v=move(0);
assert.equal(v[0]['--at-r26-right-opacity'],'1.0000');
assert.equal(v[0]['--at-r27-right-opacity'],'1.0000');
assert.equal(v[1]['--at-r26-dust-opacity'],'0.0000');
assert.equal(animations,0,'No competing curtain animation on scenes 01–04');
// Cheap performance guard: a second paint at the same scroll position should
// make no additional R26 property writes.
const before=styleWrites;move(0);
assert.equal(styleWrites,before,'Static scroll frame must not repeat style writes');
console.log('PASS: R27 reversible auth-title right dissolve; R26 left halves, 02↔03, 03→04 and frame caching preserved');
