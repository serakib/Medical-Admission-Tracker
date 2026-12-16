/* Medical Admission Pro service worker.
 * Only same-origin static files and the public question bank are cached.
 * Authentication, Firebase, Apps Script and all POST requests always use the network.
 */
const CACHE_PREFIX = 'mat-pwa-';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v6';
const DATA_CACHE = CACHE_PREFIX + 'data-v3';
const STATIC_FILE_RE = /\.(?:m?js|css|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|avif)$/i;
const CORE_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './public/assets/favicon.svg',
  './public/assets/pwa-icon.svg',
  './js/features/offline-study.js'
];
const DATA_ASSETS = [
  './data/questions.json',
  './data/question-bank-info.json'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const dataCache = await caches.open(DATA_CACHE);
    await cache.addAll(CORE_ASSETS);
    // Question data belongs in DATA_CACHE; the fetch handler reads from this cache.
    // A new cache version also discards any stale or incompatible question payload.
    await Promise.allSettled(DATA_ASSETS.map(asset => dataCache.add(asset)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) &&
      key !== SHELL_CACHE && key !== DATA_CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch (_) {
        return (await caches.match(request)) ||
          (await caches.match('./offline.html')) ||
          new Response('অফলাইন পৃষ্ঠা পাওয়া যায়নি। আগে একবার ইন্টারনেটসহ ওয়েবসাইট খুলুন।', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  const isQuestionData = url.pathname.endsWith('/data/questions.json') ||
    url.pathname.endsWith('/data/question-bank-info.json');

  if (isQuestionData) {
    const cacheKey = new Request(new URL(url.pathname, self.location.origin).href);
    const cachePromise = caches.open(DATA_CACHE);
    const refreshCacheMode = request.cache === 'reload' ? 'reload' : 'no-cache';
    const refreshPromise = cachePromise.then(cache =>
      fetch(new Request(request, { cache: refreshCacheMode })).then(async response => {
        if (response.ok) await cache.put(cacheKey, response.clone());
        return response;
      })
    );

    // Extend the fetch event while the background refresh updates the cache.
    // This is registered synchronously, before any awaited cache lookup.
    event.waitUntil(refreshPromise.then(() => undefined).catch(() => undefined));

    event.respondWith((async () => {
      const cache = await cachePromise;
      const cached = await cache.match(cacheKey);

      // Normal startup gets an instant cached response. Explicit Refresh uses
      // cache: 'reload' and waits for the newest network response instead.
      if (cached && request.cache !== 'reload') return cached;

      try {
        return await refreshPromise;
      } catch (_) {
        return cached || new Response('প্রশ্নব্যাংক offline cache-এ নেই। ইন্টারনেট চালু করে ওয়েবসাইটটি আবার খুলুন।', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Versioned static assets are immutable by URL. Cache hits return immediately;
  // changing the ?v= value on deployment automatically selects the new asset.
  if (STATIC_FILE_RE.test(url.pathname) && url.searchParams.has('v')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response.ok && response.type !== 'opaque') {
          await cache.put(request, response.clone());
        }
        return response;
      } catch (_) {
        return new Response('এই versioned ফাইলটি offline cache-এ নেই। ইন্টারনেট চালু করে ওয়েবসাইটটি আবার খুলুন।', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Cache-first for same-origin static assets; never intercept external APIs.
  event.respondWith((async () => {
    const shouldRevalidate =
      request.destination === 'script' ||
      request.destination === 'style';

    if (shouldRevalidate) {
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch (_) {
        return (await caches.match(request)) ||
          new Response('অফলাইন পৃষ্ঠা পাওয়া যায়নি।', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    }

    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && (request.destination === 'script' || request.destination === 'style')) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    } else if (response.ok && (request.destination === 'image' ||
        request.destination === 'font')) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
