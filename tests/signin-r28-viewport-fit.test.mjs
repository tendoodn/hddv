import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const base=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(base,p),'utf8');
const html=read('docs/signin/index.html');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const build=read('cloudflare/pages/build.mjs');
const fit=css.slice(css.indexOf('/* R28 viewport-fit follow-up:'));

assert(fit.length>2500,'Viewport-fit overrides must be loaded');
assert(html.includes('signin-swipe-nav-r17.css?v=20261123-fit0506footer'));
assert(build.includes('signin-swipe-nav-r17.css?v=20261123-fit0506footer'));

// The 05 demonstration is compressed by spacing, not hidden or replaced.
for(const part of [
 '#pdf-source.scene-section',
 '#pdf-source .pdf-panel',
 '#pdf-source .pdf-panel .section-heading',
 '#pdf-source .pdf-demo',
 '#pdf-source .pdf-demo h3',
 '#pdf-source .pdf-demo .pdf-mode',
 '#pdf-source .pdf-demo .flow-node',
 '#pdf-source .pdf-demo .flow-line',
 '#pdf-source .pdf-demo .filename-preview'
])assert(fit.includes(part),'05 compression missing: '+part);
assert(fit.includes('padding:clamp(18px,2.7vh,28px)!important'),
 'PDF panel must have reduced padding');
assert(fit.includes('height:11px'),
 'PDF flow connectors must be compact');
for(const content of [
 'PDF EXPORT ENGINE','Một hóa đơn · Một tệp PDF',
 'Lấy được PDF gốc','Không có PDF gốc',
 'PDF gốc nhà phát hành','PDF.zip',
 'Không sử dụng PDF Cổng Thuế làm nhánh dự phòng.'
])assert(html.includes(content),'Do not remove PDF behavior or instructions: '+content);

// The 06 intro grows in width instead of collapsing its cards to one column.
assert(fit.includes('#he-sinh-thai .section-intro h2'));
assert(fit.includes('white-space:nowrap'));
assert(fit.includes('@media (min-width:1100px)'),
 'Never force a long unbroken heading on narrow screens');
assert(fit.includes('#he-sinh-thai .section-intro p'));
assert(html.includes('Xây dựng theo cách <span class="gradient-text">bạn làm việc.</span>'));
assert(html.includes('ecosystem-grid'));
for(const key of ['eco-web','eco-mobile','eco-addon','eco-team'])
 assert(html.includes(key),'Keep all four ecosystem cards: '+key);

// The footer stays intact; only its container starts ~28px higher.
assert(fit.includes('footer > .site-container'));
assert(fit.includes('padding-top:2.2rem'));
assert(html.includes('Khám phá')&&html.includes('Truy cập &amp; hỗ trợ'),
 'All original footer link groups must stay present');

// Scope guard: everything is /signin and desktop; mobile keeps old behavior.
assert(fit.includes('html.at-signin-page #pdf-source'));
assert(fit.includes('html.at-signin-page #he-sinh-thai'));
assert(fit.includes('html.at-signin-page footer'));
assert(fit.includes('@media (min-width:820px)'));
assert(!fit.includes('display:none'));
console.log('PASS: 05 compact PDF, 06 one-line ecosystem, footer headings/logo lifted, desktop scoped');
