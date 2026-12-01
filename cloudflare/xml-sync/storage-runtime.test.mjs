import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import validator from './validator.mjs';
import {onRequest as webXml} from '../../functions/api/cloud-xml.js';
import {onRequest as addonXml} from '../../functions/api/cloud-xml-addon.js';

const { Miniflare } = createRequire(import.meta.url)('miniflare');
const root = fileURLToPath(new URL('.', import.meta.url));
const mst = '0123456789';
const owner = '12345678-1234-1234-1234-123456789abc';
const unrelated = '12345678-1234-1234-1234-123456789abd';
const member = '12345678-1234-1234-1234-123456789abe';
const group = '12345678-1234-1234-1234-123456789abf';
const subscriber = '12345678-1234-1234-1234-123456789ac0';
const customer = '12345678-1234-1234-1234-123456789ac1';
const subjects = new Map([
  ['owner', owner], ['unrelated', unrelated], ['member', member], ['subscriber', subscriber], ['customer', customer],
]);
const index = { INDEX: 'fixture-index' };
const xml = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?>\r\n' +
  '<HDon><DLHDon Id="fixture"><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon>' +
  '<SHDon>00000123</SHDon><NLap>2026-11-25</NLap></TTChung><NDHDon><NBan>' +
  '<MST>0987654321</MST><Ten>Hàng hóa giả lập</Ten></NBan>' +
  '<NMua><MST>0123456789</MST></NMua><TToan/></NDHDon></DLHDon></HDon>',
);
const sha = createHash('sha256').update(xml).digest('hex');

// sqlite3.complete_statement keeps trigger bodies intact while splitting D1 migrations.
const migrations = JSON.parse(execFileSync('python3', ['-c', `
import json, pathlib, sqlite3
files = pathlib.Path.cwd()
migrations = {}
for path in sorted([*files.glob("00[1-9]-*.sql"), *files.glob("01[01]-*.sql")]):
    statements = []
    buffer = ""
    for line in path.read_text().splitlines(keepends=True):
        if line.lstrip().startswith("--"):
            continue
        buffer += line
        if sqlite3.complete_statement(buffer):
            statements.append(buffer.strip())
            buffer = ""
    if buffer.strip():
        raise ValueError(f"Incomplete migration: {path}")
    migrations[path.name] = statements
print(json.dumps(migrations))
`], { cwd: root, encoding: 'utf8' }));
const migrationStatements = Object.entries(migrations).filter(([name]) => !name.startsWith('010-'))
  .flatMap(([, statements]) => statements);

