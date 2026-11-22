import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=rel=>readFileSync(resolve(root,rel),'utf8');
const js=read('docs/assets/desktop-cinematic-scroll-v3.js');
const css=read('docs/assets/desktop-cinematic-scroll-v3.css');

assert.match(js,/matchMedia\('\(min-width: 820px\)'\)/);
assert.match(js,/prefers-reduced-motion: reduce/);
assert.match(js,/motionEnabled = \(\) => desktopMedia\.matches/);
assert.match(js,/const forced = new URLSearchParams/);
assert.match(js,/requestAnimationFrame\(paint\)/);
assert.match(js,/addEventListener\('scroll', schedule, \{ passive: true \}\)/);
assert.doesNotMatch(js,/matchMedia\([^\n]*(?:hover: hover|pointer: fine)/);
assert.doesNotMatch(css,/@media[^\n]*(?:hover: hover|pointer: fine)/);
assert.match(css,/html\.at-desktop-scroll-v3/);
for(const route of ['signin','gioi-thieu']){
  const html=read('docs/'+route+'/index.html');
  assert.equal((html.match(/desktop-cinematic-scroll-v3\.js/g)||[]).length,1,route+' JS');
  assert.equal((html.match(/desktop-cinematic-scroll-v3\.css/g)||[]).length,1,route+' CSS');
  assert(!html.includes('desktop-cinematic-scroll-v2.js'),route+' old JS');
}
console.log('Desktop Coc Coc cinematic scroll v3: source gating, resources and passive scrolling OK');
