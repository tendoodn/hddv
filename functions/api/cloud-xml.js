import {parseCatalogQuery} from '../../cloudflare/xml-sync/catalog.mjs';
import {validCloudAuthorization} from '../../cloudflare/xml-sync/deployment.mjs';

const reply = (error, status) => Response.json({error}, {
  status,
  headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

export async function onRequest({request, env}) {
  const url = new URL(request.url);
  const production = ['tracuuhoadon.top', 'www.tracuuhoadon.top'].includes(url.hostname);
  const approval = production ? 'production-approved' : 'staging-approved';
  const approvedOrigin = production
    ? [url.origin, 'https://tracuuhoadon.top'].includes(env.CLOUD_XML_WEB_ORIGIN) && url.origin === 'https://' + url.hostname
    : url.origin === env.CLOUD_XML_WEB_ORIGIN;
  if (env.CLOUD_XML_WEB_ENABLED !== approval || !env.CLOUD_XML_STORAGE ||
      !approvedOrigin) {
    return reply('cloud_web_disabled', 503);
  }
  const origin = request.headers.get('Origin');
  // The bundled Add-on has the fixed public manifest key / Chrome ID.
  // Origin is only a browser-surface filter; the Worker still verifies the
  // bearer, MST entitlement, identity, size, quotas and revision on every call.
  const addonOrigin = 'chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij';
  const addon = production && origin === addonOrigin;
  if (origin && origin !== url.origin && !addon) return reply('origin_not_allowed', 403);
  if (request.method === 'OPTIONS' && addon) {
    const requested = request.headers.get('Access-Control-Request-Method') || '';
    const names = (request.headers.get('Access-Control-Request-Headers') || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
    if (!['GET','PUT'].includes(requested) || names.some(x => !['authorization','content-type','x-expected-revision'].includes(x))) return reply('origin_not_allowed', 403);
    return new Response(null, {status: 204, headers: {'Access-Control-Allow-Origin': addonOrigin, 'Access-Control-Allow-Methods':'GET, PUT', 'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Expected-Revision', 'Cache-Control':'no-store', 'Vary':'Origin'}});
  }
  const method = request.method;
  if (method !== 'GET' && method !== 'PUT' && method !== 'POST') return reply('method_not_allowed', 405);
  const authorization = request.headers.get('Authorization') || '';
  if (!validCloudAuthorization(authorization)) return reply('unauthorized', 401);
  const mst = url.searchParams.get('mst') || '';
  const identity = url.searchParams.get('identity') || '';
  const sha256 = url.searchParams.get('sha256');
  const source = url.searchParams.get('source');
  const after = url.searchParams.get('after');
  const view = url.searchParams.get('view');
  const usage = view === 'usage';
  const manifest = view === 'manifest';
  const catalog = view === 'catalog';
  // Tax status / signed day per invoice (POST only). The storage Worker owns the gate.
  const meta = view === 'meta';
  if ((method === 'POST') !== meta) return reply('method_not_allowed', 405);
  const eligibility = view === 'eligibility' && (production ||
    (url.origin === 'https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev' &&
     env.CLOUD_XML_ELIGIBILITY_STAGING === approval));
  // Production: the storage Worker decides (CLOUD_XML_CATALOG_ENABLED); it answers
  // cloud_catalog_disabled until the owner approves, which the client tolerates.
  if (catalog && !production && env.CLOUD_XML_CATALOG_WEB_ENABLED !== 'staging-approved') {
    return reply('cloud_catalog_disabled', 503);
  }
  const period = catalog ? parseCatalogQuery(url.searchParams) : null;
  if (!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst) ||
      (view !== null && !meta && ((!usage && !manifest && !catalog && !eligibility) || method !== 'GET' || url.searchParams.has('identity') || sha256 !== null)) ||
      (meta && (url.searchParams.has('identity') || sha256 !== null || after !== null || source !== null)) ||
      (catalog && !period) ||
      (after !== null && !catalog && (!manifest || !/^\d{1,16}$/.test(after) || !Number.isSafeInteger(Number(after)))) ||
      (sha256 !== null && (method !== 'GET' || url.searchParams.has('identity') || !/^[a-f0-9]{64}$/.test(sha256))) ||
      (source !== null && (sha256 === null || !/^[a-f0-9]{64}$/.test(source) || url.searchParams.getAll('source').length !== 1)) ||
      (url.searchParams.has('replace') && (method !== 'PUT' || url.searchParams.get('replace') !== '1')) ||
      (method === 'GET' && view === null && sha256 === null && (!identity || identity.length > 2048))) {
    return reply('invalid_lookup', 400);
  }
  const operation = view || 'xml';
  const target = new URL('https://internal' + (production ? '/production' : '') + '/v1/' + operation);
  target.searchParams.set('mst', mst);
  const headers = new Headers({Authorization: authorization});
  const options = {method, headers, redirect: 'manual'};
  if (method === 'GET') {
    if (catalog) {
      target.searchParams.set('from', period.from);
      target.searchParams.set('to', period.to);
      if (after !== null) target.searchParams.set('after', after);
    } else if (manifest) {
      target.searchParams.set('latest', '1');
      if (after !== null) target.searchParams.set('after', after);
    } else if (sha256 !== null) {
      target.searchParams.set('sha256', sha256);
      if (source !== null) target.searchParams.set('source', source);
    }
    else if (!usage && !eligibility) target.searchParams.set('identity', identity);
  } else if (meta) {
    const type = request.headers.get('Content-Type') || '';
    if (!/^application\/json(?:;|$)/i.test(type) || request.headers.has('Content-Encoding')) {
      return reply('invalid_content_type', 415);
    }
    const length = Number(request.headers.get('Content-Length') || 0);
    if (length > 131072) return reply('payload_too_large', 413);
    headers.set('Content-Type', 'application/json');
    options.body = request.body;
  } else {
    const type = request.headers.get('Content-Type') || '';
    if (!/^application\/xml(?:;|$)/i.test(type) || request.headers.has('Content-Encoding')) {
      return reply('invalid_content_type', 415);
    }
    headers.set('Content-Type', type);
    // Default is insert-only. "Đồng bộ" may replace the stored original with a
    // richer/equal XML of the SAME invoice: the Worker still validates the XML
    // and requires the exact current revision (optimistic concurrency).
    const clientRevision = request.headers.get('X-Expected-Revision') || '';
    const replace = url.searchParams.get('replace') === '1' && /^[1-9]\d{0,5}$/.test(clientRevision);
    headers.set('X-Expected-Revision', replace ? clientRevision : '0');
    options.body = request.body;
  }
  try {
    const response = await env.CLOUD_XML_STORAGE.fetch(target.href, options);
    if (response.status >= 300 && response.status < 400) return reply('cloud_unavailable', 503);
    if (production && response.headers.get('X-AutoTax-Cloud-Environment') !== 'production') {
      return reply('cloud_unavailable', 503);
    }
    const output = new Headers({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    for (const name of ['Content-Type', 'X-XML-SHA256', 'X-XML-Sequence', 'X-XML-Source']) {
      const value = response.headers.get(name);
      if (value) output.set(name, value);
    }
    if (addon) {
      output.set('Access-Control-Allow-Origin', addonOrigin);
      output.set('Access-Control-Expose-Headers','X-XML-SHA256, X-XML-Sequence, X-XML-Source');
      output.set('Vary','Origin');
    }
    return new Response(response.body, {status: response.status, headers: output});
  } catch {
    return reply('cloud_unavailable', 503);
  }
}
