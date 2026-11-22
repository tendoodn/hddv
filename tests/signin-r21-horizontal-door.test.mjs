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
assert.equal(html.split('CUỘN ĐỂ CHUYỂN CẢNH').length-1,1);
assert(html.indexOf('class="at-story-scroll-hint"')<html.indexOf('<main id="noi-dung">'),
 'The single scroll hint must be outside the sticky three-scene reel');
assert(authCss.includes('position:fixed;top:calc(66px + 9px);right:19px'));
for(const asset of [
 'desktop-cinematic-scenes-v5.js?v=20261122-bidoors25',
 'desktop-cinematic-scenes-v5.css?v=20261122-bidoors25',
 'scene-navigation-v10.js?v=20261122-bidoors25',
 'signin-swipe-nav-r17.css?v=20261122-bidoors25'
])assert(html.includes(asset),'Missing scoped R21 asset: '+asset);
assert(build.includes("20261122-bidoors25"));
assert(css.includes('at-cinema-door-r21'));
assert(css.includes('transform:translate3d(var(--at-door-x,100%),var(--at-door-y,0vh),0)!important'));
assert(css.includes('clip-path:none!important'));
assert(css.includes('--at-door-four-x'));
assert(css.includes('--at-r22-left-offset'));
assert(css.includes('--at-r24-right-zoom'));
assert(css.includes('at-r24-fragment-layer'));
assert(css.includes('scale:var(--at-r24-right-zoom,1)'));
assert.equal((html.match(/--at-r24-x:/g)||[]).length,24,'24 independent, lightweight shards');
assert(cinema.includes("panel.style.setProperty('--at-r22-right-offset'"),'R25 opening right leaf must be driven by scene progress');
assert(cinema.includes('const half=clamp(position)'));
assert(nav.includes("doorIds=['dang-nhap','trang-chu','ai-tendoo','tinh-nang']"));
assert(nav.includes("Math.cos(Math.PI*t)"));
assert(nav.includes("passive:false"));
assert(nav.includes("Math.max(1140,Math.min(1690"));
assert(html.includes('signin-auth-v1.js?v=20261122-authswipe17-r19'),
 'R19 form swipe must remain unmodified');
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
let scrollY=0,animations=0;
const panels=Array.from({length:3},(_,i)=>({
 dataset:{storyName:['Đăng nhập','Tra cứu','AI Tendoo'][i]},
 style:vars(),inert:false,classList:{toggle(){},remove(){}},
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
 getElementById:id=>id==='story-reel'?reel:id==='scene-curtain'?curtain:null,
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
const move=y=>{
 scrollY=y;handlers.scroll();
 while(pending.length)pending.shift()();
 return panels.map(p=>p.style.values['--at-door-x']);
};
assert.deepEqual(move(0),['0.000%','0.000%','0.000%']);
assert.equal(panels[1].style.values['--at-r22-left-offset'],'-110.000vw');
assert.equal(panels[1].style.values['--at-r24-right-visible'],'0.0000');
assert.equal(panels[1].style.values['--at-r24-right-zoom'],'0.7600');
assert.deepEqual(move(404.5),['0.000%','0.000%','0.000%']);
assert.equal(panels[1].style.values['--at-r22-left-offset'],'-55.000vw');
assert(Number(panels[1].style.values['--at-r24-dust-opacity'])>.5,'Fracture fragments appear during transition');
assert(Number(panels[1].style.values['--at-r24-right-visible'])>0,'Zoom reveal begins before panels meet');
assert(Number(panels[1].style.values['--at-r24-right-zoom'])<1,'Right content expands from center');
assert.deepEqual(move(809),['0.000%','0.000%','0.000%']);
assert.equal(panels[1].style.values['--at-r22-left-offset'],'0.000vw');
assert.equal(panels[1].style.values['--at-r24-right-zoom'],'1.0000');
assert(Number(panels[0].style.values['--at-r25-first-dust'])===0);
assert.equal(panels[1].style.values['--at-r24-right-visible'],'1.0000');
assert.equal(panels[1].style.values['--at-r24-dust-opacity'],'0.0000');
assert.deepEqual(move(1246.5),['0.000%','0.000%','0.000%'],
 '02→03 opens two content halves without moving parent panel');
assert.equal(panels[1].style.values['--at-r22-left-offset'],'-55.000vw');
assert.equal(panels[1].style.values['--at-r22-right-offset'],'55.000vw');
assert.equal(panels[2].style.values['--at-r25-page-zoom'],'0.8900');
assert.equal(panels[2].style.values['--at-r25-page-opacity'],'0.5000');
assert.equal(panels[2].style.values['--at-door-y'],'0vh',
 '03 must zoom from centre, not rise from below');
assert.deepEqual(move(1684),['0.000%','0.000%','0.000%']);
assert.equal(panels[1].style.values['--at-r22-left-offset'],'-110.000vw');
assert.equal(panels[1].style.values['--at-r22-right-offset'],'110.000vw');
assert.equal(panels[2].style.values['--at-r25-page-zoom'],'1');
const transition=move(2058);
assert(Math.abs(parseFloat(transition[2])+50)<.001,
 '03→04 must retain the approved leftward exit');
move(2432);
assert.equal(sections[0].style.values['--at-door-four-x'],'0.000vw');
move(1684);move(1246.5);
assert(classes.has('at-r25-reverse-23'),'Reverse traversal uses opposite door leaves');
assert.equal(panels[2].style.values['--at-r25-three-left'],'-55.000vw');
assert.equal(panels[2].style.values['--at-r25-three-right'],'55.000vw');
assert.equal(panels[1].style.values['--at-r25-page-zoom'],'0.8900');
assert.equal(panels[1].style.values['--at-r25-page-opacity'],'0.5000');
move(809);
assert.equal(panels[1].style.values['--at-r25-page-zoom'],'1.0000');
assert.equal(animations,0,'No competing legacy curtain across scenes 01–04');
assert(classes.has('at-cinema-door-r21'));
console.log('PASS: R25 first-screen dust, opening leaves both ways, centered next-scene zoom, scene04 preserved');
