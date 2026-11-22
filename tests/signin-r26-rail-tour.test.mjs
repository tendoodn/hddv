import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=path=>readFileSync(resolve(root,path),'utf8');
const html=read('docs/signin/index.html');
const nav=read('docs/assets/scene-navigation-v10.js');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const build=read('cloudflare/pages/build.mjs');
new Script(nav);
const parts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
for(const item of parts)if(item[1].trim())new Script(item[1]);
assert.equal((html.match(/id="at-story-auto-tour"/g)||[]).length,1,
  'Exactly one original scroll caption becomes a button');
assert(html.includes('>CUỘN ĐỂ CHUYỂN CẢNH <b>↓</b></button>'),
  'Do not change label or arrow');
assert(html.includes('aria-pressed="false"')&&html.includes('type="button"'),
  'Auto tour must be an accessible real button');
assert(!html.includes('class="at-story-scroll-hint" aria-hidden'),
  'Hint must no longer be hidden from assistive technology');
assert(css.includes('pointer-events:auto;cursor:pointer'));
assert(css.includes('.at-story-scroll-hint:focus-visible'));
assert(html.includes("window.AutoTaxMarkSceneActive=setActiveScene"));
assert(html.includes("intro.bottom>headerHeight+4"),
  'Section 04 observer must not steal 03 highlight');
assert(html.includes("!document.querySelector('.scene-dot[href=\"#'+activeId+'\"].is-active')"),
  'Sticky scene director must repair stale rail state');
assert(nav.includes('markScene(id);'),'Direct navigation highlights target immediately');
assert(nav.includes('tourStops=['),'Auto tour must follow numbered scenes plus intervening sections');
for(const id of ['dang-nhap','trang-chu','ai-tendoo','tinh-nang',
 'giai-phap','pdf-source','he-sinh-thai','quy-trinh','tinh-huong',
 'goi','faq','lien-he'])assert(nav.includes("'"+id+"'"),
  'Auto tour must include '+id);
assert(nav.includes("getBoundingClientRect().bottom+"),'Tour must finish at real page bottom');
assert(nav.includes('function stopTour()'));
assert(nav.includes('window.addEventListener(\'wheel\''));
assert(nav.includes('window.addEventListener(\'touchstart\''));
assert(nav.includes("document.addEventListener('pointerdown'"));
assert(nav.includes("document.addEventListener('keydown'"));
assert(nav.includes("document.addEventListener('visibilitychange'"));
assert(nav.includes('if(token===tourToken)tourStep(index+1,token)'),
  'An interrupted tour must not restart from stale completion callbacks');
assert(nav.includes('onDone:()=>{if(token===tourToken)endTour();}'));
assert(nav.includes('This mode is explicitly OPTED INTO by a real click'));
assert(!nav.includes("if(new URLSearchParams(location.search).get('motion')==='off' ||"),
 'Explicit click must never silently refuse a user-initiated tour');
assert(nav.includes("tourButton.setAttribute('data-touring','true')"));
assert(nav.includes('event.stopPropagation();'));
assert(html.includes('scene-navigation-v10.js?v=20261122-clean28'));
assert(html.includes('signin-swipe-nav-r17.css?v=20261123-fit0506footer'));
assert(build.includes("scene-navigation-v10.js',page.startsWith('signin/')?'20261122-clean28'"));
assert(build.includes("signin-swipe-nav-r17.css?v=20261123-fit0506footer"));
assert(html.includes('desktop-cinematic-scenes-v5.js?v=20261122-clean28'),
 'Do not touch R25 cinematic transitions');
assert(html.includes('signin-auth-v1.js?v=20261122-authswipe17-r19'),
 'Do not touch R19 internal form motions');
console.log('PASS: R28 explicit click starts tour regardless of OS reduced-motion; cancel and scene rail preserved');
