import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { onRequest } from '../../functions/api/cloud-xml.js';

const read = name => readFileSync(new URL('../../docs/web/' + name, import.meta.url), 'utf8');
const web = read('web.js');
const detailCode = web.slice(web.indexOf('const pendingDetails='), web.indexOf('async function saveFile('));
const scope = {userId: 'fixture-user', mst: '0123456789'};
const row = {key: 'invoice', kind: 'purchase', form: 'hddt', khmshdon: 1,
  khhdon: 'C26TAA', shdon: 123, nbmst: '0987654321', nmmst: scope.mst};
const original = new TextEncoder().encode('<HDon>Hóa đơn thử nghiệm\r\n</HDon>');
const digest = createHash('sha256').update(original).digest('hex');
const cloudHit = (sha = digest) => new Response(original, {
  headers: {'Content-Type': 'application/xml', 'X-XML-SHA256': sha},
});
const missing = () => Response.json({error: 'not_found'}, {status: 404});

function fixture({enabled = true, respond = () => cloudHit(), cached = null, wrongHead = false} = {}) {
  const calls = [], saved = [], window = {};
  const cache = {get: async () => cached, getXml: async () => cached,
    put: async (activeScope, _row, detail) => {saved.push({scope: activeScope, detail}); return true;}};
  window.AutoTaxInvoiceCache = cache;
  const context = {
    window, Uint8Array, TextDecoder, URLSearchParams, AbortSignal, crypto,
    account: {id: scope.userId}, govtMst: scope.mst, govtToken: 'fixture-tax-session',
    stopped: false, details: new Map(),
    client: {auth: {getSession: async () => ({data: {session: {user: {id: scope.userId}, access_token: 'fixture-token'}}})}},
    document: {querySelector: () => enabled ? {} : null, dispatchEvent: () => {}},
    CustomEvent: class {},
    idOf: r => r.key, currentSearchMst: () => scope.mst, localSearchScope: () => scope,
    normalizedMst: v => v, isLiteSurface: () => false, isTracuuOnly: () => false,
    invoiceCalendarDay: () => '', progress: () => {},
    validOriginalXml: detail => detail?.xml instanceof Uint8Array && detail.xml.length > 0,
    HDDT: {invoiceFromXml: () => ({head: {...row, shdon: wrongHead ? '124' : '00000123'}}),
      fetchInvoice: async () => {calls.push('Tax'); return {source: 'xml', xml: original};}},
    fetch: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer fixture-token');
      calls.push(options.method);
      return respond(url, options, context);
    },
  };
  runInNewContext(read('cloud-xml-sync.js'), context);
  const api = runInNewContext(detailCode + '\n({primeInvoiceXml,loadDetails})', context);
  return {api, saved, calls, context};
}

for (const flow of ['primeInvoiceXml', 'loadDetails']) {
  const run = (f, options) => flow === 'primeInvoiceXml'
    ? f.api.primeInvoiceXml([row], scope, options) : f.api.loadDetails([row]);
  test(`${flow} restores verified Cloud XML without calling Tax`, async () => {
    const f = fixture({respond(url) {
      const key = JSON.parse(new URL(url, 'https://preview.invalid').searchParams.get('identity'));
      assert.equal(key[4], '123');
      return cloudHit();
    }});
    await run(f);
    assert.deepEqual(f.calls, ['GET']);
    assert.equal(f.saved[0].scope, scope);
    assert.deepEqual(f.saved[0].detail.xml, original);
  });
  test(`${flow} calls Tax and uploads raw XML after a confirmed Cloud miss`, async () => {
    const f = fixture({respond(_url, {method, body}) {
      if (method === 'GET') return missing();
      assert.equal(body, original);
      return Response.json({state: 'ready', sha256: digest, revision: 1}, {status: 201});
    }});
    await run(f);
    assert.deepEqual(f.calls, ['GET', 'Tax', 'PUT']);
    assert.equal(f.saved.length, 1);
  });
  test(`${flow} keeps Tax idle on denial, errors, bad hashes and wrong invoice identity`, async () => {
    const scenarios = [
      {respond: () => new Response(null, {status: 403})},
      {respond: () => new Response(null, {status: 503})},
      {respond: () => new Response('proxy 404', {status: 404})},
      {respond: () => cloudHit('a'.repeat(64))},
      {wrongHead: true},
      {respond: (_url, _options, c) => {c.account = {id: 'different-user'}; return missing();}},
    ];
    for (const scenario of scenarios) {
      const f = fixture(scenario);
      await run(f);
      assert.deepEqual(f.calls, ['GET']);
      assert.equal(f.saved.length, 0);
    }
  });
  test(`${flow} uses the scoped local cache and leaves the ungated Web path available`, async () => {
    const cached = fixture({cached: {source: 'xml', xml: original}});
    await run(cached);
    assert.deepEqual(cached.calls, []);
    const disabled = fixture({enabled: false});
    await run(disabled);
    assert.deepEqual(disabled.calls, ['Tax']);
  });
}

test('forced Web sync uploads an already cached original on a confirmed miss', async () => {
  const f = fixture({cached: {source: 'xml', xml: original}, respond(_url, {method}) {
    return method === 'GET' ? missing() : Response.json({state: 'ready', sha256: digest, revision: 1}, {status: 201});
  }});
  await f.api.primeInvoiceXml([row], scope, {force: true});
  assert.deepEqual(f.calls, ['GET', 'PUT']);
});

