import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const mobileCss=read('docs/assets/signin-swipe-nav-r17.css');
const sidebar=read('docs/web/sidebar-avatar-v24.css');
const detector=read('docs/assets/responsive-type-v1.js');
const build=read('cloudflare/pages/build.mjs');
test('Mobile scene03/04 natural flow wins over desktop sticky',()=>{
 assert(mobileCss.includes('Critical mobile overlap fix'));
 assert(mobileCss.includes('@media (min-width:820px) and (min-height:580px)'));
 assert(mobileCss.includes('height:calc(347.368421svh - 66px)'));
 assert(mobileCss.includes('@media (max-width:819px), (max-height:579px)'));
 assert(mobileCss.includes('height:auto!important'));
 assert(mobileCss.includes('position:relative!important'));
 assert(mobileCss.includes('overflow:visible!important'));
});
test('Sidebar LED colors target only three buttons',()=>{
 for(const [id,color] of [
 ['atSideDownloadBundle','#ef2142'],
 ['atSidebarThemeToggle','#f5c72e'],
 ['webLiteHeader','#18ba65']]){
  assert(sidebar.includes('#'+id+'{--at-led-color:'+color+'}'));
 }
 assert(sidebar.includes('@keyframes at-sidebar-led-sweep'));
 assert(sidebar.includes('prefers-reduced-motion:reduce'));
});
test('2 percent font only on mobile or desktop narrower than half screen',()=>{
 function detect(ua,width,avail,coarse=false){
  const attr=new Set(),listeners={};const html={toggleAttribute(n,v){if(v)attr.add(n);else attr.delete(n)}};
  const win={innerWidth:width,screen:{availWidth:avail,width:avail,height:900},
   navigator:{userAgent:ua},document:{documentElement:html},
   matchMedia:()=>({matches:coarse}),requestAnimationFrame:f=>f(),
   addEventListener(k,f){listeners[k]=f}};
  win.window=win;
  runInNewContext(detector,win);
  return attr.has('data-at-type-compact');
 }
 assert(detect('Mozilla/5.0 Android',390,390));
 assert(detect('Mozilla/5.0 Windows',780,1600));
 assert(!detect('Mozilla/5.0 Windows',816,1600));
 assert(!detect('Mozilla/5.0 Windows',1520,1600));
 assert(build.includes('responsive-type-v1.js?v=20261123-type98'));
 assert(build.includes('responsive-type-v1.css?v=20261123-type98'));
});
