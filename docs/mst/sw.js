/* AutoTax MST — Service Worker
 * ------------------------------------------------------------------
 * · Shell: network-first cho trang, cache-first cho tài nguyên tĩnh.
 * · OCR (model/wasm) dùng chung cache "autotax-mst-assets-v1" với Web Worker.
 * · KHÔNG cache phản hồi API (/mst/api/*) — không lưu dữ liệu tra cứu.
 * ------------------------------------------------------------------ */
"use strict";

const VERSION = "1.0.0";
const SHELL_CACHE = "autotax-mst-shell-v" + VERSION;
const STATIC_CACHE = "autotax-mst-static-v" + VERSION;
const OCR_CACHE = "autotax-mst-assets-v1";

const SHELL_FILES = [
  "/mst/index.html",
  "/mst/assets/app.css",
  "/mst/assets/app.js",
  "/mst/assets/config.js",
  "/mst/manifest.webmanifest",
  "/mst/assets/icons/favicon.svg",
  "/mst/assets/icons/icon-192.png",
  "/mst/assets/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_FILES.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => {}))
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const keep = [SHELL_CACHE, STATIC_CACHE, OCR_CACHE];
      await Promise.all(
        keys.filter((k) => /autotax-mst/i.test(k) && !keep.includes(k)).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

function isStaticAsset(url) {
  return /^\/mst\/assets\//.test(url.pathname);
}

function isApi(url) {
  return /^\/mst\/api\//.test(url.pathname);
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(fallbackUrl || request, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const hit = await cache.match(fallbackUrl || request);
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApi(url)) return; // tuyệt đối không cache API

  if (request.mode === "navigate") {
    event.respondWith(
      networkFirst(request, SHELL_CACHE, "/mst/index.html").catch(
        () => new Response("Trang đang ngoại tuyến và chưa có bản lưu.", { status: 503 })
      )
    );
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE).catch(() => fetch(request)));
    return;
  }

  if (/^\/mst\//.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const hit = await cache.match(request);
        const network = fetch(request)
          .then((res) => {
            if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })()
    );
  }
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") self.skipWaiting();
});