test('background XML sync and detail view share one Cloud miss, Tax fetch and upload', async () => {
  const f = fixture({respond(_url, {method}) {
    return method === 'GET' ? missing() : Response.json({state: 'ready', sha256: digest, revision: 1}, {status: 201});
  }});
  const [details, summary] = await Promise.all([
    f.api.loadDetails([row]),
    f.api.primeInvoiceXml([row], scope),
  ]);
  assert.deepEqual(f.calls, ['GET', 'Tax', 'PUT']);
  assert.equal(f.saved.length, 1);
  assert.equal(summary.saved, 1);
  assert.deepEqual(details.get(row.key)?.xml, original);
});

test('a shared failed Cloud lookup can be retried without contacting Tax', async () => {
  let available = false;
  const f = fixture({respond: () => available ? cloudHit() : new Response(null, {status: 503})});
  await Promise.all([f.api.primeInvoiceXml([row], scope), f.api.loadDetails([row])]);
  assert.deepEqual(f.calls, ['GET']);
  assert.equal(f.saved.length, 0);
  available = true;
  const result = await f.api.loadDetails([row]);
  assert.deepEqual(f.calls, ['GET', 'GET']);
  assert.deepEqual(result.get(row.key)?.xml, original);
});

test('Pages bridge enforces the staging origin and forwards an immutable upload', async () => {
  const origin = 'https://preview.invalid', calls = [];
  const env = {CLOUD_XML_WEB_ENABLED: 'staging-approved', CLOUD_XML_WEB_ORIGIN: origin,
    CLOUD_XML_STORAGE: {async fetch(url, options) {
      calls.push({url, method: options.method, headers: Object.fromEntries(options.headers)});
      if (options.body) assert.deepEqual(new Uint8Array(await new Response(options.body).arrayBuffer()), original);
      return cloudHit();
    }}};
  const request = (base, options) => new Request(base + '/api/cloud-xml?mst=' + scope.mst + '&identity=fixture', {
    ...options, headers: {Authorization: 'Bearer fixture-token', ...options?.headers},
  });
  assert.equal((await onRequest({request: request(origin), env: {}})).status, 503);
  assert.equal((await onRequest({request: request('https://tracuuhoadon.top'), env})).status, 503);
  assert.equal((await onRequest({request: request(origin, {headers: {Origin: 'https://other.invalid'}}), env})).status, 403);
  const saved = await onRequest({request: request(origin, {method: 'PUT', body: original,
    headers: {'Content-Type': 'application/xml', 'X-Expected-Revision': '9'}}), env});
  assert.equal(saved.headers.get('Cache-Control'), 'no-store');
  assert.equal(saved.headers.get('X-XML-SHA256'), digest);
  assert.deepEqual(calls, [{url: 'https://internal/v1/xml?mst=' + scope.mst, method: 'PUT',
    headers: {authorization: 'Bearer fixture-token', 'content-type': 'application/xml', 'x-expected-revision': '0'}}]);
});

test('Cloud usage uses the active MST and rejects denied or invalid quota data', async () => {
  const result = {allocatedBytes: 900, limitBytes: 1000, warning: true};
  const ok = fixture({respond(url) {
    assert.equal(url, '/api/cloud-xml?mst=' + scope.mst + '&view=usage');
    return Response.json(result);
  }});
  const getSession = async () => ({user: {id: scope.userId}, access_token: 'fixture-token'});
  assert.deepEqual(await ok.context.window.AutoTaxCloudXml.usage(scope, () => true, getSession), result);
  const denied = fixture({respond: () => new Response(null, {status: 403})});
  await assert.rejects(denied.context.window.AutoTaxCloudXml.usage(scope, () => true, getSession), {xmlState: 'cloud_denied'});
  const invalid = fixture({respond: () => Response.json({...result, allocatedBytes: 1001})});
  await assert.rejects(invalid.context.window.AutoTaxCloudXml.usage(scope, () => true, getSession), {xmlState: 'cloud_integrity'});
});

test('Pages forwards a scoped usage read without R2 or XML parameters', async () => {
  const origin = 'https://preview.invalid', calls = [];
  const env = {CLOUD_XML_WEB_ENABLED: 'staging-approved', CLOUD_XML_WEB_ORIGIN: origin,
    CLOUD_XML_STORAGE: {async fetch(url, options) {
      calls.push({url, method: options.method, authorization: options.headers.get('Authorization')});
      return Response.json({allocatedBytes: 0, limitBytes: 1000, warning: false});
    }}};
  const url = origin + '/api/cloud-xml?mst=' + scope.mst + '&view=usage';
  const headers = {Authorization: 'Bearer fixture-token'};
  const valid = await onRequest({request: new Request(url, {headers}), env});
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('Cache-Control'), 'no-store');
  assert.equal((await onRequest({request: new Request(url + '&identity=unexpected', {headers}), env})).status, 400);
  assert.equal((await onRequest({request: new Request(url, {headers, method: 'PUT'}), env})).status, 400);
  assert.deepEqual(calls, [{url: 'https://internal/v1/usage?mst=' + scope.mst, method: 'GET',
    authorization: 'Bearer fixture-token'}]);
});

test('Cloud upload requires a matching receipt and leaves original cached on unverified success', async () => {
  const valid = {state: 'ready', sha256: digest, revision: 1};
  const scenarios = [
    [201, valid, 0],
    [200, {...valid, state: 'unchanged', revision: 2}, 0],
    [201, {...valid, sha256: 'a'.repeat(64)}, 1],
    [201, {...valid, revision: 0}, 1],
    [200, valid, 1],
    [201, {}, 1],
  ];
  for (const [status, receipt, unsynced] of scenarios) {
    const f = fixture({respond(_url, {method}) {
      return method === 'GET' ? missing() : Response.json(receipt, {status});
    }});
    const summary = await f.api.primeInvoiceXml([row], scope);
    assert.deepEqual(f.calls, ['GET', 'Tax', 'PUT']);
    assert.equal(f.saved.length, 1);
    assert.equal(summary.cloudUnsynced, unsynced);
  }
});
