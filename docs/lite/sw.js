/* AutoTax Lite PWA static accelerator v1.2.4.
   Cache only public static runtime assets. Never cache invoice/API responses,
   credentials, Supabase requests, GDT requests, or HTML navigation responses. */
const STATIC_CACHE='autotax-lite-static-v304-auth-simple6-settings-ui2';
const STATIC_ASSETS=['/signin/signin-auth-v1.js?v=20261203-login-settings2','/vendor/supabase-js-2.76.1/supabase.js?v=2.76.1','/auth-extension-bridge.js?v=20261203-login-settings2','/web/interactive-hover-v1.css?v=20261129-date-label','/web/workspace-theme-v1.css?v=20261129-pager-hover','/web/query-controls-v1.css?v=20261129-excel46','/profile-credential.js?v=20261126-r131','/web/cta-led-mobile-r25.css?v=20261123-clean-r33','/web/mobile-display-r25.js?v=20261123-r25','/assets/content-protection-v1.js?v=20261203-auth-simple6','/web/manual-xml-repair-v1.js?v=20261128-qa13-enrich','/web/web.js?v=20261203-login-settings2','/web/pdf-stack-v1.js?v=20261201-pdfnotice2','/web/ux-fixes-v132.css?v=20261124-query-clean-v2','/web/account-contrast-r31.css?v=20261124-chat-r97','/web/autotax-splash-r41.css?v=20261123-r41','/web/autotax-splash-r41.js?v=20261123-r41','/assets/autotax-logo-supplied-dark-v4.svg?v=20261121v4','/web/pdf-viewer-center-r45.css?v=20261124-filters-r104','/web/sidebar-avatar-v24.css?v=20261124-query-clean-v2','/web/sidebar-avatar-v24.js?v=20261203-login-settings2','/app-runtime-v123.js?v=20261128-r138c',
 '/web/liquid-glass-v17.css?v=20261121-glass-login-v17',
 '/web/auth-glass-contrast-v18.css?v=20261124-ledger-v3',
 '/auth-start-v19.js?v=20261203-login-settings2',
 '/lite/manifest.webmanifest?v=20261123-splash-r41',
 '/pwa-install-v120.js?v=20261129-pwa-resume',
 '/icons/pwa-icon-192-v17.png',
 '/icons/pwa-icon-512-v17.png',
 '/icons/pwa-maskable-512-v17.png',
 '/web/web.css?v=20261130-mst-ui1','/web/premium-workspace-v2.css?v=20261125-r124',
 '/lite/lite.css?v=20261124-r117b',
 '/account-flow.js?v=20261125-r125',
 '/web/account-modal.js?v=20261203-auth-simple6',


 '/web/hddt-api.js?v=20261129-pdf-receipt1',
 '/web/zip.js?v=20261118zip12',
 '/mst-sync.js?v=20261129-session-fast',

 '/web/vault.js?v=20261126-r130',
 '/web/invoice-cache-v120.js?v=20261128-qa13-enrich',
 '/web/query-controls-v1.js?v=20261129-cloudsummary',
 '/ui-v15.css?v=20261124-inbox-r95',
 '/mobile-rules-v126.js?v=20261203-auth-simple6',
 '/web/theme-unified-v12.css?v=20261203-settings-ui1',
 '/theme-browser-v13.js?v=20261124-inbox-r95',
 '/brand-browser-v13.js?v=20261128-restore-theme',
 '/assets/autotax-logo-browser-light-v14.png',
 '/assets/autotax-logo-browser-dark-v14.png',
 '/assets/autotax-favicon-browser-light-v14.png',
 '/assets/autotax-favicon-browser-dark-v14.png',
 '/web/pricing-native-v12.js?v=20261124-pricing-r102',
 '/web/premium-shell-v2.js?v=20261203-settings-ui2',
 '/mobile-sidebar-start-v19.js?v=20261129-sidebar-toggle',
 '/web/sidebar-pricing-v14.css?v=20261124-pricing-r102',
 
 '/web/web-results.js?v=20261128-qa13-enrich',
 
 
 '/lite/lite.js?v=20261127-range-choose',
 '/password-toggle.js?v=20261128-r138','/web/r138-layout-v1.css?v=20261128-sidebar-packages',
 '/favicon.svg?v=12441',
 '/apple-touch-icon.png?v=12441'
];

self.addEventListener('install',event=>{
 self.skipWaiting();
 event.waitUntil((async()=>{
  const cache=await caches.open(STATIC_CACHE);
  await Promise.allSettled(STATIC_ASSETS.map(async url=>{
   const res=await fetch(url,{cache:'reload'});
   if(res.ok)await cache.put(url,res);
  }));
 })());
});

self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>k.startsWith('autotax-lite-static-')&&k!==STATIC_CACHE).map(k=>caches.delete(k)));
  await self.clients.claim();
 })());
});

const offlinePage=()=>new Response('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AutoTax</title><body style="font:16px system-ui;padding:32px;background:#f5f7fa;color:#19232d"><h2>AutoTax</h2><p>Đang khôi phục kết nối. Dữ liệu trên thiết bị vẫn được giữ nguyên.</p><button onclick="location.reload()">Thử lại</button></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);
 // Navigations are always fresh. This prevents an old app shell after deploy.
 if(req.mode==='navigate'){
  if(url.origin!==self.location.origin)return;
  event.respondWith(fetch(req,{cache:'no-store'}).catch(offlinePage));
  return;
 }
 // Only cache same-origin public static files. API/data requests always bypass SW.
 if(url.origin!==self.location.origin)return;
 if(!/\.(?:js|css|svg|png|ico|ttf|webmanifest)$/.test(url.pathname))return;
 event.respondWith((async()=>{
  const cache=await caches.open(STATIC_CACHE);
  const hit=await cache.match(req);
  if(hit&&url.searchParams.has('v')&&STATIC_ASSETS.some(item=>new URL(item,self.location.origin).href===url.href))return hit;
  // Network-first for scripts and styles: no stale CSS/JS on an online PWA.
  // Previously cache-first returned an old file even after a successful deploy.
  const fresh=await fetch(req,{cache:'no-cache'}).then(res=>{
   if(res.ok)event.waitUntil(cache.put(req,res.clone()));
   return res;
  }).catch(()=>null);
  return fresh?.ok?fresh:(hit||fresh||Response.error());
 })());
});
