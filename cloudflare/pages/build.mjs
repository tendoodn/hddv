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
import {transformPdfPage,localizePublicPdfRuntime} from '../tp-standalone/pdf-nhanh.mjs';
import {bundleCccdOcr} from '../tp-standalone/bundle-cccd-ocr.mjs';
const ROOT=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const SOURCE=join(ROOT,'docs');
const OUTPUT=join(ROOT,'.cloudflare-pages-dist');
const flag=process.argv.find(x=>x.startsWith('--mode='));
const mode=flag?.slice(7)||'staging';
assert(['staging','production'].includes(mode),'Mode must be staging or production');
const cloudXmlStaging=process.argv.includes('--cloud-xml-staging');
const cloudXmlProduction=process.argv.includes('--cloud-xml-production') ||
 (mode==='production'&&process.env.AUTOTAX_CLOUD_XML_PRODUCTION==='1');
assert(!cloudXmlProduction||mode==='production','Cloud XML production requires a production build');
const stagingKey=process.env.AUTOTAX_CLOUD_XML_STAGING_PUBLISHABLE_KEY||'';
if(cloudXmlStaging){
 assert(mode==='staging','Cloud XML pilot requires a staging build');
 assert(/^sb_publishable_[A-Za-z0-9_-]+$/.test(stagingKey),'A staging Supabase publishable key is required');
}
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
// TP "PDF nhanh": generated from /pdf on every build so the TP tab inherits every /pdf feature.
{
 const dir=join(OUTPUT,'pdf'),addon={};
 for(const name of ['prelude.js','tp-addon.css','opencv-addon.js'])addon[name]=readFileSync(join(dir,name),'utf8');
 for(const [name,text] of Object.entries(transformPdfPage(readFileSync(join(SOURCE,'pdf/index.html'),'utf8'),addon,{publicRuntime:true}))){
  const target=join(name.startsWith('tp-embedded')?join(OUTPUT,'tp'):dir,name);if(existsSync(target)){stats.bytes-=lstatSync(target).size}else stats.files++;
  writeFileSync(target,text);stats.bytes+=Buffer.byteLength(text);
 }
 // Only version-sensitive runtime source is copied; pinned vendor binaries remain
 // shared at /tp/vendor. Never load mutable TP Office JS through the gateway.
 const runtime=join(dir,'runtime');mkdirSync(runtime,{recursive:true});
 for(const name of ['comparison.js','opencv-scanner.js','cccd-name-ocr.js','scan-worker.js']){
  const text=localizePublicPdfRuntime(readFileSync(join(OUTPUT,'tp',name),'utf8'));
  const target=join(runtime,name);writeFileSync(target,text);stats.files++;stats.bytes+=Buffer.byteLength(text);
 }
}
for(const asset of bundleCccdOcr(join(OUTPUT,'tp/vendor/cccd-ocr-v5'))){stats.files++;stats.bytes+=asset.bytes}
// R125: prune retired versioned static assets only after checking every other
// served text asset for references. Historical source fixtures stay in Git.
const retiredCandidates=['site-footer-v123d.js','site-footer.js','extension-link-v120.js','signin/auth-paper-v6.js','signin/auth-paper-v6.css','signin/signin-panels-v2.css'];
const staticText=[];
function collectText(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const p=join(dir,entry.name);if(entry.isDirectory())collectText(p);else if(/\.(?:html?|css|m?js|json|webmanifest|txt)$/i.test(p))staticText.push({p,content:readFileSync(p,'utf8')});}}
collectText(OUTPUT);
for(const candidate of retiredCandidates){
 const target=join(OUTPUT,candidate);if(!existsSync(target))continue;
 const basename=candidate.split('/').pop();
 if(staticText.some(x=>x.p!==target&&x.content.includes(basename)))continue;
 const size=lstatSync(target).size;rmSync(target);stats.files--;stats.bytes-=size;stats.skipped.push(candidate);
 console.log('R125 pruned unreferenced legacy asset: '+candidate);
}

// Apply one site-owned protection script across all served HTML routes,
// including embedded account pages and offline PDF pages. Email templates
// are not browser UI and must remain unchanged.
const protectionScript='/assets/content-protection-v1.js?v=20261125-r119a';
const protectionTag='<script defer src="'+protectionScript+'"></script>';
let protectedPages=0;
for(const file of stats.html){
 if(file.startsWith('auth-email-templates/'))continue;
 if(file.startsWith('tp/'))continue; // TP has its own isolated security policy
 const filePath=join(OUTPUT,file);
 const html=readFileSync(filePath,'utf8');
 assert(/<\/head>/i.test(html),'Cannot protect HTML without </head>: '+file);
 // The source may already load an older version. Replace it, do NOT append a
 // second protection script with a new cache token (double listeners on F5).
 const oldScript=/<script\b[^>]*\bsrc=["']\/assets\/content-protection-v1\.js(?:\?[^"']*)?["'][^>]*><\/script>\s*/gi;
 const normalized=html.replace(oldScript,'');
 const output=normalized.replace(/<\/head>/i,protectionTag+'\n</head>');
 assert((output.match(/<script\b[^>]*\bsrc=["']\/assets\/content-protection-v1\.js(?:\?[^"']*)?["'][^>]*><\/script>/gi)||[]).length===1,
  'One content protection controller required: '+file);
 writeFileSync(filePath,output,'utf8');
 protectedPages++;
}
assert(protectedPages>10,'Expected all AutoTax Web/Lite/Admin/PDF/Signin pages protected');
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
 'manifest.webmanifest','sw.js','auth-extension-bridge.js','web/web.js','web/hddt-api.js',
  'web/sidebar-avatar-v24.css','web/sidebar-avatar-v24.js',
  'web/autotax-splash-r41.css','web/autotax-splash-r41.js',
  'web/account-contrast-r31.css',
 'assets/content-protection-v1.js', 'tp/index.html', 'tp/style.css', 'tp/app.js', 'tp/documents.js', 'tp/mysign.js', 'tp/passwords.js', 'tp/engine.js', 'tp/config.js',
 'tp/comparison.js', 'tp/opencv-scanner.js', 'tp/scan-worker.js', 'tp/vendor/SHA256SUMS.json',
 'tp/signature.js', 'tp/settings.js', 'pdf/app.js', 'pdf/jszip.js',
 'pdf/inline-handlers.js', 'pdf/opencv-addon.js', 'pdf/prelude.js', 'tp/vendor/pdf-lib-1.17.1/pdf-lib.min.js'];
