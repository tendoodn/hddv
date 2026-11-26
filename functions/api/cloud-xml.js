const reply = (error, status) => Response.json({error}, {
  status,
  headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

export async function onRequest({request, env}) {
  const url = new URL(request.url);
  if (env.CLOUD_XML_WEB_ENABLED !== 'staging-approved' || !env.CLOUD_XML_STORAGE ||
      !env.CLOUD_XML_WEB_ORIGIN || url.origin !== env.CLOUD_XML_WEB_ORIGIN ||
      ['tracuuhoadon.top', 'www.tracuuhoadon.top'].includes(url.hostname)) {
    return reply('cloud_web_disabled', 503);
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return reply('origin_not_allowed', 403);
  const method = request.method;
  if (method !== 'GET' && method !== 'PUT') return reply('method_not_allowed', 405);
  const authorization = request.headers.get('Authorization') || '';
  if (!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(authorization)) return reply('unauthorized', 401);
  const mst = url.searchParams.get('mst') || '';
  const identity = url.searchParams.get('identity') || '';
  const view = url.searchParams.get('view');
  const usage = view === 'usage';
  if (!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst) ||
      (view !== null && (!usage || method !== 'GET' || url.searchParams.has('identity'))) ||
      (method === 'GET' && !usage && (!identity || identity.length > 2048))) {
    return reply('invalid_lookup', 400);
  }
  const target = new URL(usage ? 'https://internal/v1/usage' : 'https://internal/v1/xml');
  target.searchParams.set('mst', mst);
  const headers = new Headers({Authorization: authorization});
  const options = {method, headers, redirect: 'manual'};
  if (method === 'GET') {
    if (!usage) target.searchParams.set('identity', identity);
  } else {
    const type = request.headers.get('Content-Type') || '';
    if (!/^application\/xml(?:;|$)/i.test(type) || request.headers.has('Content-Encoding')) {
      return reply('invalid_content_type', 415);
    }
    headers.set('Content-Type', type);
    headers.set('X-Expected-Revision', '0');
    options.body = request.body;
  }
  try {
    const response = await env.CLOUD_XML_STORAGE.fetch(target.href, options);
    if (response.status >= 300 && response.status < 400) return reply('cloud_unavailable', 503);
    const output = new Headers({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    for (const name of ['Content-Type', 'X-XML-SHA256']) {
      const value = response.headers.get(name);
      if (value) output.set(name, value);
    }
    return new Response(response.body, {status: response.status, headers: output});
  } catch {
    return reply('cloud_unavailable', 503);
  }
}
