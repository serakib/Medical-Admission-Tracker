(function () {
  'use strict';

  if (window.__matScrollRevealInstalled) return;
  window.__matScrollRevealInstalled = true;

  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || !('IntersectionObserver' in window)) return;

  var selector = [
    ':scope > div:not(#question-bank-list):not(#previous-browser):not(#review-list-container)',
    '.section-hero',
    '.profile-hero',
    '.profile-stat-card',
    '.profile-panel',
    '.bank-card',
    '.podium-card',
    '#previous-year-list > button',
    '#previous-question-list > article',
    '.mat-dashboard-section',
    '.mat-dashboard-stat',
    '.mat-dashboard-mode-card',
    '.mat-dashboard-subject'
  ].join(',');
  var observed = new WeakSet();
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var element = entry.target;
      element.classList.add('mat-scroll-revealed');
      observer.unobserve(element);
    });
  }, {
    root: null,
    rootMargin: '0px 0px -8% 0px',
    threshold: 0.08
  });

  function scan() {
    if (document.body && document.body.classList.contains('exam-active')) return;
    var views = document.querySelectorAll('main .view-section:not(.hidden)');
    views.forEach(function (view) {
      if (view.id === 'view-exam') return;
      var reviewList = view.querySelector('#review-list-container');
      if (reviewList) {
        reviewList.classList.remove('mat-scroll-reveal', 'mat-scroll-revealed');
        reviewList.style.removeProperty('--mat-reveal-delay');
      }
      var targets;
      try {
        targets = view.querySelectorAll(selector);
      } catch (error) {
        return;
      }
      Array.prototype.forEach.call(targets, function (element) {
        if (observed.has(element) || element.closest('.hidden, [hidden]')) return;
        var dashboardAction = view.id === 'view-home' &&
          element.matches('.mat-dashboard-mode-card, .mat-dashboard-subject');
        if (element.matches('script, style, template, input, button, a, form, [role="dialog"]') && !dashboardAction) return;
        if (element.closest('#view-exam')) return;

        observed.add(element);
        var siblings = element.parentElement ? element.parentElement.children : [];
        var position = Array.prototype.indexOf.call(siblings, element);
        element.style.setProperty('--mat-reveal-delay', Math.min(Math.max(position, 0), 5) * 65 + 'ms');
        element.classList.add('mat-scroll-reveal');
        observer.observe(element);
      });
    });
  }

  var scanQueued = false;
  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    window.requestAnimationFrame(function () {
      scanQueued = false;
      scan();
    });
  }

  function start() {
    scan();
    var main = document.querySelector('main');
    if (!main || !('MutationObserver' in window)) return;
    var mutations = new MutationObserver(function (records) {
      var relevant = records.some(function (record) {
        if (record.type === 'attributes') {
          return !record.target.classList.contains('mat-scroll-reveal') &&
            !record.target.classList.contains('mat-scroll-revealed');
        }
        return record.addedNodes && record.addedNodes.length > 0;
      });
      if (relevant) queueScan();
    });
    mutations.observe(main, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class']
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();