for(const file of REQUIRED)assert(existsSync(join(OUTPUT,file)),'Missing critical website file: '+file);
// TP self-hosted scanner libraries: pinned versions, verified byte-for-byte before publishing.
const tpVendor=JSON.parse(readFileSync(join(OUTPUT,'tp/vendor/SHA256SUMS.json'),'utf8')).files;
for(const [file,info] of Object.entries(tpVendor)){
 const target=join(OUTPUT,'tp/vendor',file);
 assert(existsSync(target),'Missing TP vendor library: '+file);
 const bytes=readFileSync(target);
 assert.equal(bytes.byteLength,info.bytes,'TP vendor size changed: '+file);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,'TP vendor integrity failed: '+file);
}
assert(!/new Function|new_\(Function/.test(readFileSync(join(OUTPUT,'tp/vendor/opencv-4.12.0-csp1.js'),'utf8')),
 'TP OpenCV.js must not generate code at runtime (CSP has no unsafe-eval)');
for(const file of ['tp/comparison.js','tp/opencv-scanner.js','tp/scan-worker.js','tp/signature.js','tp/settings.js','pdf/opencv-addon.js','pdf/prelude.js']){
 const code=readFileSync(join(OUTPUT,file),'utf8');
 assert(!/cdn\.jsdelivr|unpkg\.com|cdnjs|docs\.opencv\.org/.test(code),'TP scanner must not load libraries from a CDN: '+file);
 assert(!/console\.(log|info|debug|warn)\(/.test(code),'TP scanner must not log document data: '+file);
}
const tpSettingsPath=join(OUTPUT,'tp/config.js');
const tpSettings=readFileSync(tpSettingsPath,'utf8');
assert(tpSettings.includes('qzqpsnbdyyginlplhacd'),'TP cannot point to AutoTax Supabase');
if(/wasmAvailable:\s*true/.test(tpSettings))assert(existsSync(join(OUTPUT,'tp/engine.wasm')),'Missing TP Rust binary when enabled');
// Publishable browser keys are public by design, but must be taken solely from TP environment.
// Never embed a secret/service-role key and never use AutoTax project credentials.
const tpPublishableKey=String(process.env.TP_SUPABASE_PUBLISHABLE_KEY||'').trim();
if(tpPublishableKey){
 assert(/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(tpPublishableKey),
  'TP_SUPABASE_PUBLISHABLE_KEY must be a modern, public Supabase publishable key');
 assert(/publishableKey:\s*''/.test(tpSettings),'Expected an unconfigured TP-only key placeholder');
 writeFileSync(tpSettingsPath,tpSettings.replace(/publishableKey:\s*''/,
  'publishableKey: '+JSON.stringify(tpPublishableKey)),'utf8');
}
if(process.env.TP_R2_ENABLED==='true'){
 assert(tpPublishableKey,'TP R2 requires TP_SUPABASE_PUBLISHABLE_KEY');
 const settings=readFileSync(tpSettingsPath,'utf8');
 writeFileSync(tpSettingsPath,settings.replace('r2Enabled: false','r2Enabled: true'),'utf8');
}
// Regression guard: the same contrast stylesheet must reach both workspace
// shells and the embedded account dialog, including mobile/PWA presentations.
// Derive cache revisions from the checked-in release HTML, not obsolete dates.
const releaseHtml=readFileSync(join(OUTPUT,'index.html'),'utf8');
const releaseAsset=name=>{
 const escaped=name.replace(/\./g,'\\.');
 const match=releaseHtml.match(new RegExp(escaped+'\\?v=([A-Za-z0-9._-]+)'));
 assert(match,'Missing versioned release asset: '+name);
 return name+'?v='+match[1];
};
const contrastAsset='/web/'+releaseAsset('account-contrast-r31.css');
for(const page of ['index.html','lite/index.html','web/account-embedded.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 assert(html.includes(contrastAsset),'Missing R31 light/dark account UI on '+page);
}
for(const worker of ['sw.js','lite/sw.js']){
 assert(readFileSync(join(OUTPUT,worker),'utf8').includes(contrastAsset),
  'Missing R31 contrast cache entry in '+worker);
}
const contrastCss=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
// The old account toolbar was physically deleted from both HTML pages. A
// display:none override would allow it to flash on refresh and is not enough.
for(const page of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 for(const oldId of ['webAccountModeSlot','webUserBlock','webAvatar',
   'webGreeting','webModeControls','webUsageMode','webTeamQuotaSummary',
   'webSettingsToggle','webLogout']){
  assert(!html.includes('id="'+oldId+'"'),
   'Retired account toolbar still shipped in '+page+': '+oldId);
 }
 assert(html.includes('id="atSideToggleAvatar"') &&
   html.includes('id="atSidebarEdgeToggle"'),
   'Missing sidebar-owned profile/chevron in '+page);
 assert(html.indexOf('id="atSidebarEdgeToggle"')<html.indexOf('<main class="wrap">'),
   'Sidebar chevron must be a direct body child before main to prevent F5 reparent flash: '+page);
}
assert(!contrastCss.includes('section.search-card > .account-line'),
 'Retired toolbar CSS reintroduced');
const avatarCss=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
assert(avatarCss.includes('border:1.5px solid #fa4663!important') &&
 avatarCss.includes('#atSideToggleAvatar {display:block!important}'),
 'New glowing sidebar avatar unavailable on desktop/mobile');
assert(avatarCss.includes('@keyframes atSidebarOriginalLedTravel') &&
 avatarCss.includes('#atSidebarThemeToggle') &&
 avatarCss.includes('#atSettingsExtensionDownload'),
 'Missing theme LED or borderless Extension settings action');
for(const token of ['#webProfileDialog','#paymentArea']){
 assert(contrastCss.includes(token),'R31 contrast rule missing: '+token);
}
// The right-click guard must load for every rendered AutoTax route. It
// cannot block OS screenshots; Android native FLAG_SECURE is handled by APK.
for(const page of stats.html){
 if(page.startsWith('auth-email-templates/'))continue;
 if(page.startsWith('tp/'))continue; // No AutoTax content protection for independent TP page
 const html=readFileSync(join(OUTPUT,page),'utf8');
 assert(html.includes(protectionTag),'Missing context-menu guard on '+page);
}
// Full and Lite PWA app shells pre-cache the protection script, not any
// private invoices, sessions or PDF content.
for(const file of ['sw.js','lite/sw.js']){
 const source=readFileSync(join(OUTPUT,file),'utf8');
 assert(source.includes(protectionScript),
  'Missing content guard in PWA service-worker static cache: '+file);
}
// /signin keeps the native V4 auth markup/card while both marketing routes
// run the V8 scene director and the shared 01–10 anchor controller.
for(const page of ['signin/index.html','gioi-thieu/index.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 for(const [asset,version] of [
  ['desktop-cinematic-scenes-v5.js',page.startsWith('signin/')?'20261122-motion26':'20261122-sharp-scenes-v5'],
  ['desktop-cinematic-scenes-v5.css',page.startsWith('signin/')?'20261122-restore26':'20261122-sharp-scenes-v5'],
  ['scene-navigation-v10.js',page.startsWith('signin/')?'20261122-easter26':'20261122-anchor13'],
  ['scene-navigation-v10.css','20261122-anchor10'],
  ['scene2-idle-only-v9.css','20261122-scene2only9']
 ]){
  // R138 gói 7: /gioi-thieu is generated from /signin, so both use the R28 assets.
  const r28Owns=['desktop-cinematic-scenes-v5.js','desktop-cinematic-scenes-v5.css',
     'scene-navigation-v10.js'].includes(asset);
  const location=r28Owns?'/signin/r28/'+asset+'?v='+(asset==='desktop-cinematic-scenes-v5.css'?'20261123-scenes-r61':'a6a1fa4'):'/assets/'+asset+'?v='+version;
  assert(html.includes(location),
   'Missing original R28 motion/shared scene navigation asset '+asset+' on '+page);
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
// R138 gói 7: /gioi-thieu = /signin without the login part, generated by
// scripts/gen-gioi-thieu.mjs; no Supabase/auth scripts and a link to /signin/.
{
 const intro=readFileSync(join(OUTPUT,'gioi-thieu/index.html'),'utf8');
 assert(intro.includes('GENERATED from /signin/index.html')&&intro.includes('href="/signin/"'),'gioi-thieu must be generated from /signin');
 assert(!/supabase-js|signin-auth-v1\.js|id="webLoginForm"/.test(intro),'gioi-thieu must not load auth');
}
// R44: restore the COMPLETE R28 Preview a6a1fa4 signin—not only scenes
// 09/10. R61 changes only the scene-08 mask reset and password reveal;
// all other historical files remain byte-verified. No invoice code changes.
const r28Assets=[["desktop-cinematic-scenes-v5.css","afe820886eb60087f890107c828fffd5b6edfe63"],["desktop-cinematic-scenes-v5.js","3850fa9e212797228b891d62efeacf761a121eac"],["scene-navigation-v10.js","21bed534f0b179992ee8b71270869de7cc45bff2"],["landing-pricing-dialog-r11.js","c4584a2028de00dbdecbdfc271dc19c9fcdd0579"],["signin-swipe-nav-r17.css","6fc0f7cab4bb1ba4990ed95048b6fbf24c981538"],["signin-auth-v1.js","cfa8a3fee7defeccdec8d06e5e6d4fd37df6c591"]];
const gitObjectSha=bytes=>createHash('sha1').update('blob '+bytes.byteLength+'\0')
  .update(bytes).digest('hex');
for(const [name,sha] of r28Assets){
 const bytes=readFileSync(join(OUTPUT,'signin/r28',name));
 assert.equal(gitObjectSha(bytes),sha,'Original R28 Preview changed: '+name);
}
const signinR28Html=readFileSync(join(OUTPUT,'signin/index.html'),'utf8');
const r62Auth=readFileSync(join(OUTPUT,'signin/r28/signin-auth-v1.js'),'utf8');
const r62User=readFileSync(join(OUTPUT,'customer.js'),'utf8');
const r62Account=readFileSync(join(OUTPUT,'web/account-embedded.html'),'utf8');
const r62AccountCss=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
assert(r62Auth.includes("destination='/?panel=account'") &&
 r62Auth.includes('proceed(session.user)') &&
 r62User.includes('password.length<10||password.length>128') &&
 r62User.includes('function qrFallbackLink(') &&
 r62User.includes('function hideQrFallback(') &&
 r62Account.includes('id="paymentArea"') &&
 r62AccountCss.includes('#paymentArea .at-qr-fallback[hidden]'),
 'R62 forced password redirect or QR fallback lost');

const r28UrlRewrites=[["/assets/desktop-cinematic-scenes-v5.css?v=20261122-clean28","/signin/r28/desktop-cinematic-scenes-v5.css?v=20261123-scenes-r61"],["/assets/desktop-cinematic-scenes-v5.js?v=20261122-clean28","/signin/r28/desktop-cinematic-scenes-v5.js?v=a6a1fa4"],["/assets/scene-navigation-v10.js?v=20261122-clean28","/signin/r28/scene-navigation-v10.js?v=a6a1fa4"],["/assets/landing-pricing-dialog-r11.js?v=20261122-r11","/signin/r28/landing-pricing-dialog-r11.js?v=a6a1fa4"],["/assets/signin-swipe-nav-r17.css?v=20261122-compact09-10","/signin/r28/signin-swipe-nav-r17.css?v=20261128-mobile34"],["/signin/signin-auth-v1.js?v=20261122-authswipe17-r19","/signin/r28/signin-auth-v1.js?v=20261129-session-fast"]];
for(const [,newUrl] of r28UrlRewrites){
 assert(signinR28Html.includes(newUrl),'Missing original R28 script/style '+newUrl);
}
// R45 changes only presentation fit and replaces the former inline PDF demo
// controller; keep byte-verified R28 assets and every numbered story section.
for(const scene of ['dang-nhap','trang-chu','ai-tendoo','tinh-nang','giai-phap',
 'pdf-source','he-sinh-thai','quy-trinh','tinh-huong','goi','faq','lien-he']){
 assert(signinR28Html.includes('id="'+scene+'"'),'R28 story scene removed: '+scene);
}
for(const asset of ['r45-scene-fit.css','r45-pdf-engine.js']){
 const query=asset==='r45-scene-fit.css'?'20261125-r124':'20261123-r45';
 assert(signinR28Html.includes('/signin/'+asset+'?v='+query),
  'R45 scene/preview asset missing: '+asset);
}
assert(!signinR28Html.includes('const pdfModes = {'),
 'Old duplicate inline PDF demo controller must be removed');
// R45: published presentation changes are scoped; no PDF export logic is
// modified. Web/Lite PDF viewers use one centered stylesheet, not v127/v129.
const r45SceneCss=readFileSync(join(OUTPUT,'signin/r45-scene-fit.css'),'utf8');
const r61Cinema=readFileSync(join(OUTPUT,'signin/r28/desktop-cinematic-scenes-v5.css'),'utf8');
const r61PdfCss=readFileSync(join(OUTPUT,'web/pdf-viewer-center-r45.css'),'utf8');
assert(r61Cinema.includes('translate:0 84px;scale:.93') &&
 r61Cinema.includes('translate:0 0;scale:1'),
 'Scene 08 card animation must return to its natural layout position');
assert(r45SceneCss.includes('min-height:clamp(385px,58vh,510px)') &&
 r45SceneCss.includes('at-password-reveal'),
 'Scene 06 dimensions or password reveal CSS missing');
assert(r61PdfCss.includes('left:var(--autotax-pdf-center-x,50vw)!important') &&
 r61PdfCss.includes('top:var(--autotax-pdf-center-y,50dvh)!important') &&
 r61PdfCss.includes('transform:translate(-50%,-50%)!important'),
 'Web/Lite PDF viewer must be centered in the visual viewport');

const r45SceneJs=readFileSync(join(OUTPUT,'signin/r45-pdf-engine.js'),'utf8');
// R57: the four situation mockups are the ORIGINAL PNG bytes, but
// loaded lazily as separate files rather than embedded in 160KB of HTML.
const caseHtmlR57=readFileSync(join(OUTPUT,'signin/index.html'),'utf8');
for(const [name,sha] of [["accounting","caaec95bf636d2f94954a7525ea6bdd12ba6ccfb"],["sales","05b009be19994f0c8c159cdd5dee81888e970cc7"],["teams","8386b0d47944e2bfe314a5319c10376761102446"],["inventory","889fa66fc892131d8e6f568014b415bcf8c4462b"]]){
 const basename='signin-case-'+name+'-r57.png';
 const asset=join(OUTPUT,'assets',basename);
 assert(existsSync(asset),'Situation image missing: '+basename);
 assert.equal(gitObjectSha(readFileSync(asset)),sha,
  'Original situation PNG content changed: '+basename);
 assert(caseHtmlR57.includes('loading="lazy" decoding="async" src="/assets/'+basename+'"'),
  'Situation image not lazy-loaded: '+basename);
}
assert(!caseHtmlR57.includes('src="data:image/png;base64,'),
 'Old inline PNG mockup adds unnecessary HTML parse cost');
// R55: preserve R28 original assets while removing the duplicate legacy
// bubble navigation and keeping each scroll scene distinct.
assert(signinR28Html.includes("root.classList.contains('at-r17-link-scrolling')"),
 'Explicit rail click must remain highlighted while scrolling');
assert(!signinR28Html.includes('let curtainTimeout;'),
 'Duplicate legacy scene click handler still active');
assert(signinR28Html.includes("railClickUntil=railClock()+1900") &&
 signinR28Html.includes("railClickId=dot.getAttribute") &&
 signinR28Html.includes("section.id==='tinh-huong'?0:85"),
 'R59 scene 04 highlight or scene 08 displacement regressed');
assert(r45SceneCss.includes('#tinh-nang,#pdf-source,#he-sinh-thai,#quy-trinh,#tinh-huong,#goi') &&
 r45SceneCss.includes('display:flow-root!important') &&
 r45SceneCss.includes('height:auto!important;max-height:none!important'),
 'R59 scenes 04–09 must remain in natural document flow');
assert(r45SceneCss.includes("min-height:calc(100dvh - 66px)") &&
 r45SceneCss.includes("rotate:-5deg") &&
 r45SceneCss.includes("height:auto!important"),
 'Scene 05–09 boundaries/tilt/card height regressed');

const r45PdfViewer=readFileSync(join(OUTPUT,'web/pdf-viewer-center-r45.css'),'utf8');
for(const id of ['#trang-chu','#pdf-source','#he-sinh-thai',
 '#tinh-huong','#lien-he'])
 assert(r45SceneCss.includes(id),'R45 scene fit missing: '+id);
assert(r45SceneCss.includes('rotate:-5deg') &&
 r45SceneCss.includes('white-space:nowrap!important') &&
 r45SceneCss.includes('#atR45PdfSampleDialog'),
 'R45 card tilt, single-line heading or centered sample popup missing');
for(const asset of ['pdf-demo-goc-user-20261123.jpg',
 'pdf-demo-dung-user-20261123.png'])
 assert(existsSync(join(OUTPUT,'assets',asset)) && r45SceneJs.includes(asset),
  'R45 user-provided sample image missing: '+asset);
assert(r45SceneJs.includes('at-pdf-stage-preview') &&
 r45SceneJs.includes('at-r45-sample-close') &&
 r45SceneJs.includes('translateX') &&
 r45SceneJs.includes('dialog.showModal()'),
 'R45 PDF stage action, modal or horizontal transition missing');
// R61: the modal dialog is centered by the browser top layer, not by
// visualViewport offsets that previously glued it to a viewport corner.
assert(r45PdfViewer.includes('#invoicePdfPreviewDialog[open]') &&
 r45PdfViewer.includes('left:var(--autotax-pdf-center-x,50vw)!important') &&
 r45PdfViewer.includes('transform:translate(-50%,-50%)!important') &&
 r45PdfViewer.includes('var(--autotax-pdf-vw,100vw) - 10px') &&
 r45PdfViewer.includes('var(--autotax-pdf-vh,100dvh) - 10px'),
 'R64 PDF must center in visual viewport with mobile gutters');
const pdfJsR48=readFileSync(join(OUTPUT,'web/pdf-preview-v120a.js'),'utf8');
assert(pdfJsR48.includes('--autotax-pdf-center-x') &&
 pdfJsR48.includes('--autotax-pdf-center-y'),
 'R48 PDF viewport geometry JS missing');
const themeR48=readFileSync(join(OUTPUT,'web/theme-unified-v12.css'),'utf8');
assert(!themeR48.includes('inset:2px!important') &&
 !themeR48.includes('width:calc(100vw - 10px)!important'),
 'Old theme fullscreen PDF geometry reintroduced');
const r47LegacyUx=readFileSync(join(OUTPUT,'web/ux-fixes-v132.css'),'utf8');
assert(!r47LegacyUx.includes('html body #invoicePdfPreviewDialog[open]{'),
 'Remove old high-specificity desktop PDF fullscreen override');
for(const page of ['index.html','lite/index.html']){
 const code=readFileSync(join(OUTPUT,page),'utf8');
 assert(code.includes('/web/'+releaseAsset('pdf-viewer-center-r45.css')) &&
 code.includes('/web/ux-fixes-v132.css?v=20261124-query-clean-v2') &&
 !/#invoicePdfPreviewDialog\[open\]\{[^}]*width:100vw/.test(code) &&
 !code.includes('id="autotax-pdf-viewer-v127"') &&
 !code.includes('id="autotax-pdf-viewer-final-v129"') &&
 code.includes('id="autotax-pdf-toolbar-shared-v131"'),
 'R47 PDF centered stylesheet or legacy fullscreen rules incorrect: '+page);
}
// R53: retain the approved light/dark button and reuse its exact
// keyframes, 1.5px border, conic alpha stops and clockwise 3.8s animation.
const referenceLED=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
const referenceStart=referenceLED.indexOf('/* R52: restore the original reference LED');
const referenceEnd=referenceLED.indexOf('/* Keep original R25 hover speed',referenceStart);
assert(referenceStart>=0&&referenceEnd>referenceStart,
 'Original light/dark reference block was removed');
const reference=referenceLED.slice(referenceStart,referenceEnd);
for(const token of ['@property --at-original-led-angle',
 'atSidebarOriginalLedTravel','padding:1.5px!important',
 'rgba(234,179,8,.13) 0deg','rgba(234,179,8,.25) 230deg',
 'rgba(234,179,8,1) 326deg','rgba(234,179,8,.24) 360deg',
 'animation:atSidebarOriginalLedTravel 3.8s linear infinite']){
 assert(reference.includes(token),'Original LED changed: '+token);
}
const copied=referenceLED.slice(referenceLED.indexOf('/* R53: COPY'));
for(const token of ['#atSideLogout',
 '#exportAllZip','#exportExcel','#exportXml','#exportHtml',
 'rgba(var(--at-copied-led-rgb),.13) 0deg',
 'rgba(var(--at-copied-led-rgb),.25) 230deg',
 'rgba(var(--at-copied-led-rgb),1) 326deg',
 'rgba(var(--at-copied-led-rgb),.24) 360deg',
 'padding:1.5px!important',
 'animation:atSidebarOriginalLedTravel 3.8s linear infinite']){
 assert(copied.includes(token),'Cloned reference LED missing '+token);
}
// Only CSS selectors that actually style an LED may override the reference.
// Strip comments first: R56 documentation mentions #atSidebarThemeToggle
// without targeting or changing that button.
const copiedLedSelectors=[...copied.replace(/\/\*[\s\S]*?\*\//g,'')
 .matchAll(/([^{}]+)::after\s*\{/g)].map(match=>match[1]);
assert(!copiedLedSelectors.some(selector=>selector.includes('#atSidebarThemeToggle')),
 'Cloned LED must never override original light/dark button');
for(const page of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 assert(!html.includes('led-orbit-r52.js')&&html.includes(
  releaseAsset('sidebar-avatar-v24.css')),
  'Old custom SVG LED still active: '+page);
}
for(const worker of ['sw.js','lite/sw.js']){
 const js=readFileSync(join(OUTPUT,worker),'utf8');
 assert(!js.includes('led-orbit-r52.js')&&
 js.includes(releaseAsset('sidebar-avatar-v24.css')),
 'PWA still caching the wrong LED: '+worker);
}
// R56: original /signin hover timing and lift on the other actions.
const hoverCss=readFileSync(join(OUTPUT,'web/web.css'),'utf8');
const hoverSideCss=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
assert(hoverCss.includes('transform:translateY(-1px)!important')&&
 hoverCss.includes('transition:background .2s,border-color .2s,transform .2s'),
 'Export buttons lost theme-toggle hover motion');
assert(hoverSideCss.includes('transform:translateY(-1px)!important') &&
 readFileSync(join(OUTPUT,'web/interactive-hover-v1.css'),'utf8').includes('#atSidebar .at-side-nav :is(button:not(:disabled),summary,a):hover') &&
 hoverSideCss.includes('#atSettingsSection:not([open]) > .at-side-submenu') &&
 hoverSideCss.includes('@keyframes atSidebarOriginalLedTravel'),
 'Sidebar controls must keep the original LED, palette, 1px hover lift and Settings hide behavior');
// R54 results toolbar/accessibility/regression checks.
const uiR54=readFileSync(join(OUTPUT,'web/web.css'),'utf8');
const webR54=readFileSync(join(OUTPUT,'web/web.js'),'utf8');
for(const page of ['index.html','lite/index.html']){
 const h=readFileSync(join(OUTPUT,page),'utf8');
 assert(!h.includes('Lọc hiển thị')&&!h.includes('class="k-description"'),
  'Obsolete filter label or K explanation on '+page);
 const full=page==='index.html';
 assert(h.includes(full?'id="atLedgerActions"':'class="export-inline-options"')&&
  h.includes('id="resyncInvoices"')&&(full
   ?!h.includes('id="visibleKind"')&&h.includes('data-at-go="purchase"')&&h.includes('data-at-go="sold"')
   :h.includes('aria-label="Chọn loại hóa đơn hiển thị"')),
  'Invoice synchronization or kind navigation missing: '+page);
 assert(h.includes('<details id="stockExport"')&&
  h.includes('<summary>Xuất phiếu nhập kho'),
  'Stock export must be collapsed by default: '+page);
 assert(h.includes('<span class="at-side-copy">TRA CỨU</span>'),
  'Sidebar caption incorrect on '+page);
}
assert(!readFileSync(join(OUTPUT,'index.html'),'utf8').includes('autotaxSeoHelp'),
 'Old SEO help card should be removed');
assert(webR54.includes('target.scrollIntoView({behavior:reduce?'),
 'Completed searches must scroll to results');
assert(uiR54.includes('#results .export-inline-options'),
 'Export controls missing compact one-row layout');
/* R60: float MST list without moving credential fields; preserve all
   existing LED animations and invoice-search logic. */
for(const route of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,route),'utf8');
 assert(html.includes('class="at-query-bar"')&&html.includes('id="atMstList"')&&
  html.includes('id="atMstEdit"')&&html.includes('id="atMstDelete"')&&html.includes('id="atRangeDialog"')&&
  !html.includes('id="mstPickerMenu"')&&!html.includes('autotax-desktop-search-layout'),
  'Shared five-group search layout missing or old markup retained: '+route);
 assert(html.includes(releaseAsset('premium-shell-v2.js')),
  'Sidebar controls not cache-busted: '+route);
}
const queryCss=readFileSync(join(OUTPUT,'web/query-controls-v1.css'),'utf8');
const queryJs=readFileSync(join(OUTPUT,'web/query-controls-v1.js'),'utf8');
for(const route of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,route),'utf8');
 for(const id of ['atEditPasswordDate','atEditPasswordToggle','atEditPasswordHelp','atEditGrant'])assert(html.split('id="'+id+'"').length===2,'Missing or duplicate editor control '+id+' in '+route);
 assert(html.includes('id="atEditPasswordDate" type="text" readonly')&&html.includes('Nhắc đổi mật khẩu sau 80 ngày'),'Password date must remain server-managed');
}
assert(queryCss.includes(':root[data-at-theme="dark"]')&&queryCss.includes('--at-query-ink')&&queryCss.includes('--at-query-input'),'Missing two-theme query palette');
assert(queryJs.includes('prior!==password||!old?.password_updated_at')&&queryJs.includes('resetSecret()')&&queryJs.includes('p?.shared_readonly===true'),'Password date/change guard and shared profile protection missing');
new Function(queryJs);

// Run the same modal flow implementation against deterministic dialog doubles.
{
 const start=queryJs.indexOf('function createMstDialogFlow('),end=queryJs.indexOf('let page=1,editing=',start);
 assert(start>=0&&end>start,'Missing exclusive MST dialog flow');
 const factory=new Function(queryJs.slice(start,end)+';return createMstDialogFlow')();
 let account='owner-a',rendered=0;
 const mockDialog=()=>({open:false,scrollTop:0,events:{},showModal(){assert(!this.open);this.open=true},close(){if(!this.open)return;this.open=false;this.events.close?.()},addEventListener(name,fn){this.events[name]=fn}});
 const list=mockDialog(),editor=mockDialog(),del=mockDialog();
 const modal=factory(list,[editor,del],()=>account,()=>{rendered++});
 list.showModal();list.scrollTop=76;
 assert(modal.open(editor));assert(!list.open&&editor.open&&!del.open);
 assert(!modal.open(del),'Cannot open second child while editing');
 editor.close();assert(list.open&&!editor.open&&list.scrollTop===76&&rendered===1);
 assert(modal.open(del));assert(!list.open&&del.open);
 del.close();assert(list.open&&!del.open&&rendered===2);
 list.close();assert(modal.open(del));del.close();assert(!list.open,'Direct delete must not open list');
 list.showModal();assert(modal.open(editor));account='owner-b';editor.close();assert(!list.open,'Never restore another account list');
 list.showModal();assert(modal.open(editor));modal.clear();editor.close();assert(!list.open,'Cleared flow cannot restore list');
 assert(queryCss.includes('box-shadow:var(--at-query-shadow)')&&queryCss.split('--at-query-shadow:').length===3,'Missing two-theme modal shadow');
}

new Function(readFileSync(join(OUTPUT,'web/vault.js'),'utf8'));
assert(queryCss.includes('grid-template-columns:minmax(0,1.45fr)')&&
 queryCss.includes('grid-template-columns:minmax(0,1fr)')&&queryJs.includes('(page-1)*10,page*10'),
 'Five-group search or ten-profile pagination missing');
assert(readFileSync(join(OUTPUT,'web/invoice-ledger-v1.css'),'utf8').includes('#atLedgerTable') &&
 queryCss.includes('height:42px!important'),
 'Full ledger or shared search button missing');
new Function(readFileSync(join(OUTPUT,'web/invoice-ledger-v1.js'),'utf8'));
const sideR60=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
const navR60=readFileSync(join(OUTPUT,'web/premium-shell-v2.js'),'utf8');
assert(sideR60.includes('img#atSideToggleAvatar{\n  display:block!important') &&
 sideR60.includes('#atSidebarEdgeToggle > span.is-pointing-right') &&
 sideR60.includes('border-left:1.5px solid currentColor') &&
 navR60.includes('document.addEventListener(\'click\',event=>') &&
 navR60.includes("root.dataset.atSidebar==='collapsed'&&aside.contains(event.target)") &&
 navR60.includes("$('searchBtn')?.addEventListener('click'"),
 'R60 collapsed rail chevron or tap behavior missing');
// R48: only one LED animation, updated result labels and complete XML
// cache deletion; keep Web/Lite assets and the PWA cache version aligned.
const resultR48=readFileSync(join(OUTPUT,'web/web.css'),'utf8');
for(const route of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,route),'utf8');
 assert(!html.includes('webExcelSheetOptions') &&
  html.includes(releaseAsset('lazy-modules-v130.js')) &&
  html.includes(releaseAsset('web.js')) &&
  html.includes(releaseAsset('vault.js')),
  'R63 optional Excel sheet UI or stale version: '+route);
}
const xmlR63=readFileSync(join(OUTPUT,'web/hddt-api.js'),'utf8');
assert(xmlR63.includes("signatureXml=signedInfo") &&
 xmlR63.includes("if (xmlState !== 'not_applicable' && !localXml)") &&
 xmlR63.includes("xmlMatchesRow(parsed.head,row)") &&
 xmlR63.includes("AutoTaxManualXml?.matches(localScope,row,parsed.head)") &&
 xmlR63.includes("AutoTaxManualXml?.matches(localScope,row,headFromDetail(det||{}))"),
 'R63 requires validated original XML and matching local/detail identity before spreadsheet mapping');
