const CACHE='autotax-root-static-v1230412-authmobile19';
const STATIC=['/web/liquid-glass-v17.css?v=20261121-glass-login-v17','/web/auth-glass-contrast-v18.css?v=20261121-cleanuiv19','/auth-start-v19.js?v=20261121-directsignin19','/signin/signin-auth-v1.js?v=20261121-manualrecovery18','/assets/autotax-logo-browser-light-v13.png','/assets/autotax-logo-browser-dark-v13.png','/assets/autotax-favicon-browser-light-v13.png','/assets/autotax-favicon-browser-dark-v13.png','/theme-browser-v13.js?v=20261121-manual-v15','/ui-v15.css?v=20261121-cssclean19','/mobile-rules-v126.js?v=20261121-mobile-v15','/web/premium-shell-v2.js?v=20261121-earlymobile19','/web/mobile-sidebar-lite-kind-v16.css?v=20261121-mobilekind16','/mobile-sidebar-start-v19.js?v=20261121-earlymobile19','/web/pricing-native-v12.js?v=20261121-detailsmodal-v15','/web/sidebar-pricing-v14.css?v=20261121-sidebarv14','/brand-browser-v13.js?v=20261121-brand-icon17','/manifest.webmanifest?v=20261121-newlogo17','/pwa-install-v120.js?v=20261121-authmobile19','/icons/pwa-icon-192-v17.png','/icons/pwa-icon-512-v17.png','/icons/pwa-maskable-512-v17.png'];
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(STATIC.map(u=>c.add(u)))))});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('autotax-root-static-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url);if(url.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req,{cache:'no-store'}));return}
 if(!STATIC.some(item=>new URL(item,self.location.origin).pathname===url.pathname))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(req);try{const fresh=await fetch(req);if(fresh.ok)void cache.put(req,fresh.clone());return fresh}catch{return hit||Response.error()}})());
});
