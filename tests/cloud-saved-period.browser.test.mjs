// CLOUD-WEB-BEFORE-R138: saved invoices by period come from IndexedDB only.
// Run: node --test tests/cloud-saved-period.browser.test.mjs  (needs playwright + Chrome/Chromium)
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';

let chromium;
try { ({chromium} = await import('playwright')); } catch { chromium = null; }
const cacheSource = await readFile(new URL('../docs/web/invoice-cache-v120.js', import.meta.url), 'utf8');

test('listSavedPeriod merges saved lists and XML-only rows for the selected period', {skip: !chromium && 'playwright not installed'}, async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/cache.js') { res.writeHead(200, {'Content-Type': 'application/javascript'}); res.end(cacheSource); return; }
    res.writeHead(200, {'Content-Type': 'text/html'}); res.end('<!doctype html><script src="/cache.js"></script>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({executablePath: process.env.CHROME || undefined, args: ['--no-sandbox']});
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async () => {
      const C = window.AutoTaxInvoiceCache;
      const me = {userId: 'user-a', mst: '0312345678'}, other = {userId: 'user-b', mst: '0312345678'};
      const row = (shdon, tdlap, kind = 'purchase', extra = {}) => ({kind, form: 'hddt', khmshdon: '1', khhdon: 'C26TAA',
        shdon, nbmst: kind === 'purchase' ? '0109999999' : '0312345678', nmmst: kind === 'purchase' ? '0312345678' : '0109999999',
        tdlap, nbten: 'NB', tgtttbso: 1000, ...extra});
      const q = (from, to, kinds) => ({from, to, kinds, forms: ['hddt', 'mtt'], filters: {}, mode: 'mst', engine: 'local-v029'});
      // Older list for October (one row overlaps November by date error-free spelling).
      await C.putSearch(me, q('2026-10-01', '2026-10-31', ['purchase']), [row('1', '2026-10-05T00:00:00'), row('2', '31/10/2026')],
        {skipped: [], searchedAt: '2026-11-01T00:00:00Z'});
      // Verified November list covering both kinds, with a leading-zero spelling of invoice 3.
      const nov = [row('3', '2026-11-03T00:00:00'), row('4', '2026-11-20T00:00:00'), row('5', '2026-11-21T00:00:00', 'sold')];
      await C.putSearch(me, q('2026-11-01', '2026-11-30', ['purchase', 'sold']), nov,
        {skipped: [], searchedAt: '2026-11-27T00:00:00Z', taxList: {version: 1, verifiedAt: Date.now() - 1000, rowCount: nov.length}});
      // Another account's data must never appear.
      await C.putSearch(other, q('2026-11-01', '2026-11-30', ['purchase']), [row('99', '2026-11-10T00:00:00')], {skipped: []});
      const xmlDetail = (shdon, nlap, cloud) => ({source: 'xml', xml: new TextEncoder().encode('<HDon/>'),
        head: {shdon, nlap, nbten: 'NB XML', nmten: 'NM', tgtttbso: 500}, lines: [], fees: [],
        diagnostics: {xml: cloud ? 'cloud_restored' : 'downloaded'}});
      // XML-only invoice restored from Cloud (no list row), one duplicate of a listed row, one outside the period.
      await C.put(me, row('6', ''), xmlDetail('6', '2026-11-15', true));
      await C.put(me, row('03', ''), xmlDetail('03', '2026-11-03', false));
      await C.put(me, row('7', ''), xmlDetail('7', '2026-12-02', true));
      // XML-only invoice whose status is known from an older list of another period.
      await C.putSearch(me, q('2026-12-01', '2026-12-31', ['purchase']), [row('8', '2026-12-30T00:00:00', 'purchase', {tthai: 1})], {skipped: []});
      const signed = xmlDetail('8', '2026-11-25', true); signed.head.seller = {time: '2026-11-26T08:00:00'};
      await C.put(me, row('8', ''), signed);
      const purchaseNov = await C.listSavedPeriod(me, {from: '2026-11-01', to: '2026-11-30', kinds: ['purchase']});
      const eight = purchaseNov.rows.find(r => r.shdon === '8');
      const bothNov = await C.listSavedPeriod(me, {from: '2026-11-01', to: '2026-11-30', kinds: ['purchase', 'sold']});
      const halfNov = await C.listSavedPeriod(me, {from: '2026-11-01', to: '2026-11-10', kinds: ['purchase']});
      const octOnly = await C.listSavedPeriod(me, {from: '2026-10-01', to: '2026-10-31', kinds: ['purchase']});
      const empty = await C.listSavedPeriod(me, {from: '2025-01-01', to: '2025-01-31', kinds: ['purchase']});
      const invalid = await C.listSavedPeriod(me, {from: '2026-11-30', to: '2026-11-01', kinds: ['purchase']});
      const ids = r => r.rows.map(x => x.shdon).sort();
      return {eight: {signedDay: eight?.signedDay, tthai: eight?.tthai, tdlap: eight?.tdlap}, purchaseNov: {ids: ids(purchaseNov), coverage: purchaseNov.coverage, xmlOnly: purchaseNov.xmlOnlyCount, cloud: purchaseNov.cloudCount, verified: !!purchaseNov.verifiedAt},
        bothNov: ids(bothNov), halfNov: {ids: ids(halfNov), verified: !!halfNov.verifiedAt},
        octOnly: {ids: ids(octOnly), verified: !!octOnly.verifiedAt}, empty: empty.rows.length, invalid};
    });
    assert.deepEqual(result.purchaseNov.ids, ['3', '4', '6', '8']);
    assert.equal(result.purchaseNov.xmlOnly, 2);
    assert.equal(result.purchaseNov.cloud, 2);
    assert.deepEqual(result.eight, {signedDay: '2026-11-26', tthai: 1, tdlap: '2026-11-25'}, 'signed day from XML, status from any saved list');
    assert.equal(result.purchaseNov.verified, true);
    assert.equal(result.purchaseNov.coverage, 'tax_verified_plus_xml');
    assert.deepEqual(result.bothNov, ['3', '4', '5', '6', '8']);
    assert.deepEqual(result.halfNov.ids, ['3']);
    assert.equal(result.halfNov.verified, true, 'a verified list covering the whole sub-period counts');
    assert.deepEqual(result.octOnly.ids, ['1', '2']);
    assert.equal(result.octOnly.verified, false, 'unverified list stays partial');
    assert.equal(result.empty, 0);
    assert.equal(result.invalid, null);
  } finally {
    await browser.close();
    server.close();
  }
});