const reportR63=readFileSync(join(OUTPUT,'web/report.js'),'utf8');
const xlsxR63=readFileSync(join(OUTPUT,'web/xlsx.js'),'utf8');
const expR63=readFileSync(join(OUTPUT,'web/web.js'),'utf8');
assert(reportR63.includes('const SUMMARY_HEADERS=') &&
 reportR63.includes('const DETAIL_TEMPLATE_HEADERS=') &&
 reportR63.includes('hdkd: true, gtgt: false') &&
 reportR63.includes('rowFills') &&
 xlsxR63.includes('function templateCell(') &&
 expR63.includes('reduction:true,hdkd:true,risk:true,seller:true,adjust:true,gtgt:false'),
 'R63 template mapping or fixed sheets regression');

const cacheR48=readFileSync(join(OUTPUT,'web/invoice-cache-v120.js'),'utf8');
const rowsR48=readFileSync(join(OUTPUT,'web/web-results.js'),'utf8');
for(const token of ['#exportAllZip','#exportExcel',
 '#exportXml','#exportHtml','--at-seller-col-width','.table-issuer-btn'])
 assert(resultR48.includes(token),'R48 result styles missing '+token);
assert(cacheR48.includes('Xóa XML cục bộ thất bại.') &&
 cacheR48.includes('tx.oncomplete=()=>resolve(deleted)') &&
 rowsR48.includes('--at-seller-col-width'),
 'R48 XML delete transaction/seller row width regression');
