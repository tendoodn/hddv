import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const load=p=>readFileSync(resolve(root,p),'utf8');
const html=load('docs/signin/index.html');
const css=load('docs/assets/signin-swipe-nav-r17.css');
const motionCss=load('docs/assets/desktop-cinematic-scenes-v5.css');
const motionJs=load('docs/assets/desktop-cinematic-scenes-v5.js');
const nav=load('docs/assets/scene-navigation-v10.js');
const auth=load('docs/signin/v4-auth-fixed-height-v10.js');
const build=load('cloudflare/pages/build.mjs');
for(const code of [motionJs,nav,auth])new Script(code);
assert.equal((html.match(/class="at-r25-first-shards"/g)||[]).length,1);
assert.equal((html.match(/--r25-x:/g)||[]).length,28,
 'Original scene 01 must break into 28 particle fragments on forward 01→02');
assert(motionCss.includes('--at-r26-dust-opacity'));
assert(motionCss.includes('at-r25-reverse-23'));
assert(motionCss.includes('at-r25-door23-active'));
assert(motionCss.includes('var(--at-r26-root-scale,1)'));
assert(motionCss.includes('var(--at-r26-right-x,0vw)'));
assert(motionJs.includes('reverseDoor23'));
assert(motionJs.includes('const reverse=reverseDoor23;'));
assert(motionJs.includes('const opening=ease(t)'));
assert(motionJs.includes('--at-r26-right-x'));
assert(motionJs.includes('--at-r26-dust-scatter'));
assert(motionJs.includes('reelRect.height-sticky.getBoundingClientRect().height'));
assert(nav.includes('reel.getBoundingClientRect().height-sticky.getBoundingClientRect().height'));
assert(auth.includes('active.getBoundingClientRect().height/bodyZoom'));
assert(auth.includes('headerRect.width/bodyZoom'));
assert(css.includes('html.at-signin-page body{'));
assert(css.includes('zoom:.95;'));
assert(css.includes('width:100%;'));
assert(css.includes('347.368421svh - 66px'));
assert(css.includes('105.263158svh - 66px'));
assert(css.includes('#goi .plan-card.plan-featured .plan-ribbon'));
assert(css.includes('width:72%!important'));
assert(css.includes('top:calc(21.15cqw - 12px)!important'));
assert(css.includes('right:-10%!important'));
assert(css.includes('container-type:inline-size'));
assert(css.includes('overflow:hidden'));
assert(css.includes('font-size:clamp(7px,2.1cqw,9px)'));
// R26 ribbon geometry is calculated from card width, NOT the viewport.
// The diagonal should cross the card top and right edges at each size.
for(const width of [280,320,446,560]){
  const theta=36*Math.PI/180;
  const ribbonWidth=.72*width;
  const centerX=width+.10*width-ribbonWidth/2;
  const centerY=.2115*width-12+12;
  const halfX=Math.cos(theta)*ribbonWidth/2;
  const halfY=Math.sin(theta)*ribbonWidth/2;
  assert(Math.abs(centerY-halfY)<2,'Ribbon must meet top edge at '+width);
  assert(centerX+halfX>width,'Ribbon must meet right edge at '+width);
  assert(centerX-halfX>width*.35,'Sash must not cover card title at '+width);
}
assert(css.includes('#pdf-source .pdf-demo'));
assert(css.includes('overflow-wrap:anywhere'));
assert(html.includes('signin-scene2-active-motion-r16.js?v=20261122-gentle17'));
assert(html.includes('signin-auth-v1.js?v=20261122-authswipe17-r19'));
for(const asset of [
 'desktop-cinematic-scenes-v5.js?v=20261122-title-dust27',
 'desktop-cinematic-scenes-v5.css?v=20261122-title-dust27',
 'scene-navigation-v10.js?v=20261122-easter26',
 'signin-swipe-nav-r17.css?v=20261122-motion26',
 'v4-auth-fixed-height-v10.js?v=20261122-bidoors25'
])assert(html.includes(asset),'Missing R25 version: '+asset);
assert(build.includes('20261122-motion26'));
console.log('PASS: R26 fine scene-right dust, bidirectional halves, 95% layout, scene05 PDF and card-width ribbon geometry');
