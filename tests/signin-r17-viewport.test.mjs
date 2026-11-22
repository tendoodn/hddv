import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const source=read('docs/signin/v4-auth-fixed-height-v10.js');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const r18=read('docs/assets/signin-auth-r18.css');
new Script(source);
for(const marker of [
 "viewport.id='atAuthSwipeViewport'",
 "header.id='atAuthFixedHeader'",
 "headline.id='atAuthSharedTitle'",
 "back.id='atAuthFixedBack'",
 'screens.forEach(screen=>viewport.appendChild(screen))',
 'Math.max(378,Math.ceil(maximum)+28)',
 "viewport.dataset.atAuthSwiping==='true'"
])assert(source.includes(marker),marker);
assert(!source.includes("sheet.classList.add('at-v4-measure')"));
assert(css.includes('at-auth-swipe-viewport'));
assert(r18.includes('at-auth-fixed-header'));
assert(r18.includes('.signin-preview-links'));
console.log('PASS: R17 viewport preserved and R18 heading/footer independent of the swipe');