test('MST profile Cloud label shows only verified entitlement states', async () => {
  const js = await readFile(new URL('../docs/web/query-controls-v1.js', import.meta.url), 'utf8');
  const body = js.slice(js.indexOf('function cloudLabel('), js.indexOf('function measureCloudListNames('));
  const statuses = new Map();
  globalThis.AutoTaxCloudStatus = {peek: mst => statuses.get(mst) || null};
  try {
    const label = new Function(body + ';return cloudLabel')();
    assert.deepEqual(label({mst: '0312345678'}), ['Chưa xác minh Cloud', 'unknown']);
    statuses.set('0312345678', {state: 'active', expiresAt: Date.UTC(2026, 11, 26, 12)});
    assert.deepEqual(label({mst: '0312345678'}), ['Có quyền Cloud đến 26/12/2026', 'synced']);
    statuses.set('0312345678', {state: 'expired', expiresAt: Date.UTC(2026, 10, 1, 12)});
    assert.equal(label({mst: '0312345678'})[1], 'grace');
    statuses.set('0312345678', {state: 'revoked'});
    assert.deepEqual(label({mst: '0312345678'}), ['Quyền Cloud đã bị thu hồi', 'grace']);
    statuses.set('0312345678', {state: 'never_enrolled'});
    assert.deepEqual(label({mst: '0312345678'}), ['Chưa đăng ký Cloud', 'unsynced']);
    statuses.set('0312345678', {state: 'unknown'});
    assert.deepEqual(label({mst: '0312345678'}), ['Chưa kiểm tra được Cloud', 'unknown']);
    // MST package grant alone never implies Cloud.
    statuses.clear();
    assert.equal(label({mst: '0312345678', mst_allowed: true})[1], 'unknown');
    assert.equal(label({mst: '0312345678', source: 'share'})[1], 'unknown');
  } finally { delete globalThis.AutoTaxCloudStatus; }
});

test('Cloud replace tries the exact revision only on conflict', async () => {
  const src = await readFile(new URL('../docs/web/cloud-xml-sync.js', import.meta.url), 'utf8');
  const calls = [];
  const bytes = new TextEncoder().encode('<HDon>1</HDon>');
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const window = {};
  const ctx = {window, crypto, URLSearchParams, AbortSignal, TextDecoder, Intl, Uint8Array, Response,
    fetch: async (url, options) => {
      const params = new URL(url, 'https://x.invalid').searchParams;
      calls.push([options.headers['X-Expected-Revision'], params.get('replace')]);
      if (calls.length < 3) return Response.json({error: 'revision_conflict'}, {status: 409});
      return Response.json({state: 'ready', sha256: sha, revision: 3}, {status: 201});
    }};
  new Function(...Object.keys(ctx), src)(...Object.values(ctx));
  const scope = {userId: 'u', mst: '0312345678'};
  const ok = await window.AutoTaxCloudXml.replace(scope, bytes, () => true, async () => ({user: {id: 'u'}, access_token: 't'}));
  assert.equal(ok, true);
  assert.deepEqual(calls, [['0', null], ['1', '1'], ['2', '1']]);
});

test('Cloud metadata is sent in batches and read back from manifest/catalog items', async () => {
  const src = await readFile(new URL('../docs/web/cloud-xml-sync.js', import.meta.url), 'utf8');
  const calls = [];
  const window = {};
  const ctx = {window, crypto, URLSearchParams, AbortSignal, TextDecoder, Intl, Uint8Array, Response,
    fetch: async (url, options) => {
      const params = new URL(url, 'https://x.invalid').searchParams;
      calls.push([options.method, params.get('view'), JSON.parse(options.body).items]);
      return Response.json({stored: JSON.parse(options.body).items.length});
    }};
  new Function(...Object.keys(ctx), src)(...Object.values(ctx));
  const scope = {userId: 'u', mst: '0312345678'};
  const row = n => ({kind: 'purchase', form: 'hddt', khmshdon: '1', khhdon: 'C26TAA', shdon: String(n), nbmst: '0109876543', nmmst: scope.mst});
  const items = Array.from({length: 150}, (_, n) => ({row: row(n + 1), taxStatus: 1, signedDay: '2026-11-05'}));
  items.push({row: row(999), taxStatus: 500}, {row: {kind: 'bad'}, taxStatus: 1});
  const stored = await window.AutoTaxCloudXml.putMeta(scope, items, () => true, async () => ({user: {id: 'u'}, access_token: 't'}));
  assert.equal(stored, 150);
  assert.deepEqual(calls.map(c => [c[0], c[1], c[2].length]), [['POST', 'meta', 40], ['POST', 'meta', 40], ['POST', 'meta', 40], ['POST', 'meta', 30]]);
  assert.deepEqual(Object.keys(calls[0][2][0]).sort(), ['identity', 'signedDay', 'taxStatus']);
});