for(const p of ['index.html','lite/index.html']){
 const markup=readFileSync(join(OUTPUT,p),'utf8');
 assert(markup.includes('<span class="at-side-copy">TRA CỨU</span>') &&
 markup.includes(releaseAsset('web-results.js')) &&
 markup.includes(releaseAsset('invoice-cache-v120.js')),
 'R48 workspace/sidebar not updated: '+p);
}
// Cache-busting tokens can advance without changing the required sidebar
// filenames; assert the referenced assets, not an outdated query string.
// Sidebar V24 is intentionally shared by the Web and Lite workspaces.
// Check that neither a PWA/mobile refactor nor a future packaging change can
// silently restore the old four-button account bar or route inbox to a page.
for(const file of ['index.html','lite/index.html']){
 const workspace=readFileSync(join(OUTPUT,file),'utf8');
 const label=file==='index.html'?'Web':'Lite';
 for(const required of [
  'id="atSideToggleAvatar"','id="atSideGreeting"',
  'id="atSidebarEdgeToggle"','id="atSettingsSection"',
  'Mua gói sử dụng','id="atAccountPanel"',
  'id="atAccountFrame"',
  '/web/sidebar-avatar-v24.css?v=',
  '/web/sidebar-avatar-v24.js?v=',
  '/web/premium-shell-v2.js?v=',
  '/'+releaseAsset('mobile-sidebar-start-v19.js')
 ])assert(workspace.includes(required),label+' sidebar V24 missing: '+required);
 assert(workspace.includes('class="at-side-section--settings" open') ||
  workspace.includes('id="atSettingsSection" class="at-side-section--settings" open'),
  label+' Settings menu must be expanded initially');
 const extensionPos=workspace.indexOf('id="atSettingsExtensionDownload"');
 assert(extensionPos>workspace.indexOf('data-at-go="settings-guide"') && extensionPos<workspace.indexOf('class="at-side-bottom"') && (workspace.match(/id="atSettingsExtensionDownload"/g)||[]).length===1 && !/id="(?:extensionHeaderDownloadBtn|appsHeaderDownloadBtn|webLiteHeader|atSideDownloadBundle)"/.test(workspace),label+' requires one Extension action below Guide and no retired buttons');
}
const sideCss=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
const sideJs=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.js'),'utf8');
const shellJs=readFileSync(join(OUTPUT,'web/premium-shell-v2.js'),'utf8');
const mobileJs=readFileSync(join(OUTPUT,'mobile-sidebar-start-v19.js'),'utf8');
// R34: the retired account row was removed from HTML/CSS in R33.
 // Never assert that deleted selectors still exist: doing so blocked
 // every Cloudflare deployment and left the old UI live.
