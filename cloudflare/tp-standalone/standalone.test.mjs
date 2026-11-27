import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import gateway from './gateway.mjs';
import origin from './origin.mjs';

const publicOrigin = 'https://tracuuhoadon.top';
const upstream = 'https://tp-office-origin.example.workers.dev';
const env = {
  TP_PUBLIC_ORIGIN: publicOrigin,
  TP_UPSTREAM_URL: upstream,
  TP_ORIGIN_TOKEN: 'fixture-only',
  TP_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture_only',
  TP_DOCUMENTS: {},
  ASSETS: {
    async fetch(request) {
      const path = new URL(request.url ?? request).pathname;
      const type = path.endsWith('.json') ? 'application/json' :
        path.endsWith('.html') ? 'text/html' : 'application/javascript';
      try {
        const body = await readFile(new URL('dist' + path, import.meta.url));
        return new Response(request.method === 'HEAD' ? null : body, {headers:{'Content-Type':type}});
      } catch {
        return new Response(null,{status:404});
      }
    }
  }
};

test('the gateway forwards only TP routes and hides the upstream from the browser',async t=>{
  t.mock.method(globalThis,'fetch',async request=>{
    assert.equal(new URL(request.url).origin,upstream);
    assert.equal(request.headers.get('Cookie'),null);
    assert.equal(request.headers.get('X-TP-Origin-Token'),env.TP_ORIGIN_TOKEN);
    return origin.fetch(request,env);
  });
  assert.equal((await gateway.fetch(new Request(publicOrigin+'/tp-bogus'),env)).status,404);
  assert.equal((await gateway.fetch(new Request(publicOrigin+'/'),env)).status,404);
  const www = await gateway.fetch(new Request('https://www.tracuuhoadon.top/tp/'),env);
  assert.equal(www.status,308);
  assert.equal(www.headers.get('Location'),publicOrigin+'/tp/');
  const redirect = await gateway.fetch(new Request(publicOrigin+'/tp?check=1'),env);
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('Location'),'/tp/?check=1');
  const page = await gateway.fetch(new Request(publicOrigin+'/tp/',{headers:{Cookie:'example=fixture'}}),env);
  assert.equal(page.status,200);
  assert.match(await page.text(),/TP Office/);
  assert.match(page.headers.get('Content-Security-Policy'),/qzqpsnbdyyginlplhacd/);
  const config = await gateway.fetch(new Request(publicOrigin+'/tp/config.js'),env);
  assert.match(await config.text(),/r2Enabled: true/);
  assert.equal(config.headers.get('Cache-Control'),'no-store');
  const vendor = await gateway.fetch(new Request(publicOrigin+'/tp/vendor/SHA256SUMS.json'),env);
  assert.equal(vendor.status,200);
  assert.equal(vendor.headers.get('Cache-Control'),'public, max-age=31536000, immutable');
  assert.match(vendor.headers.get('Content-Security-Policy'),/wasm-unsafe-eval/);
  const missingVendor = await gateway.fetch(new Request(publicOrigin+'/tp/vendor/missing.js'),env);
  assert.equal(missingVendor.status,404);
  assert.equal(missingVendor.headers.get('Cache-Control'),'no-store');
  assert.match(page.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/,'TP pages cannot be framed');
  assert.equal((await gateway.fetch(new Request(publicOrigin+'/tp/pdf-nhanh/'),env)).status,404);
  assert.equal((await gateway.fetch(new Request(publicOrigin+'/tp/pdfnhanh/'),env)).status,404);
  // /pdf is served by Pages in production; test identical generated asset in origin.
  const quick = await origin.fetch(new Request(upstream+'/pdf/',{headers:{'X-TP-Origin-Token':env.TP_ORIGIN_TOKEN}}),env);
  assert.equal(quick.status,200);
  assert.match(await quick.text(),/PDF nhanh \| TP Office/);
  assert.match(quick.headers.get('Content-Security-Policy'),/frame-ancestors 'self'/,'PDF nhanh only inside TP (same origin)');
  assert.doesNotMatch(quick.headers.get('Content-Security-Policy'),/'unsafe-eval'|frame-ancestors 'none'/);
  const pdfLib = await gateway.fetch(new Request(publicOrigin+'/tp/vendor/pdf-lib-1.17.1/pdf-lib.min.js'),env);
  assert.equal(pdfLib.status,200);
  assert.equal((await origin.fetch(new Request(upstream+'/tp/'),env)).status,404);
});

test('password API receives the browser origin and file writes respect pause mode',async t=>{
  const adminEnv = {...env,TP_SUPABASE_AUTH_ADMIN_KEY:'fixture-only'};
  t.mock.method(globalThis,'fetch',async request=>{
    assert.equal(request.headers.get('Authorization'),'Bearer fixture-only');
    assert.equal(request.headers.get('Origin'),publicOrigin);
    assert.equal(request.redirect,'manual');
    // A malformed body is deliberate. The password surface must get past the
    // origin check and then validate the authorization to return 401.
    const outgoing = new Request(request,{headers:{Origin:request.headers.get('Origin'),
      'Content-Type':'application/json','X-TP-Origin-Token':env.TP_ORIGIN_TOKEN}});
    return origin.fetch(outgoing,adminEnv);
  });
  const req=()=>new Request(publicOrigin+'/tp/_password',{
    method:'POST',headers:{Origin:publicOrigin,Authorization:'Bearer fixture-only','Content-Type':'application/json'},
    body:'{}'
  });
  assert.equal((await gateway.fetch(req(),env)).status,401);
  assert.equal((await gateway.fetch(req(),{...env,TP_PAUSE_WRITES:'true'})).status,503);
});
