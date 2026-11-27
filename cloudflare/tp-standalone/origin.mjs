import {onRequest as files} from '../../functions/tp/_files/[[path]].js';
import {onRequest as passwords} from '../../functions/tp/_password.js';

export default {
  async fetch(request, env) {
    if (!env.TP_ORIGIN_TOKEN) return new Response('TP Office origin is not configured', {status: 503});
    if (request.headers.get('X-TP-Origin-Token') !== env.TP_ORIGIN_TOKEN) {
      return new Response(null, {status: 404, headers: {'Cache-Control': 'no-store'}});
    }
    const upstream = new URL(request.url);
    const path = upstream.pathname;
    const pdfRoute=path==='/pdf'||path.startsWith('/pdf/');
    if (path !== '/tp' && !path.startsWith('/tp/') && !pdfRoute) return new Response(null, {status: 404});
    if (/^\/tp\/(?:pdf-nhanh|pdfnhanh)(?:\/|$)/.test(path)) return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
    if (path==='/pdf') return new Response(null,{status:308,headers:{Location:'/pdf/'+upstream.search,'Cache-Control':'no-store'}});
    if (path === '/tp') return new Response(null, {
      status: 308,
      headers: {Location: '/tp/' + upstream.search, 'Cache-Control': 'no-store'}
    });

    // Use the browser-facing origin for the password API's same-origin check,
    // while the gateway keeps the Authorization header and original body intact.
    const browserURL = new URL(path + upstream.search, env.TP_PUBLIC_ORIGIN);
    const browserHeaders = new Headers(request.headers);
    browserHeaders.delete('X-TP-Origin-Token');
    const browserRequest = new Request(browserURL, request);
    const context = {request: new Request(browserRequest, {headers: browserHeaders}), env};
    if (path === '/tp/_password') return passwords(context);
    if (path.startsWith('/tp/_files/')) return files({
      ...context,
      params: {path: path.slice('/tp/_files/'.length).split('/')}
    });

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {status: 405});
    }
    const headerAsset = await env.ASSETS.fetch(new URL('/headers.generated.json', upstream));
    if (!headerAsset.ok) return new Response(null, {status: 503});
    const security = await headerAsset.json();
    const assetURL = new URL(path.endsWith('/') ? path + 'index.html' : path, upstream);
    const asset = await env.ASSETS.fetch(new Request(assetURL, {method: request.method}));
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(security)) headers.set(name, value);
    // PDF nhanh is shown inside the TP page (same-origin frame); everything else stays unframeable.
    if (pdfRoute) {
      headers.set('Content-Security-Policy', security['Content-Security-Policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
    }
    // Pinned, integrity-checked scanner libraries (docs/tp/vendor/SHA256SUMS.json):
    // versioned file names, so browsers may keep them instead of re-downloading ~14 MB.
    if (path.startsWith('/tp/vendor/') && asset.ok) {
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    }

    if (path === '/tp/config.js' && asset.ok) {
      const key = env.TP_SUPABASE_PUBLISHABLE_KEY ?? '';
      if (!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key) || !env.TP_DOCUMENTS) {
        return new Response('TP Office storage or Auth is not configured', {status: 503, headers: security});
      }
      headers.delete('Content-Length');
      headers.delete('ETag');
      if (request.method === 'HEAD') return new Response(null, {headers});
      const template = await asset.text();
      const body = template.replace("publishableKey: ''", 'publishableKey: ' + JSON.stringify(key))
        .replace('r2Enabled: false','r2Enabled: true');
      return new Response(body,{headers});
    }
    return new Response(asset.body,{status:asset.status,headers});
  }
};
