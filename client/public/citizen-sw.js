const cacheName = 'tarmac-citizen-shell-v1';
const shell = '/citizen';
const cameraAssets = ['/images/citizen-street-camera.jpg', '/images/citizen-warranty-camera.jpg'];
const safeAsset = (url) => url.origin === self.location.origin && (url.pathname.startsWith('/assets/') || cameraAssets.includes(url.pathname));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([shell, ...cameraAssets])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_CITIZEN_ASSETS' || !Array.isArray(event.data.assets)) return;
  const assets = [...new Set(event.data.assets)].map(asUrl)
    .filter((url) => url && safeAsset(url));
  event.waitUntil(caches.open(cacheName).then((cache) => Promise.allSettled(assets.map((url) => cache.add(url.href)))));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && url.pathname.replace(/\/$/, '') === shell) {
    event.respondWith(caches.open(cacheName).then(async (cache) => {
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(shell, response.clone());
        return response;
      } catch {
        return await cache.match(shell) ?? Response.error();
      }
    }));
  } else if (safeAsset(url)) {
    event.respondWith(caches.open(cacheName).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    }));
  }
});

function asUrl(value) {
  try { return new URL(value); } catch { return null; }
}
