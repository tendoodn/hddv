export default {
  async fetch(request, env) {
    const source = new URL(request.url);
    if (source.pathname !== '/tp' && !source.pathname.startsWith('/tp/')) {
      return new Response(null, {status: 404});
    }
    const canonical = new URL(env.TP_PUBLIC_ORIGIN);
    if (source.origin === canonical.protocol + '//www.' + canonical.host) {
      return new Response(null, {
        status: 308,
        headers: {Location: new URL(source.pathname + source.search, canonical).href, 'Cache-Control': 'no-store'}
      });
    }
    if (source.origin !== canonical.origin) return new Response(null, {status: 404});
    if (!env.TP_ORIGIN_TOKEN || !env.TP_UPSTREAM_URL) {
      return new Response('TP Office gateway is not configured', {status: 503});
    }
    if (env.TP_PAUSE_WRITES === 'true' && !['GET','HEAD'].includes(request.method)) {
      return new Response('TP Office is transferring private files', {
        status: 503,
        headers: {'Cache-Control': 'no-store','Retry-After': '60'}
      });
    }
    const origin = new URL(env.TP_UPSTREAM_URL);
    if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.workers.dev') ||
        origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
      return new Response('Invalid TP Office upstream', {status: 503});
    }
    const target = new URL(source.pathname + source.search, origin);
    const headers = new Headers(request.headers);
    // AutoTax's root-scoped cookies are irrelevant to TP's Bearer-token Auth.
    headers.delete('Cookie');
    headers.delete('Host');
    headers.set('X-TP-Origin-Token', env.TP_ORIGIN_TOKEN);
    const forwarded = new Request(target, request);
    const response = await fetch(new Request(forwarded, {headers, redirect:'manual'}));
    const outputHeaders = new Headers(response.headers);
    outputHeaders.delete('Set-Cookie');
    // Pinned scanner libraries (versioned names, SHA-256 checked at build) keep the
    // origin's immutable cache; every other TP response stays no-store.
    const pinned = source.pathname.startsWith('/tp/vendor/') && response.ok &&
      /\bimmutable\b/.test(response.headers.get('Cache-Control') || '');
    if (!pinned) outputHeaders.set('Cache-Control','no-store');
    outputHeaders.set('X-TP-Deployment','standalone');
    const location = outputHeaders.get('Location');
    if (location) {
      const destination = new URL(location, target);
      if (destination.origin === target.origin &&
          (destination.pathname === '/tp' || destination.pathname.startsWith('/tp/'))) {
        outputHeaders.set('Location', destination.pathname + destination.search + destination.hash);
      } else {
        return new Response('Invalid TP Office redirect', {
          status: 502, headers: {'Cache-Control':'no-store'}
        });
      }
    }
    return new Response(response.body,{status:response.status,headers:outputHeaders});
  }
};
