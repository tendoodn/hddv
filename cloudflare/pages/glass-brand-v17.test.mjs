/* AutoTax v17 regression: run with node --test cloudflare/pages/glass-brand-v17.test.mjs.
 * Uses only built-in Node and original user PNG bytes; no external API/keys. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {generateAutoTaxIcons} from '../../scripts/build-brand-icons-v17.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../');
const get=p=>readFileSync(join(root,p),'utf8');
const read=p=>readFileSync(join(root,p));
test('Visible, accessible animated glass layer under content on Web, Lite and signin',()=>{
 const css=get('docs/web/liquid-glass-v17.css');
 for(const p of ['docs/index.html','docs/lite/index.html','docs/signin/index.html','docs/user/index.html','docs/admin/index.html']){
  const page=get(p);
  assert.match(page,/id="atLiquidGlass"/,p);
  assert.match(page,/at-liquid-glass-v17/,p);
  assert.match(page,/liquid-glass-v17\.css/,p);
 }
 assert.match(css,/body>#atLiquidGlass/);
 assert.match(css,/z-index:0!important/);
 assert.match(css,/body>main\.wrap/);
 assert.match(css,/@keyframes atGlassFloatOne/);
 assert.match(css,/@keyframes atGlassFloatTwo/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/body::before\{content:none!important/);
});
test('Sign-in privacy and manual theme switch share a single row',()=>{
 const html=get('docs/signin/index.html');
 const css=get('docs/web/liquid-glass-v17.css');
 assert.match(html,/class="at-login-legal-row"><a href="\/chinh-sach-bao-mat\/"/);
 assert.match(html,/data-at-theme-toggle id="atSigninThemeToggle"/);
 assert.match(css,/\.at-login-legal-row\{[\s\S]*?flex-wrap:nowrap!important/);
 assert.match(css,/\.at-login-legal-row>\[data-at-theme-toggle\]/);
});
test('PWA manifests list precisely square new favicon-derived icons',()=>{
 const required=['/icons/pwa-icon-192-v17.png','/icons/pwa-icon-512-v17.png','/icons/pwa-maskable-512-v17.png'];
 for(const p of ['docs/manifest.webmanifest','docs/lite/manifest.webmanifest','docs/user/manifest.webmanifest','docs/admin/manifest.webmanifest','docs/baogia/manifest.webmanifest','docs/pdf/manifest.webmanifest']){
  const data=JSON.parse(get(p));
  assert.deepEqual(data.icons.map(x=>x.src),required,p);
  assert.deepEqual(data.icons.map(x=>x.sizes),['192x192','512x512','512x512'],p);
 }
 for(const p of ['docs/index.html','docs/lite/index.html','docs/user/index.html','docs/admin/index.html','docs/baogia/index.html','docs/pdf/index.html'])
  assert.match(get(p),/manifest\.webmanifest\?v=20261121-newlogo17/);
});
test('Square icons are generated from verified original PNG with valid PNG headers',()=>{
 const originals=JSON.parse(get('docs/assets/autotax-browser-v13.SHA256.json'));
 const path='docs/assets/autotax-favicon-browser-dark-v13.png';
 const before=read(path),sha=createHash('sha256').update(before).digest('hex');
 assert.equal(sha,originals['autotax-favicon-browser-dark-v13.png'].sha256);
 const dir=mkdtempSync(join(tmpdir(),'at-brand-v17-'));
 try{
  const out=generateAutoTaxIcons({outputDir:dir});
  assert.equal(out.length,3);
  for(const entry of out){
   const png=readFileSync(join(dir,entry.file));
   assert.equal(png.readUInt32BE(16),entry.size);
   assert.equal(png.readUInt32BE(20),entry.size);
   assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  }
 }finally{rmSync(dir,{force:true,recursive:true})}
 assert.equal(createHash('sha256').update(read(path)).digest('hex'),sha,'Original PNG must remain unchanged');
});
test('Both Android APK flavors use generated new launcher and splash',()=>{
 const android=get('android-lite/app/src/main/AndroidManifest.xml');
 const gradle=get('android-lite/app/build.gradle');
 const activity=get('android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java');
 assert.match(android,/android:icon="@drawable\/autotax_launcher_v17"/);
 assert.match(android,/android:roundIcon="@drawable\/autotax_launcher_v17"/);
 assert.match(gradle,/generateAutoTaxLauncherIcon/);
 assert.match(gradle,/drawable-nodpi\/autotax_launcher_v17\.png/);
 assert.match(activity,/setImageResource\(R\.drawable\.autotax_launcher_v17\)/);
});
test('Cloudflare Pages build publishes generated icons and preserves the original PNG verification gate',()=>{
 const build=get('cloudflare/pages/build.mjs');
 assert.match(build,/generateAutoTaxIcons\(\{outputDir:OUTPUT\}\)/);
 assert.match(build,/Original user PNG was altered/);
 assert.match(build,/assert\.equal\(launcherIcons\.length,3/);
 for(const p of ['docs/sw.js','docs/lite/sw.js']){
  const sw=get(p);assert.match(sw,/pwa-icon-512-v17\.png/);assert.match(sw,/glassbrand17/);
 }
});
