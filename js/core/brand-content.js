(function () {
  'use strict';
  var root = document.querySelector('[data-mat-brand-content]');
  if (!root) return;
  var base = root.getAttribute('data-config-base') || '../';
  function bn(value) { return Number(value || 0).toLocaleString('bn-BD'); }
  function renderFeatures(items) {
    var list = root.querySelector('[data-brand-features]');
    if (!list || !Array.isArray(items)) return;
    list.replaceChildren();
    items.forEach(function (item) {
      var li = document.createElement('li');
      var icon = document.createElement('span');
      icon.className = 'benefit-icon';
      var i = document.createElement('i');
      i.className = 'fa-solid ' + String(item.icon || 'fa-circle-check');
      icon.appendChild(i);
      var label = document.createElement('span');
      label.textContent = item.text || '';
      li.append(icon, label);
      list.appendChild(li);
    });
  }
  function renderStats(stats, counts) {
    var host = root.querySelector('[data-brand-stats]');
    if (!host || !Array.isArray(stats)) return;
    host.replaceChildren();
    stats.forEach(function (stat) {
      var value = stat.source === 'questions-json-total' ? counts.totalQuestions :
        stat.source === 'questions-json-year-tagged' ? counts.yearTaggedQuestions : stat.value;
      var card = document.createElement('div');
      card.className = 'brand-stat';
      var strong = document.createElement('strong');
      strong.textContent = stat.source === 'site-config' ? (value || '') : bn(value);
      var label = document.createElement('span');
      label.textContent = stat.label || '';
      card.append(strong, label);
      host.appendChild(card);
    });
  }
  fetch(base + 'config/brand-content.json', { cache: 'no-cache' })
    .then(function (response) { if (!response.ok) throw new Error('Brand config unavailable'); return response.json(); })
    .then(function (config) {
      var name = root.querySelector('[data-brand-name]');
      var tagline = root.querySelector('[data-brand-tagline]');
      var headline = root.querySelector('[data-brand-headline]');
      var footer = root.querySelector('[data-brand-footer]');
      if (name) name.textContent = config.brandName || 'Medical Admission Tracker';
      if (tagline) tagline.textContent = config.tagline || '';
      if (headline) headline.innerHTML = config.headline || '';
      if (footer) footer.textContent = String(config.copyright || '© {year} Medical Admission Tracker').replace('{year}', new Date().getFullYear());
      renderFeatures(config.features || []);
      var stats = config.stats || [];
      renderStats(stats, {});
      fetch(base + 'data/questions.json', { cache: 'no-cache' })
        .then(function (response) { if (!response.ok) throw new Error('Question data unavailable'); return response.json(); })
        .then(function (questions) {
          var rows = Array.isArray(questions) ? questions : [];
          var yearTagged = rows.filter(function (q) { return String(q.year || '').trim() !== ''; }).length;
          renderStats(stats, { totalQuestions: rows.length, yearTaggedQuestions: yearTagged });
        })
        .catch(function (error) { console.warn('[MAT brand stats]', error); });
    })
    .catch(function (error) { console.warn('[MAT brand content]', error); });
})();