assert(sideCss.includes('--at-side-edge-x:222px') &&
 sideCss.includes('--at-side-edge-x:36px') &&
 sideCss.includes('--at-side-divider-y:62px') &&
 sideCss.includes('#atSettingsExtensionDownload') &&
 !sideCss.includes('.at-inbox-dialog') &&
 sideCss.includes('@keyframes atSidebarOriginalLedTravel') &&
 sideJs.includes("document.addEventListener('autotax-sidebar-profile-changed'") &&
 !sideJs.includes('getBoundingClientRect(') &&
 !sideJs.includes('appendChild(edge)') &&
 shellJs.includes("openInbox:()=>showView('settings','inbox')") &&
 !shellJs.includes('inboxDialog') &&
 mobileJs.includes("square.addEventListener('click'") &&
  mobileJs.includes("edge.addEventListener('click'") &&
  mobileJs.includes("setExpanded(root.dataset.atSidebar!=='expanded')"),
 'R34 sidebar anchor, avatar update, LED or inbox behavior missing');
// R34: fail the build if removed Web/Lite toolbar selectors return in CSS.
const retiredStyle=/#(?:webAccountModeSlot|webAccountTools|webUserBlock|webAvatar|webGreeting|webSettingsToggle|webSettingsMenu|webRenewNow|webMstGrantNow|webModeControls|webUsageMode|webUsageModeHint|webTeamQuotaSummary|webLiteNow)\b|\.account-line\b|\.web-mode-controls\b/;
const auditedStyles=new Set();
for(const page of ['index.html','lite/index.html','web/account-embedded.html']){
 const html=readFileSync(join(OUTPUT,page),'utf8');
 for(const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
  assert(!retiredStyle.test(m[1]),'Retired inline CSS on '+page);
 for(const m of html.matchAll(/<link\b[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/gi)){
  const documentUrl='https://tracuuhoadon.top/'+page;
  const baseUrl=new URL(html.match(/<base\b[^>]*href="([^"]+)"/i)?.[1]||documentUrl,documentUrl);
  const file=new URL(m[1],baseUrl).pathname.slice(1);
  assert(existsSync(join(OUTPUT,file)),'CSS not found: '+file);
  if(auditedStyles.has(file))continue;
  auditedStyles.add(file);
  assert(!retiredStyle.test(readFileSync(join(OUTPUT,file),'utf8')),
   'Retired selectors in '+file);
 }
 if(page!=='web/account-embedded.html'){
  for(const asset of ['/web/'+releaseAsset('web.css'),
   '/web/'+releaseAsset('sidebar-avatar-v24.css'),
   '/web/'+releaseAsset('sidebar-avatar-v24.js')])
   assert(html.includes(asset),'Stale CSS/JS URL on '+page+': '+asset);
  assert(html.indexOf(releaseAsset('sidebar-avatar-v24.css'))<html.indexOf('</head>'),
   'Sidebar CSS loaded after first paint: '+page);
  assert(!html.includes('autotax-test17-cta-border'),'Old LED CSS: '+page);
 }
}
assert(auditedStyles.size>=20,'Incomplete Web/Lite CSS audit');
// R92: old account MST UI must be physically absent, not hidden by CSS.
const embeddedAccount=readFileSync(join(OUTPUT,'web/account-embedded.html'),'utf8');
const accountContrast=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
const accountCustomer=readFileSync(join(OUTPUT,'customer.js'),'utf8');
for(const retired of ['mstProfilesWeb','mstWebCount','mstGrantUnlock','mstPermissionSearch','mstProfileDialog','mstSummaryModeSlot','mstList']) {
 assert(!embeddedAccount.includes(retired),'Retired MST account HTML: '+retired);
 assert(!accountContrast.includes(retired),'Retired MST account CSS: '+retired);
 assert(!accountCustomer.includes(retired),'Retired MST account JS: '+retired);
}
assert(!embeddedAccount.includes('id="usageMode"')&&!embeddedAccount.includes('portal-mode-toolbar'),'Retired account mode toolbar still present');
assert(!accountCustomer.includes('loadMstAssignments'),'Old account MST RPC/render flow still active');
// R41: behavioral navigation and branded splash regression contract.
for(const route of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,route),'utf8');
 for(const id of ['atSideToggleAvatar','atSidebarEdgeToggle'])
  assert(html.includes('id="'+id+'"'),'R41 control missing: '+route+' '+id);
 for(const asset of [releaseAsset('sidebar-avatar-v24.css'),
  releaseAsset('sidebar-avatar-v24.js'),
  releaseAsset('premium-shell-v2.js'),
  releaseAsset('mobile-sidebar-start-v19.js'),
  'autotax-splash-r41.css?v=20261123-r41',
  'autotax-splash-r41.js?v=20261123-r41'])
  assert(html.includes(asset),'R41 stale asset: '+asset+' on '+route);
 const worker=route==='index.html'?'sw.js':'lite/sw.js';
 const cache=readFileSync(join(OUTPUT,worker),'utf8');
 for(const asset of ['autotax-splash-r41.css','autotax-splash-r41.js',
  releaseAsset('sidebar-avatar-v24.css')])
  assert(cache.includes(asset),'R41 PWA cache missing '+asset);
}
const navigationR41=readFileSync(join(OUTPUT,'web/premium-shell-v2.js'),'utf8');
assert(readFileSync(join(OUTPUT,'mobile-sidebar-start-v19.js'),'utf8').includes("edge.addEventListener('click'") &&
 navigationR41.includes("aside.querySelector('.at-side-brand-link')") &&
 navigationR41.includes("showView('workspace')"),
 'Shared edge button must toggle sidebar; logo must open workspace');
