import {test} from 'node:test';
import {RELEASE_BRANCH,modeForBranch} from './build-by-branch.mjs';

import './usage-regression.test.mjs';
import './android-runtime.test.mjs';
import './extension-link-safety.test.mjs';
import './gateway-beta-routing.test.mjs';
import './payment-polling.test.mjs';
import './user-storage-ui-cache.test.mjs';
import './team-profile-dedupe.test.mjs';
import './team-quota-snapshot.test.mjs';
import './package-catalog-budget.test.mjs';
import './sold-xml-hkd-regression.test.mjs';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const ROOT=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const SOURCE=join(ROOT,'docs'),DIST=join(ROOT,'.cloudflare-pages-dist');
const run=mode=>{
 const result=spawnSync(process.execPath,['cloudflare/pages/build.mjs','--mode='+mode],
  {cwd:ROOT,encoding:'utf8',timeout:20000});
 assert.equal(result.status,0,'Build '+mode+' failed:\n'+result.stderr+'\n'+result.stdout);
 return result.stdout;
};
const read=name=>readFileSync(join(DIST,name),'utf8');
test('staging mirrors current public AutoTax website and blocks search indexing',()=>{
 const log=run('staging');
 assert.match(log,/"mode":"staging"/);
 assert(existsSync(join(DIST,'index.html')));
 assert(!existsSync(join(SOURCE,'yt')),'/yt source must be absent');
 assert(!existsSync(join(DIST,'yt')),'/yt route must not be published');
 for(const path of ['lite/index.html','user/index.html','admin/index.html','baogia/index.html',
  'pdf/index.html','hddt/index.html','404.html','sw.js','lite/sw.js',
  'web/web.js','web/hddt-api.js','web/web-results.js','version.json']){
  assert(existsSync(join(DIST,path)),path+' missing');
 }
 assert(!existsSync(join(DIST,'CNAME')),'GitHub Pages CNAME leaked to Cloudflare');
 assert(!existsSync(join(DIST,'.nojekyll')));
 assert(!existsSync(join(DIST,'cloudflare-staging-banner.js.map')));
 assert(read('_headers').includes('X-Robots-Tag: noindex'));
 assert(read('robots.txt').includes('Disallow: /'));
 assert(read('index.html').includes('/cloudflare-staging-banner.js'));
 assert(read('lite/index.html').includes('/cloudflare-staging-banner.js'));
 assert.equal(read('sw.js'),readFileSync(join(SOURCE,'sw.js'),'utf8'),
  'Do not silently modify production PWA service worker');
});
test('production candidate does not modify frontend and preserves public routes',()=>{
 const log=run('production');
 assert.match(log,/"mode":"production"/);
 assert(!existsSync(join(DIST,'cloudflare-staging-banner.js')));
 assert(!existsSync(join(DIST,'yt')),'Deleted /yt content must not reappear in production');
 for(const route of ['index.html','lite/index.html','admin/index.html',
  'user/index.html','baogia/index.html','pdf/index.html',
  'web/web.js','auth-extension-bridge.js','sw.js','lite/sw.js']){
  assert.equal(read(route),readFileSync(join(SOURCE,route),'utf8'),
    'Production asset changed: '+route);
 }
 assert(!read('_headers').includes('noindex'),'Production must remain indexable');
 assert(read('_headers').includes('/sw.js'),'SW cache rules absent');
 for(const url of ['/lite/','/admin/','/user/','/pdf/'])
  assert(read('_headers').includes(url+'\n  Cache-Control: no-store'),url+' HTML cache control missing');
 assert.equal(read('robots.txt'),readFileSync(join(SOURCE,'robots.txt'),'utf8'));
 assert(!existsSync(join(DIST,'CNAME')));
 assert.equal(readFileSync(join(SOURCE,'CNAME'),'utf8').trim(),'tracuuhoadon.top',
  'Build must not alter current GitHub Pages custom domain file');
});

test('branch-aware build fails closed to staging except main',()=>{
 assert.equal(modeForBranch(RELEASE_BRANCH),'production');
 for(const branch of ['release/autotax-pages-production-20261111','feature/cloudflare-pages-autotax-20261110',
   'release/autotax-pages-production-20261111-malicious','',undefined])
  assert.equal(modeForBranch(branch),'staging');
});


test('GitHub workflow names with colon are quoted to keep Actions YAML valid',()=>{
 const dir=join(ROOT,'.github/workflows');
 for(const file of readdirSync(dir).filter(name=>/\.ya?ml$/.test(name))){
  const source=readFileSync(join(dir,file),'utf8');
  const title=source.split(/\r?\n/).find(line=>/^name:\s/.test(line));
  assert.ok(title,'Workflow must have a title: '+file);
  const value=title.slice('name:'.length).trim();
  assert.ok(/^["']/.test(value)||!/: /.test(value),
   'Unquoted colon makes GitHub Actions workflow invalid: '+file);
 }
});
