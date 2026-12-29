const CACHE_NAME = 'tarmac-pwa-v1';
const APP_SHELL = [
  '/',
  '/citizen',
  '/contractor',
  '/manifest.json',
  '/icons/tarmac-192.png',
  '/icons/tarmac-512.png',
  '/images/bengaluru-aerial.jpg',
  '/images/citizen-street-camera.jpg',
  '/images/citizen-warranty-camera.jpg',
];

const STATIC_EXT = /\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?)$/i;

function isCacheableAsset(url) {
  return (
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/') &&
    (url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/images/') ||
      url.pathname === '/manifest.json' ||
      STATIC_EXT.test(url.pathname))
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(APP_SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_CITIZEN_ASSETS' || !Array.isArray(event.data.assets)) return;
  const assets = [...new Set(event.data.assets)]
    .map((value) => {
      try {
        return new URL(value);
      } catch {
        return null;
      }
    })
    .filter((url) => url && isCacheableAsset(url));

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.allSettled(assets.map((url) => cache.add(url.href))))
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) await cache.put('/', response.clone());
          return response;
        } catch {
          return (await cache.match(request)) ?? (await cache.match('/')) ?? Response.error();
        }
      })
    );
    return;
  }

  if (isCacheableAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })
    );
  }
});
