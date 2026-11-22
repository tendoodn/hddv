#!/usr/bin/env node
/**
 * AutoTax Cloudflare Pages static site packer (Node 20+, no npm).
 * Commands:
 * node cloudflare/pages/build.mjs --mode=staging
 * node cloudflare/pages/build.mjs --mode=production
 * Cloudflare Pages production is deployed from main. Never modify DNS here.
 */
import {existsSync,mkdirSync,readdirSync,rmSync,lstatSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {extname,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {generateAutoTaxIcons} from '../../scripts/build-brand-icons-v17.mjs';
const ROOT=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const SOURCE=join(ROOT,'docs');
const OUTPUT=join(ROOT,'.cloudflare-pages-dist');
const flag=process.argv.find(x=>x.startsWith('--mode='));
const mode=flag?.slice(7)||'staging';
assert(['staging','production'].includes(mode),'Mode must be staging or production');
assert(existsSync(join(SOURCE,'index.html')),'Missing docs/index.html');
const EXT=new Set(['.html','.htm','.js','.mjs','.css','.json','.webmanifest','.svg',
 '.png','.jpg','.jpeg','.gif','.webp','.avif','.ico','.woff','.woff2',
 '.ttf','.otf','.wasm','.xml','.pdf','.txt']);
const SKIP=new Set(['CNAME','.nojekyll','_headers','_redirects','Thumbs.db','desktop.ini']);
const stats={files:0,bytes:0,html:[],workers:[],skipped:[]};
rmSync(OUTPUT,{force:true,recursive:true});
mkdirSync(OUTPUT,{recursive:true});
function visit(folder){
 for(const ent of readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const from=join(folder,ent.name);
  const rel=relative(SOURCE,from).split(sep).join('/');
  if(ent.isSymbolicLink())throw Error('Refusing symlink: '+rel);
  // Never copy a reintroduced retired source folder into production output.
  if(rel==='user'&&ent.isDirectory()){stats.skipped.push(rel);continue}
  if(ent.name.startsWith('.')||SKIP.has(ent.name)||/\.test\.(?:m?js|cjs)$/.test(ent.name)
    ||rel.split('/').includes('tests')){stats.skipped.push(rel);continue}
  if(ent.isDirectory()){visit(from);continue}
  if(!ent.isFile())continue;
  // Only approved static file extensions are published; ZIP bundles stay blocked.
  if(!EXT.has(extname(ent.name).toLowerCase())){stats.skipped.push(rel);continue}
  const size=lstatSync(from).size;
  if(size>25*1024*1024)throw Error('File exceeds Pages Free 25MiB limit: '+rel);
  if(++stats.files>20000)throw Error('Pages Free 20,000-file limit exceeded');
  stats.bytes+=size;
  const to=join(OUTPUT,rel);
  mkdirSync(resolve(to,'..'),{recursive:true});
  copyFileSync(from,to);
  if(/\.html?$/i.test(rel))stats.html.push(rel);
  if(/(^|\/)sw\.js$/i.test(rel))stats.workers.push(rel);
 }
}
visit(SOURCE);
const REQUIRED=['index.html','lite/index.html','web/account-embedded.html','admin/index.html',
 'baogia/index.html','pdf/index.html','hddt/index.html','404.html',
 'assets/autotax-logo-original-light-v11.png','assets/autotax-logo-original-dark-v11.png',
 'assets/autotax-favicon-original-light-v11.png','assets/autotax-favicon-original-dark-v11.png',
 'assets/autotax-logo-browser-light-v13.png','assets/autotax-logo-browser-dark-v13.png',
 'assets/autotax-favicon-browser-light-v13.png','assets/autotax-favicon-browser-dark-v13.png',
 'assets/autotax-browser-v13.SHA256.json','brand-browser-v13.js','theme-browser-v13.js',
 'signin/signin-browser-theme-v13.css',
 'signin/index.html','gioi-thieu/index.html',
 'assets/desktop-cinematic-scenes-v5.js','assets/desktop-cinematic-scenes-v5.css',
 'signin/v8-motion-v4-auth-v10.css','signin/v4-auth-fixed-height-v10.js',
 'assets/signin-scene2-active-motion-r16.js',
 'assets/signin-swipe-nav-r17.css',
 'assets/scene2-idle-only-v9.css',
 'assets/scene-navigation-v10.js','assets/scene-navigation-v10.css',
 'assets/scene06-four-cards-v1.css',
 'manifest.webmanifest','sw.js','auth-extension-bridge.js','web/web.js','web/hddt-api.js'];
for(const file of REQUIRED)assert(existsSync(join(OUTPUT,file)),'Missing critical website file: '+file);
// /signin keeps the native V4 auth markup/card while both marketing routes
// run the V8 scene director and the shared 01–10 anchor controller.
for(const page of ['signin/index.html','gioi-thieu/index.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 for(const [asset,version] of [
  ['desktop-cinematic-scenes-v5.js',page.startsWith('signin/')?'20261122-clean28':'20261122-sharp-scenes-v5'],
  ['desktop-cinematic-scenes-v5.css',page.startsWith('signin/')?'20261122-clean28':'20261122-sharp-scenes-v5'],
  ['scene-navigation-v10.js',page.startsWith('signin/')?'20261122-clean28':'20261122-anchor13'],
  ['scene-navigation-v10.css','20261122-anchor10'],
  ['scene2-idle-only-v9.css','20261122-scene2only9']
 ]){
  assert(html.includes('/assets/'+asset+'?v='+version),
   'Missing V8 motion/shared scene navigation asset '+asset+' on '+page);
 }
 assert(html.includes('/assets/signin-targeted-r13.css?v=20261122-r13'),
  'Missing targeted R13 CSS on '+page);
 assert(html.includes('/assets/scene06-four-cards-v1.css?v=20261122-eco4'),
  'Scene 06 four-column CSS missing on '+page);
 assert(!html.includes('KHÁM PHÁ AUTOTAX') && !html.includes('scene-rail-caption">'),
  'Remove unwanted vertical KHÁM PHÁ AUTOTAX caption from '+page);
 assert(!html.includes('cinematic-rail-scene2-v7'),
  'Stale scene-rail grid override on '+page);
 assert(!html.includes('desktop-cinematic-scenes-v4'),
  'V4 scene director accidentally regressed V8 motion on '+page);
}
const signinHtml=readFileSync(join(OUTPUT,'signin/index.html'),'utf8');
// R26 is the actually approved four-way motion, NOT the previously merged
// R25 choreography under an R26 release label. Fail closed if either the
// real two-half controller or the card-relative MST ribbon is missing.
const r26SceneJs=readFileSync(join(OUTPUT,'assets/desktop-cinematic-scenes-v5.js'),'utf8');
const r26SceneCss=readFileSync(join(OUTPUT,'assets/desktop-cinematic-scenes-v5.css'),'utf8');
const r26SigninCss=readFileSync(join(OUTPUT,'assets/signin-swipe-nav-r17.css'),'utf8');
assert(
 r26SceneJs.includes('R26 accepted spec') &&
 r26SceneJs.includes("const r26Cache=panels.map") &&
 r26SceneJs.includes("set('--at-r26-right-x'") &&
 r26SceneCss.includes('R26 approved spec') &&
 !r26SceneCss.includes('.at-r24-fragment-layer') &&
 !r26SceneCss.includes('.at-r25-first-shards') &&
 r26SceneCss.includes('var(--at-r26-left-x,0vw)'),
 'R26 directional two-half scene motion missing or replaced by R25'
);
// Prevent the exact R26 regression seen in Cốc Cốc: the R22/R24/R25
// selectors include .story-panel, so a weaker R26 override silently loses
// the cascade and leaves the entire scene 02 left panel at -110vw.
const r26VisibleRules=r26SceneCss.slice(r26SceneCss.indexOf('/* R26 approved spec'));
for(const selector of [
 '#dang-nhap.story-panel .story-layout > .story-copy',
 '#trang-chu.story-panel .story-layout > .story-copy',
 '#ai-tendoo.story-panel .story-layout > .story-copy',
 '#trang-chu.story-panel .story-layout > .story-visual',
 '#ai-tendoo.story-panel .story-layout > .ai-console',
 '#trang-chu.story-panel .story-layout > .story-visual > .hero-visual'
]){
 assert(r26VisibleRules.includes(selector),
  'R26 scene half CSS has lower specificity than legacy R25: '+selector);
}
assert(signinHtml.includes('desktop-cinematic-scenes-v5.css?v=20261122-clean28'),
 'Missing fresh R26 CSS cache bust for restored scene02 copy');
// R28: actual right-half auth-title-style blur/fade stays, but the 52
// redundant R24/R25 particles and their cascading CSS/JS are removed.
assert(
 r26SceneJs.includes('R28 cleanup: retain the auth-title timing') &&
 r26SceneJs.includes("setRight('--at-r27-right-opacity'") &&
 !r26SceneJs.includes('--at-r27-mote-opacity') &&
 !r26SceneJs.includes('--at-r26-dust-opacity') &&
 r26SceneCss.includes('R28: keep auth-title-style blur/opacity') &&
 r26SceneCss.includes('var(--at-r27-right-blur,0px)') &&
 !r26SceneCss.includes('.at-r24-fragment-layer') &&
 !r26SceneCss.includes('.at-r25-first-shards') &&
 !signinHtml.includes('class="at-r25-first-shards"') &&
 !signinHtml.includes('class="at-r24-fragment-layer"') &&
 signinHtml.includes('desktop-cinematic-scenes-v5.js?v=20261122-clean28') &&
 signinHtml.includes('desktop-cinematic-scenes-v5.css?v=20261122-clean28'),
 'R28 stale particles, old CSS/JS or mismatched cinematic assets'
);
assert(r26SigninCss.includes('R26 MST sash:') &&
 r26SigninCss.includes('top:calc(21.15cqw - 12px)!important') &&
 r26SigninCss.includes('width:72%!important') &&
 r26SigninCss.includes('right:-10%!important'),
 'MST diagonal ribbon must remain anchored to its own card'
);
assert(signinHtml.includes('/signin/v4-auth-fixed-height-v10.js?v=20261122-bidoors25'),
 'R25 zoom-safe fixed four auth anchors must be loaded');
assert(signinHtml.includes('/assets/signin-swipe-nav-r17.css?v=20261123-fit0506footer'),
 'Missing R17 full-height auth swipe and link-scroll style');
assert(
 signinHtml.includes('/assets/scene-navigation-v10.js?v=20261122-clean28') &&
 r26SigninCss.includes('.at-story-scroll-hint[data-touring="true"]') &&
 readFileSync(join(OUTPUT,'assets/scene-navigation-v10.js'),'utf8')
  .includes('This mode is explicitly OPTED INTO by a real click'),
 'Auto-tour must visibly start on explicit click, including reduced-motion settings'
);
// Scenes 09/10 fit in the same desktop viewport without changing card
// content or any other scene's scale/geometry.
assert(
 r26SigninCss.includes('R28 scene 09/10 targeted typography fit') &&
 r26SigninCss.includes('#goi .section-intro h2') &&
 r26SigninCss.includes('#goi .section-intro p') &&
 r26SigninCss.includes('#lien-he .cta-panel h2 > .gradient-text') &&
 r26SigninCss.includes('white-space:nowrap;') &&
 signinHtml.includes('/assets/signin-swipe-nav-r17.css?v=20261123-fit0506footer'),
 'Scene09 compact intro or Scene10 single-line heading is missing'
);
assert(
 r26SigninCss.includes('R28 viewport-fit follow-up') &&
 r26SigninCss.includes('#pdf-source .pdf-demo .flow-node') &&
 r26SigninCss.includes('#pdf-source .pdf-demo h3') &&
 r26SigninCss.includes('#he-sinh-thai .section-intro h2') &&
 r26SigninCss.includes('#he-sinh-thai .section-intro p') &&
 r26SigninCss.includes('#he-sinh-thai.scene-section') &&
 r26SigninCss.includes('footer > .site-container') &&
 signinHtml.includes('/assets/signin-swipe-nav-r17.css?v=20261123-fit0506footer'),
 'Missing 05 PDF demo, 06 ecosystem or footer vertical-fit CSS'
);
assert(signinHtml.includes('/assets/signin-scene2-active-motion-r16.js?v=20261122-gentle17'),
 'Missing live motion controller for PDF / Team / phone');
assert(signinHtml.includes('/signin/signin-auth-v1.js?v=20261122-authswipe17'),
 'Missing slide animation controller for auth forms');
for(const [asset,version] of [
 ['v8-motion-v4-auth-v10.css','20261122-v8-auth10'],
 ['v4-auth-fixed-height-v10.js','20261122-bidoors25']
]){
 assert(signinHtml.includes('/signin/'+asset+'?v='+version),
  'Missing correctly sized original V4 auth card asset '+asset);
}
for(const old of ['v4-paper-size-v9','v4-auth-only-v9','auth-v4-restored-v7','auth-v4-paper-v7','auth-paper-v6']){
 assert(!signinHtml.includes('/signin/'+old),'Obsolete auth override still loaded '+old);
}
// /user was retired: account management is only embedded in the signed-in
// Web/Lite workspace. Never ship its former route, manifest or service worker.
assert(!existsSync(join(OUTPUT,'user')),'Retired /user route must not be published');
assert(!existsSync(join(OUTPUT,'user/index.html')),'Retired /user page unexpectedly exists');
// Publication gate: verify the four user-supplied PNGs are byte-for-byte identical.
const expectedBrand=JSON.parse(readFileSync(join(OUTPUT,'assets/autotax-browser-v13.SHA256.json'),'utf8'));
for(const [filename,info] of Object.entries(expectedBrand)){
 const bytes=readFileSync(join(OUTPUT,'assets',filename));
 assert.equal(bytes.byteLength,info.bytes,'Incorrect original PNG byte count: '+filename);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,
   'Original user PNG was altered: '+filename);
}
// PWA launcher icons: generated at deploy from the VERIFIED unchanged v13 PNG.
// Do not modify the source or reuse the retired blue/cyan vector icon.
const launcherIcons=generateAutoTaxIcons({outputDir:OUTPUT});
assert.equal(launcherIcons.length,3,'Expected square PWA icon derivatives');
for(const icon of launcherIcons){
 assert(existsSync(join(OUTPUT,icon.file)),'Missing PWA icon: '+icon.file);
 assert(lstatSync(join(OUTPUT,icon.file)).size>1000,'Empty PWA icon: '+icon.file);
}
const write=(name,content)=>writeFileSync(join(OUTPUT,name),content,'utf8');
const headers=['/*','  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer'];
if(mode==='staging'){
 const banner="(function(){'use strict';const f=()=>{if(document.getElementById('autotax-cf-staging'))return;const e=document.createElement('div');e.id='autotax-cf-staging';e.setAttribute('role','status');e.style.cssText='position:fixed;top:0;left:0;right:0;z-index:2147483550;background:#9a3412;color:white;padding:5px;text-align:center;font:700 12px system-ui;pointer-events:none';e.textContent='AUTOTAX CLOUDFLARE STAGING — KHÔNG PHẢI WEBSITE CHÍNH THỨC / KHÔNG THANH TOÁN';document.body.appendChild(e)};document.readyState==='loading'?document.addEventListener('DOMContentLoaded',f,{once:true}):f()})();";
 write('cloudflare-staging-banner.js',banner);
 const tag='<script src="/cloudflare-staging-banner.js" defer></script>';
 for(const file of stats.html){
  const path=join(OUTPUT,file);
  const html=readFileSync(path,'utf8');
  assert(/<\/head>/i.test(html),'HTML missing </head>: '+file);
  writeFileSync(path,html.replace(/<\/head>/i,tag+'\n</head>'));
 }
 write('robots.txt','User-agent: *\nDisallow: /\n');
 headers.push('  X-Robots-Tag: noindex, nofollow, noarchive');
 headers.push('  Cache-Control: no-store');
}else{
 assert(existsSync(join(OUTPUT,'robots.txt')),'Missing production robots.txt');
 assert(!existsSync(join(OUTPUT,'CNAME')),'GitHub Pages CNAME should not be deployed');
 const routes=['/',...stats.html.flatMap(f=>{
  const out=['/'+f];
  if(f.endsWith('/index.html')){
   const pretty='/'+f.slice(0,-'index.html'.length);
   out.push(pretty,pretty.slice(0,-1));
  }
  return out;
 }),...stats.workers.map(f=>'/'+f)];
 for(const route of new Set(routes))headers.push('',route,'  Cache-Control: no-store');
}
write('_headers',headers.join('\n')+'\n');
// Autotax retired landing redirects; keep /web/* static assets alive.
write('_redirects', [
 '/gioithieu /gioi-thieu/ 301',
 '/gioithieu/ /gioi-thieu/ 301',
 '/tracuumst /mst 301',
 '/tracuumst/ /mst 301',
 '/demo / 301',
 '/demo/ / 301',
 '/web / 301',
 '/web/ / 301'
].join('\n')+'\n');
console.log('AutoTax Pages static build',JSON.stringify({
 mode,source:'tendoodn/hddv/docs',files:stats.files,
 html:stats.html.length,serviceWorkers:stats.workers.length,
 bytes:stats.bytes,skipped:stats.skipped.length,launcherIcons:launcherIcons.map(x=>x.file)
}));
console.log(mode==='staging'
 ? 'STAGING ONLY. Protect with Cloudflare Access; DO NOT attach live domain.'
 : 'PRODUCTION CANDIDATE. Confirm the resulting Cloudflare deployment separately.');
