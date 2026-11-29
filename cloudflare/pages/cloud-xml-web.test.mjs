import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { onRequest } from '../../functions/api/cloud-xml.js';

const read = name => readFileSync(new URL('../../docs/web/' + name, import.meta.url), 'utf8');
const web = read('web.js');
const customer = readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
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

function fixture({enabled = true, respond = () => cloudHit(), cached = null, wrongHead = false,
  source = 'local', preferenceOwner = scope.userId, production = false, rollout = [scope.mst], cloudFirstOrder = true} = {}) {
  const calls = [], saved = [], events = new Map();
  const window = {navigator:{onLine:true},location:{origin:production?'https://tracuuhoadon.top':'https://preview.invalid'},
    addEventListener:(name,handler)=>events.set(name,handler)};
  const restoreStatus={hidden:true,textContent:''};
  const sourceControls = {cloudXmlSourceField:{hidden:true},cloudXmlSource:{addEventListener(){}}};
  const cache = {get: async () => cached, getXml: async () => cached,
    lookupXml: async (activeScope, item) => {
      const detail = await cache.getXml(activeScope, item);
      return detail ? {state:'found', detail} : {state:'missing'};
    },
    saveXml: async (activeScope,item,detail) => await cache.put(activeScope,item,detail)?detail:null,
    put: async (activeScope, _row, detail) => {saved.push({scope: activeScope, detail}); return true;}};
  window.AutoTaxInvoiceCache = cache;
  // No chooser any more: "cloud" means the account's Cloud entitlement is active (account-level status).
  window.AutoTaxCloudStatus = {peek: mst => source === 'cloud' && preferenceOwner === scope.userId && mst === scope.mst ?
    {state: 'active'} : null, request() {}};
  const context = {
    window, Uint8Array, TextDecoder, URLSearchParams, AbortSignal, crypto,
    account: {id: scope.userId, app_metadata:{autotax_cloud_xml_msts:rollout}}, govtMst: scope.mst, govtToken: 'fixture-tax-session',
    stopped: false, busy: false, details: new Map(), selectedMode: 'mst',
    profileAllowedMsts: [scope.mst], sharedAllowedMsts: [],
    client: {auth: {getSession: async () => ({data: {session: {user: {id: scope.userId}, access_token: 'fixture-token'}}})}},
    $: id => sourceControls[id],
    // These cases cover the Cloud-first mode (page marker autotax-xml-order=cloud-first).
    document: {querySelector: selector => enabled && (selector.includes(production?'"production"':'"staging"')||(cloudFirstOrder&&selector.includes('"cloud-first"'))) ? {} : null,
      dispatchEvent: () => {}, addEventListener: () => {},
      getElementById: id => id==='cloudXmlRestoreStatus'?restoreStatus:null},
    localStorage: {getItem: key => key === 'autotax-cloud-xml-source-v1:' + preferenceOwner ? source : null},
    CustomEvent: class {},
    idOf: r => r.key, currentSearchMst: () => scope.mst, localSearchScope: () => scope,
    normalizedMst: v => v, isLiteSurface: () => false, isTracuuOnly: () => false,
    invoiceCalendarDay: () => '', invoiceIssueDay: r => r.issueDay, progress: () => {},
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
  const api = runInNewContext(detailCode + '\n({primeInvoiceXml,loadDetails,initCloudXmlSource,warmCloudXml,get restoreFlight(){return cloudRestoreRun?.flight}})', context);
  return {api, saved, calls, context, restoreStatus, events};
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
  test(`${flow} preserves production Tax lookup only for a verified never-enrolled MST`, async () => {
    for(const scenario of ['never','staging','denied','history','changed-tax']){
      const f=fixture({production:scenario!=='staging',respond(_url,_options,ctx){
        if(scenario==='changed-tax')ctx.govtToken='changed';
        return Response.json({error:scenario==='denied'?'cloud_access_denied':'cloud_never_enrolled'},{status:403});
      }});
      if(scenario==='history')f.context.window.AutoTaxInvoiceCache.getCloudCursor=async()=>({source:'existing'});
      await run(f);
      assert.deepEqual(f.calls,scenario==='never'?['GET','Tax']:scenario==='denied'?['GET','GET']:['GET'],scenario);
    }
  });
  test(`${flow} keeps Tax idle when the local check cannot confirm a miss`, async () => {
    for (const check of [undefined, async () => ({state:'unavailable'}), async () => ({state:'found',detail:null})]) {
      const f = fixture({respond:missing});
      f.context.window.AutoTaxInvoiceCache.lookupXml = check;
      const result = await run(f);
      assert.deepEqual(f.calls, ['GET']);
      assert.equal(f.saved.length, 0);
      if (flow === 'primeInvoiceXml') assert.equal(result.failed, 1);
      else assert.equal(result.size, 0);
      assert.equal(f.context.details.get(row.key).diagnostics.xml, 'local_unavailable');
    }
    const changed = fixture({respond:missing});
    changed.context.window.AutoTaxInvoiceCache.lookupXml = async () => {
      changed.context.govtToken = 'replacement-fixture-session';
      return {state:'missing'};
    };
    await run(changed);
    assert.deepEqual(changed.calls, ['GET']);
    assert.equal(changed.saved.length, 0);
  });
  test(`${flow} leaves conflicting local originals for verification without a Tax request`, async () => {
    const f = fixture({respond:missing,source:'cloud'});
    f.context.window.AutoTaxInvoiceCache.lookupXml = async (_scope,_item,options) => {
      assert.equal(options.matchLegacyIdentity,true);
      return {state:'ambiguous'};
    };
    await run(f);
    assert.deepEqual(f.calls,['GET']);
    assert.equal(f.saved.length,0);
    assert.equal(f.context.details.get(row.key).diagnostics.xml,'local_ambiguous');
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
  test(`${flow} honors Cloud priority only for the account that selected it`, async () => {
    const originalLocal = {source: 'xml', xml: original};
    const first = fixture({cached: originalLocal, source: 'cloud'});
    await run(first);
    assert.deepEqual(first.calls, ['GET']);
    assert.equal(first.saved[0].detail.diagnostics.xml, 'cloud_restored');
    const other = fixture({cached: originalLocal, source: 'cloud', preferenceOwner: 'different-account'});
    await run(other);
    assert.deepEqual(other.calls, []);
  });
  test(`${flow} falls back to local XML for unavailable Cloud while preserving denial and integrity checks`, async () => {
    const originalLocal = {source: 'xml', xml: original};
    const offline = fixture({cached: originalLocal, source: 'cloud', respond: () => new Response(null,{status:503})});
    const result = await run(offline);
    if(flow === 'primeInvoiceXml')assert.equal(result.cached,1);
    else assert.equal(result.get(row.key), originalLocal);
    assert.deepEqual(offline.calls,['GET']);
    assert.equal(offline.saved.length,0);
    for (const respond of [() => new Response(null,{status:403}),() => new Response(null,{status:409}),() => cloudHit('a'.repeat(64))]) {
      const denied = fixture({cached: originalLocal, source:'cloud', respond});
      const out = await run(denied);
      if(flow === 'primeInvoiceXml')assert.equal(out.failed,1);
      else assert.equal(out.size,0);
      assert.deepEqual(denied.calls,['GET']);
    }
  });
}

test('forced Web sync uploads an already cached original on a confirmed miss', async () => {
  const f = fixture({cached: {source: 'xml', xml: original}, respond(_url, {method}) {
    return method === 'GET' ? missing() : Response.json({state: 'ready', sha256: digest, revision: 1}, {status: 201});
  }});
  await f.api.primeInvoiceXml([row], scope, {force: true});
  assert.deepEqual(f.calls, ['GET', 'PUT']);
});

test('forced Web sync reports a Cloud outage even when the scoped local original is readable', async () => {
  const f = fixture({cached:{source:'xml',xml:original},respond:() => new Response(null,{status:503})});
  const summary = await f.api.primeInvoiceXml([row],scope,{force:true});
  assert.equal(summary.failed,1);
  assert.equal(summary.cached,0);
  assert.deepEqual(f.calls,['GET']);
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
  // "Đồng bộ" may replace the stored original only with replace=1 and an exact revision.
  calls.length = 0;
  const replaceRequest = (query, revision) => new Request(origin + '/api/cloud-xml?mst=' + scope.mst + query, {method: 'PUT', body: original,
    headers: {Authorization: 'Bearer fixture-token', 'Content-Type': 'application/xml', 'X-Expected-Revision': revision}});
  await onRequest({request: replaceRequest('&replace=1', '3'), env});
  assert.equal(calls.at(-1).headers['x-expected-revision'], '3');
  for (const revision of ['0', 'abc', '9999999']) {
    await onRequest({request: replaceRequest('&replace=1', revision), env});
    assert.equal(calls.at(-1).headers['x-expected-revision'], '0');
  }
  assert.equal((await onRequest({request: new Request(origin + '/api/cloud-xml?mst=' + scope.mst + '&identity=x&replace=1', {headers: {Authorization: 'Bearer fixture-token'}}), env})).status, 400);
});

test('production Pages forwards longer profile sessions unchanged within the authorization limit', async () => {
  const origin = 'https://tracuuhoadon.top';
  const scopes = [];
  const env = {CLOUD_XML_WEB_ENABLED:'production-approved', CLOUD_XML_WEB_ORIGIN:origin,
    CLOUD_XML_STORAGE:{fetch(_target, options) {
      scopes.push(options.headers.get('Authorization'));
      return Response.json({allocatedBytes:0,limitBytes:1000000000,warning:false},
        {headers:{'X-AutoTax-Cloud-Environment':'production'}});
    }}};
  const call = authorization => onRequest({env,request:new Request(
    origin+'/api/cloud-xml?view=usage&mst='+scope.mst,{headers:{Authorization:authorization}})});
  const session = 'Bearer fixture.'+'a'.repeat(9000)+'.signature';
  assert.equal((await call(session)).status,200);
  assert.equal((await call('Bearer '+'a'.repeat(16385))).status,401);
  assert.equal((await call('Bearer malformed token')).status,401);
  assert.deepEqual(scopes,[session]);
});

test('production Pages bridge rejects unverified misses from a misbound Worker', async () => {
  const origin = 'https://tracuuhoadon.top';
  const calls = [];
  let workerEnvironment;
  const env = {CLOUD_XML_WEB_ENABLED: 'production-approved', CLOUD_XML_WEB_ORIGIN: origin,
    CLOUD_XML_STORAGE: {async fetch(url) {
      calls.push(url);
      const headers = workerEnvironment ? {'X-AutoTax-Cloud-Environment': workerEnvironment} : {};
      return Response.json({error: 'not_found'}, {status: 404, headers});
    }}};
  const request = (base = origin) => new Request(base + '/api/cloud-xml?mst=' + scope.mst + '&identity=fixture', {
    headers: {Authorization: 'Bearer fixture-token', 'X-AutoTax-Cloud-Environment': 'production'},
  });
  for (const base of ['https://preview.invalid', 'https://www.tracuuhoadon.top:444', 'http://tracuuhoadon.top']) {
    assert.equal((await onRequest({request: request(base), env})).status, 503);
  }
  assert.equal(calls.length, 0);
  for (const name of [undefined, 'staging']) {
    workerEnvironment = name;
    const response = await onRequest({request: request(), env});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {error: 'cloud_unavailable'});
  }
  workerEnvironment = 'production';
  const response = await onRequest({request: request(), env});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {error: 'not_found'});
  assert.equal(response.headers.has('X-AutoTax-Cloud-Environment'), false);
  assert.equal((await onRequest({request:request('https://www.tracuuhoadon.top'),env})).status,404);
  assert.deepEqual(calls, Array(4).fill('https://internal/production/v1/xml?mst=' + scope.mst + '&identity=fixture'));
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

test('staging eligibility can only reach the Worker on the explicitly enabled alias',async()=>{
  const origin='https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev', calls=[];
  const env={CLOUD_XML_WEB_ENABLED:'staging-approved',CLOUD_XML_WEB_ORIGIN:origin,
    CLOUD_XML_STORAGE:{async fetch(url){calls.push(url);return Response.json({error:'cloud_never_enrolled'},{status:403});}}};
  const request=base=>new Request(base+'/api/cloud-xml?view=eligibility&mst='+scope.mst,{headers:{Authorization:'Bearer fixture'}});
  assert.equal((await onRequest({request:request(origin),env})).status,400);
  env.CLOUD_XML_ELIGIBILITY_STAGING='staging-approved';
  const other='https://other-preview.invalid';
  assert.equal((await onRequest({request:request(other),env:{...env,CLOUD_XML_WEB_ORIGIN:other}})).status,400);
  assert.deepEqual(calls,[]);
  const result=await onRequest({request:request(origin),env});
  assert.equal(result.status,403);
  assert.deepEqual(await result.json(),{error:'cloud_never_enrolled'});
  assert.deepEqual(calls,['https://internal/v1/eligibility?mst='+scope.mst]);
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
  const valid = await onRequest({request: new Request(url + '&from=ignored', {headers}), env});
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

const manifestSource = '1'.repeat(64);
const manifestEntry = {seq: 10, sha256: digest,
  identity: JSON.stringify(['purchase', 'hddt', '1', row.khhdon, '00000123', row.nbmst, scope.mst])};
const manifestPage = (entry = manifestEntry) => Response.json({
  items: [entry], next: entry.seq, more: false, source: manifestSource,
});
const stagingSession = async () => ({user: {id: scope.userId}, access_token: 'fixture-token'});

test('production rollout: one Cloud package covers every personal MST granted for use', async () => {
  for (const rollout of [null, []]) {
    const f=fixture({production:true,rollout,respond(){assert.fail('Cloud called without a Cloud package')}});
    f.api.warmCloudXml();
    await f.api.loadDetails([row]);
    assert.deepEqual(f.calls,['Tax']);
  }
  // Bought from another MST: still applies to this granted personal MST.
  const covered=fixture({production:true,rollout:['1111111111']});
  await covered.api.loadDetails([row]);
  assert.ok(covered.calls.length>0&&covered.calls.every(call=>call==='GET'),'Cloud read without a Tax call');
  // Not granted for use (or shared): no Cloud.
  for (const change of [ctx=>{ctx.profileAllowedMsts=[]}, ctx=>{ctx.sharedAllowedMsts=[scope.mst]}]) {
    const f=fixture({production:true,rollout:['1111111111'],respond(){assert.fail('Cloud called for an MST outside the package')}});
    change(f.context);
    await f.api.loadDetails([row]);
    assert.deepEqual(f.calls,['Tax']);
  }
});

test('production checks an unenrolled MST once before a batch without touching XML quota',async()=>{
  const f=fixture({production:true,respond(url){
    assert.equal(new URL(url,'https://tracuuhoadon.top').searchParams.get('view'),'eligibility');
    return Response.json({error:'cloud_never_enrolled'},{status:403});
  }});
  const rows=[1,2,3].map(shdon=>({...row,shdon,key:String(shdon)}));
  await f.api.primeInvoiceXml(rows,scope);
  assert.deepEqual(f.calls,['GET','Tax','Tax','Tax']);
});

test('foreground Cloud read passes server ordering to the cache and uses the kept XML', async () => {
  const fresh = {source:'xml',xml:Uint8Array.of(1),diagnostics:{cloudSeq:11,cloudSource:manifestSource}};
  const versionedResponse = (sequence, source=manifestSource) => {
    const response=cloudHit();
    response.headers.set('X-XML-Sequence',sequence);
    if(source)response.headers.set('X-XML-Source',source);
    return response;
  };
  const f=fixture({source:'cloud',respond:()=>versionedResponse('10')});
  f.context.window.AutoTaxInvoiceCache.saveXml=async (_scope,_row,detail)=>{
    assert.equal(detail.diagnostics.cloudSeq,10);
    assert.equal(detail.diagnostics.cloudSource,manifestSource);
    return fresh;
  };
  assert.equal((await f.api.loadDetails([row])).get(row.key),fresh);
  assert.deepEqual(f.calls,['GET']);
  for(const [sequence,source] of [['0',manifestSource],['11',null],['9007199254740992',manifestSource]]){
    const invalid=fixture({respond:()=>versionedResponse(sequence,source)});
    await invalid.api.primeInvoiceXml([row],scope);
    assert.equal(invalid.context.details.get(row.key).diagnostics.xml,'cloud_integrity');
    assert.deepEqual(invalid.calls,['GET']);
  }
  const origin='https://preview.invalid';
  const params=new URLSearchParams({mst:scope.mst,identity:manifestEntry.identity});
  const response=await onRequest({request:new Request(origin+'/api/cloud-xml?'+params,{headers:{Authorization:'Bearer fixture-token'}}),
    env:{CLOUD_XML_WEB_ENABLED:'staging-approved',CLOUD_XML_WEB_ORIGIN:origin,
      CLOUD_XML_STORAGE:{fetch:async()=>versionedResponse('10')}}});
  assert.equal(response.headers.get('X-XML-Sequence'),'10');
  assert.equal(response.headers.get('X-XML-Source'),manifestSource);
});

test('login readiness restores originals without a Tax session and preserves exact invoice identity', async () => {
  const urls = [], cursors = [];
  const f = fixture({respond(url) {
    const params = new URL(url, 'https://preview.invalid').searchParams;
    urls.push(Object.fromEntries(params));
    if(params.get('view')==='manifest')return manifestPage();
    const response=cloudHit();
    response.headers.set('X-XML-Source',manifestSource);
    return response;
  }});
  f.context.govtToken = '';
  const cache = f.context.window.AutoTaxInvoiceCache;
  cache.getCloudCursor = async () => null;
  cache.putCloudCursor = async (active, cursor) => cursors.push([active, {...cursor}]);
  const put = cache.put;
  cache.put = async (active, originalRow, d) => {
    assert.equal(originalRow.shdon, '00000123');
    return put(active, originalRow, d);
  };
  f.api.warmCloudXml();
  f.api.warmCloudXml();
  assert.equal(f.restoreStatus.textContent,'Đang kiểm tra XML Cloud…');
  await f.api.restoreFlight;
  assert.deepEqual(urls, [{mst: scope.mst, view: 'manifest', after: '0'}, {mst: scope.mst, sha256: digest, source: manifestSource}]);
  assert.deepEqual(f.calls, ['GET', 'GET']);
  assert.deepEqual(cursors, [[scope, {after: 10, source: manifestSource}]]);
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].detail.diagnostics.cloudSha256, digest);
  assert.equal(f.saved[0].detail.diagnostics.cloudSeq, 10);
  assert.deepEqual(f.saved[0].detail.xml, original);
  assert.equal(f.restoreStatus.textContent,'Đã xác nhận 1 XML trên thiết bị.');
  assert.equal(f.restoreStatus.hidden,false);
});

test('the Web pilot labels a warm, denied or disabled XML recovery without another request',async()=>{
  const ready=Response.json({items:[],next:10,more:false,source:manifestSource});
  for(const [response,message] of [[ready,'Không có XML mới cần khôi phục trên thiết bị này.'],
    [new Response(null,{status:403}),'MST này chưa có quyền khôi phục XML Cloud.']]){
    const f=fixture({respond:()=>response});
    f.context.window.AutoTaxInvoiceCache.getCloudCursor=async()=>({after:10,source:manifestSource});
    f.api.warmCloudXml();
    await f.api.restoreFlight;
    assert.equal(f.restoreStatus.textContent,message);
    assert.deepEqual(f.calls,['GET']);
  }
  const off=fixture({enabled:false});
  off.context.window.AutoTaxInvoiceCache.getCloudCursor=async()=>null;
  off.api.warmCloudXml();
  assert.equal(off.restoreStatus.hidden,true);
  assert.deepEqual(off.calls,[]);
});

test('the Web pilot starts one recovery when an offline device reconnects',async()=>{
  const f=fixture({respond(url){
    if(url.includes('view=manifest'))return manifestPage();
    const response=cloudHit();
    response.headers.set('X-XML-Source',manifestSource);
    return response;
  }});
  const cache=f.context.window.AutoTaxInvoiceCache;
  let cursor=null;
  cache.getCloudCursor=async()=>cursor;
  cache.putCloudCursor=async (_scope,next)=>{cursor=next;return true;};
  const {navigator}=f.context.window;
  f.api.initCloudXmlSource();
  navigator.onLine=false;
  f.api.warmCloudXml();
  assert.equal(f.api.restoreFlight,undefined);
  assert.deepEqual(f.calls,[]);
  navigator.onLine=true;
  f.events.get('online')();
  f.events.get('online')();
  await f.api.restoreFlight;
  f.events.get('online')();
  assert.deepEqual(f.calls,['GET','GET']);
  assert.equal(f.saved.length,1);
  assert.equal(cursor.after,10);
  assert.equal(f.restoreStatus.textContent,'Đã xác nhận 1 XML trên thiết bị.');
});

test('reconnect bypasses recovery cooldown only after a transport error',async()=>{
  for(const outcome of ['transport','transport-repeated',403,503]){
    let attempts=0;
    const f=fixture({respond(){
      if(outcome==='transport-repeated')throw new TypeError('Still disconnected');
      if(attempts++>0)return Response.json({items:[],next:10,more:false,source:manifestSource});
      if(outcome==='transport')throw new TypeError('Network disconnected');
      return new Response(null,{status:outcome});
    }});
    const cache=f.context.window.AutoTaxInvoiceCache;
    cache.getCloudCursor=async()=>({after:10,source:manifestSource});
    cache.putCloudCursor=async()=>true;
    f.api.initCloudXmlSource();
    f.api.warmCloudXml();
    await f.api.restoreFlight;
    f.events.get('online')();
    f.events.get('online')();
    await f.api.restoreFlight;
    f.events.get('online')();
    assert.deepEqual(f.calls,typeof outcome==='string'?['GET','GET']:['GET']);
    assert.equal(f.saved.length,0);
  }
});

function interruptedResponse(bytes,headers){
  let started=false;
  return new Response(new ReadableStream({pull(controller){
    if(started){controller.error(new TypeError('Connection interrupted'));return;}
    started=true;
    controller.enqueue(bytes.subarray(0,5));
  }}),{headers});
}

test('reconnect retries an interrupted manifest body but keeps invalid JSON in cooldown',async()=>{
  const headers={'Content-Type':'application/json'};
  for(const interrupted of [true,false]){
    const broken=interrupted?interruptedResponse(new TextEncoder().encode('{"items":[]}'),headers):
      new Response('{"items":', {headers});
    let first=true;
    const f=fixture({respond(){
      if(first){first=false;return broken;}
      return Response.json({items:[],next:0,more:false,source:manifestSource});
    }});
    const cache=f.context.window.AutoTaxInvoiceCache;
    cache.getCloudCursor=async()=>null;
    let cursor=null;
    cache.putCloudCursor=async (_scope,next)=>{cursor=next;return true;};
    f.api.initCloudXmlSource();
    f.api.warmCloudXml();
    await f.api.restoreFlight;
    assert.equal(cursor,null);
    f.events.get('online')();
    await f.api.restoreFlight;
    assert.deepEqual(f.calls,interrupted?['GET','GET']:['GET']);
    assert.equal(cursor?.after,interrupted?0:undefined);
  }
});

test('reconnect downloads only the XML left by an interrupted response body',async()=>{
  const otherSerial='00000124',otherOriginal=new TextEncoder().encode('<HDon>Hóa đơn thử thứ hai</HDon>');
  const otherDigest=createHash('sha256').update(otherOriginal).digest('hex');
  const otherEntry={...manifestEntry,seq:11,sha256:otherDigest,
    identity:manifestEntry.identity.replace('00000123',otherSerial)};
  const requestKeys=[], originals=new Map();
  let breakSecond=true,cursor=null;
  const f=fixture({respond(url){
    const params=new URL(url,'https://preview.invalid').searchParams;
    const sha=params.get('sha256');
    if(!sha){
      requestKeys.push('manifest:'+params.get('after'));
      return Response.json({items:[manifestEntry,otherEntry],next:11,more:false,source:manifestSource});
    }
    requestKeys.push(sha);
    const headers={'Content-Type':'application/xml','X-XML-SHA256':sha,'X-XML-Source':manifestSource};
    if(sha===otherDigest&&breakSecond){breakSecond=false;return interruptedResponse(otherOriginal,headers);}
    return new Response(sha===digest?original:otherOriginal,{headers});
  }});
  f.context.HDDT.invoiceFromXml=xml=>({head:{...row,shdon:xml.includes('thứ hai')?otherSerial:'00000123'}});
  const cache=f.context.window.AutoTaxInvoiceCache, put=cache.put;
  cache.getCloudCursor=async()=>cursor;
  cache.getXml=async (_scope,invoice)=>originals.get(invoice.shdon);
  cache.put=async (active,invoice,detail)=>{
    originals.set(invoice.shdon,detail);
    return put(active,invoice,detail);
  };
  cache.putCloudCursor=async (_scope,next)=>{cursor=next;return true;};
  f.api.initCloudXmlSource();
  f.api.warmCloudXml();
  await f.api.restoreFlight;
  assert.equal(cursor,null);
  assert.equal(originals.size,1);
  f.events.get('online')();
  await f.api.restoreFlight;
  assert.deepEqual(requestKeys,['manifest:0',digest,otherDigest,'manifest:0',otherDigest]);
  assert.equal(cursor.after,11);
  assert.deepEqual(originals.get(otherSerial).xml,otherOriginal);
  assert.equal(f.saved.length,2);
  assert.equal(f.calls.includes('Tax'),false);
});

test('active MST changes cancel recovery before XML and cursor writes', async () => {
  let cursors = 0;
  const f = fixture({respond(url, _opts, app) {
    if (url.includes('view=manifest')) return manifestPage();
    app.currentSearchMst = () => '9999999999';
    return cloudHit();
  }});
  const cache = f.context.window.AutoTaxInvoiceCache;
  cache.getCloudCursor = async () => null;
  cache.putCloudCursor = async () => cursors++;
  f.api.warmCloudXml();
  await f.api.restoreFlight;
  assert.equal(f.saved.length, 0);
  assert.equal(cursors, 0);
  assert.equal(f.restoreStatus.hidden,true);
  assert.equal(f.restoreStatus.textContent,'');
});

test('a Cloud miss in a previous vault does not authorize a Tax request', async () => {
  let cursor={after:40,source:manifestSource,generation:1};
  const f=fixture({source:'cloud',respond(){
    cursor={after:0,source:'b'.repeat(64),generation:2};
    return missing();
  }});
  f.context.window.AutoTaxInvoiceCache.getCloudCursor=async()=>cursor;
  await f.api.primeInvoiceXml([row],scope);
  assert.equal(f.context.details.get(row.key).diagnostics.xml,'cloud_source_changed');
  assert.deepEqual(f.calls,['GET']);
  assert.equal(f.saved.length,0);
});

test('a changed vault restarts its manifest and a mismatched XML hash cannot advance it', async () => {
  const f = fixture({respond(url) {
    const p = new URL(url, 'https://preview.invalid').searchParams;
    if (p.get('after') === '50') return Response.json({items: [], next: 50, more: false, source: manifestSource});
    if (p.has('after')) return manifestPage({...manifestEntry, sha256: '2'.repeat(64)});
    const response=cloudHit();
    response.headers.set('X-XML-Source',manifestSource);
    return response;
  }});
  const cache = f.context.window.AutoTaxInvoiceCache;
  cache.getCloudCursor = async () => ({after: 50, source: '3'.repeat(64)});
  cache.putCloudCursor = async () => assert.fail('failed page advanced its cursor');
  const cloud = f.context.window.AutoTaxCloudXml;
  await assert.rejects(cloud.recover(scope, () => true, stagingSession, cache, f.context.HDDT.invoiceFromXml),
    {xmlState: 'cloud_integrity'});
  assert.deepEqual(f.calls, ['GET', 'GET', 'GET']);
  assert.equal(f.saved.length, 0);
});

test('background SHA recovery requires the manifest source even for matching XML bytes', async () => {
  const unrelated=cloudHit();
  unrelated.headers.set('X-XML-Source','b'.repeat(64));
  const changed=Response.json({error:'cloud_source_changed'},{status:409});
  for(const [response,xmlState] of [[cloudHit(),'cloud_integrity'],[unrelated,'cloud_source_changed'],[changed,'cloud_source_changed']]){
    const f=fixture({respond(url){
      const params=new URL(url,'https://preview.invalid').searchParams;
      return params.get('view')==='manifest'?manifestPage():response;
    }});
    const cache=f.context.window.AutoTaxInvoiceCache;
    cache.getCloudCursor=async()=>null;
    cache.putCloudCursor=async()=>assert.fail('unverified source advanced the cursor');
    await assert.rejects(f.context.window.AutoTaxCloudXml.recover(scope,()=>true,stagingSession,cache,f.context.HDDT.invoiceFromXml),
      {xmlState});
    assert.equal(f.saved.length,0);
    assert.deepEqual(f.calls,['GET','GET']);
  }
});

test('Pages forwards only bounded latest manifest and scoped SHA reads', async () => {
  const origin = 'https://preview.invalid', calls = [];
  const env = {CLOUD_XML_WEB_ENABLED: 'staging-approved', CLOUD_XML_WEB_ORIGIN: origin,
    CLOUD_XML_STORAGE: {async fetch(url) { calls.push(url); return cloudHit(); }}};
  const request = rest => new Request(origin + '/api/cloud-xml?mst=' + scope.mst + '&' + rest,
    {headers: {Authorization: 'Bearer fixture-token'}});
  assert.equal((await onRequest({request: request('view=manifest&after=9'), env})).status, 200);
  assert.equal((await onRequest({request: request('sha256=' + digest), env})).status, 200);
  assert.equal((await onRequest({request: request('sha256=' + digest + '&source=' + manifestSource), env})).status, 200);
  for (const invalid of ['view=manifest&after=-1', 'view=manifest&after=9007199254740992',
    'view=usage&after=0', 'view=manifest&sha256=' + digest, 'sha256=' + digest + '&identity=both',
    'identity=fixture&source=' + manifestSource, 'sha256=' + digest + '&source=bad',
    'sha256=' + digest + '&source=' + manifestSource + '&source=' + manifestSource])
    assert.equal((await onRequest({request: request(invalid), env})).status, 400);
  assert.deepEqual(calls, [
    'https://internal/v1/manifest?mst=' + scope.mst + '&latest=1&after=9',
    'https://internal/v1/xml?mst=' + scope.mst + '&sha256=' + digest,
    'https://internal/v1/xml?mst=' + scope.mst + '&sha256=' + digest + '&source=' + manifestSource,
  ]);
});

test('Cloud checkout only renders a QR from a verified order for the selected MST and plan', () => {
  const code=customer.slice(customer.indexOf('function cloudCheckoutResponse('),customer.indexOf('let cloudOfferRequest='));
  const response=runInNewContext(code+'\ncloudCheckoutResponse',{URL,Date});
  const valid={success:true,order_id:'12345678-1234-1234-1234-123456789abc',package_code:'CLOUDXML30',
    mst:scope.mst,payment:{bank_code:'TEST',bank_account:'98000123',account_name:'Fixture',
      amount_vnd:10000,transfer_content:'ADDON0123456789',expires_at:new Date(Date.now()+60000).toISOString()}};
  const result=response(valid,'CLOUDXML30',scope.mst);
  assert.equal(result.order.order_id,valid.order_id);
  const qr=new URL(result.payment.qr_url);
  assert.equal(qr.hostname,'img.vietqr.io');
  assert.equal(qr.searchParams.get('amount'),'10000');
  assert.equal(qr.searchParams.get('addInfo'),'ADDON0123456789');
  for(const rejected of [{...valid,mst:'9999999999'},{...valid,package_code:'CLOUDXML365'},
    {...valid,payment:{...valid.payment,amount_vnd:0}},{...valid,payment:{...valid.payment,transfer_content:'UNVERIFIED'}},
    {...valid,payment:{...valid.payment,expires_at:'2020-01-01T00:00:00Z'}}])
    assert.throws(()=>response(rejected,'CLOUDXML30',scope.mst),/chưa xác nhận/);
});

test('Cloud plans appear on opening purchases and discard a previous MST response', async () => {
  let scope = {userId:'fixture',mst:'0123456789'};
  const eventHandlers = {};
  const requests = [];
  const elements = {
    dashboard:{hidden:false}, cloudPackagePanel:{hidden:true}, cloudPackageSaleStatus:{hidden:true},
    cloudPackageOffers:{children:[],replaceChildren(){this.children=[];}},
  };
  const childLocation = {origin:'https://preview.invalid'};
  const parent = {location:childLocation, document:{addEventListener(){}}};
  const code = customer.slice(customer.indexOf('let cloudOfferRequest='),customer.indexOf('async function buy('));
  const refresh = runInNewContext(code+'\nrefreshCloudOffers',{
    $:id=>elements[id],window:{parent,addEventListener(){}},location:childLocation,
    document:{addEventListener:(name,listener)=>{eventHandlers[name]=listener;}},
    cloudCheckoutEnabled:()=>true, activeCloudCheckoutScope:()=>scope,
    rpc:(_name,args)=>new Promise(resolve=>requests.push({args,resolve})),
    addText:(node,_tag,text)=>{const button={text,addEventListener(){}};node.children.push(button);return button;},
    vnMoney:String,
  });
  eventHandlers['autotax:account-panel-change']({detail:{panel:'account'}});
  assert.equal(requests.length,1);
  scope = {...scope,mst:'9876543210'};
  const current = refresh();
  assert.equal(requests.length,2);
  requests[0].resolve([{code:'CLOUDXML30',days:30,priceVnd:10000}]);
  await Promise.resolve();
  assert.equal(elements.cloudPackageOffers.children.length,0);
  requests[1].resolve([{code:'CLOUDXML30',days:30,priceVnd:10000},{code:'CLOUDXML365',days:365,priceVnd:79000}]);
  await current;
  assert.deepEqual(elements.cloudPackageOffers.children.map(x=>x.text),['10000 / 30 ngày','79000 / 365 ngày']);
  assert.equal(elements.cloudPackageSaleStatus.hidden,true);
});

test('Web Cloud catalog keeps period coverage unknown while paging sparse or historical results', async () => {
  const identity = JSON.stringify(['purchase','hddt','1','C26TAA','00000123','0987654321',scope.mst]);
  const entry = {seq:7,identity,revision:1,sha256:digest,issueDay:'2026-11-25'};
  const cursor = '2026-11-25.10.'+'a'.repeat(64);
  const next = '2026-11-26.18.'+'a'.repeat(64);
  const f = fixture({respond(url) {
    const params = new URL(url,'https://preview.invalid').searchParams;
    assert.equal(params.get('view'),'catalog');
    assert.equal(params.get('from'),'2026-11-01');
    assert.equal(params.get('to'),'2026-11-30');
    if (params.get('after') === cursor) return Response.json({items:[],coverage:'unknown',more:true,next});
    if (params.get('after') === next) return Response.json({items:[],coverage:'unknown',more:false,next:null});
    assert.equal(params.has('after'),false);
    return Response.json({items:[entry],coverage:'unknown',more:true,next:cursor});
  }});
  const api = f.context.window.AutoTaxCloudXml;
  const session = async () => ({user:{id:scope.userId},access_token:'fixture-token'});
  const query = {from:'2026-11-01',to:'2026-11-30'};
  const first = await api.catalog(scope,query,()=>true,session);
  assert.equal(first.entries[0].row.issueDay,'2026-11-25');
  assert.equal(first.entries[0].row.shdon,'00000123');
  assert.equal(first.coverage,'unknown');
  const second = await api.catalog(scope,{...query,after:first.next},()=>true,session);
  assert.equal(second.entries.length,0);
  assert.equal(second.more,true);
  assert.equal(second.next,next);
  const last = await api.catalog(scope,{...query,after:second.next},()=>true,session);
  assert.equal(last.more,false);
  assert.equal(last.coverage,'unknown');
  assert.deepEqual(f.calls,['GET','GET','GET']);
  assert.equal(f.saved.length,0);
});

test('Web Cloud catalog rejects asserted coverage, another MST, stale cursor and access loss without Tax fallback', async () => {
  const query = {from:'2026-11-01',to:'2026-11-30'};
  const session = async () => ({user:{id:scope.userId},access_token:'fixture-token'});
  const scenarios = [
    {coverage:'complete',items:[],next:null,more:false},
    {coverage:'unknown',items:[],next:'2026-11-01.1.'+'b'.repeat(64),more:true},
    {coverage:'unknown',items:[{seq:5,revision:1,issueDay:'2026-11-15',sha256:digest,
      identity:JSON.stringify(['purchase','hddt','1','C26TAA','123','0987654321','1111111111'])}],
      next:null,more:false},
  ];
  for (const page of scenarios) {
    const f=fixture({respond:()=>Response.json(page)});
    const start = page.more ? {...query,after:page.next} : query;
    await assert.rejects(f.context.window.AutoTaxCloudXml.catalog(scope,start,()=>true,session));
    assert.deepEqual(f.calls,['GET']);
  }
  const denied=fixture({respond:()=>new Response(null,{status:403})});
  await assert.rejects(denied.context.window.AutoTaxCloudXml.catalog(scope,query,()=>true,session),{xmlState:'cloud_denied'});
  assert.deepEqual(denied.calls,['GET']);
});

test('a Cloud-first Web search reuses matching verified local XML and checks every other invoice exactly', async () => {
  const issueDay = '2026-11-25';
  const rows = [123, 124, 125].map(shdon => ({...row, key:String(shdon), shdon, issueDay}));
  const storedSerial = r => String(r.shdon).padStart(8,'0');
  const bytes = r => new TextEncoder().encode('<HDon>'+storedSerial(r)+'</HDon>');
  const sha = r => createHash('sha256').update(bytes(r)).digest('hex');
  const entry = (r, seq) => ({seq,revision:1,issueDay,sha256:sha(r),
    identity:JSON.stringify(['purchase','hddt','1',r.khhdon,storedSerial(r),r.nbmst,r.nmmst])});
  const catalogURL = url => new URL(url,'https://preview.invalid').searchParams;
  const firstPage = {entries:[entry(rows[0],10)],more:true,next:issueDay+'.10.'+'a'.repeat(64)};
  const secondPage = {entries:[entry(rows[1],11)],more:false,next:null};
  const query = {from:'2026-11-01',to:'2026-11-30',mode:'mst'};
  for (const scenario of ['matching', 'old-digest', 'ambiguous', 'partial', 'denied', 'changed-session', 'forced']) {
    const requests = [];
    const f = fixture({source:'cloud',respond(url,_options,current) {
      const params = catalogURL(url);
      if(params.get('view')==='catalog'){
        requests.push('catalog');
        if(scenario==='changed-session')current.govtToken='replacement';
        const later = params.has('after');
        if(later&&scenario==='denied')return new Response(null,{status:403});
        let page = later ? secondPage : firstPage;
        if(later&&scenario==='ambiguous')page={...page,entries:[...page.entries,
          {...entry(rows[0],12),identity:entry(rows[0],12).identity.replace('00000123','123')}]};
        if(later&&scenario==='partial')page={...page,more:true,next:issueDay+'.12.'+'a'.repeat(64)};
        return Response.json({items:page.entries,more:page.more,next:page.next,coverage:'unknown'});
      }
      const serial = JSON.parse(params.get('identity'))[4];
      requests.push(serial);
      if(scenario==='denied')return new Response(null,{status:403});
      if(scenario==='ambiguous'&&serial==='123')return Response.json({error:'ambiguous_invoice_identity'},{status:409});
      const r=rows.find(item=>String(item.shdon)===serial);
      return new Response(bytes(r),{headers:{'Content-Type':'application/xml','X-XML-SHA256':sha(r)}});
    }});
    f.context.window.AutoTaxInvoiceCache.getXml=async (_scope,r)=>r===rows[2]?null:{
      source:'xml',xml:bytes(r),head:{shdon:storedSerial(r)},
      diagnostics:{cloudSha256:scenario==='old-digest'&&r===rows[0]?'b'.repeat(64):sha(r)},
    };
    f.context.HDDT.invoiceFromXml=xml=>({head:{...row,shdon:/\d+/.exec(xml)[0]}});
    const result=await f.api.primeInvoiceXml(rows,scope,{query,force:scenario==='forced'});
    const prefix=['catalog','catalog'];
    const expected={matching:[...prefix,'125'],'old-digest':[...prefix,'123','125'],ambiguous:[...prefix,'123','125'],
      partial:[...prefix,'123','124','125'],denied:[...prefix,'123','124','125'],
      'changed-session':['catalog'],forced:['123','124','125']};
    const catalogs = expected[scenario].filter(call=>call==='catalog').length;
    assert.deepEqual(requests.slice(0,catalogs),expected[scenario].slice(0,catalogs),scenario);
    assert.deepEqual(requests.slice(catalogs).sort(),expected[scenario].slice(catalogs),scenario);
    // "Đồng bộ" (forced) re-downloads from Tax to refresh the Cloud original; normal reads never call Tax.
    assert.equal(f.calls.includes('Tax'),scenario==='forced',scenario);
    assert.equal(result.cached,{matching:2,'old-digest':1,ambiguous:1}[scenario]||0,scenario);
    assert.equal(result.failed,{denied:3,ambiguous:1}[scenario]||0,scenario);
  }
});

test('Pages forwards the bounded catalog on staging approval; production is gated by the Worker', async () => {
  const origin='https://preview.invalid';
  const calls=[];
  const env={CLOUD_XML_WEB_ENABLED:'staging-approved',CLOUD_XML_WEB_ORIGIN:origin,
    CLOUD_XML_CATALOG_WEB_ENABLED:'staging-approved',
    CLOUD_XML_STORAGE:{fetch:async(url,options)=>{
      calls.push([url,options.method]);
      return Response.json({items:[],more:false,next:null,coverage:'unknown'});
    }},
  };
  const request=(base,suffix='&from=2026-11-01&to=2026-11-30')=>
    new Request(base+'/api/cloud-xml?view=catalog&mst='+scope.mst+suffix,{headers:{Authorization:'Bearer fixture-token'}});
  const run=(req,params=env)=>onRequest({request:req,env:params});
  assert.equal((await run(request(origin),{...env,CLOUD_XML_CATALOG_WEB_ENABLED:'disabled'})).status,503);
  const prod='https://tracuuhoadon.top';
  assert.equal((await run(request(prod),{...env,CLOUD_XML_WEB_ENABLED:'production-approved',CLOUD_XML_WEB_ORIGIN:prod})).status,503);
  assert.equal((await run(request(origin,'&from=2026-11-01&to=2027-12-31'))).status,400);
  assert.equal((await run(request(origin,'&from=2026-11-01&to=2026-11-30&identity=other'))).status,400);
  assert.deepEqual(await (await run(request(origin))).json(),{items:[],more:false,next:null,coverage:'unknown'});
  assert.deepEqual(calls,[
   ['https://internal/production/v1/catalog?mst='+scope.mst+'&from=2026-11-01&to=2026-11-30','GET'],
   ['https://internal/v1/catalog?mst='+scope.mst+'&from=2026-11-01&to=2026-11-30','GET']]);
});

test('Pages forwards invoice metadata as bounded JSON POST only', async () => {
  const origin='https://preview.invalid',calls=[];
  const env={CLOUD_XML_WEB_ENABLED:'staging-approved',CLOUD_XML_WEB_ORIGIN:origin,
    CLOUD_XML_STORAGE:{fetch:async(url,options)=>{calls.push([url,options.method,options.headers.get('Content-Type')]);return Response.json({stored:1})}}};
  const req=(method,view,type='application/json',body='{"items":[]}')=>new Request(origin+'/api/cloud-xml?view='+view+'&mst='+scope.mst,
    {method,headers:{Authorization:'Bearer fixture-token','Content-Type':type},body:method==='GET'?undefined:body});
  const run=r=>onRequest({request:r,env});
  assert.equal((await run(req('POST','manifest'))).status,405);
  assert.equal((await run(req('GET','meta'))).status,405);
  assert.equal((await run(req('POST','meta','application/xml'))).status,415);
  assert.equal((await run(req('POST','meta'))).status,200);
  assert.deepEqual(calls,[['https://internal/v1/meta?mst='+scope.mst,'POST','application/json']]);
});

test('a Tax list counts as verified only after exhaustively reading consistent source pages', async () => {
  const api = read('hddt-api.js');
  const source = api.slice(api.indexOf('async function readMonth('),api.indexOf('  // Dòng hàng hóa chuẩn hóa'));
  const entry = id => ({id,shdon:String(id),khhdon:'C26TAA',nbmst:'0987654321'});
  const page = (rows,total,state) => ({datas:rows.map(entry),total,state});
  async function scan(responses,{extraSource=false}={}) {
    const expected = [...responses];
    const search = runInNewContext(source+'\nsearch',{
      KINDS:{sold:{path:'/sold',label:'Bán ra'},purchase:{path:'/purchase',label:'Mua vào'}},
      FORMS:{hddt:{ep:'query',label:'HĐĐT'}},
      searchString:()=>'',URL_SEARCH:(_ep,_path,_filter,state)=>state,
      chunkLabel:()=>'',splitFor:()=>[{month:'2026-11'}],sleep:async()=>{},DELAY:0,
      json:async value=>value,
      searchGet:async ()=>{
        assert.ok(expected.length,'unexpected Tax page');
        const value=expected.shift();
        if(value instanceof Error)throw value;
        return value;
      },
      pick:(row,kind,form)=>({...row,key:String(row.id),kind,form}),
    });
    return search({tuNgay:'01/11/2026',denNgay:'30/11/2026',
      kinds:extraSource?['purchase','sold']:['purchase'],forms:['hddt']});
  }
  const valid = await scan([page([1],2,'cursor-a'),page([2],2,null)]);
  assert.equal(valid.listComplete,true);
  assert.equal(valid.rows.length,2);
  assert.equal((await scan([page([],0,null)])).listComplete,true);
  for (const responses of [
    [page([1],2,'cursor-a'),page([2],2,'cursor-a')],
    [page([1],1,'cursor-a'),page([2],2,null)],
    [page([1],1,'cursor-a'),page([1],1,null)],
    [{error:'gateway response without a page',total:0}],
    [{datas:[],state:null}],
    [page([1,2],3,null),page([3],1,null)],
    [{...page([1],1,null),free_quota_limited:true}],
  ]) assert.equal((await scan(responses)).listComplete,false);
  const partial = await scan([page([1],1,null),Error('Unavailable source')],{extraSource:true});
  assert.equal(partial.listComplete,false);
  assert.equal(partial.rows.length,1);
  assert.equal(partial.skipped.length,1);
});

test('cached Tax list proof requires a dated MST snapshot with the exact saved row count', () => {
  const ctx = {window:{},Date};
  runInNewContext(read('invoice-cache-v120.js'),ctx);
  const check = ctx.window.AutoTaxInvoiceCache.verifiedTaxListAt;
  const verifiedAt = Date.now()-100;
  const fixture = {query:{mode:'mst'},rows:[{key:'synthetic'}],
    meta:{skipped:[],taxList:{version:1,rowCount:1,verifiedAt}}};
  assert.equal(check(fixture),verifiedAt);
  assert.equal(check({...fixture,rows:[]}),null);
  assert.equal(check({...fixture,query:{mode:'invoice'}}),null);
  assert.equal(check({...fixture,meta:{...fixture.meta,skipped:['unavailable source']}}),null);
  assert.equal(check({...fixture,meta:{skipped:[]}}),null);
});

test('the scoped XML cache confirms absence only after the read transaction completes', async () => {
  const open = {};
  let openCount = 0, abort = true;
  const context = {window:{}, indexedDB:{open(){
    openCount++;
    queueMicrotask(() => open.onblocked());
    return open;
  }}, IDBKeyRange:{bound:() => ({})}};
  runInNewContext(read('invoice-cache-v120.js'),context);
  const cache = context.window.AutoTaxInvoiceCache;
  assert.equal((await cache.lookupXml(scope,row)).state,'unavailable');
  assert.equal((await cache.lookupXml(scope,row)).state,'unavailable');
  assert.equal(openCount,1);
  open.result={transaction(){
    const exact={result:undefined}, cursor={result:null};
    const tx={objectStore:() => ({get:() => exact, openCursor:() => cursor})};
    queueMicrotask(() => {
      exact.onsuccess();
      cursor.onsuccess();
      if(abort)tx.onabort();else tx.oncomplete();
    });
    return tx;
  }};
  open.onsuccess();
  assert.equal((await cache.lookupXml(scope,row)).state,'unavailable');
  abort=false;
  assert.equal((await cache.lookupXml(scope,row)).state,'missing');
});

function cacheLookupFixture(HDDT){
  const records = new Map();
  const lookupDb = {transaction(_store,mode){
    const tx={objectStore:() => ({get(key){
      const request={result:records.get(key)};
      queueMicrotask(() => request.onsuccess());
      return request;
    }, put(record){
      assert.equal(mode,'readwrite');
      records.set(record.key,record);
    }, openCursor({prefix}){
      const values=[...records.values()].filter(record=>record.key.startsWith(prefix));
      const request={};
      const advance=()=>queueMicrotask(() => {
        const value=values.shift();
        request.result=value?{primaryKey:value.key,value,continue:advance}:null;
        request.onsuccess();
      });
      advance();
      return request;
    }})};
    setImmediate(() => tx.oncomplete?.());
    return tx;
  }};
  const context={window:{HDDT},Uint8Array,IDBKeyRange:{bound:prefix=>({prefix})},indexedDB:{open(){
    const request={result:lookupDb};
    queueMicrotask(() => request.onsuccess());
    return request;
  }}};
  runInNewContext(read('invoice-cache-v120.js'),context);
  const cache=context.window.AutoTaxInvoiceCache;
  const seed=(activeScope,item,xml,{legacy=false,head=item,source='xml'}={})=>{
    const prefix='xmlmeta4|'+activeScope.userId+'|'+activeScope.mst+'|'+cache.identity(item)+'|';
    const key=prefix+(legacy?cache.fingerprint(item):'original-xml');
    const detail={source,xml,head:{...head}};
    records.set(key,{key,detail,durableXml:!legacy,savedAt:1,expiresAt:Date.now()+60000});
    return detail;
  };
  return {cache,seed};
}

test('late and unversioned writes keep newer XML at the same account and MST key', async () => {
  const {cache}=cacheLookupFixture();
  const bytes=Uint8Array.of(1,2,3);
  const updated={source:'xml',xml:bytes,diagnostics:{cloudSeq:12,cloudSource:manifestSource,cloudSha256:'a'.repeat(64)}};
  const older={source:'xml',xml:original,diagnostics:{...updated.diagnostics,cloudSeq:10}};
  assert.equal(await cache.saveXml(scope,row,updated),updated);
  assert.equal(await cache.saveXml(scope,row,older),updated);
  assert.equal(await cache.put(scope,row,{source:'xml',xml:original}),true);
  assert.equal(await cache.getXml(scope,row),updated);
  const otherAccount={...scope,userId:'another-user'};
  assert.equal(await cache.saveXml(otherAccount,row,older),older);
  const differentVault={...older,diagnostics:{...older.diagnostics,cloudSource:'b'.repeat(64)}};
  assert.equal(await cache.saveXml(scope,row,differentVault),differentVault);
});

test('a late response from the previous vault cannot overwrite XML or its current vault cursor', async () => {
  const {cache}=cacheLookupFixture();
  const otherSource='b'.repeat(64);
  const older={source:'xml',xml:original,diagnostics:{cloudSeq:40,cloudSource:manifestSource,cloudSha256:digest}};
  const changed={source:'xml',xml:Uint8Array.of(1,2,3),diagnostics:{cloudSeq:1,cloudSource:otherSource,cloudSha256:'a'.repeat(64)}};
  await cache.putCloudCursor(scope,{after:39,source:manifestSource});
  const previous=await cache.getCloudCursor(scope);
  assert.equal(await cache.saveXml(scope,row,changed,previous),changed);
  await assert.rejects(cache.saveXml(scope,row,older,previous),{xmlState:'cloud_source_changed'});
  assert.equal(await cache.putCloudCursor(scope,{after:40,source:manifestSource},previous),false);
  assert.equal((await cache.getCloudCursor(scope)).source,otherSource);
  assert.equal((await cache.getCloudCursor(scope)).after,0);
  assert.equal(await cache.getXml(scope,row,{matchLegacyIdentity:true}),changed);
  assert.equal(await cache.putCloudCursor(scope,{after:1,source:otherSource},previous),true);
  const moved=await cache.getCloudCursor(scope);
  assert.equal(await cache.saveXml(scope,row,older,moved),older);
  await assert.rejects(cache.saveXml(scope,row,changed,previous),{xmlState:'cloud_source_changed'});
  assert.equal(await cache.putCloudCursor(scope,{after:40,source:manifestSource},previous),false);
  assert.equal((await cache.getCloudCursor(scope)).after,0);
});

test('Cloud XML converges across manifest serials and equivalent branch MST spellings', async () => {
  const {cache}=cacheLookupFixture();
  const branchScope={...scope,mst:'0123456789001'};
  const listed={...row,nbmst:'0987654321-002',nmmst:'0123456789-001'};
  const manifest={...listed,shdon:'00000123',nbmst:'0987654321002',nmmst:branchScope.mst};
  const options={matchLegacyIdentity:true};
  const older={source:'xml',xml:original,diagnostics:{cloudSeq:10,cloudSource:manifestSource,cloudSha256:digest}};
  const newer={source:'xml',xml:Uint8Array.of(1,2,3),diagnostics:{...older.diagnostics,cloudSeq:12,cloudSha256:'a'.repeat(64)}};
  assert.equal(await cache.put(branchScope,manifest,older),true);
  assert.equal(await cache.getXml(branchScope,manifest,options),older);
  assert.equal(await cache.saveXml(branchScope,listed,newer),newer);
  assert.equal(await cache.saveXml(branchScope,manifest,older),newer);
  assert.equal(await cache.getXml(branchScope,listed,options),newer);
  assert.equal(await cache.getXml(branchScope,manifest,options),newer);
  assert.equal(await cache.getXml(branchScope,{...manifest,nbmst:'0987654321003'},options),null);
  assert.equal(await cache.getXml({...branchScope,userId:'another-user'},manifest,options),null);
});

test('XML serial alternatives require the same complete identity and byte content', async () => {
  const {cache,seed}=cacheLookupFixture();
  const padded = {...row,shdon:'00000123',tthai:'legacy'};
  const variants={matchLegacyIdentity:true};
  const conflict = Uint8Array.of(1,2,3);
  seed({...scope,userId:'other-user'},padded,conflict);
  seed({...scope,mst:'5555555555'},padded,conflict);
  seed(scope,{...padded,nmmst:'5555555555'},conflict);
  seed(scope,{...padded,nbmst:'5555555555'},conflict);
  seed(scope,{...padded,khhdon:'C26TBB'},conflict);
  assert.equal((await cache.lookupXml(scope,row,variants)).state,'missing');
  const legacy=seed(scope,padded,original,{legacy:true});
  assert.equal((await cache.lookupXml(scope,row)).state,'missing');
  assert.equal(await cache.getXml(scope,row,variants),legacy);
  seed(scope,{...row,shdon:'0123'},original);
  assert.equal((await cache.lookupXml(scope,row,variants)).state,'found');
  seed(scope,{...row,shdon:'0123'},conflict);
  assert.equal((await cache.lookupXml(scope,row,variants)).state,'ambiguous');
  const exact=seed(scope,row,original);
  assert.equal(await cache.getXml(scope,row,variants),exact);
});

test('XML cache reconciles only equivalent branch MST spellings inside the same scope', async () => {
  const {cache,seed}=cacheLookupFixture();
  const branchScope={...scope,mst:'0123456789001'};
  const current={...row,nbmst:'0987654321002',nmmst:branchScope.mst};
  const legacy={...current,shdon:'00000123',nbmst:'0987654321-002',nmmst:'0123456789-001'};
  const options={matchLegacyIdentity:true};
  seed({...branchScope,userId:'another-user'},legacy,Uint8Array.of(1));
  seed({...branchScope,mst:'0123456789002'},legacy,Uint8Array.of(2));
  seed(branchScope,{...legacy,nbmst:'0987654321-003'},Uint8Array.of(3));
  assert.equal((await cache.lookupXml(branchScope,current,options)).state,'missing');
  const detail=seed(branchScope,legacy,original,{legacy:true});
  assert.equal(await cache.getXml(branchScope,current,options),detail);
  assert.equal(await cache.getXml(branchScope,current),null);
});

test('a sold invoice with a missing buyer uses only unambiguous local bytes', async () => {
  const {cache,seed}=cacheLookupFixture();
  const options={matchLegacyIdentity:true};
  const sold={...row,kind:'sold',nbmst:scope.mst,nmmst:''};
  const first={...sold,nmmst:'1234567890001'},second={...sold,nmmst:'1234567890002'};
  seed({...scope,userId:'another-user'},first,Uint8Array.of(1));
  seed(scope,{...first,nbmst:'1234567890'},Uint8Array.of(2));
  assert.equal((await cache.lookupXml(scope,sold,options)).state,'missing');
  const legacy=seed(scope,sold,original,{head:{...first,nmmst:'1234567890-001'}});
  assert.equal(await cache.getXml(scope,first,options),legacy);
  assert.equal((await cache.lookupXml(scope,second,options)).state,'missing');
  assert.equal(await cache.getXml(scope,sold,options),legacy);
  seed(scope,{...first,shdon:'00000123'},original);
  assert.deepEqual((await cache.getXml(scope,first,options)).xml,original);
  assert.equal((await cache.lookupXml(scope,sold,options)).state,'found');
  seed(scope,{...second,shdon:'0123'},Uint8Array.of(3));
  assert.equal((await cache.lookupXml(scope,sold,options)).state,'ambiguous');
  assert.deepEqual((await cache.getXml(scope,first,options)).xml,original);
});

test('a buyer populated by Tax JSON cannot identify an older XML stored without a buyer', async () => {
  let xmlBuyer='1234567890002';
  const {cache,seed}=cacheLookupFixture({decodeXmlBytes:bytes=>new TextDecoder().decode(bytes),invoiceFromXml:()=>{
    if(xmlBuyer===null)throw Error('Malformed original');
    return {head:{shdon:'123',nmmst:xmlBuyer}};
  }});
  const sold={...row,kind:'sold',nbmst:scope.mst,nmmst:''};
  const known={...sold,nmmst:'1234567890001'};
  const options={matchLegacyIdentity:true};
  const stored=seed(scope,sold,original,{source:'detail',head:known});
  assert.equal((await cache.lookupXml(scope,known,options)).state,'missing');
  xmlBuyer=null;
  assert.equal((await cache.lookupXml(scope,known,options)).state,'ambiguous');
  xmlBuyer='1234567890-001';
  assert.equal(await cache.getXml(scope,known,options),stored);
});

test('production Cloud XML allows fixed Add-on origin, preserves bearer and Worker gate', async ()=>{
 const origin='https://tracuuhoadon.top', addon='chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij';
 const calls=[];
 const env={CLOUD_XML_WEB_ENABLED:'production-approved',CLOUD_XML_WEB_ORIGIN:origin,
   CLOUD_XML_STORAGE:{fetch:async(url,opts)=>{
    calls.push({url,method:opts.method,auth:opts.headers.get('Authorization')});
    return new Response(original,{headers:{'Content-Type':'application/xml','X-XML-SHA256':digest,'X-AutoTax-Cloud-Environment':'production'}});
   }}};
 const url=origin+'/api/cloud-xml?mst='+scope.mst+'&identity=x';
 const request=(origin,extra={})=>new Request(url,{...extra,headers:{Origin:origin,Authorization:'Bearer fixture-token',...extra.headers}});
 assert.equal((await onRequest({env,request:request('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')})).status,403);
 const preflight=await onRequest({env,request:request(addon,{method:'OPTIONS',headers:{'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type'}})});
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),addon);
 assert.equal(calls.length,0);
 assert.equal((await onRequest({env,request:new Request(url,{headers:{Origin:addon}})})).status,401);
 const result=await onRequest({env,request:request(addon)});
 assert.equal(result.status,200);
 assert.equal(result.headers.get('Access-Control-Allow-Origin'),addon);
 assert.match(result.headers.get('Access-Control-Expose-Headers'),/X-XML-SHA256/);
 assert.deepEqual(calls.map(x=>x.auth),['Bearer fixture-token']);
 assert.ok(calls[0].url.includes('/production/v1/xml'));
});

// 29/11 owner: XML order is device -> Cloud -> Tax. A broken Cloud falls back
// to Tax (never stops the run) and a verified device original is not refetched.
for (const flow of ['primeInvoiceXml', 'loadDetails']) {
  const run = (f, options) => flow === 'primeInvoiceXml'
    ? f.api.primeInvoiceXml([row], scope, options) : f.api.loadDetails([row]);
  test(`${flow} Tax-first: a failing Cloud falls back to Tax and saves XML on the device`, async () => {
    const f = fixture({cloudFirstOrder: false, source: 'cloud', respond: () => new Response(null, {status: 503})});
    await run(f);
    assert.deepEqual(f.calls, ['GET', 'Tax']);
    assert.equal(f.saved.length, 1);
    assert.deepEqual(f.saved[0].detail.xml, original);
  });
  test(`${flow} Tax-first: a verified device original is reused without Tax or Cloud`, async () => {
    const f = fixture({cloudFirstOrder: false, source: 'cloud', cached: {source: 'xml', xml: original, head: {...row}, lines: [{ten: 'A'}]}});
    await run(f);
    assert.deepEqual(f.calls, []);
  });
}
test('loadDetails Tax-first: without a Tax session the Cloud copy is still readable', async () => {
  const f = fixture({cloudFirstOrder: false});
  f.context.govtToken = '';
  await f.api.loadDetails([row]);
  assert.deepEqual(f.calls.filter(c => c === 'Tax'), []);
});
for (const flow of ['primeInvoiceXml']) {
  test(`${flow} device->Cloud->Tax: a Cloud hit is used without a Tax request`, async () => {
    const f = fixture({cloudFirstOrder: false, source: 'cloud'});
    await (flow === 'primeInvoiceXml' ? f.api.primeInvoiceXml([row], scope) : f.api.loadDetails([row]));
    assert.deepEqual(f.calls, ['GET']);
    assert.deepEqual(f.saved[0].detail.xml, original);
  });
}
