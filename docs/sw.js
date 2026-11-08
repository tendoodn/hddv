const CACHE='autotax-root-static-v12442';
const STATIC=['/favicon.svg?v=12441','/apple-touch-icon.png?v=12441','/manifest.webmanifest?v=12441'];
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(STATIC.map(u=>c.add(u)))))});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('autotax-root-static-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url);if(url.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req));return}
 if(!STATIC.some(item=>new URL(item,self.location.origin).pathname===url.pathname))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(req);try{const fresh=await fetch(req);if(fresh.ok)void cache.put(req,fresh.clone());return fresh}catch{return hit||Response.error()}})());
});
