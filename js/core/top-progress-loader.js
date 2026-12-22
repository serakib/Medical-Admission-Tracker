(function (window, document) {
  'use strict';
  if (window.MATProgress) return;

  var bar, timer, finishTimer, delayedStart, progress = 0, active = 0, startedAt = 0;
  var MIN_VISIBLE_MS = 180;
  var SHOW_AFTER_MS = 180;

  function mount() {
    if (bar) return;
    var host = document.createElement('div');
    host.id = 'mat-top-progress';
    host.setAttribute('role', 'progressbar');
    host.setAttribute('aria-label', 'Page loading');
    host.setAttribute('aria-valuemin', '0');
    host.setAttribute('aria-valuemax', '100');
    host.setAttribute('aria-valuenow', '0');
    host.innerHTML = '<span></span>';
    var style = document.createElement('style');
    style.textContent = [
      '#mat-top-progress{position:fixed;top:0;left:0;width:100%;height:3px;z-index:2147483647;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .16s ease,visibility .16s ease}',
      '#mat-top-progress.is-active{opacity:1;visibility:visible}',
      '#mat-top-progress span{display:block;width:0;height:100%;background:linear-gradient(90deg,#0ea5e9 0%,#2563eb 55%,#60a5fa 100%);box-shadow:0 0 9px rgba(37,99,235,.42);border-radius:0 3px 3px 0;transition:width .24s cubic-bezier(.2,.75,.25,1)}',
      '@media(prefers-reduced-motion:reduce){#mat-top-progress,#mat-top-progress span{transition:none}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
    (document.body || document.documentElement).appendChild(host);
    bar = host;
  }

  function setProgress(value) {
    if (!bar) mount();
    progress = Math.max(progress, Math.min(100, value));
    var fill = bar.firstElementChild;
    if (fill) fill.style.width = progress + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(progress)));
  }

  function show() {
    mount();
    clearTimeout(finishTimer);
    if (bar.classList.contains('is-active')) return;
    startedAt = Date.now();
    progress = 0;
    bar.classList.add('is-active');
    setProgress(8);
    clearInterval(timer);
    timer = setInterval(function () {
      if (progress < 88) setProgress(progress + Math.max(1, (88 - progress) * 0.085));
    }, 260);
  }

  function start() {
    active++;
    clearTimeout(finishTimer);
    if (bar && bar.classList.contains('is-active')) return;
    if (delayedStart) return;
    delayedStart = setTimeout(function () { delayedStart = null; if (active > 0) show(); }, SHOW_AFTER_MS);
  }

  function finish() {
    if (active > 0) active--;
    if (active > 0) return;
    clearTimeout(delayedStart);
    delayedStart = null;
    if (!bar || !bar.classList.contains('is-active')) return;
    clearInterval(timer);
    var wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - startedAt));
    finishTimer = setTimeout(function () {
      setProgress(100);
      finishTimer = setTimeout(function () {
        if (bar) bar.classList.remove('is-active');
        progress = 0;
      }, 190);
    }, wait);
  }

  function isEligibleLink(link, event) {
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    if (link.hasAttribute('download') || link.target === '_blank' ||
        link.hasAttribute('data-no-progress') || link.getAttribute('aria-disabled') === 'true') return false;
    var raw = link.getAttribute('href');
    if (!raw || raw.charAt(0) === '#' || /^(mailto:|tel:|javascript:)/i.test(raw)) return false;
    try {
      var target = new URL(raw, window.location.href);
      return target.origin === window.location.origin &&
        (target.pathname !== window.location.pathname || target.search !== window.location.search);
    } catch (_) { return false; }
  }

  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (isEligibleLink(link, event)) start();
  }, true);

  window.addEventListener('pagehide', finish, { once: true });
  window.addEventListener('pageshow', function () { finish(); });
  window.addEventListener('load', finish, { once: true });

  window.MATProgress = Object.freeze({ start: start, finish: finish });
  if (document.readyState === 'complete') return;
  start();
})(window, document);
