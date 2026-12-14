/* Medical Admission Tracker service worker.
 * Pre-cache the main page's same-origin dependencies and keep caching static
 * assets as they are used, so offline.html can run the full website shell.
 * Firebase, Apps Script, Worker APIs and POST requests remain network-only.
 */
const CACHE_PREFIX = 'mat-pwa-';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v5';
const DATA_CACHE = CACHE_PREFIX + 'data-v1';
const CORE_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './public/assets/favicon.svg',
  './public/assets/pwa-icon.svg',
  './css/style.css',
  './css/local-icons.css',
  './css/site-feedback.css',
  './data/questions.json',
  './data/question-bank-info.json'
];
const STATIC_FILE_RE = /\.(?:m?js|css|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|avif)$/i;

async function discoverAppAssets() {
  const assets = new Set(CORE_ASSETS.map(asset => new URL(asset, self.registration.scope).href));
  const indexUrl = new URL('./index.html', self.registration.scope).href;
  try {
    const response = await fetch(indexUrl, { cache: 'reload' });
    if (response.ok) {
      const html = await response.text();
      for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
        try {
          const url = new URL(match[1], self.registration.scope);
          if (url.origin === self.location.origin && STATIC_FILE_RE.test(url.pathname)) {
            assets.add(url.href);
          }
        } catch (_) {}
      }
    }
  } catch (_) {}
  return [...assets];
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const assets = await discoverAppAssets();
    await Promise.allSettled(assets.map(async asset => {
      try {
        const response = await fetch(asset, { cache: 'reload' });
        if (response.ok && response.type !== 'opaque') await cache.put(asset, response);
      } catch (_) {}
    }));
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
          (await caches.match(new URL('./index.html', self.registration.scope).href)) ||
          (await caches.match(new URL('./offline.html', self.registration.scope).href)) ||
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
    event.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (_) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        return new Response('প্রশ্নব্যাংক offline cache-এ নেই। ইন্টারনেট চালু করে ওয়েবসাইটটি আবার খুলুন।', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (!STATIC_FILE_RE.test(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const isCode = /\.(?:m?js|css)$/i.test(url.pathname);
    try {
      const response = await fetch(request, isCode ? { cache: 'no-cache' } : {});
      if (response.ok && response.type !== 'opaque') {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (_) {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      return new Response('এই ফাইলটি offline cache-এ নেই। ইন্টারনেট চালু করে মূল ওয়েবসাইটটি একবার খুলুন।', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