const mobileR41=readFileSync(join(OUTPUT,'mobile-sidebar-start-v19.js'),'utf8');
assert(mobileR41.includes("document.getElementById('atSidebarEdgeToggle')") &&
 mobileR41.includes("square.addEventListener('click'") &&
 mobileR41.includes("edge.addEventListener('click'") &&
 !readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.js'),'utf8').includes("edge.addEventListener('click'") &&
 mobileR41.includes('setExpanded(false)'),
 'Mobile drawer must use the original edge chevron instead of a duplicate X button');
const ledR41=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
assert(ledR41.includes('atSidebarOriginalLedTravel 3.8s linear infinite') &&
 ledR41.includes('overflow:hidden!important') &&
 ledR41.includes('#atSidebarEdgeToggle') &&
 !ledR41.includes('#atSidebarClose'),
 'LED motion or unified mobile edge chevron missing');
const splashCss=readFileSync(join(OUTPUT,'web/autotax-splash-r41.css'),'utf8');
const splashJs=readFileSync(join(OUTPUT,'web/autotax-splash-r41.js'),'utf8');
assert(splashCss.includes('#autotaxLaunchSplash') &&
 splashJs.includes('Tải Hoá Đơn Điện Tử') &&
 splashJs.includes('Hàng Loạt') &&
 splashJs.includes('Phương Thảo Florist. All rights reserved.') &&
 splashJs.includes('/assets/autotax-logo-supplied-dark-v4.svg'),
 'R41 exact copy or original logo missing from PWA splash');
