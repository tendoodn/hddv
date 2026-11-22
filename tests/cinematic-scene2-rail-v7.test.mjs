import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const css=read('docs/assets/cinematic-rail-scene2-v7.css');
for(const file of ['docs/signin/index.html','docs/gioi-thieu/index.html']){
 const html=read(file);
 const rail=html.match(/<nav class="scene-rail"[\s\S]*?<\/nav>/)?.[0];
 assert(rail,'Missing scene rail: '+file);
 assert.equal((rail.match(/class="scene-dot/g)||[]).length,file.includes('/signin/')?10:9,'Unexpected scene controls: '+file);
 assert(html.includes('/assets/cinematic-rail-scene2-v7.css?v=20261122-rail-idle7'));
 assert(html.includes('class="float-card-one')&&html.includes('class="float-card-two'));
 assert(html.includes('class="phone-mock'));
}
assert(css.includes('top: calc(50dvh + 18px)'));
assert(css.includes('grid-auto-rows: 27px'));
assert(css.includes('max-height: calc(100dvh - 112px)'));
assert(css.includes('.scene-rail .scene-rail-caption'));
assert(css.includes('html.at-cinema-v5 #story-reel #trang-chu.at-cinema-current'));
for(const effect of ['at-scene2-pdf-float','at-scene2-team-float','at-scene2-phone-float']){
 assert(css.includes('animation: '+effect));
 assert(css.includes('@keyframes '+effect));
}
assert(css.includes('infinite alternate !important'),'Idle movement must not stop with wheel');
assert(css.includes('#trang-chu:not(.at-cinema-current)'),'Inactive panels must pause movement');
assert(!css.includes('addEventListener'),'No wheel listeners in CSS');
console.log('Cinematic desktop scene 02 motion and 10-button rail regression: PASS');