test('production Workerd uses its own paid MST and bindings', async (t) => {
  const runtime = {
    modulesRoot: root,
    modules: true,
    compatibilityDate: '2026-08-06',
    d1Databases: {INDEX: 'production-fixture-index'},
  };
  const production = {CLOUD_ENVIRONMENT: 'production'};
  const approved = 'production-approved';
  let snapshot = null;
  const authPaths = [];
  const mf = new Miniflare({workers: [
    {...runtime, name: 'production-storage',
      scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
      bindings: {...production, CLOUD_ENABLED: approved, CLOUD_XML_CATALOG_ENABLED: 'staging-approved'},
      r2Buckets: ['XML_BUCKET'],
      serviceBindings: {
        CLOUD_GRANTS: 'production-grants',
        XML_VALIDATOR: (request) => validator.fetch(request, {...production, XML_VALIDATOR_ENABLED: approved}),
      }},
    {...runtime, name: 'production-grants',
      scriptPath: fileURLToPath(new URL('./grant.mjs', import.meta.url)),
      bindings: {...production, CLOUD_GRANTS_ENABLED: approved, CLOUD_PERSONAL_PROVISIONING: approved,
        CLOUD_PAID_XML_ORDERS: approved, SUPABASE_PUBLISHABLE_KEY: 'fixture-production-key'},
      outboundService: async (request) => {
        const url = new URL(request.url);
        authPaths.push(url.pathname);
        assert.equal(url.origin, 'https://lggtdlxztweyyzdcjkbg.supabase.co');
        assert.equal(request.headers.get('apikey'), 'fixture-production-key');
        if (url.pathname === '/auth/v1/user') {
          const id = request.headers.get('Authorization') === 'Bearer unrelated' ? unrelated : owner;
          return Response.json({id, email_confirmed_at: '2026-11-25T00:00:00Z'});
        }
        assert.equal(url.pathname, '/rest/v1/rpc/autotax_cloud_paid_snapshot_v1');
        if ((await request.json()).p_mst !== mst || request.headers.get('Authorization') === 'Bearer unrelated')
          return Response.json(null);
        return Response.json(snapshot);
      }},
  ]});
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('INDEX', 'production-storage');
  for (const sql of migrationStatements) await db.prepare(sql).run();
  const request = (path, options = {}) => mf.dispatchFetch('https://internal' + path, {
    ...options, headers: {Authorization: 'Bearer fixture', ...options.headers},
  });
  const usage = '/production/v1/usage?mst=' + mst;
  const xmlLookup = '/production/v1/xml?mst=' + mst;
  const eligibility = '/production/v1/eligibility?mst=' + mst;
  assert.equal((await request('/v1/usage?mst=' + mst)).status, 503);
  assert.equal((await request('/production/v1/catalog?mst=' + mst + '&from=2026-11-01&to=2026-11-30')).status, 503);
  assert.equal((await request(usage)).status, 429);
  assert.equal((await request(eligibility)).status,429);
  assert.deepEqual(authPaths, []);
  await db.prepare('UPDATE cloud_eligibility_budget SET max_checks=2').run();
  snapshot={mst,state:'never_enrolled'};
  assert.deepEqual(await (await request(eligibility)).json(),{error:'cloud_never_enrolled'});
  assert.equal((await request(usage)).status,429);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM cloud_resource_usage').first()).n,0);
  snapshot=null;
  await db.prepare('UPDATE cloud_budget SET cap_bytes=1000000000').run();
  await db.prepare('UPDATE cloud_operation_limits SET max_reads=100,max_writes=100,max_r2_reads=100,max_r2_writes=100').run();
  await db.prepare('UPDATE cloud_resource_limits SET max_requests=100,max_auth_calls=400,max_r2_reads=100,max_r2_writes=100,max_work_bytes=1000000000,max_d1_calls=10000').run();
  assert.equal((await request(usage)).status, 403);
  const identity=encodeURIComponent(JSON.stringify(['purchase','hddt','1','C26TAA','123','0987654321',mst]));
  const lookup=xmlLookup+'&identity='+identity;
  snapshot = {mst,state:'never_enrolled'};
  const unenrolled=await request(lookup);
  assert.equal(unenrolled.status,403);
  assert.deepEqual(await unenrolled.json(),{error:'cloud_never_enrolled'});
  assert.deepEqual(await (await request(usage)).json(),{error:'cloud_access_denied'});
  await db.prepare("INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES('existing-vault','9876543210',1,1000000000)").run();
  snapshot = {mst, version: 1, expiresAt: Date.now() + 60_000, capBytes: 1_000_000_000};
  const storage = await request(usage);
  assert.equal(storage.status, 200);
  assert.equal(storage.headers.get('X-AutoTax-Cloud-Environment'), 'production');
  assert.deepEqual(await storage.json(), {allocatedBytes: 0, limitBytes: 1_000_000_000, warning: false});
  assert.equal((await db.prepare('SELECT cap_bytes FROM cloud_budget').first()).cap_bytes,2_000_000_000);
  assert.equal((await request(usage)).status,200);
  assert.equal((await db.prepare('SELECT cap_bytes FROM cloud_budget').first()).cap_bytes,2_000_000_000);
  const site = 'https://tracuuhoadon.top';
  const extension = 'chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij';
  const pages = {CLOUD_XML_WEB_ENABLED: approved, CLOUD_XML_WEB_ORIGIN: site,
    CLOUD_XML_STORAGE: {async fetch(url, options) {
      const body = options.body ? await new Response(options.body).arrayBuffer() : undefined;
      return mf.dispatchFetch(url, {...options, body});
    }}};
  const call = (addon, query, options, env = pages) => (addon ? addonXml : webXml)({env,
    request: new Request(site + '/api/cloud-xml' + (addon ? '-addon' : '') + '?' + query, {...options,
      headers: {Authorization: 'Bearer fixture', ...(addon ? {Origin: extension, 'X-AutoTax-Addon': 'xml-v1'} : {}),
        ...options?.headers}}),
  });
  const enabled = {...pages, CLOUD_XML_ADDON_ENABLED: approved};
  const rowQuery = 'mst=' + mst + '&identity=' + identity;
  const xmlPut = body => ({method: 'PUT', body, headers: {'Content-Type': 'application/xml'}});
  const saved = await call(false, 'mst=' + mst, xmlPut(xml));
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).sha256, sha);
  const found = await request(xmlLookup + '&sha256=' + sha);
  assert.equal(found.status, 200);
  assert.deepEqual(Buffer.from(await found.arrayBuffer()), xml);
  assert.equal((await call(true, rowQuery)).status, 503);
  const preflight = await call(true, rowQuery, {method: 'OPTIONS', headers: {
    'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization, x-autotax-addon',
  }}, enabled);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), extension);
  const fromAddon = await call(true, rowQuery, undefined, enabled);
  assert.equal(fromAddon.status, 200);
  assert.equal(fromAddon.headers.get('Access-Control-Allow-Origin'), extension);
  assert.equal(fromAddon.headers.get('X-XML-SHA256'), sha);
  assert.deepEqual(Buffer.from(await fromAddon.arrayBuffer()), xml);
  for (const headers of [{Origin: 'https://elsewhere.invalid'}, {Authorization: 'Bearer unrelated'}]) {
    assert.equal((await call(true, rowQuery, {headers}, enabled)).status, 403);
  }
  assert.equal((await call(true, rowQuery, {headers: {Authorization: ''}}, enabled)).status, 401);
  assert.equal((await call(true, rowQuery.replace(mst, '1111111111'), undefined, enabled)).status, 403);
  const newXml = Buffer.from(xml.toString().replace('00000123', '00000124'));
  const newSha = createHash('sha256').update(newXml).digest('hex');
  assert.equal((await call(true, 'mst=' + mst + '&replace=1', xmlPut(newXml), enabled)).status, 400);
  const newSave = await call(true, 'mst=' + mst, xmlPut(newXml), enabled);
  assert.equal(newSave.status, 201);
  assert.equal((await newSave.json()).sha256, newSha);
  const retrySave = await call(true, 'mst=' + mst, xmlPut(newXml), enabled);
  assert.equal(retrySave.status, 200);
  assert.equal((await retrySave.json()).state, 'unchanged');
  const fromWeb = await call(false, rowQuery.replace('%22123%22', '%22124%22'));
  assert.equal(fromWeb.status, 200);
  assert.equal(fromWeb.headers.get('X-XML-SHA256'), newSha);
  assert.deepEqual(Buffer.from(await fromWeb.arrayBuffer()), newXml);
  snapshot = null;
  assert.equal((await call(true, rowQuery, undefined, enabled)).status, 403);
  assert.equal((await request(xmlLookup + '&sha256=' + sha)).status, 403);
  snapshot = {mst,state:'never_enrolled'};
  assert.deepEqual(await (await request(lookup)).json(),{error:'cloud_access_denied'});
  assert.deepEqual(await (await request(eligibility)).json(),{error:'cloud_access_denied'});
  assert.equal((await request(eligibility)).status,429);
  assert.deepEqual([...new Set(authPaths)], ['/auth/v1/user', '/rest/v1/rpc/autotax_cloud_paid_snapshot_v1']);
});

