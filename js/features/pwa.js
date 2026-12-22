(() => {
  'use strict';
  const CACHE_REFRESH_INTERVAL = 10 * 60 * 1000;
  let installPrompt = null;
  let lastCacheRefreshAt = Date.now();
  let cacheRefreshInProgress = false;
  const INSTALL_DISMISSED_KEY = 'mat-pwa-install-completed-v1';

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    window.dispatchEvent(new Event('mat:pwa-install-available'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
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

  // Dashboard install card: use the browser's native install prompt when available.
  function initInstallCard() {
    const card = document.getElementById('mat-pwa-install-card');
    const button = document.getElementById('mat-pwa-install-button');
    const status = document.getElementById('mat-pwa-install-status');
    const help = document.getElementById('mat-pwa-install-help');
    if (!card || !button || button.dataset.ready === '1') return;
    // Keep the fixed prompt attached to body so dashboard layout/scroll containers
    // cannot turn it into an in-flow card or clip it while scrolling.
    if (card.parentElement !== document.body) document.body.appendChild(card);
    button.dataset.ready = '1';

    const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    function installWasCompleted() {
      try { return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1'; } catch (_) { return false; }
    }

    function syncInstallState() {
      if (isStandalone() || installWasCompleted()) {
        card.hidden = true;
        return;
      }
      card.hidden = false;
      if (installPrompt) {
        button.hidden = false;
        button.querySelector('span').textContent = 'Install App';
        status.textContent = 'এক ট্যাপে ইনস্টল করুন';
      } else {
        button.hidden = false;
        button.querySelector('span').textContent = isIOS ? 'কীভাবে Install করবেন' : 'Install নির্দেশনা';
        status.textContent = isIOS ? 'Safari থেকে Add to Home Screen' : 'আপনার ব্রাউজারের মেনু থেকে Install / Add to Home screen';
      }
    }

    button.addEventListener('click', async () => {
      if (installPrompt) {
        button.disabled = true;
        const accepted = await window.MATInstallPWA();
        button.disabled = false;
        if (accepted) {
          try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
          card.hidden = true;
          status.textContent = 'ইনস্টল সম্পন্ন হলে অ্যাপটি হোম স্ক্রিনে পাবেন।';
        } else {
          status.textContent = 'ইনস্টল বাতিল হয়েছে। চাইলে পরে আবার চেষ্টা করুন।';
        }
        syncInstallState();
        return;
      }

      if (isIOS) {
        help.textContent = 'iPhone / iPad: Safari-তে Share বাটনে চাপুন, তারপর Add to Home Screen নির্বাচন করুন।';
      } else {
        help.textContent = 'Chrome / Edge: address bar-এর Install icon বা browser menu খুলে Install app / Add to Home screen নির্বাচন করুন।';
      }
      status.textContent = 'ব্রাউজারভেদে ইনস্টল অপশন আলাদা হতে পারে।';
    });

    window.addEventListener('mat:pwa-install-available', syncInstallState);
    window.addEventListener('mat:pwa-installed', () => {
      card.hidden = true;
    });
    window.matchMedia('(display-mode: standalone)').addEventListener?.('change', syncInstallState);
    syncInstallState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInstallCard, { once: true });
  } else {
    initInstallCard();
  }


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
