import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const motion=read('docs/assets/signin-scene2-active-motion-r16.js');
const auth=read('docs/signin/signin-auth-v1.js');
const swipe=read('docs/signin/v4-auth-fixed-height-v10.js');
for(const file of [motion,auth,swipe])new Script(file);
for(const query of ['signin-scene2-active-motion-r16.js?v=20261122-gentle17',
 'signin-auth-v1.js?v=20261122-authswipe18clean',
 'v4-auth-fixed-height-v10.js?v=20261122-swipe17'])assert(html.includes(query));
assert(swipe.includes("viewport.id='atAuthSwipeViewport'"));
assert(!swipe.includes('at-v4-measure'));
assert(auth.includes('stage.getBoundingClientRect().height'));
function runMotion(search,desktop=true){
 const selectors=['.float-card-one','.float-card-two','.phone-mock','.device-monitor']
   .map(s=>'#story-reel #trang-chu '+s);
 const entries=[];
 const elements=Object.fromEntries(selectors.map(selector=>[selector,{
  style:{
   getPropertyValue:()=>'',getPropertyPriority:()=>'',setProperty(){},
   removeProperty(){}
  },
  animate:(frames,opts)=>{
   const animation={frames,opts,play(){},pause(){},cancel(){}};
   entries.push({selector,animation});return animation;
  }
 }]));
 const document={documentElement:{classList:{contains:v=>v==='at-signin-page'},dataset:{}},
  querySelector:s=>elements[s]||null,hidden:false,addEventListener(){}};
 runInNewContext(motion,{document,matchMedia:()=>({matches:desktop,addEventListener(){}}),
  location:{search},URLSearchParams});
 return {entries,document};
}
const good=runMotion('?motion=on');
assert.equal(good.entries.length,4,'PDF, Team, phone, tablet all move');
for(const {animation} of good.entries){
 assert.equal(animation.opts.iterations,Infinity);
 assert(animation.opts.duration>=5000);
 assert.equal(animation.frames.length,3);
 assert(animation.frames.some(f=>f.translate!=='0px 0px'));
 assert(animation.frames.every(f=>!Object.hasOwn(f,'rotate')&&!Object.hasOwn(f,'transform')),
  'Original phone and tablet tilt remains intact');
}
assert.equal(good.document.documentElement.dataset.atStory2Motion,'4');
assert.equal(runMotion('?motion=off').entries.length,0);
assert.equal(runMotion('',false).entries.length,0);
console.log('PASS: gentle 5–7s mobile-parity motion on all four stage-02 objects');