test('workerd storage and grants round trip with local D1/R2', async (t) => {
  let ownerRightsBeforeRevocation;
  let subscriberAllowed = true;
  let paidSnapshot = null;
  let redirectService;
  const redirect = () => Response.redirect('https://redirect.invalid/', 307);
  const authOrigin = 'https://vzunqerkttcctnxzmfot.supabase.co';
  const outbound = [];
  async function upstream(request) {
    const url = new URL(request.url);
    const account = request.headers.get('Authorization')?.slice('Bearer '.length);
    outbound.push({ origin: url.origin, path: url.pathname });
    assert.equal(url.origin, authOrigin);
    assert.equal(request.headers.get('apikey'), 'fixture-publishable-key');
    const subject = subjects.get(account);
    if (!subject) return new Response(null, { status: 401 });
    if (url.pathname === '/auth/v1/user') {
      assert.equal(request.method, 'GET');
      if (redirectService === 'grants') return redirect();
      return Response.json({ id: subject, email_confirmed_at: '2026-11-25T00:00:00Z' });
    }
    assert.equal(request.method, 'POST');
    if (url.pathname === '/rest/v1/rpc/autotax_cloud_paid_snapshot_v1') {
      assert.equal(account, 'customer');
      assert.deepEqual(await request.json(), { p_mst: mst });
      return Response.json(paidSnapshot);
    }
    if (url.pathname === '/rest/v1/rpc/autotax_cloud_share_allowed_v1') {
      assert.equal(account, 'member');
      assert.deepEqual(await request.json(), { p_mst: mst, p_owner: owner, p_group: group });
      return Response.json(true);
    }
    assert.equal(url.pathname, '/rest/v1/rpc/autotax_cloud_personal_allowed_v1');
    assert.deepEqual(await request.json(), { p_mst: mst });
    if (account === 'subscriber') return Response.json(subscriberAllowed);
    const revoked = account === 'owner' && ownerRightsBeforeRevocation !== undefined &&
      ownerRightsBeforeRevocation-- <= 0;
    return Response.json(!revoked);
  }

  const mf = new Miniflare({
    workers: [
      {
        name: 'storage',
        modulesRoot: root,
        scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
        modules: true,
        compatibilityDate: '2026-08-06',
        d1Databases: index,
        r2Buckets: ['XML_BUCKET'],
        bindings: { CLOUD_ENABLED: 'staging-approved' },
        serviceBindings: {
          XML_VALIDATOR: (request) => redirectService === 'validator'
            ? redirect() : validator.fetch(request, { XML_VALIDATOR_ENABLED: 'staging-approved' }),
          CLOUD_GRANTS: 'grants',
        },
      },
      {
        name: 'grants',
        modulesRoot: root,
        scriptPath: fileURLToPath(new URL('./grant.mjs', import.meta.url)),
        modules: true,
        compatibilityDate: '2026-08-06',
        d1Databases: index,
        bindings: {
          CLOUD_GRANTS_ENABLED: 'staging-approved',
          CLOUD_PERSONAL_PROVISIONING: 'staging-approved',
          CLOUD_SHARED_ENABLED: 'staging-approved',
          SUPABASE_PUBLISHABLE_KEY: 'fixture-publishable-key',
        },
        outboundService: upstream,
      },
      {
        name: 'grants-paid',
        modulesRoot: root,
        scriptPath: fileURLToPath(new URL('./grant.mjs', import.meta.url)),
        modules: true,
        compatibilityDate: '2026-08-06',
        d1Databases: index,
        bindings: {
          CLOUD_GRANTS_ENABLED: 'staging-approved',
          CLOUD_PERSONAL_PROVISIONING: 'staging-approved',
          CLOUD_PAID_XML_ORDERS: 'staging-approved',
          SUPABASE_PUBLISHABLE_KEY: 'fixture-publishable-key',
        },
        outboundService: upstream,
      },
    ],
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('INDEX', 'storage');
  for (const sql of migrationStatements) await db.prepare(sql).run();
  const bucket = await mf.getR2Bucket('XML_BUCKET', 'storage');
  const request = (path, { account = 'owner', query = '', body, revision = 0 } = {}) => mf.dispatchFetch(
    'http://localhost/v1/' + path + '?mst=' + mst + query,
    {
      method: body ? 'PUT' : 'GET',
      headers: {
        Authorization: 'Bearer ' + account,
        ...(body && { 'Content-Type': 'application/xml', 'X-Expected-Revision': String(revision) }),
      },
      body,
    },
  );
  const expectJson = async (response, status) => {
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  };

  assert.equal((await expectJson(await request('xml', { body: xml }), 429)).error, 'cloud_resource_budget');
  await db.prepare('UPDATE cloud_budget SET cap_bytes=1000000').run();
  await db.prepare('UPDATE cloud_operation_limits SET max_reads=100,max_writes=100,max_r2_reads=100,max_r2_writes=100').run();
  await db.prepare('UPDATE cloud_resource_limits SET max_requests=100,max_auth_calls=400,max_r2_reads=100,max_r2_writes=100,max_work_bytes=1000000000,max_d1_calls=10000').run();
  const expiry = Date.now() + 60_000;
  for (const account of ['owner', 'unrelated']) {
    await db.prepare('INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES(?,?,1,1000000)').bind(account, mst).run();
    await db.prepare('INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at) VALUES(?,?,?,1,1,1,?)')
      .bind(subjects.get(account), mst, account, expiry).run();
  }
  await db.prepare('INSERT INTO cloud_shared_grants(subject,mst,vault_id,owner_subject,group_id,active,can_read,can_write,expires_at) VALUES(?,?,?,?,?,1,1,1,?)')
    .bind(member, mst, 'owner', owner, group, expiry).run();

  redirectService = 'grants';
  assert.equal((await expectJson(await request('xml', { body: xml }), 503)).error, 'grant_service_unavailable');
  assert.deepEqual(outbound, [{ origin: authOrigin, path: '/auth/v1/user' }]);
  redirectService = 'validator';
  assert.equal((await expectJson(await request('xml', { body: xml }), 503)).error, 'validator_unavailable');
  redirectService = undefined;
  assert.equal((await bucket.list()).objects.length, 0);

  const concurrent = await Promise.all([
    request('xml', { body: xml }),
    request('xml', { body: xml }),
  ]);
  assert.ok(concurrent.some(response => response.status === 201));
  const uploads = await Promise.all(concurrent.map(async response => {
    assert.ok([200, 201].includes(response.status), `unexpected concurrent status ${response.status}`);
    const upload = await response.json();
    assert.equal(upload.sha256, sha);
    assert.equal(upload.revision, 1);
    return upload;
  }));
  const stored = uploads[concurrent.findIndex(response => response.status === 201)];
  assert.equal(stored.revision, 1);
  assert.equal(stored.sha256, sha);
  assert.ok(stored.usedBytes > 0);
  const replay = await expectJson(await request('xml', { body: xml }), 200);
  assert.equal(replay.state, 'unchanged');
  assert.equal(replay.revision, stored.revision);
  const stale = Buffer.from(xml.toString().replace('Hàng hóa giả lập', 'Nội dung mới'));
  assert.equal((await expectJson(await request('xml', { body: stale }), 409)).error, 'revision_conflict');

  const manifest = await expectJson(await request('manifest'), 200);
  assert.equal(manifest.items.length, 1);
  assert.equal(manifest.items[0].sha256, sha);
  const delta = await expectJson(await request('manifest', { query: '&after=' + manifest.next }), 200);
  assert.deepEqual(delta, { items: [], next: manifest.next, more: false });
  const download = await request('xml', { query: '&sha256=' + sha });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('X-XML-SHA256'), sha);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), xml);

  const otherManifest = await expectJson(await request('manifest', { account: 'unrelated' }), 200);
  assert.deepEqual(otherManifest.items, []);
  await expectJson(await request('xml', { account: 'unrelated', query: '&sha256=' + sha }), 404);
  const shared = await request('xml', { account: 'member', query: '&sha256=' + sha });
  assert.equal(shared.status, 200);
  assert.deepEqual(Buffer.from(await shared.arrayBuffer()), xml);
  await expectJson(await request('xml', { account: 'member', body: xml }), 403);
  await db.prepare('UPDATE cloud_shared_grants SET active=0 WHERE subject=?').bind(member).run();
  await expectJson(await request('manifest', { account: 'member' }), 403);
  const usage = await expectJson(await request('usage'), 200);
  assert.equal(usage.allocatedBytes, stored.usedBytes);
  assert.equal((await bucket.list()).objects.length, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM revisions').first()).count, 1);

  const outboundBeforeRevocation = outbound.length;
  ownerRightsBeforeRevocation = 1;
  await expectJson(await request('xml', { query: '&sha256=' + sha }), 403);
  assert.deepEqual(outbound.slice(outboundBeforeRevocation).map(({ path }) => path), [
    '/auth/v1/user', '/rest/v1/rpc/autotax_cloud_personal_allowed_v1',
    '/auth/v1/user', '/rest/v1/rpc/autotax_cloud_personal_allowed_v1',
  ]);
  ownerRightsBeforeRevocation = undefined;

  // Web already has the invoice identity from its list, but does not have the object hash.
  const byIdentity = '&identity=' + encodeURIComponent(stored.identity.replace('00000123', '123'));
  const missingIdentity = '&identity=' + encodeURIComponent(stored.identity.replace('00000123', '124'));
  assert.equal((await expectJson(await request('xml', { query: missingIdentity }), 404)).error, 'not_found');
  await expectJson(await request('xml', { account: 'unrelated', query: byIdentity }), 404);
  await expectJson(await request('xml', { query: byIdentity + '&sha256=' + sha }), 400);
  await expectJson(await request('xml', { query: '&identity=' + encodeURIComponent(stored.identity.replace(mst, '1111111111')) }), 400);
  ownerRightsBeforeRevocation = 1;
  await expectJson(await request('xml', { query: missingIdentity }), 403);
  ownerRightsBeforeRevocation = undefined;

  const updated = await expectJson(await request('xml', { body: stale, revision: 1 }), 201);
  const currentManifest = await expectJson(await request('manifest', {query: '&latest=1'}), 200);
  assert.deepEqual(currentManifest.items.map(({revision, sha256}) => [revision, sha256]), [[2, updated.sha256]]);
  const currentDelta = await expectJson(await request('manifest', {query: '&latest=1&after=' + currentManifest.next}), 200);
  assert.deepEqual(currentDelta, {items: [], next: currentManifest.next, more: false, source: currentManifest.source});
  const isolatedManifest = await expectJson(await request('manifest', {account: 'unrelated', query: '&latest=1'}), 200);
  assert.deepEqual(isolatedManifest.items, []);
  assert.notEqual(isolatedManifest.source, currentManifest.source);
  const latest = await request('xml', { query: byIdentity });
  assert.equal(latest.status, 200);
  assert.equal(latest.headers.get('X-XML-SHA256'), updated.sha256);
  assert.equal(latest.headers.get('X-XML-Sequence'), String(currentManifest.items[0].seq));
  assert.equal(latest.headers.get('X-XML-Source'), currentManifest.source);
  assert.deepEqual(Buffer.from(await latest.arrayBuffer()), stale);
  const latestObject = await db.prepare('SELECT object_key FROM objects WHERE sha256=?').bind(updated.sha256).first();
  await bucket.delete(latestObject.object_key);
  assert.equal((await expectJson(await request('xml', { query: byIdentity }), 503)).error, 'object_missing_reconcile');
  const paddedDifferently = Buffer.from(xml.toString().replace('00000123', '00123'));
  await expectJson(await request('xml', { body: paddedDifferently }), 201);
  assert.equal((await expectJson(await request('xml', { query: byIdentity }), 409)).error, 'ambiguous_invoice_identity');

  const reassigned = async (path, options) => request(path, {account: 'unrelated', ...options});
  const sold = Buffer.from(xml.toString().replace('0987654321', mst).replace('<NMua><MST>0123456789</MST></NMua>', '<NMua/>'));
  const soldUpload = await expectJson(await reassigned('xml', {body: sold}), 201);
  assert.equal(JSON.parse(soldUpload.identity).at(-1), '');
  const beforeSwitch = await expectJson(await reassigned('manifest', {query: '&latest=1'}), 200);
  const soldSha = '&sha256=' + soldUpload.sha256;
  const sourceRead = async source => reassigned('xml', {query: soldSha + '&source=' + source});
  const before = await sourceRead(beforeSwitch.source);
  assert.equal(before.status, 200);
  assert.equal(before.headers.get('X-XML-Source'), beforeSwitch.source);
  assert.deepEqual(Buffer.from(await before.arrayBuffer()), sold);
  await db.prepare("INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES('reassigned',?,1,1000000)").bind(mst).run();
  await db.prepare("UPDATE cloud_grants SET vault_id='reassigned' WHERE subject=? AND mst=?").bind(unrelated, mst).run();
  await expectJson(await reassigned('xml', {body: sold}), 201);
  const afterSwitch = await expectJson(await reassigned('manifest', {query: '&latest=1'}), 200);
  assert.notEqual(afterSwitch.source, beforeSwitch.source);
  assert.equal(afterSwitch.items[0].sha256, soldUpload.sha256);
  assert.deepEqual(await expectJson(await sourceRead(beforeSwitch.source), 409), {error: 'cloud_source_changed'});
  const after = await sourceRead(afterSwitch.source);
  assert.equal(after.status, 200);
  assert.equal(after.headers.get('X-XML-Source'), afterSwitch.source);
  assert.deepEqual(Buffer.from(await after.arrayBuffer()), sold);

  const subscriberGrant = () => db.prepare('SELECT * FROM cloud_grants WHERE subject=? AND mst=?').bind(subscriber,mst).first();
  const allocatedVaults = () => db.prepare("SELECT COUNT(*) AS count FROM vaults WHERE vault_id GLOB 'auto-xml-*'").first('count');
  const subscriberUsage = () => request('usage', {account:'subscriber'});
  await expectJson(await subscriberUsage(), 403);
  const now=Date.now();
  await db.prepare('INSERT INTO cloud_personal_entitlements(subject,mst,active,starts_at,expires_at,cap_bytes) VALUES (?,?,1,?,?,131072)').bind(subscriber,mst,now+30000,now+60000).run();
  await expectJson(await subscriberUsage(), 403);
  await db.prepare('UPDATE cloud_personal_entitlements SET starts_at=?,expires_at=? WHERE subject=?').bind(now-1000,now-10,subscriber).run();
  await expectJson(await subscriberUsage(), 403);
  await db.prepare('UPDATE cloud_personal_entitlements SET expires_at=? WHERE subject=?').bind(now+60000,subscriber).run();
  subscriberAllowed=false;
  await expectJson(await subscriberUsage(), 403);
  assert.equal(await allocatedVaults(),0);
  subscriberAllowed=true;
  const firstAccess=await Promise.all([subscriberUsage(),subscriberUsage()]);
  for(const res of firstAccess)assert.deepEqual(await expectJson(res,200),{allocatedBytes:0,limitBytes:131072,warning:false});
  const created=await subscriberGrant();
  assert.match(created.vault_id,/^auto-xml-/);
  assert.equal(await allocatedVaults(),1);
  await db.prepare('UPDATE cloud_personal_entitlements SET active=0 WHERE subject=?').bind(subscriber).run();
  await expectJson(await subscriberUsage(),403);
  await db.prepare('UPDATE cloud_personal_entitlements SET active=1 WHERE subject=?').bind(subscriber).run();
  await db.prepare('UPDATE cloud_grants SET active=0 WHERE subject=?').bind(subscriber).run();
  await expectJson(await subscriberUsage(),403);
  assert.equal((await subscriberGrant()).vault_id,created.vault_id);
  assert.equal(await allocatedVaults(),1);

  const paidGrantWorker = await mf.getWorker('grants-paid');
  const operatorGrantWorker = await mf.getWorker('grants');
  const paidRequest = (service = paidGrantWorker) => service.fetch('https://internal/authorize', {
    method: 'POST',
    headers: {Authorization: 'Bearer customer'},
    body: JSON.stringify({mst, operation:'read'}),
  });
  await expectJson(await paidRequest(),403);
  paidSnapshot={mst:'9999999999',version:1,expiresAt:now+60000,capBytes:131072};
  await expectJson(await paidRequest(),403);
  paidSnapshot={...paidSnapshot,mst};
  const paidGrant=await expectJson(await paidRequest(),200);
  assert.match(paidGrant.vaultId,/^auto-xml-paid-/);
  assert.equal(paidGrant.expiresAt,paidSnapshot.expiresAt);
  await expectJson(await paidRequest(operatorGrantWorker),403);
  const originalSnapshot=paidSnapshot;
  paidSnapshot={...paidSnapshot,version:2,expiresAt:now+120000};
  const renewed=await expectJson(await paidRequest(),200);
  assert.equal(renewed.vaultId,paidGrant.vaultId);
  assert.equal(renewed.expiresAt,paidSnapshot.expiresAt);
  paidSnapshot=originalSnapshot;
  assert.equal((await expectJson(await paidRequest(),200)).expiresAt,renewed.expiresAt);
  paidSnapshot=null;
  await expectJson(await paidRequest(),403);
  await expectJson(await paidRequest(operatorGrantWorker),403);
  assert.equal(await allocatedVaults(),2);
});

