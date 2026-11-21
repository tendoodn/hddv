const CACHE='autotax-root-static-v1230412-themepricing12';
const STATIC=['/favicon.svg?v=12441','/apple-touch-icon.png?v=124g1','/manifest.webmanifest?v=1.2.30.4.12-test19','/icons/pwa-icon-192.png?v=124g1','/icons/pwa-icon-512.png?v=124g1','/icons/pwa-maskable-512.png?v=124g1'];
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(STATIC.map(u=>c.add(u)))))});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('autotax-root-static-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url);if(url.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req,{cache:'no-store'}));return}
 if(!STATIC.some(item=>new URL(item,self.location.origin).pathname===url.pathname))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(req);try{const fresh=await fetch(req);if(fresh.ok)void cache.put(req,fresh.clone());return fresh}catch{return hit||Response.error()}})());
});