const nativeSource=readFileSync(resolve(ROOT,'android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java'),'utf8');
assert(nativeSource.includes('autotax_splash_wordmark') &&
 nativeSource.includes('Phương Thảo Florist. All rights reserved.'),
 'R41 native APK splash source missing');

// R40: no more covered/unclickable chevron, duplicate collapsed actions
// or hard-coded white checkout notices.
for(const route of ['index.html','lite/index.html']){
 const html=readFileSync(join(OUTPUT,route),'utf8');
 assert(!html.includes('id="atAccountProfileOpen"') &&
  html.includes('data-at-go="settings-profile"'),
  'Profile setting missing from '+route);
 for(const uri of [releaseAsset('workspace-ui-v11.css'),
  releaseAsset('sidebar-avatar-v24.css'),
  releaseAsset('sidebar-avatar-v24.js'),
  releaseAsset('premium-shell-v2.js'),
  releaseAsset('web.css'),
  releaseAsset('account-contrast-r31.css')])
  assert(html.includes(uri),'Stale R40 asset: '+uri+' in '+route);
}
const railCss=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
assert(railCss.includes('z-index:2147480002!important') &&
 railCss.includes('#atSidebar #atSideLogout') &&
 railCss.includes('#atSettingsSection:not([open]) > .at-side-submenu') &&
 railCss.includes('#atSettingsExtensionDownload') &&
 railCss.includes('border:0!important') &&
 railCss.includes('rgba(234,179,8,1)'),
 'Collapsed rail must retain logout LED and Settings auto-hide without obsolete download button');
const r40Shell=readFileSync(join(OUTPUT,'web/premium-shell-v2.js'),'utf8');
assert(r40Shell.includes("type==='settings-profile'") &&
 r40Shell.includes('AutoTaxWebAccount?.openProfile?.()'),
 'Profile action not wired to avatar popup');
const r40Payment=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
assert(r40Payment.includes('--at-pay-surface:#202127') &&
 r40Payment.includes('#paymentInfo.notice') &&
 !r40Payment.includes('background:#fff2f4!important'),
 'Checkout dark theme stale/duplicated');
