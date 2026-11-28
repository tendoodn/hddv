import {onRequest as cloudXml} from './cloud-xml.js';

const addonOrigin = 'chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij';
const clientHeader = 'X-AutoTax-Addon';
const clientVersion = 'xml-v1';
const allowedHeaders = ['authorization', 'content-type', clientHeader.toLowerCase()];
const failure = (error, status) => Response.json({error}, {
  status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

export async function onRequest({request, env}) {
  const url = new URL(request.url);
  const production = ['tracuuhoadon.top', 'www.tracuuhoadon.top'].includes(url.hostname);
  const approval = production ? 'production-approved' : 'staging-approved';
  if (env.CLOUD_XML_ADDON_ENABLED !== approval || env.CLOUD_XML_WEB_ENABLED !== approval ||
      url.protocol !== 'https:' || url.origin !== env.CLOUD_XML_WEB_ORIGIN) {
    return failure('cloud_addon_disabled', 503);
  }
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== addonOrigin) return failure('origin_not_allowed', 403);
  const cors = origin ? {'Access-Control-Allow-Origin': addonOrigin, Vary: 'Origin'} : {};
  const {method} = request;
  if (method === 'OPTIONS') {
    const requested = request.headers.get('Access-Control-Request-Method');
    const headers = (request.headers.get('Access-Control-Request-Headers') || '')
      .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (!origin || !['GET', 'PUT'].includes(requested) || headers.some(name => !allowedHeaders.includes(name))) {
      return failure('method_not_allowed', 405);
    }
    return new Response(null, {status: 204, headers: {...cors,
      'Access-Control-Allow-Headers': allowedHeaders.join(', '),
      'Access-Control-Allow-Methods': 'GET, PUT', 'Cache-Control': 'no-store',
      Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    }});
  }
  if (request.headers.get(clientHeader) !== clientVersion || !['GET', 'PUT'].includes(method)) {
    return failure('method_not_allowed', 405);
  }
  const expected = method === 'GET' ? ['mst', 'identity'] : ['mst'];
  if ([...url.searchParams].length !== expected.length ||
      expected.some(name => url.searchParams.getAll(name).length !== 1)) {
    return failure('invalid_lookup', 400);
  }
  // The client header identifies the contract. The existing handler and the
  // private Worker still authorize the bearer, account and MST on every call.
  const headers = new Headers(request.headers);
  headers.delete('Origin');
  headers.delete(clientHeader);
  const response = await cloudXml({request: new Request(request, {headers}), env});
  const output = new Headers(response.headers);
  for (const [name, value] of Object.entries(cors)) output.set(name, value);
  if (origin) output.set('Access-Control-Expose-Headers', 'X-XML-SHA256, X-XML-Sequence, X-XML-Source');
  return new Response(response.body, {status: response.status, headers: output});
}