test('staging catalog limits the date scan, isolates the cursor and keeps period coverage unknown', async t => {
  let readsBeforeRevocation;
  const mf = new Miniflare({
    modulesRoot: root,
    modules: true,
    compatibilityDate: '2026-08-06',
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    d1Databases: {INDEX:'catalog-fixture-index'},
    r2Buckets: ['XML_BUCKET'],
    bindings: {CLOUD_ENABLED:'staging-approved',CLOUD_XML_CATALOG_ENABLED:'staging-approved'},
    serviceBindings: {
      CLOUD_GRANTS: async request => {
        const subject = request.headers.get('Authorization')?.slice(7);
        const {mst:requestedMst,operation} = await request.json();
        if (!['owner','unrelated'].includes(subject) || requestedMst !== mst ||
            (operation === 'read' && readsBeforeRevocation !== undefined && readsBeforeRevocation-- <= 0))
          return new Response(null,{status:403});
        return Response.json({subject,mst,vaultId:subject,active:true,
          expiresAt:Date.now()+60_000,operations:['read','write']});
      },
      XML_VALIDATOR: request => validator.fetch(request,{XML_VALIDATOR_ENABLED:'staging-approved'}),
    },
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('INDEX');
  for (const statements of Object.values(migrations)) {
    for (const sql of statements) await db.prepare(sql).run();
  }
  await db.prepare('UPDATE cloud_budget SET cap_bytes=1000000000').run();
  await db.prepare('UPDATE cloud_operation_limits SET max_reads=150,max_writes=150,max_r2_reads=300,max_r2_writes=150').run();
  await db.prepare('UPDATE cloud_resource_limits SET max_requests=200,max_auth_calls=800,max_r2_reads=300,max_r2_writes=150,max_work_bytes=2000000000,max_d1_calls=20000').run();
  for (const subject of ['owner','unrelated']) {
    await db.prepare('INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES (?,?,1,1000000)').bind(subject,mst).run();
  }
  const put = (body, revision = 0) => mf.dispatchFetch('https://internal/v1/xml?mst='+mst,{
    method:'PUT',body,headers:{Authorization:'Bearer owner','Content-Type':'application/xml',
      'X-Expected-Revision':String(revision)},
  });
  const period = 'from=2026-11-01&to=2026-11-30';
  const catalog = (query = period, subject = 'owner', activeMst = mst) => mf.dispatchFetch(
    'https://internal/v1/catalog?mst='+activeMst+'&'+query,{headers:{Authorization:'Bearer '+subject}},
  );
  const emptyPage = {items:[],next:null,more:false,coverage:'unknown'};
  const json = async (response,status=200) => {
    const result = await response.json();
    assert.equal(response.status,status,JSON.stringify(result));
    return result;
  };

  assert.deepEqual(await json(await catalog()),emptyPage);
  await json(await put(xml),201);
  assert.equal((await json(await catalog())).items[0].issueDay,'2026-11-25');
  // Reproduce a published revision from before the date index migration.
  await db.prepare('UPDATE revisions SET issue_day=NULL WHERE sha256=?').bind(sha).run();
  assert.deepEqual(await json(await catalog()),emptyPage);
  assert.equal((await json(await put(xml))).state,'unchanged');
  assert.equal((await json(await catalog())).items[0].issueDay,'2026-11-25');

  const corrected = Buffer.from(xml.toString().replace('2026-11-25','2026-11-26'));
  await json(await put(corrected,1),201);
  assert.deepEqual(await json(await catalog('from=2026-11-25&to=2026-11-25')),emptyPage);
  const latest = await json(await catalog());
  assert.equal(latest.items[0].revision,2);
  assert.equal(latest.items[0].issueDay,'2026-11-26');

  for (let i=0;i<34;i+=4) {
    await Promise.all(Array.from({length:Math.min(4,34-i)},async (_,offset)=>{
      const serial=String(1000+i+offset).padStart(8,'0');
      await json(await put(Buffer.from(xml.toString().replace('00000123',serial))),201);
    }));
  }
  const r2Reads = () => db.prepare('SELECT SUM(r2_reads) AS reads FROM cloud_operation_usage').first('reads');
  const before = await r2Reads();
  const first = await json(await catalog());
  assert.equal(first.more,true);
  assert.equal(first.coverage,'unknown');
  assert.equal(first.items.length,31); // The bounded scan includes one superseded revision.
  const cursor = encodeURIComponent(first.next);
  const second = await json(await catalog(period+'&after='+cursor));
  assert.equal(second.more,false);
  assert.equal(second.items.length,4);
  assert.equal(new Set([...first.items,...second.items].map(item=>item.identity)).size,35);
  assert.deepEqual(await json(await catalog(period,'unrelated')),emptyPage);
  await json(await catalog(period+'&after='+cursor,'unrelated'),400);
  await json(await catalog('from=2026-11-01&to=2026-11-29&after='+cursor),400);
  await json(await catalog('from=2026-02-30&to=2026-03-01'),400);
  await json(await catalog('from=2026-01-01&to=2026-11-30'),400);
  await json(await catalog(period,'owner','1111111111'),403);
  readsBeforeRevocation = 1;
  await json(await catalog(),403);
  assert.equal(await r2Reads(),before);
});