// R39: single geometry source for the edge chevron, reusable avatar popup,
// readable invoice pagination and permission/checkout in both color modes.
for(const page of ['index.html','lite/index.html']){
 const code=readFileSync(join(OUTPUT,page),'utf8');
 assert(code.includes('data-at-go="settings-profile"'),'Missing profile entry on '+page);
 assert(code.includes('/web/interactive-hover-v1.css') && readFileSync(join(OUTPUT,'web/interactive-hover-v1.css'),'utf8').includes('not(#atSidebarEdgeToggle):not(#atSidebarToggle)'),
  'Shared hover must exclude sidebar edge controls: '+page);
 for(const uri of ['/web/'+releaseAsset('web.css'),
   '/web/'+releaseAsset('sidebar-avatar-v24.css'),
   '/web/'+releaseAsset('premium-shell-v2.js')])
  assert(code.includes(uri),'Stale R39 asset on '+page+': '+uri);
}
const edgeCss=readFileSync(join(OUTPUT,'web/sidebar-avatar-v24.css'),'utf8');
const edgeAnchor=edgeCss.match(/html\.at-workspace-route body > #atSidebarEdgeToggle\{([^}]+)\}/)?.[1]||'';
const edgeHover=edgeCss.match(/#atSidebarEdgeToggle:is\(:hover,:focus-visible\)\{([^}]+)\}/)?.[1]||'';
assert(edgeAnchor.includes('left:var(--at-edge-live-x,var(--at-side-edge-x))!important') &&
 edgeAnchor.includes('top:var(--at-edge-live-y,var(--at-side-divider-y))!important') &&
 edgeAnchor.includes('margin:-15px 0 0 -15px!important;transform:none!important') &&
 edgeAnchor.includes('width:30px!important;height:30px!important') &&
 edgeHover.includes('border-color:var(--at-accent)!important') &&
 !/(?:^|[;{}\n])\s*(?:transform|translate|margin(?:-\w+)?|left|top|width|height)\s*:/.test(edgeHover),
 'Sidebar chevron must keep its measured center and anchor on hover');
const navigation=readFileSync(join(OUTPUT,'web/premium-shell-v2.js'),'utf8');
assert(navigation.includes("type==='settings-profile'") &&
 navigation.includes('window.AutoTaxWebAccount?.openProfile?.()'),
 'Profile settings should open the original avatar profile popup');
const accountThemeCss=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
for(const token of ['#webProfileDialog',
 '#paymentArea #paymentInfo.notice',
 '#paymentArea .autotax-coupon-box'])
 assert(accountThemeCss.includes(token),'Missing R39 account theme rule: '+token);
const invoiceCss=readFileSync(join(OUTPUT,'web/web.css'),'utf8');
assert(invoiceCss.includes('html[data-at-theme="light"] body #resultPageNav'),
 'Unreadable invoice pagination when using light theme');
// R38: fail deployment if embedded account theme syncing or form alignment regresses.
const themeRuntime=readFileSync(join(OUTPUT,'theme-browser-v13.js'),'utf8');
assert(themeRuntime.includes("root.dataset.atThemeSource=embedded()?'parent':'user'") &&
 themeRuntime.includes("root.dataset.atUiTheme=theme"),
 'R38 embedded parent theme contract missing');
const accountMarkup=readFileSync(join(OUTPUT,'web/account-embedded.html'),'utf8');
assert(accountMarkup.includes('window.AutoTaxTheme?.apply?.()') &&
 accountMarkup.includes('/theme-browser-v13.js?v=20261124-inbox-r95'),
 'R38 embedded theme message bridge missing');
const accountR38Css=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
const currentShareCss=readFileSync(join(OUTPUT,'web/mst-share-v1.css'),'utf8');
assert(currentShareCss.includes('#atShareMstChoices') &&
 currentShareCss.includes('input[type="checkbox"]:focus-visible'),
 'MST sharing permission/focus CSS missing');
assert(!/autotaxTeam|autotax-team|team[_-](mst|invoice)/i.test(accountR38Css),
 'Retired Team Mode CSS selectors must be physically removed');
// R37: no fixed white-background purchase popup or permanent green-bordered
// permission field may ship. All account modes use the same theme tokens.
const r37Account=readFileSync(join(OUTPUT,'web/account-embedded.html'),'utf8');
for(const retired of ['id="mst-purchase-choices-v120"']) {
 assert(!r37Account.includes(retired),'Legacy modal theme still active: '+retired);
}
const r37Css=readFileSync(join(OUTPUT,'web/account-contrast-r31.css'),'utf8');
for(const selector of ['--at-account-modal-bg','#mstPurchaseModeDialog',
 '#tendoo365MstDialog']) {
 assert(r37Css.includes(selector),'R37 modal color/alignment rule missing: '+selector);
}
assert(readFileSync(join(OUTPUT,'web/mst-share-v1.css'),'utf8').includes('.autotax-share-gear'),
 'MST sharing settings must retain keyboard accessible member permission gear');
// R35: the previous mobile drawer CSS duplicated and contradicted V18/V24.
// Reject its return rather than hiding it under another late !important rule.
for(const asset of ['web/workspace-refine-v6.css','web/visual-hotfix-v4.css',
 'web/premium-workspace-v2.css']){
 const css=readFileSync(join(OUTPUT,asset),'utf8');
 assert(!css.includes('width:min(270px,86vw)'),
  'Retired 270px mobile sidebar width reintroduced: '+asset);
}

assert(!sideJs.includes('followEdge(')&&!sideJs.includes('appendChild(edge)'),
 'Legacy sidebar positioning still active');
for(const worker of ['sw.js','lite/sw.js']){
 const js=readFileSync(join(OUTPUT,worker),'utf8');
 // Cache is intentionally bumped on each public release. Reject old R63
 // revisions, but never pin the build to yesterday's cache name.
 const expectedPrefix=worker==='sw.js'?'autotax-root-static-':'autotax-lite-static-';
 const cacheName=js.match(/const\s+(?:CACHE|STATIC_CACHE)\s*=\s*['"]([^'"]+)['"]/);
 const revision=cacheName?.[1]?.match(/-v(\d+)-/);
 assert(cacheName?.[1]?.startsWith(expectedPrefix) &&
  revision && Number(revision[1])>=177,
  'Stale or missing service worker cache revision: '+worker);
 const match=js.match(/const\s+(?:STATIC|STATIC_ASSETS)\s*=\s*\[([\s\S]*?)\]/);
 assert(match,'Missing static asset list: '+worker);
 const paths=[...match[1].matchAll(/['"]([^'"]+)['"]/g)].map(m=>m[1].split('?')[0]);
 assert(paths.length===new Set(paths).size,'Duplicate SW assets: '+worker);
}

const signinHtml=readFileSync(join(OUTPUT,'signin/index.html'),'utf8');
// R26 is the actually approved four-way motion, NOT the previously merged
// R25 choreography under an R26 release label. Fail closed if either the
// real two-half controller or the card-relative MST ribbon is missing.
const r26SceneJs=readFileSync(join(OUTPUT,'signin/r28/desktop-cinematic-scenes-v5.js'),'utf8');
const r26SceneCss=readFileSync(join(OUTPUT,'signin/r28/desktop-cinematic-scenes-v5.css'),'utf8');
const r26SigninCss=readFileSync(join(OUTPUT,'signin/r28/signin-swipe-nav-r17.css'),'utf8');
assert(/@media \(min-width:820px\) and \(min-height:580px\)\s*\{\s*html\.at-signin-page #story-reel\{\s*height:calc\(347\.368421svh - 66px\)/.test(r26SigninCss), 'Sticky story heights must be desktop-only');
assert(
 r26SceneJs.includes('R26 accepted spec') &&
 r26SceneJs.includes("const r26Cache=panels.map") &&
 r26SceneJs.includes("set('--at-r26-right-x'") &&
 r26SceneCss.includes('R26 approved spec') &&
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
assert(signinHtml.includes('/signin/r28/desktop-cinematic-scenes-v5.css?v=20261123-scenes-r61'),
 'Missing fresh R26 CSS cache bust for restored scene02 copy');
assert(r26SigninCss.includes('R26 MST sash:') &&
 r26SigninCss.includes('top:calc(21.15cqw - 12px)!important') &&
 r26SigninCss.includes('width:72%!important') &&
 r26SigninCss.includes('right:-10%!important'),
 'MST diagonal ribbon must remain anchored to its own card'
);
assert(signinHtml.includes('/signin/v4-auth-fixed-height-v10.js?v=20261122-bidoors25'),
 'R25 zoom-safe fixed four auth anchors must be loaded');
assert(signinHtml.includes('/signin/r28/signin-swipe-nav-r17.css?v=20261128-mobile34'),
 'Missing R17 full-height auth swipe and link-scroll style');
assert(signinHtml.includes('/assets/signin-scene2-active-motion-r16.js?v=20261122-gentle17'),
 'Missing live motion controller for PDF / Team / phone');
assert(signinHtml.includes('/signin/r28/signin-auth-v1.js?v=20261129-session-fast'),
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
if(cloudXmlStaging||cloudXmlProduction){
 const index=join(OUTPUT,'index.html'),html=readFileSync(index,'utf8');
 // Content-derived token: any change to these scripts busts browser and CDN caches.
 const revision='cloud-xml-'+createHash('sha256').update(['web/web.js','web/hddt-api.js','web/invoice-cache-v120.js','web/invoice-ledger-v1.js','web/cloud-xml-sync.js']
  .map(name=>readFileSync(join(OUTPUT,name))).reduce((all,bytes)=>Buffer.concat([all,bytes]),Buffer.alloc(0))).digest('hex').slice(0,12),environment=cloudXmlProduction?'production':'staging';
 const markup=html.replace(/(src="\.\/web\/(?:web|hddt-api|invoice-cache-v120|invoice-ledger-v1)\.js\?v=)[^"]+/g,(_match,prefix)=>prefix+revision);
 writeFileSync(index,markup.replace(/<\/head>/i,'<meta name="autotax-cloud-xml" content="'+environment+'">\n'+
  '<script src="/web/cloud-xml-sync.js?v='+revision+'"></script>\n</head>'),'utf8');
}
const cloudXmlCheckout=(cloudXmlProduction&&process.env.AUTOTAX_CLOUD_XML_CHECKOUT==='1')||
 (cloudXmlStaging&&process.env.AUTOTAX_CLOUD_XML_CHECKOUT_STAGING==='1');
if(cloudXmlCheckout){
 const account=join(OUTPUT,'web/account-embedded.html');
 const html=readFileSync(account,'utf8');
 writeFileSync(account,html.replace(/<\/head>/i,'<meta name="autotax-cloud-xml-checkout">\n</head>'),'utf8');
}
const headers=['/*','  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer'];
if(mode==='staging'){
 const banner="(function(){'use strict';const f=()=>{if(document.getElementById('autotax-cf-staging'))return;const e=document.createElement('div');e.id='autotax-cf-staging';e.setAttribute('role','status');e.style.cssText='position:fixed;top:0;left:0;right:0;z-index:2147483550;background:#9a3412;color:white;padding:5px;text-align:center;font:700 12px system-ui;pointer-events:none';e.textContent='AUTOTAX CLOUDFLARE STAGING — KHÔNG PHẢI WEBSITE CHÍNH THỨC / KHÔNG THANH TOÁN';document.body.appendChild(e)};document.readyState==='loading'?document.addEventListener('DOMContentLoaded',f,{once:true}):f()})();";
 write('cloudflare-staging-banner.js',banner);
 const tag='<script src="/cloudflare-staging-banner.js" defer></script>';
 for(const file of stats.html){
  if(file.startsWith('tp/'))continue; // Prevent misleading AutoTax preview banner on TP
  const path=join(OUTPUT,file);
  const html=readFileSync(path,'utf8');
  assert(/<\/head>/i.test(html),'HTML missing </head>: '+file);
  writeFileSync(path,html.replace(/<\/head>/i,tag+'\n</head>'));
 }
 if(cloudXmlStaging){
  const productionProject='lggtdlxztweyyzdcjkbg';
  const productionKey='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
  assert(stagingKey!==productionKey,'The Cloud XML pilot requires the staging Supabase key');
  for(const {p} of staticText){
   if(!existsSync(p))continue;
   const before=readFileSync(p,'utf8');
   const after=before.replaceAll(productionProject,'vzunqerkttcctnxzmfot').replaceAll(productionKey,stagingKey);
   if(after!==before)writeFileSync(p,after,'utf8');
  }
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
headers.push('','/tp/*',
 '  X-Robots-Tag: noindex, nofollow, noarchive',
 '  Cache-Control: no-store',
 "  Content-Security-Policy: default-src 'self'; script-src 'self' https://esm.sh 'wasm-unsafe-eval'; connect-src 'self' https://esm.sh https://qzqpsnbdyyginlplhacd.supabase.co; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
// PDF nhanh is displayed inside the TP page: same-origin framing only for that folder.
{
 const tpCsp=headers.find(line=>line.startsWith("  Content-Security-Policy: default-src 'self'; script-src 'self' https://esm.sh"));
 assert(tpCsp&&tpCsp.includes("frame-ancestors 'none'"),'TP CSP rule not found');
 for(const route of ['/pdf','/pdf/*'])headers.push('',route,'  ! Content-Security-Policy',tpCsp.replace("frame-ancestors 'none'","frame-ancestors 'self'"),'  ! Cache-Control','  Cache-Control: no-store');
}
// Versioned, integrity-checked libraries (~14 MB): cache them instead of re-downloading on every scan.
// Must stay after /tp/* so "!" detaches the no-store set above (rules apply in file order).
headers.push('','/tp/vendor/*',
 '  ! Cache-Control',
 '  Cache-Control: public, max-age=31536000, immutable');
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
