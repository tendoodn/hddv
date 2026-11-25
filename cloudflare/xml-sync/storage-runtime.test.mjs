import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import validator from './validator.mjs';

const { Miniflare } = createRequire(import.meta.url)('miniflare');
const root = fileURLToPath(new URL('.', import.meta.url));
const mst = '0123456789';
const xml = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?>\r\n' +
  '<HDon><DLHDon Id="fixture"><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon>' +
  '<SHDon>00000123</SHDon><NLap>2026-11-25</NLap></TTChung><NDHDon><NBan>' +
  '<MST>0987654321</MST><Ten>Hàng hóa giả lập</Ten></NBan>' +
  '<NMua><MST>0123456789</MST></NMua><TToan/></NDHDon></DLHDon></HDon>',
);
const sha = createHash('sha256').update(xml).digest('hex');

// sqlite3.complete_statement keeps trigger bodies intact while splitting D1 migrations.
const migrationStatements = JSON.parse(execFileSync('python3', ['-c', `
import json, pathlib, sqlite3
statements = []
for path in sorted(pathlib.Path.cwd().glob("00[1-6]-*.sql")):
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
print(json.dumps(statements))
`], { cwd: root, encoding: 'utf8' }));

test('workerd storage round trip, retry, quota and vault isolation', async (t) => {
  let readsBeforeRevocation;
  let redirectService;
  const redirect = () => Response.redirect('https://redirect.invalid/', 307);
  const mf = new Miniflare({
    modulesRoot: root,
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    modules: true,
    compatibilityDate: '2026-08-06',
    d1Databases: ['INDEX'],
    r2Buckets: ['XML_BUCKET'],
    bindings: { CLOUD_ENABLED: 'staging-approved' },
    serviceBindings: {
      XML_VALIDATOR: (request) => redirectService === 'validator'
        ? redirect() : validator.fetch(request, { XML_VALIDATOR_ENABLED: 'staging-approved' }),
      CLOUD_GRANTS: async (request) => {
        if (redirectService === 'grants') return redirect();
        const account = request.headers.get('Authorization')?.slice('Bearer '.length);
        const { mst: requestedMst, operation } = await request.json();
        if (requestedMst !== mst || !['owner', 'unrelated'].includes(account)) {
          return new Response(null, { status: 403 });
        }
        if (operation === 'read' && readsBeforeRevocation !== undefined && readsBeforeRevocation-- <= 0) {
          return new Response(null, { status: 403 });
        }
        return Response.json({
          subject: account, vaultId: account, mst, operations: [operation],
          active: true, expiresAt: Date.now() + 60_000,
        });
      },
    },
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('INDEX');
  for (const sql of migrationStatements) await db.prepare(sql).run();
  const bucket = await mf.getR2Bucket('XML_BUCKET');
  const request = (path, { account = 'owner', query = '', body } = {}) => mf.dispatchFetch(
    'http://localhost/v1/' + path + '?mst=' + mst + query,
    {
      method: body ? 'PUT' : 'GET',
      headers: {
        Authorization: 'Bearer ' + account,
        ...(body && { 'Content-Type': 'application/xml', 'X-Expected-Revision': '0' }),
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
  for (const account of ['owner', 'unrelated']) {
    await db.prepare('INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES(?,?,1,1000000)').bind(account, mst).run();
  }

  redirectService = 'grants';
  assert.equal((await expectJson(await request('xml', { body: xml }), 503)).error, 'grant_service_unavailable');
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
  const usage = await expectJson(await request('usage'), 200);
  assert.equal(usage.allocatedBytes, stored.usedBytes);
  assert.equal((await bucket.list()).objects.length, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM revisions').first()).count, 1);

  readsBeforeRevocation = 1;
  await expectJson(await request('xml', { query: '&sha256=' + sha }), 403);
});
