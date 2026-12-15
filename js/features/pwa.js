(() => {
  'use strict';
  const CACHE_REFRESH_INTERVAL = 10 * 60 * 1000;
  let installPrompt = null;
  let lastCacheRefreshAt = Date.now();
  let cacheRefreshInProgress = false;

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    window.dispatchEvent(new Event('mat:pwa-install-available'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new Event('mat:pwa-installed'));
  });

  window.MATInstallPWA = async () => {
    if (!installPrompt) return false;
    installPrompt.prompt();
    const result = await installPrompt.userChoice;
    installPrompt = null;
    return result?.outcome === 'accepted';
  };
  window.MATCanInstallPWA = () => Boolean(installPrompt);

  async function refreshCachedAppSilently(force = false) {
    if (cacheRefreshInProgress || document.hidden || navigator.onLine === false) return;
    if (!force && Date.now() - lastCacheRefreshAt < CACHE_REFRESH_INTERVAL) return;

    cacheRefreshInProgress = true;
    try {
      const registration = await navigator.serviceWorker.ready;
      const worker = navigator.serviceWorker.controller || registration.active;
      if (!worker) return;
      lastCacheRefreshAt = Date.now();
      worker.postMessage({ type: 'MAT_REFRESH_APP_CACHE' });
    } catch (_) {
      // A cache refresh must never interrupt the interface.
    } finally {
      cacheRefreshInProgress = false;
    }
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js', { scope: './' })
        .then(registration => {
          console.info('[PWA] Service worker ready:', registration.scope);
          registration.update().catch(() => {});
        })
        .catch(error => console.warn('[PWA] Service worker registration failed:', error));

      // Refresh cached HTML, CSS, JS, images and local data every ten minutes
      // while the page is visible. New files apply on the next page entry.
      window.setInterval(() => refreshCachedAppSilently(), 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshCachedAppSilently();
      });
      window.addEventListener('online', () => refreshCachedAppSilently());
    }, { once: true });
  }
})();
