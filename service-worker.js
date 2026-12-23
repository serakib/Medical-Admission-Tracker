/* Medical Admission Tracker service worker.
 * Cache the complete same-origin app shell once, serve it immediately on return,
 * and refresh cached files silently while the app is open.
 * Firebase, Apps Script, Worker APIs and POST requests remain network-only.
 */
const CACHE_PREFIX = 'mat-pwa-';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v54';
const DATA_CACHE = CACHE_PREFIX + 'data-v9';
const CORE_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './legal.html',
  './manifest.webmanifest',
  './public/assets/favicon.svg',
  './public/assets/pwa-icon.svg',
  './css/style.css',
  './css/local-icons.css',
  './css/site-feedback.css',
  './data/questions.json',
  './data/du-ka-questions.json',
  './data/question-bank-info.json',
  './preparation/',
  './preparation/question-bank/',
  './preparation/practice/',
  './preparation/syllabus/',
  './preparation/medical-information/',
  './preparation/admission/medical/',
  './preparation/admission/dhaka-university/a-unit/',
  './exams/',
  './exams/model-tests/',
  './exams/previous-year-questions/',
  './community/',
  './community/discussions/',
  './community/refer-earn/',
  './community/leaderboard/',
  './community/notifications/',
  './more/',
  './more/exchange/',
  './more/rewards/',
  './more/redemption-center/',
  './more/feedback/',
  './more/contact/',
  './more/admin-management/',
];
const STATIC_FILE_RE = /\.(?:m?js|css|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|avif)$/i;
const DATA_FILE_RE = /\/data\/(?:questions|du-ka-questions|question-bank-info)\.json$/i;

function isQuestionData(url) {
  return DATA_FILE_RE.test(new URL(url, self.registration.scope).pathname);
}

function canonicalDataRequest(input) {
  const url = new URL(input.url || input, self.registration.scope);
  url.search = '';
  url.hash = '';
  return new Request(url.href, { method: 'GET', credentials: 'same-origin' });
}

function canonicalNavigationRequest(request) {
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  return new Request(url.href, { method: 'GET', credentials: 'same-origin' });
}

async function addDiscoveredAsset(value, baseUrl, assets, cssQueue) {
  try {
    const url = new URL(value, baseUrl);
    // Fragments identify in-document SVG symbols, not separate network assets.
    url.hash = '';
    const isAppDocument = /\.html?$/i.test(url.pathname) ||
      url.pathname.endsWith('/') ||
      url.href === new URL('./', self.registration.scope).href;
    if (url.origin !== self.location.origin || (!STATIC_FILE_RE.test(url.pathname) && !isAppDocument)) return;
    if (assets.has(url.href)) return;
    assets.add(url.href);
    if (/\.css$/i.test(url.pathname)) cssQueue.push(url.href);
  } catch (_) {}
}

async function discoverAppAssets() {
  const assets = new Set();
  const cssQueue = [];
  const scopeUrl = self.registration.scope;
  const indexUrl = new URL('./index.html', scopeUrl).href;

  for (const asset of CORE_ASSETS) {
    await addDiscoveredAsset(asset, scopeUrl, assets, cssQueue);
  }

  try {
    const response = await fetch(indexUrl, { cache: 'reload' });
    if (response.ok) {
      const html = await response.text();
      for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
        await addDiscoveredAsset(match[1], scopeUrl, assets, cssQueue);
      }
    }
  } catch (_) {}

  // Include local images/fonts imported by CSS as part of the first shell cache.
  const inspectedCss = new Set();
  while (cssQueue.length) {
    const cssUrl = cssQueue.shift();
    if (inspectedCss.has(cssUrl)) continue;
    inspectedCss.add(cssUrl);
    try {
      const response = await fetch(cssUrl, { cache: 'reload' });
      if (!response.ok) continue;
      const css = await response.text();
      for (const match of css.matchAll(/url\(\s*["']?([^"'\)]+)["']?\s*\)/gi)) {
        await addDiscoveredAsset(match[1].trim(), cssUrl, assets, cssQueue);
      }
      for (const match of css.matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']\s*\)?/gi)) {
        await addDiscoveredAsset(match[1].trim(), cssUrl, assets, cssQueue);
      }
    } catch (_) {}
  }

  return [...assets];
}

async function fetchAndStore(cache, request, cacheKey, cacheMode = 'reload') {
  const response = await fetch(request, { cache: cacheMode });
  if (response.ok && response.type !== 'opaque') {
    await cache.put(cacheKey, response.clone());
  }
  return response;
}

async function refreshCachedEntry(cache, request, cacheKey = request) {
  try {
    await fetchAndStore(cache, request, cacheKey, 'reload');
  } catch (_) {
    // Keep the last known-good cached response when the network is unavailable.
  }
}

