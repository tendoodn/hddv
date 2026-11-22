import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext, Script} from 'node:vm';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const motion=read('docs/assets/signin-scene2-active-motion-r16.js');
const auth=read('docs/signin/signin-auth-v1.js');
const fixed=read('docs/signin/v4-auth-fixed-height-v10.js');
new Script(motion);new Script(auth);new Script(fixed);
for(const name of ['signin-scene2-active-motion-r16.js?v=20261122-r16',
  'signin-auth-v1.js?v=20261122-authslide16',
  'v4-auth-fixed-height-v10.js?v=20261122-noflash16']) assert(html.includes(name),name);
assert(!auth.includes("matchMedia('(prefers-reduced-motion:no-preference)').matches"));
assert(fixed.includes('naturalHeights.get(active)'));
const measureFunction=fixed.slice(fixed.indexOf('function adjustSpacer()'),fixed.indexOf('function measure()'));
assert(measureFunction.includes('const normal=naturalHeights.get(active)||target'),'No live measurement/hide during form switches');

function runMotion(search,desktop=true){
 const selectors=['#story-reel #trang-chu .float-card-one',
  '#story-reel #trang-chu .float-card-two',
  '#story-reel #trang-chu .phone-mock'];
 const animated=[];
 const items=Object.fromEntries(selectors.map(selector=>[selector,{
  style:{setProperty:(property,value,priority)=>{
   if(property==='animation')assert.equal(priority,'important');
  },removeProperty(){}},
  animate:(frames,opts)=>{
   const animation={frames,opts,play(){},pause(){},cancel(){}};
   animated.push({selector,animation});
   return animation;
  }
 }]));
 const root={classList:{contains:cls=>cls==='at-signin-page'},dataset:{}};
 const document={documentElement:root,querySelector:q=>items[q]||null,hidden:false,addEventListener(){}};
 const matchMedia=()=>({matches:desktop,addEventListener(){}});
 runInNewContext(motion,{document,matchMedia,location:{search},URLSearchParams});
 return {animated,root};
}
const enabled=runMotion('?motion=on');
assert.equal(enabled.animated.length,3);
for(const {animation} of enabled.animated){
 assert.equal(animation.opts.iterations,Infinity);
 assert(animation.frames.length>=5);
 assert(animation.frames.some(f=>f.translate!=='0px 0px'));
}
assert.equal(enabled.root.dataset.atStory2Motion,'3');
assert.equal(runMotion('?motion=off').animated.length,0);
assert.equal(runMotion('',false).animated.length,0);
console.log('PASS: 3 independent compositor animations, cache keys, reduced-motion auth and no-flash form geometry');