async function refreshAllCachedAssets() {
  // Re-read the current HTML/CSS references so newly deployed assets are prefetched too.
  const assets = await discoverAppAssets();
  const shellCache = await caches.open(SHELL_CACHE);
  const dataCache = await caches.open(DATA_CACHE);
  const jobs = assets.map(asset => async () => {
    const isData = isQuestionData(asset);
    const cache = isData ? dataCache : shellCache;
    const cacheKey = isData ? canonicalDataRequest(asset) : asset;
    await refreshCachedEntry(cache, asset, cacheKey);
  });

  // Keep background network pressure controlled; a failed file keeps its old cache.
  const concurrency = 4;
  for (let index = 0; index < jobs.length; index += concurrency) {
    await Promise.allSettled(jobs.slice(index, index + concurrency).map(job => job()));
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shellCache = await caches.open(SHELL_CACHE);
    const dataCache = await caches.open(DATA_CACHE);
    const assets = await discoverAppAssets();

    // Pre-cache the interface and its local dependencies before activating this worker.
    const jobs = assets.map(asset => async () => {
      try {
        const isData = isQuestionData(asset);
        const targetCache = isData ? dataCache : shellCache;
        const cacheKey = isData ? canonicalDataRequest(asset) : asset;
        const response = await fetch(asset, { cache: 'reload' });
        if (response.ok && response.type !== 'opaque') await targetCache.put(cacheKey, response);
      } catch (_) {}
    });
    const concurrency = 6;
    for (let index = 0; index < jobs.length; index += concurrency) {
      await Promise.allSettled(jobs.slice(index, index + concurrency).map(job => job()));
    }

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

self.addEventListener('message', event => {
  if (event.data?.type === 'MAT_REFRESH_APP_CACHE') {
    event.waitUntil(refreshAllCachedAssets());
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cacheKey = canonicalNavigationRequest(request);
      const appRootUrl = new URL('./', self.registration.scope);
      const requestedUrl = new URL(request.url);
      const isAppRoot = requestedUrl.pathname === appRootUrl.pathname ||
        requestedUrl.pathname === new URL('./index.html', self.registration.scope).pathname;
      const isOfflineDocument = requestedUrl.pathname === new URL('./offline.html', self.registration.scope).pathname;
      // Keep the dedicated offline entry fresh whenever the network is available.
      // If the network is unavailable, fall back to the last cached offline shell.
      if (isOfflineDocument) {
        try {
          return await fetchAndStore(cache, request, cacheKey, 'no-cache');
        } catch (_) {
          const offlineCached = await cache.match(request) || await cache.match(request, { ignoreSearch: true });
          return offlineCached || new Response('Offline page is not available in this cache yet. Open the main website online once.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      }
      // Never substitute the main app shell for a real route such as /login/.
      // Doing so prevents same-origin Firebase login pages from loading for PWA users.
      // Network-first for document navigations: never let a stale or damaged
      // cached HTML response block a page that is available on the live site.
      try {
        return await fetchAndStore(cache, request, cacheKey, 'no-cache');
      } catch (_) {
        const cached = await cache.match(cacheKey) ||
          await cache.match(request) ||
          await cache.match(request, { ignoreSearch: true });
        const appShell = isAppRoot
          ? await cache.match(new URL('./index.html', self.registration.scope).href)
          : null;
        return cached || appShell ||
          (await cache.match(new URL('./offline.html', self.registration.scope).href)) ||
          new Response('This page is not available offline. Connect to the internet and try again.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  if (isQuestionData(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const cacheKey = canonicalDataRequest(request);
      const forceRefresh = request.headers.get('X-MAT-Background-Refresh') === '1';

      if (forceRefresh) {
        try {
          return await fetchAndStore(cache, request, cacheKey, 'no-store');
        } catch (_) {
          return (await cache.match(cacheKey)) || new Response(
            'Question Bank is not available offline yet. Connect to the internet and reopen the website.',
            { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
          );
        }
      }

      const cached = await cache.match(cacheKey) || await cache.match(request, { ignoreSearch: true });
      if (cached) {
        void refreshCachedEntry(cache, request, cacheKey);
        return cached;
      }

      try {
        return await fetchAndStore(cache, request, cacheKey, 'no-store');
      } catch (_) {
        return new Response(
          'প্রশ্নব্যাংক offline cache-এ নেই। ইন্টারনেট চালু করে ওয়েবসাইটটি আবার খুলুন।',
          { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  if (!STATIC_FILE_RE.test(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const isNavigationDocument = /\.html?$/i.test(url.pathname);
    const cacheKey = request;
    const cached = await cache.match(request) || await cache.match(request, { ignoreSearch: true });
    if (cached) {
      void refreshCachedEntry(cache, request, cacheKey);
      return cached;
    }

    try {
      return await fetchAndStore(cache, request, cacheKey, isNavigationDocument ? 'no-cache' : 'default');
    } catch (_) {
      return new Response('This file is not available offline yet. Connect to the internet and open the main website once.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
