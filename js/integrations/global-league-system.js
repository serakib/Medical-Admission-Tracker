/* Medical Admission Tracker — Firebase identity + Supabase data adapter.
 * New profiles, exam rewards, ranks and leaderboard records are stored in Supabase.
 */

// Capture the page entry before waiting for app/auth initialization.
var MED_VISITOR_PAGE_ENTRY_AT = Date.now();
(function waitForMedicalApp() {
  'use strict';
  var app = window.app;
  if (!app) {
    window.addEventListener('medical-app-instance-ready', waitForMedicalApp, { once: true });
    return;
  }
  if (app.__medicalSheetsAdapter) return;
  app.__medicalSheetsAdapter = true;

  var STUDENT_AVATAR_CHOICES = Array.from({length:24}, function (_, i) {
    return window.MedAvatarCreator.render(window.MedAvatarCreator.defaultConfig('student-preset-' + i));
  });
  // This public, stable user ID only selects a deterministic visual avatar.
  // It never creates or protects credentials, session tokens, reward IDs, or permissions.
  // codeql[js/insecure-randomness]
  function defaultStudentAvatarForUser(userId) {
    return window.MedAvatarCreator.render(window.MedAvatarCreator.defaultConfig(userId || 'guest'));
  }
  var DEFAULT_STUDENT_AVATAR = defaultStudentAvatarForUser('student');
  function avatarHasDefaultMarker(value) { return /#mat-default-avatar$/i.test(String(value || '')); }
  function avatarHasCustomMarker(value) { return /#mat-custom-avatar$/i.test(String(value || '')); }
  function stripAvatarDefaultMarker(value) { return String(value || '').replace(/#mat-(?:default|custom)-avatar$/i, ''); }
  function avatarIdForRow(row) { return String(row && (row.userId || row.uid || row.playerId || row.id || row.name) || 'guest'); }
  var friendDirectoryRows = [];
  var friendDirectoryLoadPromise = null;
  var friendDirectorySearchSequence = 0;
  var friendDirectorySearchTimer = null;
  var RANKS = [
    'Bronze V','Bronze IV','Bronze III','Bronze II','Bronze I',
    'Silver V','Silver IV','Silver III','Silver II','Silver I',
    'Gold V','Gold IV','Gold III','Gold II','Gold I',
    'Platinum V','Platinum IV','Platinum III','Platinum II','Platinum I',
    'Emerald V','Emerald IV','Emerald III','Emerald II','Emerald I',
    'Diamond V','Diamond IV','Diamond III','Diamond II','Diamond I',
    'Master V','Master IV','Master III','Master II','Master I',
    'Grandmaster V','Grandmaster IV','Grandmaster III','Grandmaster II','Grandmaster I',
    'Legend V','Legend IV','Legend III','Legend II','Legend I',
    'Mythic V','Mythic IV','Mythic III','Mythic II','Mythic I',
    'Immortal'
  ];
  var PERIOD_KEY = 'med_sheet_leaderboard_period_v1';
  var GUEST_TOKEN_KEY = 'med_sheet_guest_token_v1';
  var GUEST_ID_KEY = 'med_sheet_guest_id_v1';
  var GUEST_VAULT_KEY = 'med_sheet_saved_guest_accounts_v1';
  var CACHE_KEY = 'med_sheet_leaderboard_cache_v1';
  var leaderboardCacheMemory = Object.create(null);
  var QUEUE_KEY = 'med_sheet_exam_pending_v1';
  var REWARD_KEY = 'med_sheet_exam_rewards_v1';
  var SELECTED_RANK_KEY = 'med_sheet_selected_rank_v1_';
  var API_URL = function () { return String(window.MED_LEADERBOARD_API_URL || '').trim(); };
  var selectedPeriod = readPeriod();
  var selectedRank = '';
  var rawRows = [];
  var currentProfile = null;
  var profileMirrorPromise = Promise.resolve();
  var identityPromise = null;
  var loadSequence = 0;
  var suppressRankClickUntil = 0;
  var rankSelectionTouched = false;

  function normalizePeriod(value) {
    if (value === 'all-time') return 'monthly';
    return value === 'monthly' || value === 'weekly' || value === 'friends' ? value : '';
  }
  function readPeriod() {
    // Keep this browser tab's selected period across a full page refresh.
    try {
      var sessionSaved = normalizePeriod(sessionStorage.getItem(PERIOD_KEY));
      if (sessionSaved) return sessionSaved;
    } catch (_) {}
    try {
      var saved = normalizePeriod(localStorage.getItem(PERIOD_KEY));
      if (saved) {
        try { sessionStorage.setItem(PERIOD_KEY, saved); } catch (_) {}
        return saved;
      }
    } catch (_) {}
    return 'monthly';
  }
  function savePeriod(value) {
    var period = normalizePeriod(value) || 'monthly';
    try { sessionStorage.setItem(PERIOD_KEY, period); } catch (_) {}
    try { localStorage.setItem(PERIOD_KEY, period); } catch (_) {}
    return period;
  }
  function accountKey() {
    if (typeof app.getLocalIdentityKey === 'function') return app.getLocalIdentityKey();
    if (app.authUser && app.authUser.uid) return String(app.authUser.uid);
    if (getGuestToken() && !readExpiredGuest()) return String(localStorage.getItem(GUEST_ID_KEY) || 'guest');
    return 'visitor';
  }
  function readSelectedRank() {
    try {
      var value = localStorage.getItem(SELECTED_RANK_KEY + accountKey()) || '';
      return RANKS.indexOf(value) >= 0 ? value : '';
    } catch (_) { return ''; }
  }
  function safeText(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max || 120);
  }
  function escapeHtml(value) {
    var input = String(value == null ? '' : value);
    if (typeof app.escapeHtml === 'function') return app.escapeHtml(input);
    return input.replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[ch];
    });
  }
  function premiumNameMarkup(name, enabled, showPreference) {
    var value = String(name == null ? 'Medical Student' : name);
    if (!enabled || showPreference === false) return escapeHtml(value);
    var chars = Array.from(value).map(function (char) {
      return char === ' '
        ? '<span class="gold-char gold-space" aria-hidden="true">&nbsp;</span>'
        : '<span class="gold-char" aria-hidden="true">' + escapeHtml(char) + '</span>';
    }).join('');
    return '<span class="premium-gold-name" aria-label="' + escapeHtml(value) + '">' + chars + '</span>';
  }
  function subscriberNameMarkup(name, enabled, showPreference, isSubscriber) {
    var markup = premiumNameMarkup(name, enabled, showPreference);
    if (!isSubscriber) return markup;
    return markup;
  }
  function roleIdentityBadgeMarkup(row) {
    if (row && row.isAdmin === true) return '<span class="mat-role-name-badge mat-role-admin" title="Administrator" aria-label="Administrator"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i></span>';
    if (row && row.isSubscriber === true) return '<span class="mat-role-name-badge mat-role-subscriber" title="Active subscriber" aria-label="Subscriber"><i class="fa-solid fa-star" aria-hidden="true"></i></span>';
    return '';
  }
  window.MedPremiumName = window.MedPremiumName || {};
  window.MedPremiumName.html = premiumNameMarkup;
  function parseJson(value, fallback) {
    try { var parsed = JSON.parse(value); return parsed == null ? fallback : parsed; }
    catch (_) { return fallback; }
  }
  function profileName() {
    var profile = app.profile || {};
    return safeText(profile.name || profile.displayName ||
      (app.authUser && app.authUser.displayName) ||
      (app.authUser && app.authUser.email ? app.authUser.email.split('@')[0] : '') ||
      (currentProfile && currentProfile.name) || 'Guest Student', 80);
  }
  function profileCollege() { return safeText((app.profile && app.profile.college) || (currentProfile && currentProfile.college) || '', 120); }
  function profileBatch() {
    var profile = app.profile || {};
    return safeText(profile.batch || profile.class || (currentProfile && currentProfile.batch) || '', 40);
  }
  function apiErrorMessage(error) {
    var msg = String(error && error.message || error || 'Unknown error');
    if (/failed to fetch|networkerror|load failed|cors|redirect/i.test(msg)) {
      return 'Backend response browser-এ পড়া যায়নি। Network, CORS এবং Supabase Edge Function availability পরীক্ষা করুন।';
    }
    return msg;
  }
  async function request(payload, options) {
    payload = payload || {};
    options = options || {};
    var actionName = String(payload.action || '').trim().toLowerCase();
    var requestedPeriod = String(payload.period || '').trim().toLowerCase();
    // Every website API request is sent only to Supabase.
    // Unsupported actions return FEATURE_NOT_MIGRATED; never fall back to Apps Script.
    // Legacy Firestore profile reads are isolated to the one-time historical import in app.js.
    var useSupabaseApi = true;
    var endpoint = useSupabaseApi
      ? String(window.MED_SUPABASE_API_URL || '').trim()
      : API_URL();
    if (!endpoint) throw new Error(useSupabaseApi
      ? 'Supabase backend URL is not configured.'
      : 'Medical Sheets API URL is not configured.');
    var method = String(options.method || 'POST').toUpperCase();
    var url = endpoint;
    var init = {
      method: method,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'Accept': 'application/json,text/plain,*/*' }
    };
    var requestController = null;
    var requestTimeout = null;
    if (options.signal) init.signal = options.signal;
    else if (typeof AbortController !== 'undefined') {
      requestController = new AbortController();
      init.signal = requestController.signal;
      var requestTimeoutMs = 12000;
      requestTimeout = setTimeout(function () { requestController.abort(); }, requestTimeoutMs);
    }
    if (method === 'GET') {
      var params = new URLSearchParams();
      params.set('action', String(payload.action || 'health'));
      if (payload.period) params.set('period', String(payload.period));
      if (Array.isArray(payload.userIds) && payload.userIds.length) {
        params.set('ids', Array.from(new Set(payload.userIds.map(function (id) { return String(id || '').trim(); }).filter(Boolean)).values()).join(','));
      }
      if (Array.isArray(payload.includeUserIds) && payload.includeUserIds.length) {
        params.set('includeIds', Array.from(new Set(payload.includeUserIds.map(function (id) { return String(id || '').trim(); }).filter(Boolean)).values()).join(','));
      }
      url += (url.indexOf('?') >= 0 ? '&' : '?') + params.toString();
    } else {
      // text/plain keeps this a simple browser request and avoids an OPTIONS preflight.
      init.headers['Content-Type'] = 'text/plain;charset=utf-8';
      init.body = JSON.stringify(payload);
    }
    var response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      if (requestTimeout) clearTimeout(requestTimeout);
      if (error && error.name === 'AbortError') throw new Error('Server response নিতে সময় শেষ হয়েছে। আবার চেষ্টা করুন।');
      throw new Error(apiErrorMessage(error));
    }
    var body = '';
    try { body = await response.text(); }
    catch (error) {
      if (requestTimeout) clearTimeout(requestTimeout);
      if (error && error.name === 'AbortError') throw new Error('Medical API response নিতে সময় শেষ হয়েছে। আবার চেষ্টা করুন।');
      throw new Error('Medical API response body could not be read.');
    }
    if (requestTimeout) clearTimeout(requestTimeout);
    var data;
    try { data = JSON.parse(body); }
    catch (_) {
      throw new Error((useSupabaseApi ? 'Supabase backend' : 'Medical API') + ' did not return JSON (HTTP ' + response.status + ').');
    }
    if (!response.ok) throw new Error(data.error || data.message || ('Medical API HTTP ' + response.status));
    if (data && data.success === false) throw new Error(data.error || data.message || 'Medical API request failed.');
    return data || {};
  }
  function getGuestToken() {
    try { return String(localStorage.getItem(GUEST_TOKEN_KEY) || '').trim(); }
    catch (_) { return ''; }
  }
  function getSavedGuestAccounts() {
    var list = parseJson(localStorage.getItem(GUEST_VAULT_KEY), []);
    return Array.isArray(list) ? list.filter(function (item) {
      return item && typeof item.token === 'string' && item.token.length > 12;
    }).slice(0, 5) : [];
  }
  function saveGuestVault(list) {
    try { localStorage.setItem(GUEST_VAULT_KEY, JSON.stringify((Array.isArray(list) ? list : []).slice(0, 5))); } catch (_) {}
  }
  function rememberActiveGuest() {
    var token = getGuestToken();
    if (!token) return false;
    var profile = currentProfile || app.profile || {};
    var id = String(localStorage.getItem(GUEST_ID_KEY) || profile.userId || profile.uid || '');
    var list = getSavedGuestAccounts().filter(function (item) { return item.token !== token; });
    list.unshift({
      token: token, userId: id,
      name: safeText(profile.name || profile.displayName || 'Guest Student', 80),
      college: safeText(profile.college || '', 120),
      batch: safeText(profile.batch || '', 40),
      savedAt: Date.now()
    });
    saveGuestVault(list);
    return true;
  }
  async function restoreSavedGuestAccount(index) {
    var list = getSavedGuestAccounts();
    var item = list[Math.max(0, Number(index) || 0)];
    if (!item) throw new Error('আগের Guest account পাওয়া যায়নি।');
    var response;
    try {
      response = await request({ action: 'createGuest', guestToken: item.token });
    } catch (error) {
      var message = String(error && error.message || error || '');
      if (/guest session.*no longer available|guest session.*unavailable|guest.*deleted|guest.*expired|no longer exists/i.test(message)) {
        saveGuestVault(list.filter(function (entry) { return entry.token !== item.token; }));
        throw new Error('এই Guest account-এর validity শেষ হয়েছে বা account delete হয়েছে। নতুন Guest account তৈরি করতে পারেন।');
      }
      throw error;
    }
    if (!response.guestToken || !response.user) throw new Error('Guest account restore করা যায়নি।');
    // The Guest the student just selected becomes the most recently used one.
    list.splice(Math.max(0, Number(index) || 0), 1);
    list.unshift(Object.assign({}, item, { savedAt: Date.now() }));
    saveGuestVault(list);
    try {
      localStorage.setItem(GUEST_TOKEN_KEY, response.guestToken);
      localStorage.setItem(GUEST_ID_KEY, String(response.user.userId || item.userId || ''));
      localStorage.removeItem(GUEST_EXPIRED_KEY);
    } catch (_) {}
    var profile = applyProfile(response.user);
    app.authStateResolved = true;
    closeVisitorAccess();
    updateVisitorAccessUI();
    window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: null, guest: true } }));
    loadLeaderboard(true);
    return profile;
  }
  function logoutGuestAccount() {
    if (!getGuestToken() || String((currentProfile || app.profile || {}).accountType || '').toUpperCase() !== 'GUEST') {
      throw new Error('Active Guest account পাওয়া যায়নি।');
    }
    rememberActiveGuest();
    try {
      localStorage.removeItem(GUEST_TOKEN_KEY);
      localStorage.removeItem(GUEST_ID_KEY);
    } catch (_) {}
    currentProfile = null;
    app.profile = null;
    app.authUser = null;
    app.authStateResolved = true;
    window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: null, guestLoggedOut: true } }));
    return true;
  }
  function rewardCacheKey() { return REWARD_KEY + '_' + accountKey(); }
  function getRewardCache() { return parseJson(localStorage.getItem(rewardCacheKey()), {}) || {}; }
  function saveReward(reward) {
    if (!reward || !reward.attemptId) return reward;
    var cache = getRewardCache();
    cache[String(reward.attemptId)] = reward;
    var keys = Object.keys(cache);
    if (keys.length > 150) keys.slice(0, keys.length - 150).forEach(function (k) { delete cache[k]; });
    try { localStorage.setItem(rewardCacheKey(), JSON.stringify(cache)); } catch (_) {}
    if (typeof window.updateExamRewardDisplay === 'function') window.updateExamRewardDisplay(reward);
    return reward;
  }
  function getSavedReward(attemptId) { return getRewardCache()[String(attemptId || '')] || null; }
  function cacheKeyForPeriod(period) {
    // Use the same stable local account key before and after identity sync.
    // Previously the first read could use "anonymous" while the later write
    // used the server identity, making the saved snapshot appear to be missing.
    // Public Visitor caches are always account-neutral. Never let a stale
    // Guest ID or a previous profile select a private account cache.
    var identity = currentUserId();
    var scope = identity ? identity.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) : 'anonymous';
    var base = CACHE_KEY + '_v3_' + (scope || 'anonymous');
    if (period === 'weekly') return base + '_weekly';
    if (period === 'friends') return base + '_friends';
    return base + '_monthly';
  }
  function getCache(period) {
    var key = cacheKeyForPeriod(period || 'monthly');
    if (Array.isArray(leaderboardCacheMemory[key])) return leaderboardCacheMemory[key];
    var rows = parseJson(localStorage.getItem(key), null);
    // One-time compatibility read for snapshots saved by the previous v2 key scheme.
    // Copy a found snapshot into the stable v3 key so future visits use one location.
    if (!Array.isArray(rows)) {
      // Legacy account caches may be read only for the verified current identity.
      // Visitors may read the public anonymous snapshot, never a former Guest cache.
      var legacyIds = [String(currentUserId() || ''), 'anonymous'];
      for (var i = 0; i < legacyIds.length && !Array.isArray(rows); i++) {
        var legacyScope = legacyIds[i].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) || 'anonymous';
        var suffix = period === 'weekly' ? '_weekly' : (period === 'friends' ? '_friends' : '_monthly');
        var legacyRows = parseJson(localStorage.getItem(CACHE_KEY + '_v2_' + legacyScope + suffix), null);
        if (Array.isArray(legacyRows)) rows = legacyRows;
      }
      if (Array.isArray(rows)) {
        try { localStorage.setItem(key, JSON.stringify(rows)); } catch (_) {}
      }
    }
    var safeRows = Array.isArray(rows) ? rows.filter(function (row) { return row && !row.isDemo; }) : [];
    leaderboardCacheMemory[key] = safeRows;
    return safeRows;
  }
  function saveCache(rows, period) {
    var selected = period || 'monthly';
    var list = Array.isArray(rows) ? rows.filter(function (row) { return row && !row.isDemo; }) : [];
    var key = cacheKeyForPeriod(selected);
    leaderboardCacheMemory[key] = list;
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) {}
    // Keep a public, account-neutral snapshot too, so anonymous visitors can
    // immediately see the latest global board without inheriting another user's isMine flag.
    if (selected !== 'friends') {
      var suffix = selected === 'weekly' ? '_weekly' : '_monthly';
      var publicKey = CACHE_KEY + '_v3_anonymous' + suffix;
      if (publicKey !== key) {
        var publicRows = list.map(function (row) { return Object.assign({}, row, { isMine: false }); });
        leaderboardCacheMemory[publicKey] = publicRows;
        try { localStorage.setItem(publicKey, JSON.stringify(publicRows)); } catch (_) {}
      }
    }
    return list;
  }
  function getQueue() {
    var value = parseJson(localStorage.getItem(QUEUE_KEY), []);
    return Array.isArray(value) ? value : [];
  }
  function saveQueue(queue) {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify((Array.isArray(queue) ? queue : []).slice(-100))); } catch (_) {}
  }
  function currentUserId() {
    if (app.authUser && app.authUser.uid) return String(app.authUser.uid);
    if (!getGuestToken() || readExpiredGuest()) return '';
    return String(localStorage.getItem(GUEST_ID_KEY) || '');
  }
  function rankClass(rank) {
    var value = String(rank || '').toLowerCase();
    if (value.indexOf('bronze') === 0) return 'bronze';
    if (value.indexOf('silver') === 0) return 'silver';
    if (value.indexOf('gold') === 0) return 'gold';
    if (value.indexOf('platinum') === 0) return 'platinum';
    if (value.indexOf('emerald') === 0) return 'emerald';
    if (value.indexOf('diamond') === 0) return 'diamond';
    if (value.indexOf('immortal') === 0) return 'immortal';
    if (value.indexOf('grandmaster') === 0) return 'grandmaster';
    if (value.indexOf('master') === 0) return 'master';
    if (value.indexOf('mythic') === 0) return 'mythic';
    if (value.indexOf('legend') === 0) return 'legend';
    return 'bronze';
  }
  function rankIcon(index) {
    if (index === RANKS.length - 1) return 'fa-crown';
    if (index >= 30) return 'fa-crown';
    if (index >= 20) return 'fa-gem';
    if (index >= 15) return 'fa-star';
    if (index >= 10) return 'fa-trophy';
    if (index >= 5) return 'fa-shield-halved';
    return 'fa-medal';
  }
  function rankTrophy(rank) {
    var value = String(rank || '').toLowerCase();
    if (value.indexOf('immortal') === 0) return '🏆';
    if (value.indexOf('grandmaster') === 0 || value.indexOf('master') === 0) return '👑';
    if (value.indexOf('diamond') === 0) return '💎';
    if (value.indexOf('platinum') === 0) return '🛡️';
    if (value.indexOf('gold') === 0) return '🥇';
    if (value.indexOf('silver') === 0) return '🥈';
    return '🥉';
  }
  var weeklyProfileRefreshPromise = null;
  var weeklyProfileRefreshAt = 0;
  function refreshOwnWeeklyRPFromLeaderboard() {
    if (!navigator.onLine || !API_URL()) return Promise.resolve(false);
    if (weeklyProfileRefreshPromise) return weeklyProfileRefreshPromise;
    if (Date.now() - weeklyProfileRefreshAt < 30000) return Promise.resolve(false);
    weeklyProfileRefreshAt = Date.now();
    weeklyProfileRefreshPromise = refreshLeaderboardCacheForPeriod('weekly')
      .catch(function (error) {
        console.warn('[Weekly RP] Could not refresh the own-account weekly total:', error);
        return false;
      })
      .finally(function () { weeklyProfileRefreshPromise = null; });
    return weeklyProfileRefreshPromise;
  }

  function applyProfile(user, options) {
    if (!user) return null;
    options = options || {};
    var incomingUserId = String(user.userId || user.uid || user.playerId || '');
    var previousProfile = app.profile || {};
    var previousUserId = String(previousProfile.userId || previousProfile.uid || '');
    // A slower read started before a save must never overwrite the newer saved snapshot.
    if (previousUserId && incomingUserId && previousUserId === incomingUserId) {
      var previousUpdatedAt = Date.parse(String(previousProfile.updatedAt || ''));
      var incomingUpdatedAt = Date.parse(String(user.updatedAt || ''));
      if (Number.isFinite(previousUpdatedAt) && Number.isFinite(incomingUpdatedAt) &&
          incomingUpdatedAt < previousUpdatedAt) return previousProfile;
    }
    // Never carry private fields from a different account into a newly active identity.
    var profile = previousUserId && incomingUserId && previousUserId === incomingUserId
      ? Object.assign({}, previousProfile) : {};
    currentProfile = user;
    var previousAvatar = previousUserId && incomingUserId && previousUserId === incomingUserId
      ? safeText(profile.avatar || '', 20000) : '';
    profile.uid = user.uid || user.userId || user.playerId || profile.uid || '';
    profile.userId = user.userId || user.uid || '';
    profile.name = safeText(user.name || user.username || profile.name || 'Guest Student', 80);
    profile.displayName = profile.name;
    profile.email = user.email || profile.email || (app.authUser && app.authUser.email) || '';
    profile.college = safeText(user.college != null ? user.college : profile.college, 120);
    profile.batch = safeText(user.batch != null ? user.batch : (profile.batch || profile.class || ''), 40);
    var incomingAvatar = safeText(user.avatar != null ? user.avatar : '', 20000);
    // Some older leaderboard deployments omit Avatar in their row payload.
    // Do not erase this account's already-confirmed avatar when such a row is applied.
    profile.avatar = incomingAvatar || previousAvatar;
    profile.accountType = user.accountType || (app.authUser ? 'REGISTERED' : 'GUEST');
    if (user.isAdmin != null) profile.isAdmin = user.isAdmin === true;
    if (user.isAdmin === true) profile.isGoldName = true;
    else if (user.isGoldName != null) profile.isGoldName = user.isGoldName === true;
    profile.showGoldName = profile.isAdmin === true || user.showGoldName !== false;
    profile.xp = Math.max(0, Number(user.xp) || 0);
    profile.pb = Math.max(0, Number(user.pb != null ? user.pb : user.pendingPB) || 0);
    profile.pendingPB = profile.pb;
    profile.availablePB = profile.pb;
    // Permanent promo PB is a separate, non-expiring component of the canonical PB wallet.
    // Preserve it when an older API response omits the field.
    profile.promoPB = user.promoPB != null
      ? Math.max(0, Number(user.promoPB) || 0)
      : Math.max(0, Number(profile.promoPB) || 0);
    profile.rankPoints = Math.max(0, Number(user.rankPoints != null ? user.rankPoints : user.rp) || 0);
    profile.weeklyRP = Math.max(0, Number(user.weeklyRP != null ? user.weeklyRP : (user.weeklyRankPoints != null ? user.weeklyRankPoints : profile.weeklyRP)) || 0);
    if (user.weeklyRP == null && user.weeklyRankPoints == null) {
      // Some profile snapshots omit weekly RP; use the normalized leaderboard record.
      // The weekly leaderboard still exposes the authoritative current-week total.
      refreshOwnWeeklyRPFromLeaderboard();
    }
    profile.totalRP = Math.max(0, Number(user.totalRP != null ? user.totalRP : (user.lifetimeRP != null ? user.lifetimeRP : profile.rankPoints)) || 0);
    profile.lifetimeRP = profile.totalRP;
    profile.monthlyRP = Math.max(0, Number(user.monthlyRP != null ? user.monthlyRP : user.monthlyRankPoints) || 0);
    profile.highestMonthlyRP = Math.max(0, Number(user.highestMonthlyRP) || 0, profile.monthlyRP);
    profile.highestWeeklyRP = Math.max(0, Number(user.highestWeeklyRP) || 0);
    profile.level = Math.max(1, Number(user.level) || 1);
    // Preserve queued local activity until the server acknowledges it; otherwise use
    // the server's latest current streak instead of reviving a stale pre-gap value.
    try {
      var localProgressKey = 'med_account_progress_v1_' + accountKey();
      var localStreakProgress = parseJson(localStorage.getItem(localProgressKey), {}) || {};
      var localStreak = Math.max(0, Number(localStreakProgress.streak) || 0);
      var serverStreak = Math.max(0, Number(user.streak) || 0);
      var localPendingStreak = !!localStreakProgress.streakSyncPending;
      var serverActivityDates = Array.isArray(user.streakActivityDates) ? user.streakActivityDates : [];
      var serverHasStreakState = !!user.lastStreakActivityDate || serverActivityDates.length > 0 ||
        Number(user.highestStreak || 0) > 0 || Number(user.streak || 0) > 0;
      profile.streak = localPendingStreak ? localStreak : (serverHasStreakState ? serverStreak : Math.max(serverStreak, localStreak));
      profile.highestStreak = Math.max(
        Number(localStreakProgress.highestStreak || localStreakProgress.maxStreak) || 0,
        Number(user.highestStreak) || 0, profile.streak
      );
      profile.lastStreakActivityDate = localPendingStreak && String(localStreakProgress.lastStreakActivityDate || '') >= String(user.lastStreakActivityDate || '')
        ? String(localStreakProgress.lastStreakActivityDate || '')
        : String(user.lastStreakActivityDate || localStreakProgress.lastStreakActivityDate || '');
      profile.streakActivityDates = Array.from(new Set(
        (Array.isArray(localStreakProgress.streakActivityDates) ? localStreakProgress.streakActivityDates : [])
          .concat(serverActivityDates)
          .filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(String(date)); })
      )).sort().slice(-366);
    } catch (_) {
      if (user.streak != null && Number.isFinite(Number(user.streak))) profile.streak = Math.max(0, Number(user.streak) || 0);
    }
    profile.rank = RANKS.indexOf(user.rank) >= 0 ? user.rank : RANKS[0];
    if (user.promoPB != null) profile.promoPB = Math.max(0,Number(user.promoPB)||0);
    profile.includePendingFriends = user.includePendingFriends === true;
    if (user.mobile != null) profile.mobile = safeText(user.mobile,24);
    if (user.bloodGroup != null) profile.bloodGroup = safeText(user.bloodGroup,20);
    // Profile fields come from the authenticated Medical Sheets profile response.
    // Keep an explicit empty string/false/empty array when the server returns it so
    // cleared values and privacy changes replace stale browser snapshots.
    if (user.bio != null) profile.bio = safeText(user.bio, 500);
    if (user.address != null) profile.address = safeText(user.address, 160);
    if (user.showBio != null) profile.showBio = user.showBio === true;
    if (user.showAddress != null) profile.showAddress = user.showAddress === true;
    if (Array.isArray(user.interests)) {
      profile.interests = Array.from(new Set(user.interests.map(function (item) { return safeText(item, 40); }).filter(Boolean))).slice(0, 12);
    }
    if (user.status != null) profile.status = safeText(user.status, 160);
    if (user.statusExpiresAt != null) profile.statusExpiresAt = safeText(user.statusExpiresAt, 40);
    if (user.showStudySummary != null) profile.showStudySummary = user.showStudySummary === true;
    if (user.note != null) profile.note = safeText(user.note, 500);
    if (user.noteExpiresAt != null) profile.noteExpiresAt = safeText(user.noteExpiresAt, 40);
    if (user.updatedAt != null) profile.updatedAt = safeText(user.updatedAt, 40);
    profile.guestDeletionPending = user.guestDeletionPending === true;
    profile.guestDeletionRequestedAt = String(user.guestDeletionRequestedAt || '');
    profile.guestDeletionScheduledAt = String(user.guestDeletionScheduledAt || '');
    if (user.rankProgress && typeof user.rankProgress === 'object') profile.rankProgress = Object.assign({}, user.rankProgress);
    app.profile = profile;
    if (typeof app.renderAccountProfile === 'function') {
      try { app.renderAccountProfile(); } catch (profileUiError) { console.warn('[Profile UI] Could not refresh account controls:', profileUiError); }
    }
    // Supabase is the only writable profile store. Firestore is read-only legacy
    // import until the remaining historical profile migration is complete.
    profileMirrorPromise = Promise.resolve(true);
    var storageKey = 'med_sheet_profile_v1_' + accountKey();
    if (!options.skipStorage) {
      try { localStorage.setItem(storageKey, JSON.stringify(profile)); } catch (_) {}
    }
    // Keep local profile widgets aligned with the server-authoritative Medical XP/RP.
    // Clear the retired client-side pending-PB queue so it cannot add rewards twice.
    try {
      var progressKey = 'med_account_progress_v1_' + accountKey();
      var localProgress = parseJson(localStorage.getItem(progressKey), {}) || {};
      localProgress.xp = profile.xp;
      localProgress.performanceBonus = profile.xp;
      localProgress.rankPoints = profile.rankPoints;
      // Local pending activity stays authoritative until a successful sync.
      // After sync, take the server current value so an expired streak remains reset.
      var hasServerStreakState = !!profile.lastStreakActivityDate ||
        (Array.isArray(profile.streakActivityDates) && profile.streakActivityDates.length > 0) ||
        Number(profile.highestStreak || 0) > 0 || Number(profile.streak || 0) > 0;
      localProgress.streak = localProgress.streakSyncPending
        ? Math.max(0, Number(localProgress.streak) || 0)
        : (hasServerStreakState ? Math.max(0, Number(profile.streak) || 0) : Math.max(0, Number(localProgress.streak) || 0, Number(profile.streak) || 0));
      localProgress.highestStreak = Math.max(
        Number(localProgress.highestStreak || localProgress.maxStreak) || 0,
        Number(profile.highestStreak) || 0,
        localProgress.streak
      );
      localProgress.lastStreakActivityDate = String(profile.lastStreakActivityDate || localProgress.lastStreakActivityDate || '');
      localProgress.streakActivityDates = Array.from(new Set(
        (Array.isArray(localProgress.streakActivityDates) ? localProgress.streakActivityDates : [])
          .concat(Array.isArray(profile.streakActivityDates) ? profile.streakActivityDates : [])
          .filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(String(date)); })
      )).sort().slice(-366);
      localProgress.pendingPBEntries = [];
      localProgress.pendingPB = 0;
      localProgress.rewarded = Array.isArray(localProgress.rewarded) ? localProgress.rewarded : [];
      localStorage.setItem(progressKey, JSON.stringify(localProgress));
    } catch (_) {}
    var isSubscriberProfile = profile.isSubscriber === true && profile.isAdmin !== true;
    var ownProfileName = document.getElementById('profile-name');
    if (ownProfileName) ownProfileName.innerHTML = premiumNameMarkup(profile.name, profile.isGoldName === true || profile.isAdmin === true, profile.showGoldName !== false) + roleIdentityBadgeMarkup(profile);
    var accountProfileName = document.getElementById('account-profile-name');
    if (accountProfileName) accountProfileName.innerHTML = premiumNameMarkup(profile.name, profile.isGoldName === true || profile.isAdmin === true, profile.showGoldName !== false) + roleIdentityBadgeMarkup(profile);
    ['#view-profile .profile-avatar', '#view-account .profile-avatar'].forEach(function (selector) {
      var avatarNode = document.querySelector(selector);
      if (avatarNode) {
        avatarNode.classList.toggle('mat-admin-frame', profile.isAdmin === true);
        avatarNode.classList.toggle('mat-subscriber-frame', isSubscriberProfile);
      }
    });
    ['profile-subscriber-badge', 'account-profile-subscriber-badge'].forEach(function (id) {
      var badge = document.getElementById(id);
      if (badge) badge.classList.add('hidden');
    });
    var profileAdminBadge = document.getElementById('profile-admin-badge');
    if (profileAdminBadge) profileAdminBadge.classList.add('hidden');
    var accountNameNode = document.getElementById('account-profile-name');
    if (accountNameNode) accountNameNode.innerHTML = subscriberNameMarkup(profile.name, profile.isGoldName === true || profile.isAdmin === true, profile.showGoldName !== false, profile.isSubscriber === true) + roleIdentityBadgeMarkup(profile);
    renderGoldNameSetting(profile);
    setText('profile-email', app.authUser ? (profile.email || 'Signed in') : 'Guest mode · আপনার profile server-এ সংরক্ষিত');
    setText('profile-highest-weekly-rp', profile.highestWeeklyRP.toLocaleString());
    setText('profile-weekly-rp', profile.weeklyRP.toLocaleString());
    setText('profile-lifetime-rp', profile.totalRP.toLocaleString());
    setText('profile-monthly-rp', profile.monthlyRP.toLocaleString());
    setText('profile-highest-monthly-rp', profile.highestMonthlyRP.toLocaleString());
    setText('account-profile-email', app.authUser ? (profile.email || 'Registered account') : 'Guest account · Device session');
    setText('account-profile-status', app.authUser ? 'Registered account' : 'Guest account');
    var form = document.getElementById('medical-profile-form');
    if (form) {
      setInput('medical-profile-name', profile.name);
      setInput('medical-profile-college', profile.college);
      setInput('medical-profile-batch', profile.batch);
    }
    renderAccountRank(profile);
    try {
      window.dispatchEvent(new CustomEvent('student-progress-updated', { detail: Object.assign({}, profile, { source: 'medical-sheets-api' }) }));
    } catch (_) {}
    return profile;
  }
  // Shared entry point for every feature that receives a committed account snapshot.
  app.applyMedicalAccountSnapshot = applyProfile;
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el && value != null) el.textContent = String(value);
  }
  function setInput(id, value) {
    var el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = String(value == null ? '' : value);
  }
  function renderGoldNameSetting(profile) {
    var nameElement = document.getElementById('account-profile-name');
    if (!nameElement || !nameElement.parentNode) return;
    var panel = document.getElementById('account-gold-name-setting');
    var eligible = !!(profile && (profile.isGoldName === true || profile.isAdmin === true) && app.authUser);
    if (!eligible) { if (panel) panel.remove(); return; }
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'account-gold-name-setting';
      panel.className = 'account-gold-name-setting';
      panel.innerHTML = '<label for="account-gold-name-visible"><input id="account-gold-name-visible" type="checkbox"> <span><strong>Golden Name</strong><small>আপনার নাম website-এর সবার কাছে Golden effect-এ দেখান</small></span></label><p id="account-gold-name-status" role="status" aria-live="polite"></p>';
      nameElement.insertAdjacentElement('afterend', panel);
    }
    var toggle = panel.querySelector('#account-gold-name-visible');
    if (toggle) toggle.checked = profile.showGoldName !== false;
    panel.hidden = false;
  }
  function renderAccountRank(profile) {
    if (!profile) return;
    setText('profile-live-rank', profile.rank || RANKS[0]);
    setText('profile-best-rank', profile.rank || RANKS[0]);
  }
  function setBackgroundSyncIndicator(active, hasSnapshot) {
    var status = document.getElementById('leaderboard-status');
    if (!status || !status.parentNode) return;
    var indicator = document.getElementById('leaderboard-sync-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.id = 'leaderboard-sync-indicator';
      indicator.className = 'mb-3 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300';
      indicator.setAttribute('role','status'); indicator.setAttribute('aria-live','polite');
      status.parentNode.insertBefore(indicator,status);
    }
    if (!active || hasSnapshot) { indicator.classList.add('hidden'); indicator.textContent=''; return; }
    indicator.classList.remove('hidden');
    indicator.innerHTML = '<span class="inline-block h-2 w-2 rounded-full bg-sky-500 animate-pulse"></span>Leaderboard data load হচ্ছে…';
  }

  function setStatus(message, isError) {
    var el = document.getElementById('leaderboard-status');
    if (!el) return;
    if (!isError && /যাচাই হচ্ছে|তৈরি হচ্ছে|লোড হচ্ছে|খোঁজা হচ্ছে|loading|searching/i.test(String(message || ''))) {
      el.textContent = '';
      el.classList.add('hidden');
      return;
    }
    el.textContent = message || '';
    el.className = 'mb-4 rounded-xl p-3 text-sm ' + (isError
      ? 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300'
      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300');
    el.classList.remove('hidden');
  }

  var GUEST_EXPIRED_KEY = 'med_guest_session_expired_v1';
  function readExpiredGuest() {
    try { return parseJson(localStorage.getItem(GUEST_EXPIRED_KEY), null); } catch (_) { return null; }
  }
  function showGuestExpiredScreen(details) {
    if (app.authUser) return;
    var old = document.getElementById('mat-guest-expired-screen');
    if (old) return;
    var info = details || readExpiredGuest() || {};
    var name = safeText(info.name || 'Previous Guest', 80);
    var college = safeText(info.college || '', 120);
    var id = safeText(info.userId || '', 80);
    var screen = document.createElement('div');
    screen.id = 'mat-guest-expired-screen';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-labelledby', 'mat-guest-expired-title');
    screen.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(5,10,25,.88);backdrop-filter:blur(10px);';
    screen.innerHTML = '<div style="width:min(100%,460px);padding:28px;border-radius:22px;background:#fff;color:#172033;box-shadow:0 24px 80px rgba(0,0,0,.35);text-align:center">' +
      '<div style="font-size:42px;margin-bottom:10px" aria-hidden="true">⌛</div>' +
      '<div style="display:inline-block;padding:5px 12px;border-radius:999px;background:#fff1f0;color:#c2413b;font-size:12px;font-weight:700;margin-bottom:12px">GUEST SESSION EXPIRED</div>' +
      '<h2 id="mat-guest-expired-title" style="font-size:22px;font-weight:800;margin:0 0 10px">Your previous Guest account is no longer available</h2>' +
      '<p style="font-size:14px;line-height:1.65;color:#596579;margin:0 0 18px">Your previous Guest session may have expired or been deleted due to inactivity or another account policy. You can view its saved identity details below, but its old progress cannot be restored.</p>' +
      '<div style="padding:14px;border:1px solid #e5eaf1;border-radius:14px;background:#f8fafc;text-align:left;margin-bottom:18px">' +
      '<div style="font-size:11px;color:#7b8798;font-weight:700;text-transform:uppercase;letter-spacing:.06em">Previous Guest Profile</div>' +
      '<div style="font-weight:750;margin-top:5px">' + escapeHtml(name) + '</div>' +
      (college ? '<div style="font-size:13px;color:#64748b;margin-top:3px">' + escapeHtml(college) + '</div>' : '') +
      (id ? '<div style="font-size:11px;color:#94a3b8;margin-top:7px">Previous ID: ' + escapeHtml(id) + '</div>' : '') +
      '<div style="font-size:12px;color:#c2413b;font-weight:700;margin-top:9px">Status: No longer active</div></div>' +
      '<button type="button" id="mat-create-new-guest" style="width:100%;border:0;border-radius:12px;padding:14px 18px;background:linear-gradient(135deg,#059669,#0d9488);color:white;font-weight:800;font-size:15px;cursor:pointer">Create New Guest Account</button>' +
      '<p id="mat-guest-expired-status" role="status" aria-live="polite" style="font-size:12px;color:#64748b;margin:12px 0 0">A new account starts fresh. Previous Guest progress will not return.</p></div>';
    document.body.appendChild(screen);
    var button = document.getElementById('mat-create-new-guest');
    if (button) button.addEventListener('click', async function () {
      button.disabled = true;
      button.textContent = 'Creating new Guest…';
      var status = document.getElementById('mat-guest-expired-status');
      if (status) status.textContent = 'Please wait while your new Guest account is created…';
      try {
        if (window.MedVisitorAccess && typeof window.MedVisitorAccess.openGuestForm === 'function') {
          window.MedVisitorAccess.openGuestForm();
        } else throw new Error('Guest account form এখনো প্রস্তুত হয়নি। পেজ reload করে আবার চেষ্টা করুন।');
      } catch (error) {
        button.disabled = false;
        button.textContent = 'Try Again — Create New Guest';
        if (status) status.textContent = 'Account তৈরি হয়নি: ' + apiErrorMessage(error);
      }
    });
  }
  function clearExpiredGuestLocalData(info) {
    var oldGuestId = String((info && info.userId) || '');
    try {
      localStorage.removeItem(GUEST_TOKEN_KEY);
      localStorage.removeItem(GUEST_ID_KEY);
      if (oldGuestId) {
        localStorage.removeItem('med_sheet_profile_v1_' + oldGuestId);
        localStorage.removeItem('med_account_progress_v1_' + oldGuestId);
        localStorage.removeItem('med_sheet_leaderboard_cache_v2_' + oldGuestId + '_monthly');
        localStorage.removeItem('med_sheet_leaderboard_cache_v2_' + oldGuestId + '_weekly');
        localStorage.removeItem('med_sheet_leaderboard_cache_v2_' + oldGuestId + '_friends');
      }
    } catch (storageError) {
      console.warn('[Guest session] Could not clear expired local Guest data:', storageError);
    }
    currentProfile = null;
    app.profile = null;
  }
  async function createNewGuestAccount(fields) {
    fields = fields || {};
    var name = safeText(fields.name || '', 80);
    var college = safeText(fields.college || '', 120);
    var batch = safeText(fields.batch || '', 40);
    if (!name || !college || !batch) throw new Error('Guest account তৈরির আগে নাম, College ও Batch পূরণ করুন।');
    var info = readExpiredGuest() || {};
    clearExpiredGuestLocalData(info);
    var response = await request({ action: 'createGuest', name: name, college: college, batch: batch });
    if (!response.guestToken) throw new Error('Guest API returned no guest token.');
    try {
      localStorage.setItem(GUEST_TOKEN_KEY, response.guestToken);
      if (response.user && response.user.userId) localStorage.setItem(GUEST_ID_KEY, String(response.user.userId));
      localStorage.removeItem(GUEST_EXPIRED_KEY);
    } catch (_) {}
    var profile = applyProfile(response.user || {});
    var screen = document.getElementById('mat-guest-expired-screen');
    if (screen) screen.remove();
    await loadLeaderboard(true);
    return profile;
  }
  async function ensureGuest() {
    var expired = readExpiredGuest();
    if (expired) {
      throw new Error('Your previous Guest session has expired. You can browse publicly or create a new Guest account.');
    }
    var savedToken = getGuestToken();
    if (!savedToken) {
      throw new Error('Visitor mode-এ কোনো Guest account স্বয়ংক্রিয়ভাবে তৈরি হবে না। Guest চালু করতে Account থেকে নিজে Create Guest Account নির্বাচন করুন।');
    }
    var response;
    try {
      response = await request({ action: 'createGuest', guestToken: savedToken });
    } catch (error) {
      var message = String(error && error.message || error || '');
      var staleGuestSession = /guest session.*no longer available|guest session.*unavailable|guest.*deleted|guest.*expired|no longer exists/i.test(message);
      if (!savedToken || !staleGuestSession) throw error;
      var oldGuestId = '';
      try { oldGuestId = String(localStorage.getItem(GUEST_ID_KEY) || '').trim(); } catch (_) {}
      var previousProfile = app.profile || currentProfile || {};
      var expiredInfo = {
        userId: oldGuestId || String(previousProfile.userId || previousProfile.uid || ''),
        name: safeText(previousProfile.name || previousProfile.displayName || 'Previous Guest', 80),
        college: safeText(previousProfile.college || '', 120),
        detectedAt: new Date().toISOString()
      };
      try { localStorage.setItem(GUEST_EXPIRED_KEY, JSON.stringify(expiredInfo)); } catch (_) {}
      // The expired Guest is no longer an active identity. Switch the UI and
      // local-storage scope back to Visitor without deleting its old local records.
      currentProfile = null;
      app.profile = null;
      updateVisitorAccessUI();
      try {
        if (typeof app.renderAccountProfile === 'function') app.renderAccountProfile();
        if (typeof app.loadProgressStats === 'function') app.loadProgressStats();
        window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: null, guestExpired: true } }));
        window.dispatchEvent(new CustomEvent('student-progress-updated', { detail: { source: 'guest-session-expired' } }));
      } catch (_) {}
      throw new Error('Your previous Guest session is no longer available. You can browse publicly or create a new Guest account.');
    }
    if (!response.guestToken) throw new Error('Guest API returned no guest token.');
    try {
      localStorage.setItem(GUEST_TOKEN_KEY, response.guestToken);
      if (response.user && response.user.userId) localStorage.setItem(GUEST_ID_KEY, String(response.user.userId));
    } catch (_) {}
    return applyProfile(response.user || {});
  }
  async function registerUser(fields) {
    if (!app.authUser || typeof app.authUser.getIdToken !== 'function') return ensureGuest();
    fields = fields || {};
    var idToken = await app.authUser.getIdToken();
    var existing = app.profile || {};
    var response = await request({
      action: 'registerUser',
      idToken: idToken,
      name: safeText(fields.name || existing.name || app.authUser.displayName || '', 80),
      college: safeText(fields.college || existing.college || '', 120),
      batch: safeText(fields.batch || existing.batch || existing.class || '', 40),
      avatar: safeText(fields.avatar || existing.avatar || '', 20000),
      mobile: safeText(fields.mobile || existing.mobile || '', 24),
      bloodGroup: safeText(fields.bloodGroup || existing.bloodGroup || '', 20)
    });
    if (!response.user) throw new Error('Medical API did not return the registered profile.');
    var registeredProfile = applyProfile(response.user);
    // Firebase profile mirroring is secondary: never block leaderboard entry on it.
    // applyProfile already schedules the mirror and logs/retries failures separately.
    return registeredProfile;
  }
  async function syncIdentity() {
    if (app.__medicalRegistrationInProgress) return null;
    if (identityPromise) return identityPromise;
    identityPromise = (async function () {
      if (app.authUser) return registerUser({});
      // Public visitors remain account-free. Restore only a previously created Guest.
      if (getGuestToken()) {
        try { return await ensureGuest(); }
        catch (guestError) {
          // An expired Guest becomes a public visitor again; browsing remains open.
          if (readExpiredGuest()) return null;
          throw guestError;
        }
      }
      return null;
    })();
    try { return await identityPromise; }
    finally { identityPromise = null; }
  }
  async function credentialsForCurrentUser() {
    if (app.authUser && typeof app.authUser.getIdToken === 'function') {
      return { idToken: await app.authUser.getIdToken() };
    }
    var token = readExpiredGuest() ? '' : getGuestToken();
    if (!token) {
      // Never open the account dialog from background startup/sync work.
      // It is opened only by an explicit account-required user action.
      throw new Error('কাজটি করতে আগে Guest account তৈরি করুন অথবা Sign Up করুন।');
    }
    return { guestToken: token };
  }

  // Refresh the signed-in/Guest account snapshot without repeating registration
  // or writing the same profile back into Firebase on every background cycle.
  var accountSnapshotRefreshPromise = null;
  var lastAccountSnapshotRefreshAt = Date.now();
  var accountSnapshotRefreshInterval = 3 * 60 * 1000;
  async function refreshAccountSnapshotIfDue() {
    if (document.hidden || !navigator.onLine || !API_URL() || !currentUserId() ||
        !app.authStateResolved || app.__medicalRegistrationInProgress) return false;
    if (accountSnapshotRefreshPromise) return accountSnapshotRefreshPromise;
    if (Date.now() - lastAccountSnapshotRefreshAt < accountSnapshotRefreshInterval) return false;
    lastAccountSnapshotRefreshAt = Date.now();
    accountSnapshotRefreshPromise = (async function () {
      var credentials = await credentialsForCurrentUser();
      var response = await request(Object.assign({ action: 'profile' }, credentials), { method: 'POST' });
      if (!response || !response.user) return false;
      applyProfile(response.user, { skipMirror: true });
      return true;
    })().catch(function (error) {
      console.warn('[Account] Silent background profile refresh failed:', error);
      return false;
    }).finally(function () {
      accountSnapshotRefreshPromise = null;
    });
    return accountSnapshotRefreshPromise;
  }

  // Check once a minute, but fetch only when the three-minute freshness window expires.
  window.setInterval(refreshAccountSnapshotIfDue, 60 * 1000);
  window.addEventListener('focus', refreshAccountSnapshotIfDue);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refreshAccountSnapshotIfDue();
  });
  window.addEventListener('online', refreshAccountSnapshotIfDue);

  async function getServerProgress() {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'progress' }, creds));
    if (response.user) applyProfile(response.user);
    return response;
  }
  async function requestGuestDeletion() {
    await syncIdentity();
    if (app.authUser) throw new Error('This option is only for Guest accounts.');
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'requestGuestDeletion' }, creds));
    if (response.user) applyProfile(response.user);
    return { pending: response.pending === true, scheduledAt: response.scheduledAt || (response.user && response.user.guestDeletionScheduledAt) || '' };
  }
  async function cancelGuestDeletion() {
    await syncIdentity();
    if (app.authUser) throw new Error('This option is only for Guest accounts.');
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'cancelGuestDeletion' }, creds));
    if (response.user) applyProfile(response.user);
    return { pending: false, user: response.user || app.profile };
  }
  async function getAccountSettings() {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'getAccountSettings' }, creds));
    var settings = response.settings || {};
    if (app.profile) app.profile.includePendingFriends = settings.includePendingFriends === true;
    return { includePendingFriends: settings.includePendingFriends === true };
  }
  async function saveAccountSettings(settings) {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var value = settings || {};
    var response = await request(Object.assign({
      action: 'saveAccountSettings',
      includePendingFriends: value.includePendingFriends === true
    }, creds));
    if (response.user) applyProfile(response.user);
    try { await loadLeaderboard(true); } catch (_) {}
    return response.settings || {};
  }
  async function setGoldNameVisibility(showGoldName) {
    await syncIdentity();
    if (!app.profile || app.profile.isGoldName !== true) throw new Error('Golden Name access required.');
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'setGoldNameVisibility', showGoldName: showGoldName === true }, creds));
    if (response.user) applyProfile(response.user);
    try { await loadLeaderboard(true); } catch (_) {}
    return response.showGoldName === true;
  }
  function pendingPBConversionStorageKey() {
    var identity = String(currentUserId() || accountKey() || 'unknown')
      .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100) || 'unknown';
    return 'med_pb_conversion_pending_v1_' + identity;
  }
  function createPBConversionId() {
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    var hex = Array.from(bytes, function (value) { return value.toString(16).padStart(2, '0'); }).join('');
    return hex.slice(0,8) + '-' + hex.slice(8,12) + '-' + hex.slice(12,16) + '-' +
      hex.slice(16,20) + '-' + hex.slice(20);
  }
  function getOrCreatePBConversionId(amount, kind) {
    var storageKey = pendingPBConversionStorageKey();
    var pending = null;
    try { pending = parseJson(localStorage.getItem(storageKey), null); } catch (_) {}
    if (pending && pending.conversionId) {
      if (Number(pending.amount) === amount && String(pending.kind || '') === kind) {
        return { storageKey: storageKey, conversionId: String(pending.conversionId) };
      }
      throw new Error('আগের PB conversion request-এর ফল নিশ্চিত হয়নি। একই amount ও target দিয়ে আবার চেষ্টা করুন।');
    }
    var conversionId = createPBConversionId();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ amount: amount, kind: kind, conversionId: conversionId, createdAt: Date.now() }));
    } catch (_) {
      throw new Error('নিরাপদ retry key সংরক্ষণ করা যায়নি। PB conversion পাঠানো হয়নি; browser storage পরীক্ষা করুন।');
    }
    return { storageKey: storageKey, conversionId: conversionId };
  }
  async function convertPB(amount, kind) {
    var points = Number(amount);
    var target = String(kind || '').toLowerCase();
    if (!Number.isSafeInteger(points) || points < 1) throw new Error('একটি পূর্ণসংখ্যা PB amount লিখুন।');
    if (target !== 'xp' && target !== 'rp') throw new Error('XP অথবা RP conversion বেছে নিন।');
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var pending = getOrCreatePBConversionId(points, target);
    var response;
    try {
      response = await request(Object.assign({
        action: 'convertPB', amount: points, kind: target, conversionId: pending.conversionId
      }, creds));
    } catch (error) {
      var message = String(error && error.message || error || '');
      // A transport/5xx failure may happen after the database transaction committed.
      // Keep the same idempotency key so retrying cannot spend the wallet twice.
      if (!/HTTP 4\\d\\d|not enough PB|wallet provenance|valid conversionId|target must be|whole number between/i.test(message)) {
        throw error;
      }
      try { localStorage.removeItem(pending.storageKey); } catch (_) {}
      throw error;
    }
    try {
      var stored = parseJson(localStorage.getItem(pending.storageKey), null);
      if (stored && stored.conversionId === pending.conversionId) localStorage.removeItem(pending.storageKey);
    } catch (_) {}
    if (response.user) applyProfile(response.user);
    // Refresh leaderboard after the server commits the canonical wallet conversion.
    try { await loadLeaderboard(true); } catch (_) {}
    return {
      ok: true,
      convertedPB: Number(response.convertedPB || 0),
      earnedXP: Number(response.earnedXP || 0),
      earnedRP: Number(response.earnedRP || 0),
      expiredPBToRP: Number(response.expiredPBToRP || 0),
      user: response.user || currentProfile
    };
  }
  async function getPromoInfo(credentials) {
    return await request(Object.assign({action:'getPromoInfo'},credentials||{}));
  }
  async function redeemPromoCode(code,credentials) {
    return await request(Object.assign({action:'redeemPromoCode',code:String(code||'').trim()},credentials||{}));
  }
  async function getProfile() {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({action:'profile'},creds));
    if (response && response.user) applyProfile(response.user);
    return response;
  }
  async function getNotificationState() {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    return await request(Object.assign({action:'getNotificationState'},creds));
  }
  async function getActivityNotifications(limit) {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    return await request(Object.assign({action:'getActivityNotifications',limit:limit || 50},creds));
  }
  async function saveNotificationState(payload) {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    var state = payload && payload.state && typeof payload.state === 'object' ? payload.state : payload;
    return await request(Object.assign({action:'saveNotificationState',state:state},creds));
  }
  async function deleteNotificationState() {
    await syncIdentity();
    var creds = await credentialsForCurrentUser();
    return await request(Object.assign({action:'deleteNotificationState'},creds));
  }
  async function deleteAccount() {
    if (!app.authUser || typeof app.authUser.getIdToken !== 'function') {
      throw new Error('Registered sign-in is required for account deletion.');
    }
    const idToken = await app.authUser.getIdToken(true);
    const response = await request({action:'deleteAccount',idToken:idToken});
    if (!response || response.success !== true || response.deleted !== true) {
      throw new Error(response && response.error || 'Account deletion was not confirmed by Supabase.');
    }
    return response;
  }
  // Deduplicate concurrent streak synchronizations. applyProfile() dispatches
  // student-progress-updated before syncDailyStreak clears the pending flag, so
  // without this guard that event can recursively start another API sync.
  var streakSyncPromise = null;
  function syncDailyStreak() {
    if (!app.authUser && (!getGuestToken() || readExpiredGuest())) return Promise.resolve(false);
    if (streakSyncPromise) return streakSyncPromise;
    // Defer work one microtask so the guard is installed before getAccountProgress()
    // can synchronously dispatch another student-progress-updated event.
    streakSyncPromise = Promise.resolve().then(async function () {
      if (!navigator.onLine || typeof app.getAccountProgress !== 'function') return false;
      var progress = app.getAccountProgress() || {};
      if (!progress.streakSyncPending) return true;
      try {
        await syncIdentity();
        var creds = await credentialsForCurrentUser();
        var response = await request(Object.assign({
          action: 'syncStreak',
          streak: Math.max(0, Number(progress.streak) || 0),
          lastStreakActivityDate: String(progress.lastStreakActivityDate || ''),
          highestStreak: Math.max(0, Number(progress.highestStreak || progress.maxStreak) || 0),
          streakActivityDates: Array.isArray(progress.streakActivityDates) ? progress.streakActivityDates.slice(-366) : []
        }, creds));
        if (response.user) applyProfile(response.user);
        var key = 'med_account_progress_v1_' + accountKey();
        var local = parseJson(localStorage.getItem(key), {}) || {};
        // Only clear the pending marker when the backend explicitly confirms success.
        if (response.success === true || response.synced === true || response.streakSynced === true) {
          // Server current streak may correctly reset after a missed day; Highest Streak never decreases.
          if (response.streak != null) local.streak = Math.max(0, Number(response.streak) || 0);
          local.highestStreak = Math.max(Number(local.highestStreak || local.maxStreak) || 0, Number(local.streak) || 0, Number(response.highestStreak) || 0);
          local.lastStreakActivityDate = String(response.lastStreakActivityDate || (response.user && response.user.lastStreakActivityDate) || local.lastStreakActivityDate || '');
          local.streakActivityDates = Array.from(new Set(
            (Array.isArray(local.streakActivityDates) ? local.streakActivityDates : [])
              .concat(Array.isArray(response.streakActivityDates) ? response.streakActivityDates : [])
              .filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(String(date)); })
          )).sort().slice(-366);
          local.streakSyncPending = false;
          localStorage.setItem(key, JSON.stringify(local));
          if (app.profile) {
            app.profile.streak = local.streak;
            app.profile.highestStreak = local.highestStreak;
            app.profile.lastStreakActivityDate = local.lastStreakActivityDate;
            app.profile.streakActivityDates = local.streakActivityDates.slice();
          }
          updateTopControls(currentProfile || app.profile || {});
          return true;
        }
        return false;
      } catch (_) {
        // Keep the local streak and pending marker for the next reconnect.
        return false;
      }
    }).finally(function () {
      streakSyncPromise = null;
    });
    return streakSyncPromise;
  }
  async function updateProfile(fields) {
    fields = fields || {};
    var allowed = {};
    ['name','college','batch','avatar','mobile','bloodGroup','bio','address','status'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(fields, key)) {
        var maxLength = key === 'avatar' ? 20000
          : key === 'college' ? 120
          : key === 'batch' ? 40
          : key === 'mobile' ? 24
          : key === 'bloodGroup' ? 20
          : key === 'bio' || key === 'address' ? (key === 'bio' ? 500 : 160)
          : key === 'status' ? 160 : 80;
        allowed[key] = safeText(fields[key], maxLength);
      }
    });
    if (Object.prototype.hasOwnProperty.call(fields, 'interests')) {
      var rawInterests = Array.isArray(fields.interests) ? fields.interests : String(fields.interests || '').split(',');
      allowed.interests = Array.from(new Set(rawInterests.map(function (item) { return safeText(item, 40); }).filter(Boolean))).slice(0, 12);
    }
    if (Object.prototype.hasOwnProperty.call(fields, 'statusExpiresAt')) {
      allowed.statusExpiresAt = safeText(fields.statusExpiresAt, 40);
    }
    ['showBio','showAddress','showStudySummary'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(fields, key)) allowed[key] = fields[key] === true;
    });
    if (Object.prototype.hasOwnProperty.call(allowed, 'name') && allowed.name.length < 2) {
      throw new Error('নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
    }
    // Visitor profile edits and avatar selections are useful locally, but are
    // deliberately not written to Medical Sheets or treated as verified data.
    if (!app.authUser && (!getGuestToken() || readExpiredGuest())) {
      var visitorKey = 'med_sheet_profile_v1_visitor';
      var visitorProfile = parseJson(localStorage.getItem(visitorKey), {}) || {};
      Object.keys(allowed).forEach(function (key) { visitorProfile[key] = allowed[key]; });
      visitorProfile.accountType = 'VISITOR';
      visitorProfile.localOnly = true;
      visitorProfile.uid = '';
      visitorProfile.userId = '';
      visitorProfile.email = '';
      try { localStorage.setItem(visitorKey, JSON.stringify(visitorProfile)); }
      catch (_) { throw new Error('এই browser-এ local profile save করা যায়নি। Storage space পরীক্ষা করুন।'); }
      app.profile = visitorProfile;
      currentProfile = null;
      if (typeof app.renderAccountProfile === 'function') {
        try { app.renderAccountProfile(); } catch (error) { console.warn('[Visitor profile] UI refresh failed:', error); }
      }
      updateTopControls(visitorProfile);
      var nameInput = document.getElementById('medical-profile-name');
      var collegeInput = document.getElementById('medical-profile-college');
      var batchInput = document.getElementById('medical-profile-batch');
      if (nameInput && Object.prototype.hasOwnProperty.call(allowed, 'name')) nameInput.value = allowed.name;
      if (collegeInput && Object.prototype.hasOwnProperty.call(allowed, 'college')) collegeInput.value = allowed.college;
      if (batchInput && Object.prototype.hasOwnProperty.call(allowed, 'batch')) batchInput.value = allowed.batch;
      try {
        window.dispatchEvent(new CustomEvent('student-profile-loaded', { detail: Object.assign({}, visitorProfile, { localOnly: true }) }));
      } catch (_) {}
      return visitorProfile;
    }
    var creds = await credentialsForCurrentUser();
    var response = await request(Object.assign({ action: 'updateProfile' }, creds, allowed));
    if (!response.user) throw new Error('Updated profile was not returned by the API.');
    var updatedProfile = applyProfile(response.user);
    // Supabase is the authoritative profile store; no Firestore profile mirror is written.
    Promise.resolve(profileMirrorPromise).catch(function (error) {
      console.warn('[Profile sync] Secondary Firebase mirror remains pending:', error);
    });
    return updatedProfile;
  }

  // Reuse the exact avatar selected on Student Profile for the signed-in student.
  // The leaderboard API may omit avatar, so its blank value must not replace the profile image.
  function profileAvatarForUser(id) {
    if (!id || String(id) !== String(currentUserId())) return '';
    var uid = (app.authUser && app.authUser.uid) || String(id);
    // The current confirmed profile wins over older device-only avatar copies.
    var candidates = [(app.profile && app.profile.avatar), (currentProfile && currentProfile.avatar)];
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i]) return safeText(candidates[i], 20000);
    }
    try {
      var storedProfile = parseJson(localStorage.getItem('med_sheet_profile_v1_' + accountKey()), {});
      if (storedProfile && storedProfile.avatar) return safeText(storedProfile.avatar, 20000);
    } catch (_) {}
    try {
      var selected = localStorage.getItem('med_profile_avatar_v1_' + uid);
      if (selected) return safeText(selected, 20000);
    } catch (_) {}
    return '';
  }

  function formatLastActive(value) {
    var timestamp = Date.parse(String(value || ''));
    if (!Number.isFinite(timestamp) || timestamp <= 0) return 'তথ্য পাওয়া যায়নি';
    try {
      return new Intl.DateTimeFormat('bn-BD', {
        timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
      }).format(new Date(timestamp));
    } catch (_) {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
      }).format(new Date(timestamp));
    }
  }

  function normalizeEntry(raw) {
    raw = raw || {};
    var id = safeText(raw.userId || raw.uid || raw.playerId || raw.UserID || raw.id || raw.name || 'unknown-user', 140);
    var rawRank = String(raw.rank || raw.Rank || '').trim();
    var rank = /^Immortal(?:\s+[VIX]+)?$/i.test(rawRank) ? 'Immortal' : (RANKS.indexOf(rawRank) >= 0 ? rawRank : RANKS[0]);
    var isCurrentAccount = !!currentUserId() && id === String(currentUserId());
    // The signed-in account profile is the canonical source for its own current rank.
    // A stale leaderboard cache must not downgrade the student's displayed trophy.
    var ownProfile = app.profile || currentProfile || {};
    var ownRank = String(ownProfile.rank || (currentProfile && currentProfile.rank) || '');
    if (isCurrentAccount && RANKS.indexOf(ownRank) >= 0) rank = ownRank;
    var currentRP = Math.max(0, Number(isCurrentAccount && ownProfile.rankPoints != null ? ownProfile.rankPoints : (raw.rankPoints != null ? raw.rankPoints : (raw.rp != null ? raw.rp : raw.RP))) || 0);
    // Prefer explicit week totals. Older API deployments may expose the requested
    // period score as rankScore/score/boardPoints instead of weeklyRP fields.
    var weeklySource = raw.weeklyRP != null ? raw.weeklyRP
      : raw.weeklyRankPoints != null ? raw.weeklyRankPoints
      : ((selectedPeriod === 'weekly' || selectedPeriod === 'friends')
        ? (raw.rankScore != null ? raw.rankScore : raw.score != null ? raw.score : raw.boardPoints != null ? raw.boardPoints : 0)
        : 0);
    var weeklyRP = Math.max(0, Number(weeklySource) || 0);
    var monthlySource = raw.monthlyRP != null ? raw.monthlyRP
      : raw.monthlyRankPoints != null ? raw.monthlyRankPoints
      : ((selectedPeriod === 'monthly' || selectedPeriod === 'friends')
        ? (raw.rankScore != null ? raw.rankScore : raw.score != null ? raw.score : raw.boardPoints != null ? raw.boardPoints : 0)
        : 0);
    var monthlyRP = Math.max(0, Number(monthlySource) || 0);
    var xp = Math.max(0, Number(raw.xp != null ? raw.xp : raw.XP) || 0);
    // Account profile's XP progression is the canonical display rule. The API's
    // stored Level may have been calculated with an older/different formula.
    var accountLevelProgress = typeof app.getPerformanceLevelProgress === 'function'
      ? app.getPerformanceLevelProgress(xp)
      : null;
    var boardLevel = Math.max(1, Number(accountLevelProgress && accountLevelProgress.level) ||
      Number(raw.level != null ? raw.level : raw.Level) || 1);
    var boardPoints = (selectedPeriod === 'weekly' || selectedPeriod === 'friends') ? weeklyRP : monthlyRP;
    var isAdmin = raw.isAdmin === true || raw.IsAdmin === true || (isCurrentAccount && ownProfile.isAdmin === true);
    var isGoldName = isAdmin || (isCurrentAccount ? ownProfile.isGoldName === true : (raw.isGoldName === true || raw.IsGoldName === true));
    var showGoldName = isAdmin || (isCurrentAccount ? ownProfile.showGoldName !== false : (raw.showGoldName !== false && raw.ShowGoldName !== false));
    return {
      uid: id, userId: id, playerId: id,
      name: safeText(isCurrentAccount ? (ownProfile.name || ownProfile.displayName || raw.name || raw.username || raw.Name || 'Medical Student') : (raw.name || raw.username || raw.Name || 'Medical Student'), 80),
      college: safeText(isCurrentAccount ? (ownProfile.college || raw.college || raw.College || '') : (raw.college || raw.College || ''), 120),
      batch: safeText(isCurrentAccount ? (ownProfile.batch || raw.batch || raw.Batch || '') : (raw.batch || raw.Batch || ''), 40),
      // Server-owned profile avatar is authoritative for every viewer; local storage is fallback only.
      avatar: safeText(isCurrentAccount ? (ownProfile.avatar || raw.avatar || raw.Avatar || '') : (raw.avatar || raw.Avatar || profileAvatarForUser(id) || ''), 20000),
      accountType: safeText(raw.accountType || raw.AccountType || '', 20),
      lastActiveAt: safeText(raw.lastActiveAt || raw.LastSeenAt || raw.lastSeenAt || '', 40),
      bio: safeText(raw.bio || raw.Bio || '', 500),
      address: safeText(raw.address || raw.Address || '', 160),
      showBio: raw.showBio === true || String(raw.ShowBio || '').toUpperCase() === 'TRUE',
      showAddress: raw.showAddress === true || String(raw.ShowAddress || '').toUpperCase() === 'TRUE',
      isAdmin: isAdmin,
      isGoldName: isGoldName,
      isSubscriber: !isAdmin && isGoldName,
      showGoldName: showGoldName,
      guestAutoDeletionAt: safeText(raw.guestAutoDeletionAt || raw.GuestAutoDeletionAt || '', 40),
      guestDeletionPending: raw.guestDeletionPending === true || raw.GuestDeletionPending === true,
      guestDeletionScheduledAt: safeText(raw.guestDeletionScheduledAt || raw.GuestDeletionScheduledAt || '', 40),
      guestDeletionReason: safeText(raw.guestDeletionReason || raw.GuestDeletionReason || '', 240),
      xp: xp,
      totalRP: Math.max(0, Number(raw.totalRP != null ? raw.totalRP : (raw.lifetimeRP != null ? raw.lifetimeRP : raw.TotalRP)) || (isCurrentAccount ? Number(ownProfile.totalRP || ownProfile.lifetimeRP || 0) : 0)),
      lifetimeRP: Math.max(0, Number(raw.lifetimeRP != null ? raw.lifetimeRP : (raw.totalRP != null ? raw.totalRP : raw.TotalRP)) || (isCurrentAccount ? Number(ownProfile.lifetimeRP || ownProfile.totalRP || 0) : 0)),
      level: boardLevel,
      rank: rank, rankPoints: currentRP, monthlyRP: monthlyRP,
      highestWeeklyRP: Math.max(0, Number(raw.highestWeeklyRP != null ? raw.highestWeeklyRP : raw.HighestWeeklyRP) || 0, weeklyRP),
      highestMonthlyRP: Math.max(0, Number(raw.highestMonthlyRP != null ? raw.highestMonthlyRP : raw.HighestMonthlyRP) || 0, monthlyRP),
      rankProgress: isCurrentAccount && ownProfile.rankProgress && typeof ownProfile.rankProgress === 'object'
        ? ownProfile.rankProgress
        : (raw.rankProgress && typeof raw.rankProgress === 'object' ? raw.rankProgress : null),
      leaderboardRequiredRPMultiplier: Math.max(1, Number(raw.leaderboardRequiredRPMultiplier) || 1),
      weeklyRankPoints: weeklyRP, monthlyRankPoints: monthlyRP, boardPoints: boardPoints,
      quizzes: Math.max(0, Number(raw.matches != null ? raw.matches : raw.quizzes || 0)),
      accuracy: Math.max(0, Number(raw.accuracy) || 0),
      streak: Math.max(0, Number(raw.streak) || 0),
      highestStreak: Math.max(Number(raw.highestStreak || raw.HighestStreak) || 0, Number(raw.streak) || 0),
      lastStreakActivityDate: safeText(raw.lastStreakActivityDate || raw.LastStreakActivityDate || '', 10),
      streakActivityDates: Array.isArray(raw.streakActivityDates)
        ? Array.from(new Set(raw.streakActivityDates.map(String).filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(date); }))).sort().slice(-366)
        : [],
      isMine: (app.authUser && id === String(app.authUser.uid)) || (!app.authUser && id === String(localStorage.getItem(GUEST_ID_KEY) || '')),
      raw: raw
    };
  }
  function sortRows(rows) {
    return (Array.isArray(rows) ? rows : []).slice().sort(function (a, b) {
      var pa = (selectedPeriod === 'weekly' || selectedPeriod === 'friends') ? Number(a.weeklyRP != null ? a.weeklyRP : a.weeklyRankPoints || 0) : Number(a.monthlyRP != null ? a.monthlyRP : a.monthlyRankPoints || 0);
      var pb = (selectedPeriod === 'weekly' || selectedPeriod === 'friends') ? Number(b.weeklyRP != null ? b.weeklyRP : b.weeklyRankPoints || 0) : Number(b.monthlyRP != null ? b.monthlyRP : b.monthlyRankPoints || 0);
      return pb - pa || Number(b.xp || 0) - Number(a.xp || 0) ||
        String(a.name || a.username || '').localeCompare(String(b.name || b.username || ''));
    });
  }
  function isRecentlyOnline(lastActiveAt) {
    var timestamp = Date.parse(String(lastActiveAt || ''));
    return Number.isFinite(timestamp) && timestamp > 0 && Date.now() - timestamp <= 120000 && timestamp <= Date.now() + 30000;
  }
  function onlineIndicatorMarkup(row) {
    return isRecentlyOnline(row && row.lastActiveAt)
      ? '<span class="mat-online-indicator" role="img" aria-label="Active now" title="Active now"></span>'
      : '';
  }
  function normalizeRows(rows) {
    var seen = {};
    return sortRows((Array.isArray(rows) ? rows : []).map(normalizeEntry)).filter(function (row) {
      var key = String(row.userId || row.name).toLowerCase();
      if (!key || seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }
  function getMe(rows) {
    var id = currentUserId();
    return (Array.isArray(rows) ? rows : []).find(function (row) { return String(row.userId || row.uid || '') === String(id); }) || null;
  }
  function injectStyles() {
    if (document.getElementById('med-sheet-style')) return;
    var style = document.createElement('style');
    style.id = 'med-sheet-style';
    style.textContent =
      
      '.mat-rank-banner{margin:0 0 20px;padding:20px 14px 18px;border-radius:22px;background:radial-gradient(circle at 50% 0,rgba(129,140,248,.3),transparent 45%),linear-gradient(145deg,#101a31,#172744 55%,#101827);border:1px solid rgba(148,163,184,.2);color:#f8fafc;overflow:hidden}' +
      '.mat-rank-head{text-align:center;display:flex;flex-direction:column;gap:4px;margin-bottom:12px}.mat-rank-head strong{font-size:11px;letter-spacing:.18em;color:#c4b5fd}.mat-rank-head small{font-size:12px;color:#cbd5e1}' +
      '.mat-rank-rail{display:flex;align-items:center;width:100%;max-width:none;box-sizing:border-box;margin:0;gap:8px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;cursor:grab;user-select:none;padding:9px max(0px,calc((100% - 76px)/2)) 12px;scroll-snap-type:x mandatory}.mat-rank-rail.is-mouse-dragging{cursor:grabbing;scroll-snap-type:none}.mat-rank-rail::-webkit-scrollbar{display:none}' +
      '.mat-rank-tier{flex:0 0 76px;min-width:76px;min-height:88px;border:1px solid rgba(148,163,184,.22);border-radius:15px;padding:8px 5px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;opacity:.67;transform:scale(.92);transition:transform .18s ease,opacity .18s ease,box-shadow .18s ease,border-color .18s ease;scroll-snap-align:center;color:#f8fafc;background:rgba(15,23,42,.72);cursor:pointer;font-size:11px;font-weight:850;text-align:center}.mat-rank-tier.is-active{flex-basis:118px;min-width:118px;min-height:108px;opacity:1;transform:scale(1);border-color:rgba(255,255,255,.6);box-shadow:0 0 0 2px rgba(255,255,255,.08),0 12px 26px rgba(0,0,0,.22)}.mat-rank-tier i{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;font-size:18px;background:rgba(255,255,255,.1)}.mat-rank-tier.is-active i{width:43px;height:43px;font-size:22px}.mat-rank-tier small{font-size:8px;letter-spacing:.07em;opacity:.8}.mat-rank-tier.bronze i{color:#f1b47b;background:linear-gradient(145deg,#6e442c,#bd804f)}.mat-rank-tier.silver i{color:#e2e8f0;background:linear-gradient(145deg,#475569,#94a3b8)}.mat-rank-tier.gold i{color:#fff1aa;background:linear-gradient(145deg,#8b5e0b,#eab308)}.mat-rank-tier.platinum i{color:#ddd6fe;background:linear-gradient(145deg,#6d28d9,#a78bfa)}.mat-rank-tier.diamond i{color:#cffafe;background:linear-gradient(145deg,#0e7490,#67e8f9)}.mat-rank-tier.master i,.mat-rank-tier.grandmaster i,.mat-rank-tier.legend i,.mat-rank-tier.immortal i{color:#fde68a;background:linear-gradient(145deg,#7f1d1d,#f59e0b)}' +
      '.mat-rank-progress{padding:8px 9px 0}.mat-rank-progress-line{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}.mat-rank-progress-line>span:first-child{display:flex;flex-direction:column;gap:3px}.mat-rank-progress-line strong{font-size:13px}.mat-rank-progress-line small,.mat-rank-foot{font-size:11px;color:#cbd5e1}.mat-rank-rp{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:0 0 auto;padding:6px 10px;border:1px solid rgba(250,204,21,.32);border-radius:999px;background:linear-gradient(135deg,rgba(250,204,21,.16),rgba(245,158,11,.08));box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 3px 10px rgba(0,0,0,.12);font-size:12px;font-weight:950;color:#fde68a;white-space:nowrap}.mat-rank-track{position:relative;height:11px;border-radius:99px;background:rgba(148,163,184,.25);margin:14px 10px 8px}.mat-rank-track>span{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#a78bfa,#fbbf24);transition:width .35s ease}.mat-rank-track>i{position:absolute;top:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:23px;height:23px;border-radius:50%;background:#fef3c7;color:#a16207;border:2px solid #fff7ed;box-shadow:0 2px 8px rgba(0,0,0,.3)}.mat-rank-foot{display:flex;justify-content:space-between;gap:8px}.mat-rank-locked{display:flex;gap:10px;align-items:center;border:1px solid rgba(148,163,184,.25);border-radius:14px;padding:12px;background:rgba(15,23,42,.46);font-size:12px;line-height:1.6}' +
      '#med-rank-controls{position:fixed;z-index:9998;top:13px;right:16px;display:flex;align-items:center;justify-content:flex-end;gap:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;backdrop-filter:none;color:#f8fafc;pointer-events:none}#med-rank-controls .mat-top-icon{pointer-events:auto}body.exam-active #med-rank-controls{display:none}.mat-top-icon{position:relative;display:grid;place-items:center;width:39px;height:39px;border-radius:11px;border:1px solid rgba(148,163,184,.18);background:rgba(255,255,255,.05);color:#e2e8f0;font-size:16px;cursor:pointer;transition:transform .18s ease,border-color .18s ease,background .18s ease,box-shadow .18s ease}.mat-top-icon:hover{transform:translateY(-1px);border-color:rgba(110,231,183,.55);background:rgba(16,185,129,.12);box-shadow:0 7px 18px rgba(16,185,129,.12)}.mat-top-icon:first-child{color:#fb923c}.mat-streak-control{display:flex;align-items:center;justify-content:center;gap:6px;width:auto;min-width:98px;height:35px;padding:0 8px;border-color:rgba(251,146,60,.28);background:linear-gradient(135deg,rgba(249,115,22,.12),rgba(245,158,11,.06))}.mat-streak-control>i{color:#fb923c;font-size:19px;filter:drop-shadow(0 0 5px rgba(251,146,60,.28));transform-origin:50% 85%;animation:matStreakFlame 1.15s ease-in-out infinite alternate}.mat-top-streak-count{font-size:18px;line-height:1;font-weight:950;color:#fff7ed;font-variant-numeric:tabular-nums}.mat-streak-copy{font-size:8px;line-height:1.2;font-weight:950;letter-spacing:.08em;color:#fed7aa;white-space:nowrap}.mat-info-control{color:#c4b5fd;border-color:rgba(167,139,250,.4);background:linear-gradient(145deg,rgba(139,92,246,.22),rgba(79,70,229,.12));box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 0 15px rgba(139,92,246,.08)}.mat-info-glyph{display:grid;place-items:center;width:20px;height:20px;border:2px solid currentColor;border-radius:50%;font-family:Georgia,serif;font-style:normal;font-size:13px;font-weight:900;line-height:1;color:#ddd6fe;box-shadow:0 0 0 3px rgba(167,139,250,.09),inset 0 1px 3px rgba(255,255,255,.12)}.mat-info-control:hover .mat-info-glyph{background:rgba(167,139,250,.16);box-shadow:0 0 0 4px rgba(167,139,250,.12),0 0 12px rgba(167,139,250,.22)}.mat-top-rp{display:flex;align-items:center;gap:7px;height:39px;padding:0 11px;border-radius:11px;background:rgba(255,255,255,.05);border:1px solid rgba(148,163,184,.18);color:#f8fafc;font-weight:950;white-space:nowrap;cursor:pointer}.mat-top-rp i{color:#facc15}' +
      '.mat-overlay{position:fixed;inset:0;z-index:10020;display:flex;align-items:center;justify-content:center;padding:17px;background:rgba(2,6,23,.7);backdrop-filter:blur(8px)}.mat-overlay.hidden{display:none}.mat-dialog{position:relative;width:min(100%,520px);max-height:min(86vh,760px);overflow:auto;border:1px solid rgba(148,163,184,.24);border-radius:23px;padding:24px;background:var(--surface,#fff);color:var(--text,#0f172a);box-shadow:0 28px 80px rgba(0,0,0,.36)}.dark .mat-dialog{background:#101827;color:#f8fafc}.mat-dialog h2{font-size:21px;font-weight:950;margin:0 34px 8px 0}.mat-dialog-note{font-size:13px;color:var(--muted,#64748b);margin:0 0 15px;line-height:1.6}.mat-close{position:absolute;right:13px;top:11px;width:35px;height:35px;border-radius:11px;background:rgba(148,163,184,.14);font-size:24px}.mat-player-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:15px 0}.mat-player-stat{padding:11px;border-radius:13px;background:rgba(148,163,184,.12)}.mat-player-stat small{display:block;font-size:11px;color:var(--muted,#64748b)}.mat-player-stat strong{display:block;margin-top:4px;font-size:15px;overflow-wrap:anywhere}.leaderboard-period-tab.is-active{border-color:#0d9488!important;background:rgba(13,148,136,.1)!important;color:#0d9488!important}.leader-tier-trophy{font-size:13px;vertical-align:middle}' +
      '@media(max-width:650px){.mat-rank-rail{width:100%;max-width:none;gap:9px;padding:9px 0 10px}#med-rank-controls{top:9px;right:8px;gap:0;padding:0}.mat-top-icon{width:33px;height:33px}.mat-streak-control{width:auto;min-width:86px;height:33px;padding:0 6px;gap:4px}.mat-top-streak-count{font-size:14px}.mat-streak-copy{font-size:7px}.mat-info-control{width:35px;height:35px}.mat-info-glyph{width:18px;height:18px;font-size:12px}.mat-top-rp{height:35px;padding:0 8px;font-size:12px}main{padding-top:68px!important}.mat-dialog{padding:20px 15px}.mat-rank-rail{gap:6px}.mat-rank-tier{flex-basis:69px;min-width:69px;min-height:82px}.mat-rank-tier.is-active{flex-basis:105px;min-width:105px;min-height:100px}}';
    style.textContent += '@keyframes matStreakFlame{0%{transform:translateY(0) scale(1) rotate(-3deg);filter:drop-shadow(0 0 3px rgba(251,146,60,.24))}100%{transform:translateY(-2px) scale(1.13) rotate(3deg);filter:drop-shadow(0 0 9px rgba(251,146,60,.62))}}@media(prefers-reduced-motion:reduce){.mat-streak-control>i{animation:none}}@keyframes matRefreshSpin{to{transform:rotate(360deg)}}.mat-refresh-spin{animation:matRefreshSpin .8s linear infinite}.is-refreshing{cursor:progress;opacity:.8}.mat-progress-star-label{position:absolute;top:calc(100% + 9px);z-index:3;transform:translateX(-50%);font-size:9px;font-weight:800;line-height:1;color:var(--text,#cbd5e1);white-space:nowrap;pointer-events:none;transition:left .35s ease}.mat-progress-star{position:absolute;top:50%;z-index:3;display:grid;place-items:center;width:26px;height:26px;transform:translate(-50%,-50%);color:#fbbf24;font-size:21px;line-height:1;filter:drop-shadow(0 2px 3px rgba(15,23,42,.38));pointer-events:none;transition:left .35s ease}.mat-progress-star i{font-style:normal}.mat-rank-banner{margin:8px 0 18px;padding:0;background:transparent;border:0;border-radius:0;box-shadow:none;color:var(--text,#0f172a);overflow:visible}.mat-rank-head{text-align:left;margin:0 0 8px;gap:2px}.mat-rank-head strong{color:var(--brand,#059669);letter-spacing:.14em}.mat-rank-head small{color:var(--muted,#64748b)}.mat-rank-rail{display:flex;align-items:flex-end;width:100%;max-width:none;box-sizing:border-box;gap:15px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;padding:12px 0 14px;scroll-snap-type:x mandatory}.mat-rank-tier{flex:0 0 64px;min-width:64px;min-height:88px;padding:0 2px 5px;border:0!important;border-radius:0!important;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;opacity:.7;transform:scale(.94);transition:transform .2s ease,opacity .2s ease,color .2s ease;scroll-snap-align:center;color:var(--muted,#64748b);background:transparent!important;box-shadow:none!important;cursor:pointer;font-size:10px;font-weight:850;text-align:center}.mat-rank-tier.is-active{flex-basis:72px;min-width:72px;min-height:96px;opacity:1;transform:scale(1.08);color:var(--text,#0f172a);border:0!important;box-shadow:none!important}.mat-rank-tier .vault-rank-trophy-svg{display:block;width:43px;height:49px;filter:drop-shadow(0 3px 2px #0002);transition:width .2s ease,height .2s ease,filter .2s ease}.mat-rank-tier.is-active .vault-rank-trophy-svg{width:62px;height:69px;filter:drop-shadow(0 6px 4px #0003)}.mat-rank-tier>span{display:block;font-size:10px;font-weight:850;line-height:1.2;white-space:nowrap}.mat-rank-tier small,.mat-rank-tier i{display:none!important}.mat-rank-tier.is-active>span{font-size:11px;color:var(--brand,#047857)}.mat-rank-progress{padding:5px 0 0}.mat-rank-progress-line{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:9px}.mat-rank-progress-line>span:first-child{display:flex;flex-direction:column;gap:3px}.mat-rank-progress-line strong{font-size:13px}.mat-rank-progress-line small,.mat-rank-foot{font-size:11px;color:var(--muted,#64748b)}.mat-rank-rp{display:inline-flex;align-items:center;gap:7px;font-weight:950;color:#b7791f;white-space:nowrap}.mat-rank-rp .mat-rank-rp-star{font-size:20px!important;color:#facc15;filter:drop-shadow(0 1px 3px rgba(180,83,9,.45))}.mat-rank-track{position:relative;height:12px;border-radius:99px;background:rgba(148,163,184,.22);margin:24px 1px 12px;overflow:visible;box-shadow:inset 0 1px 2px rgba(15,23,42,.10)}.mat-rank-track>span:not(.mat-progress-star){position:relative;z-index:1;display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#B97816,#E5A928,#FFD66B);transition:width .35s ease,background .25s ease}.mat-rank-track.is-safe>span:not(.mat-progress-star){background:linear-gradient(90deg,#087A54,#16A36A,#65DDAA)!important;box-shadow:0 0 8px rgba(22,163,106,.2)}.mat-rank-track.is-completed>span:not(.mat-progress-star){background:linear-gradient(90deg,#6725B8,#9333EA,#D19AFF)!important;box-shadow:0 0 8px rgba(147,51,234,.22)}.mat-rank-zones.is-promotion>.mat-rank-fill{background:linear-gradient(90deg,#6725B8,#9333EA,#D19AFF)!important;box-shadow:0 0 8px rgba(147,51,234,.22)}.mat-rank-track>.mat-safe-zone-marker{position:absolute;top:-7px;bottom:-7px;width:4px;height:auto;transform:translateX(-50%);border-radius:99px;background:#047857;border:2px solid var(--surface,#fff);box-shadow:0 0 0 2px rgba(16,185,129,.28);z-index:2}.mat-rank-track>.mat-safe-zone-marker:before{content:"SAFE ZONE";position:absolute;left:50%;bottom:calc(100% + 7px);transform:translateX(-50%);padding:4px 7px;border-radius:6px;background:#047857;color:#fff;font-size:9px;font-weight:950;letter-spacing:.04em;line-height:1;white-space:nowrap;box-shadow:0 2px 5px rgba(4,120,87,.2)}.mat-rank-track.is-safe .mat-progress-star{color:#10b981;filter:drop-shadow(0 2px 4px rgba(5,150,105,.4))}.mat-rank-track.is-safe .mat-safe-zone-marker{background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.2)}.mat-safe-zone-caption{display:flex;align-items:center;gap:7px;width:fit-content;max-width:100%;margin-top:9px;padding:7px 10px;border:1px solid rgba(16,185,129,.24);border-radius:10px;background:rgba(16,185,129,.08);font-size:11px;font-weight:850;color:#047857}.mat-safe-zone-caption.at-risk{border-color:rgba(245,158,11,.25);background:rgba(245,158,11,.09);color:#b45309}.mat-safe-zone-caption i{font-size:13px}.mat-safe-zone-caption>span{display:inline;white-space:nowrap}.mat-safe-zone-caption>span>strong,.mat-safe-zone-caption>span>small{display:inline}.mat-safe-zone-caption>span>small:before{content:\' · \'}.mat-safe-zone-caption{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;color:#059669}.mat-safe-zone-caption.at-risk{color:#d97706}.mat-rank-locked{display:flex;gap:10px;align-items:center;border:1px solid rgba(148,163,184,.25);border-radius:14px;padding:12px;background:rgba(148,163,184,.08);font-size:12px;line-height:1.6}.mat-rule-list{display:grid;gap:9px;margin-top:18px}.mat-rules-kicker{display:inline-flex;align-items:center;gap:7px;font-size:10px;font-weight:950;letter-spacing:.14em;color:#059669;margin-bottom:8px}.mat-rules-dialog h2{margin-top:0}.mat-rule-list details{overflow:hidden;border:1px solid var(--line,rgba(148,163,184,.24));border-radius:15px;background:var(--surface-2,rgba(148,163,184,.05));transition:border-color .18s,background .18s}.mat-rule-list details[open]{border-color:rgba(16,185,129,.4);background:color-mix(in srgb,#10b981 5%,var(--surface,#fff))}.mat-rule-list summary{display:flex;align-items:center;gap:10px;padding:12px;list-style:none;cursor:pointer}.mat-rule-list summary::-webkit-details-marker{display:none}.mat-rule-list summary>span:nth-child(2){display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}.mat-rule-list summary strong{font-size:13px;font-weight:900}.mat-rule-list summary small{font-size:11px;color:var(--muted,#64748b)}.mat-rule-icon{display:grid;place-items:center;flex:0 0 36px;width:36px;height:36px;border-radius:11px;background:rgba(16,185,129,.12);color:#059669;font-size:15px}.mat-rule-icon.reward{background:rgba(217,119,6,.13);color:#d97706}.mat-rule-icon.trophy{background:rgba(139,92,246,.13);color:#8b5cf6}.mat-rule-icon.weekly{background:rgba(14,165,233,.13);color:#0284c7}.mat-rule-icon.board{background:rgba(99,102,241,.13);color:#6366f1}.mat-rule-icon.account{background:rgba(100,116,139,.13);color:#64748b}.mat-rule-chevron{font-size:11px;color:var(--muted,#64748b);transition:transform .18s}.mat-rule-list details[open] .mat-rule-chevron{transform:rotate(180deg)}.mat-rule-list details>div{padding:0 14px 14px 58px;font-size:12px;line-height:1.75;color:var(--muted,#64748b)}.mat-rule-list details>.mat-safe-rule-content{padding:4px 16px 17px 58px;color:var(--text,#334155)}.mat-safe-rule-bullets{list-style:none;display:grid;gap:9px;margin:0;padding:0}.mat-safe-rule-bullets li{position:relative;padding:10px 12px 10px 35px;border:1px solid rgba(16,185,129,.16);border-radius:11px;background:linear-gradient(115deg,rgba(16,185,129,.065),rgba(16,185,129,.018));font-size:12px;line-height:1.7;color:var(--muted,#64748b)}.mat-safe-rule-bullets li:before{content:"";position:absolute;left:13px;top:16px;width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 0 4px rgba(16,185,129,.12)}.mat-safe-rule-bullets li strong{color:var(--text,#0f172a);font-weight:900}.mat-safe-rule-bullets li:first-child{border-color:rgba(16,185,129,.32);background:linear-gradient(115deg,rgba(16,185,129,.12),rgba(16,185,129,.04))}@media(max-width:560px){.mat-rule-list details>.mat-safe-rule-content{padding:2px 11px 13px 11px}.mat-safe-rule-bullets{gap:7px}.mat-safe-rule-bullets li{padding:9px 9px 9px 30px;font-size:12px;border-radius:10px}.mat-safe-rule-bullets li:before{left:11px;top:15px;width:6px;height:6px}}.mat-rules-foot{display:flex;gap:7px;margin:16px 0 0;font-size:11px;line-height:1.7;color:var(--muted,#64748b)}.leader-safe-status{display:block;margin-top:5px;color:#059669;font-size:10px;font-weight:850}.leader-risk-status{display:block;margin-top:5px;color:#d97706;font-size:10px;font-weight:850}.safe-zone-divider td{padding:12px 8px!important;border-top:2px solid #10b981!important;border-bottom:2px solid #10b981!important;text-align:center!important;background:color-mix(in srgb,#10b981 5%,var(--surface,#fff));color:#059669!important;font-weight:950;letter-spacing:.12em}.safe-zone-divider td:before{content:"";display:inline-block;width:24px;height:1px;vertical-align:middle;background:#10b981;margin:0 10px}.safe-zone-divider td:after{content:"";display:inline-block;width:24px;height:1px;vertical-align:middle;background:#10b981;margin:0 10px}.promotion-zone-divider td{padding:12px 8px!important;border-top:2px solid #a855f7!important;border-bottom:2px solid #a855f7!important;text-align:center!important;background:linear-gradient(90deg,color-mix(in srgb,#8b5cf6 7%,var(--surface,#fff)),color-mix(in srgb,#d946ef 8%,var(--surface,#fff)));color:#a855f7!important;font-weight:950;letter-spacing:.12em}.promotion-zone-divider td:before,.promotion-zone-divider td:after{content:"";display:inline-block;width:24px;height:1px;vertical-align:middle;background:#c084fc;margin:0 10px}.promotion-zone-divider td i{margin-right:6px}.leaderboard-period-tab{transition:background .18s,border-color .18s,color .18s}.leaderboard-period-tab.is-active{background:#047857!important;border-color:#047857!important;color:#fff!important}.mat-student-profile{max-width:1050px}.mat-student-profile-hero{display:flex;align-items:center;gap:16px;padding:24px;border-bottom:1px solid var(--line,rgba(148,163,184,.2))}.mat-student-profile-avatar{display:grid;place-items:center;flex:0 0 76px;width:76px;height:76px;border-radius:50%;overflow:hidden;background:var(--surface-2,rgba(148,163,184,.12));font-size:26px;font-weight:900}.mat-student-profile-avatar img{width:100%;height:100%;object-fit:cover}.mat-student-profile-title{font-size:clamp(23px,4vw,31px);font-weight:950;line-height:1.2;overflow-wrap:anywhere}.mat-student-profile-meta{font-size:13px;color:var(--muted,#64748b);line-height:1.7}.mat-student-profile-stat{padding:16px;border:1px solid var(--line,rgba(148,163,184,.2));border-radius:17px;background:var(--surface,#fff)}.mat-student-profile-stat small{display:block;font-size:11px;color:var(--muted,#64748b);font-weight:750}.mat-student-profile-stat strong{display:block;margin-top:5px;font-size:23px;font-weight:950;overflow-wrap:anywhere}.mat-student-vault-trophy{display:flex;align-items:center;gap:13px;padding:18px 0}.mat-student-vault-trophy svg{width:66px;height:74px;filter:drop-shadow(0 6px 4px #0002)}.mat-student-vault-trophy strong{display:block;font-size:17px;font-weight:950}.mat-student-vault-trophy small{display:block;color:var(--muted,#64748b);font-size:12px;margin-top:3px}.mat-profile-actions{display:flex;gap:8px;flex-wrap:wrap}.mat-profile-actions button{min-height:40px;padding:9px 13px;border:1px solid var(--line,rgba(148,163,184,.25));border-radius:11px;font-size:12px;font-weight:850;background:var(--surface,#fff);color:var(--text,#0f172a)}.mat-profile-actions button.primary{border-color:#059669;background:#059669;color:#fff}.mat-profile-actions button.danger{border-color:rgba(220,38,38,.35);color:#dc2626}.mat-friends-request{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px;border:1px solid var(--line,rgba(148,163,184,.2));border-radius:13px;margin-top:8px}.mat-friends-request strong{font-size:13px}.mat-friends-request small{display:block;color:var(--muted,#64748b);font-size:11px}.mat-profile-empty{padding:22px;border:1px dashed var(--line,rgba(148,163,184,.25));border-radius:14px;color:var(--muted,#64748b);font-size:13px;line-height:1.7}.mat-profile-gate-notice{display:flex;align-items:flex-start;gap:11px;margin:0 0 16px;padding:14px 15px;border:1px solid rgba(217,119,6,.28);border-radius:14px;background:linear-gradient(135deg,rgba(245,158,11,.10),rgba(16,185,129,.05));color:var(--text,#0f172a)}.mat-profile-gate-notice>i{display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;border-radius:11px;background:rgba(217,119,6,.13);color:#d97706}.mat-profile-gate-notice span{display:flex;flex-direction:column;gap:4px}.mat-profile-gate-notice strong{font-size:13px;font-weight:900}.mat-profile-gate-notice small{font-size:12px;line-height:1.6;color:var(--muted,#64748b)}.mat-profile-gate-notice[hidden]{display:none!important}@media(max-width:650px){#med-rank-controls{top:9px;right:8px;gap:4px;padding:4px}.mat-streak-control{min-width:92px;height:35px;padding:0 7px;gap:5px}.mat-top-streak-count{font-size:15px}.mat-streak-copy{font-size:7px}.mat-rank-banner{margin:4px 0 10px}.mat-rank-rail{width:100%;max-width:none;gap:9px;padding:9px 0 10px}.mat-rank-tier{flex-basis:54px;min-width:54px;min-height:74px}.mat-rank-tier.is-active{flex-basis:65px;min-width:65px;min-height:88px}.mat-rank-tier .vault-rank-trophy-svg{width:37px;height:42px}.mat-rank-tier.is-active .vault-rank-trophy-svg{width:54px;height:61px}.mat-rank-progress-line{align-items:flex-start}.mat-student-profile-hero{padding:18px 14px;align-items:flex-start}.mat-student-profile-avatar{flex-basis:60px;width:60px;height:60px}.mat-student-profile-stat{padding:12px}.mat-student-profile-stat strong{font-size:20px}.mat-rule-list details>div{padding-left:14px}.mat-rule-list summary{padding:10px}.mat-rule-icon{flex-basis:32px;width:32px;height:32px}}';
    style.textContent += '#leaderboard-list .overflow-x-auto{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}#leaderboard-list table{width:100%;min-width:790px;table-layout:fixed;border-collapse:separate;border-spacing:0}#leaderboard-list thead th{width:auto;text-align:right;vertical-align:bottom;white-space:normal;overflow-wrap:anywhere;font-size:12px;font-weight:850}#leaderboard-list thead th:nth-child(1),#leaderboard-body td:nth-child(1){width:25%}#leaderboard-list thead th:nth-child(2),#leaderboard-body td:nth-child(2){width:23%}#leaderboard-list thead th:nth-child(3),#leaderboard-body td:nth-child(3){width:15%}#leaderboard-list thead th:nth-child(4),#leaderboard-body td:nth-child(4){width:13%}#leaderboard-list thead th:nth-child(5),#leaderboard-body td:nth-child(5){width:24%}#leaderboard-body td{vertical-align:middle;overflow-wrap:anywhere}#leaderboard-body td.leader-college,#leaderboard-body td.leader-batch{white-space:normal;word-break:normal;overflow-wrap:anywhere;font-size:12px}#leaderboard-body td.leader-xp{white-space:nowrap;font-size:12px}#leaderboard-body td.leader-rank-points{font-size:13px;min-width:0;text-align:right}#leaderboard-body .leader-person{display:flex;align-items:center;gap:8px;min-width:0}#leaderboard-body .leader-person>span:last-child{min-width:0;overflow-wrap:anywhere}#leaderboard-body .leader-avatar{flex:0 0 34px}#leaderboard-body .leader-rank-trophy{display:inline-flex;align-items:center;justify-content:flex-end;gap:5px;max-width:100%;white-space:normal}#leaderboard-body .leader-rank-trophy-copy{min-width:0}#leaderboard-body .leader-rank-trophy-copy strong{white-space:normal;overflow-wrap:anywhere}@media(max-width:640px){#leaderboard-list table{min-width:790px}#leaderboard-list thead th{padding:10px 7px;font-size:11px}#leaderboard-body td{padding:10px 7px}#leaderboard-body td:nth-child(5){font-size:12px}}';
    style.textContent += '.safe-zone-divider td{width:auto!important;white-space:normal!important;}';
    /* High-density leaderboard: keep every table cell on one line and shorten rows. */
    style.textContent += '#leaderboard-list .overflow-x-auto{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}#leaderboard-list table{width:100%!important;min-width:700px!important;table-layout:fixed;border-collapse:collapse;border-spacing:0}#leaderboard-list thead th,#leaderboard-body td{box-sizing:border-box;padding:4px 5px!important;line-height:1.12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#leaderboard-list thead th{padding:5px!important;font-size:10px!important;line-height:1.1;white-space:nowrap!important}#leaderboard-list thead th:nth-child(1),#leaderboard-body td:nth-child(1){width:32%!important;text-align:left}#leaderboard-list thead th:nth-child(2),#leaderboard-body td:nth-child(2){width:20%!important}#leaderboard-list thead th:nth-child(3),#leaderboard-body td:nth-child(3){width:13%!important}#leaderboard-list thead th:nth-child(4),#leaderboard-body td:nth-child(4){width:11%!important}#leaderboard-list thead th:nth-child(5),#leaderboard-body td:nth-child(5){width:24%!important}#leaderboard-body tr.leader-row{height:31px}#leaderboard-body td{font-size:10px!important}#leaderboard-body td.leader-college,#leaderboard-body td.leader-batch,#leaderboard-body td.leader-xp{font-size:10px!important;white-space:nowrap!important;overflow:hidden;text-overflow:ellipsis;word-break:normal;overflow-wrap:normal}#leaderboard-body .leader-person{display:flex;align-items:center;gap:5px;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden}#leaderboard-body .leader-avatar{width:24px!important;height:24px!important;flex:0 0 24px!important;border-radius:50%!important}#leaderboard-body .leader-person>span:last-child{display:flex;align-items:center;gap:4px;min-width:0;flex:1;white-space:nowrap;overflow:hidden}#leaderboard-body .leader-person b{display:block;min-width:0;max-width:100%;font-size:11px!important;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#leaderboard-body .leader-person em{flex:0 0 auto;margin:0!important;font-size:8px!important;padding:1px 4px!important}#leaderboard-body td.leader-rank-points{font-size:10px!important;line-height:1.1;text-align:right;white-space:nowrap!important;overflow:hidden;text-overflow:ellipsis}#leaderboard-body .leader-rank-number{display:inline!important;font-size:11px!important;line-height:1.1;font-weight:950;white-space:nowrap}#leaderboard-body .leader-points-label{display:inline!important;margin:0 0 0 3px!important;font-size:10px!important;line-height:1.1;white-space:nowrap}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{display:inline!important;margin:0 0 0 3px!important;font-size:9px!important;line-height:1.1;white-space:nowrap}#leaderboard-body .leader-safe-status{color:#059669}#leaderboard-body .leader-risk-status{color:#d97706}.leaderboard-podium{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:6px!important;margin:0 0 8px!important}.podium-card,.podium-card.podium-1{padding:7px 5px!important;margin:0!important;transform:none!important;border-radius:12px!important;gap:3px!important;box-shadow:none!important}.podium-avatar{width:30px!important;height:30px!important;border-radius:50%!important}.podium-place-label{font-size:10px!important}.podium-card strong{display:block;max-width:100%;font-size:11px!important;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.podium-card span{font-size:10px!important;line-height:1.1}.podium-card small{font-size:9px!important;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media(max-width:640px){#leaderboard-list table{min-width:660px!important}#leaderboard-list thead th{padding:4px!important;font-size:9px!important}#leaderboard-body td{padding:3px 4px!important}#leaderboard-body .leader-avatar{width:22px!important;height:22px!important;flex-basis:22px!important}#leaderboard-body .leader-person{gap:4px}#leaderboard-body .leader-person b{font-size:10px!important}#leaderboard-body .leader-points-label{font-size:9px!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{font-size:8px!important}}';
    /* Final leaderboard table polish: concise rows, centered headers, no trophy-driven height. */
    style.textContent += '#leaderboard-list table{border-collapse:collapse!important;border-spacing:0!important;table-layout:fixed!important}#leaderboard-list thead th{height:24px!important;padding:3px 4px!important;text-align:center!important;vertical-align:middle!important;line-height:1!important;font-size:10px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important}#leaderboard-body tr.leader-row{height:26px!important;min-height:0!important}#leaderboard-body td{height:26px!important;padding:2px 4px!important;line-height:1.05!important;vertical-align:middle!important}#leaderboard-body .leader-avatar{width:20px!important;height:20px!important;flex-basis:20px!important}#leaderboard-body .leader-person{gap:4px!important}#leaderboard-body .leader-person b{font-size:10px!important;line-height:1!important}#leaderboard-body .leader-person em{font-size:7px!important;line-height:1!important;padding:1px 3px!important}#leaderboard-body td.leader-college,#leaderboard-body td.leader-batch,#leaderboard-body td.leader-xp{font-size:10px!important;line-height:1.05!important}#leaderboard-body td.leader-rank-points{font-size:10px!important;line-height:1!important;text-align:center!important;white-space:nowrap!important}#leaderboard-body .leader-rank-number,#leaderboard-body .leader-points-label,#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{line-height:1!important;white-space:nowrap!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{font-size:8px!important;margin-left:2px!important}@media(max-width:640px){#leaderboard-list thead th{height:22px!important;padding:2px 3px!important;font-size:9px!important}#leaderboard-body tr.leader-row,#leaderboard-body td{height:24px!important}#leaderboard-body td{padding:2px 3px!important}#leaderboard-body .leader-avatar{width:18px!important;height:18px!important;flex-basis:18px!important}#leaderboard-body .leader-person b{font-size:9px!important}}';
    style.textContent += '.mat-rank-zones{overflow:visible!important;margin-top:28px!important;margin-bottom:30px!important}.mat-rank-zones .mat-rank-fill{position:relative;z-index:1;display:block;height:100%;border-radius:99px;transition:width .35s ease,background .25s ease}.mat-rank-zones .mat-progress-star{z-index:4}.mat-rank-zones.is-safe .mat-progress-star{color:#10b981}.mat-rank-zones.is-promotion .mat-progress-star{color:#e879f9;filter:drop-shadow(0 0 5px rgba(192,38,211,.65))}.mat-rank-zone-legend{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-top:9px;font-size:10px;font-weight:850}.mat-rank-zone-legend>span{display:inline-flex;align-items:center;gap:5px}.mat-rank-zone-legend i{display:inline-block;width:8px;height:8px;border-radius:50%}.mat-zone-legend-safe{color:#059669}.mat-zone-legend-safe i{background:#10b981}.mat-zone-legend-promotion{color:#a855f7}.mat-zone-legend-promotion i{background:#c084fc}.mat-safe-zone-caption{display:flex;align-items:flex-start;gap:8px}.mat-safe-zone-caption>span{display:flex;flex-direction:column;gap:3px}.mat-safe-zone-caption strong{font-size:11px}.mat-safe-zone-caption small{font-size:10px;font-weight:650;line-height:1.5}.mat-safe-zone-caption.is-promotion{border-color:rgba(192,38,211,.35);background:linear-gradient(100deg,rgba(124,58,237,.10),rgba(217,70,239,.12));color:#a21caf}@media(max-width:650px){.mat-rank-zones{margin-top:29px!important}.mat-rank-zone-legend{font-size:9px}}';

/* Final 4-column leaderboard layout: Student, College, Batch, RP. Keep the student identity left-aligned and center all data columns. */
    style.textContent += '#leaderboard-list .overflow-x-auto{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}#leaderboard-list table{width:100%!important;min-width:660px!important;table-layout:fixed!important;border-collapse:collapse!important;border-spacing:0!important}#leaderboard-list thead th{width:auto!important;text-align:center!important;vertical-align:middle!important;white-space:nowrap!important}#leaderboard-list thead th:nth-child(1),#leaderboard-body td:nth-child(1){width:34%!important;text-align:left!important}#leaderboard-list thead th:nth-child(2),#leaderboard-body td:nth-child(2){width:22%!important;text-align:center!important}#leaderboard-list thead th:nth-child(3),#leaderboard-body td:nth-child(3){width:18%!important;text-align:center!important}#leaderboard-list thead th:nth-child(4),#leaderboard-body td:nth-child(4){width:26%!important;text-align:center!important}#leaderboard-body td.leader-college,#leaderboard-body td.leader-batch{white-space:normal!important;overflow-wrap:anywhere;text-align:center!important}#leaderboard-body td.leader-rank-points{white-space:normal!important;text-align:center!important}#leaderboard-body .leader-rank-number,#leaderboard-body .leader-points-label,#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{display:block!important;text-align:center!important;white-space:normal!important;overflow-wrap:anywhere!important}#leaderboard-body .leader-points-label{margin-top:3px!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{margin:4px 0 0!important;font-size:9px!important;line-height:1.15!important}@media(max-width:640px){#leaderboard-list table{min-width:660px!important}#leaderboard-list thead th{padding:4px 3px!important;font-size:9px!important}#leaderboard-body td{padding:4px 3px!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{font-size:8px!important}}';
/* Compact three-column leaderboard: prevent status truncation and remove unnecessary whitespace. */
style.textContent += '#leaderboard-list .overflow-x-auto{width:100%;max-width:100%;overflow-x:visible!important}#leaderboard-list table{width:100%!important;min-width:0!important;table-layout:fixed!important;border-collapse:collapse!important;border-spacing:0!important}#leaderboard-list thead th{padding:5px 4px!important;text-align:center!important;vertical-align:middle!important;white-space:normal!important;line-height:1.15!important;font-size:11px!important}#leaderboard-list thead th:nth-child(1),#leaderboard-body td:nth-child(1){width:38%!important;text-align:left!important}#leaderboard-list thead th:nth-child(2),#leaderboard-body td:nth-child(2){width:25%!important;text-align:center!important}#leaderboard-list thead th:nth-child(3),#leaderboard-body td:nth-child(3){width:37%!important;text-align:center!important}#leaderboard-body tr.leader-row{height:auto!important;min-height:0!important}#leaderboard-body td{height:auto!important;padding:5px 4px!important;line-height:1.2!important;vertical-align:middle!important;overflow:visible!important}#leaderboard-body .leader-person{display:flex;align-items:center;gap:6px!important;min-width:0}#leaderboard-body .leader-person b{white-space:normal!important;overflow-wrap:anywhere!important;font-size:11px!important;line-height:1.15!important}#leaderboard-body .leader-avatar{width:24px!important;height:24px!important;flex:0 0 24px!important}#leaderboard-body td.leader-college{white-space:normal!important;overflow-wrap:anywhere!important;text-align:center!important;font-size:10px!important}#leaderboard-body td.leader-rank-points{white-space:normal!important;overflow:visible!important;text-overflow:clip!important;text-align:center!important;font-size:11px!important;line-height:1.15!important}#leaderboard-body .leader-rank-number,#leaderboard-body .leader-points-label,#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{display:block!important;text-align:center!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:normal!important;line-height:1.2!important}#leaderboard-body .leader-points-label{margin-top:2px!important;font-size:10px!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{margin:3px 0 0!important;font-size:10px!important}#leaderboard-body .leader-safe-status i,#leaderboard-body .leader-risk-status i{display:inline-block!important;margin-right:2px!important}#leaderboard-podium:empty{display:none!important}.leaderboard-podium{margin-bottom:8px!important;gap:8px!important}.podium-card,.podium-card.podium-1{padding:8px!important;gap:3px!important}#leaderboard-body .leader-row .fa-trophy,#leaderboard-body .leader-row .fa-medal{display:none!important}@media(max-width:520px){#leaderboard-list thead th{padding:4px 2px!important;font-size:10px!important}#leaderboard-body td{padding:4px 2px!important}#leaderboard-body .leader-avatar{width:20px!important;height:20px!important;flex-basis:20px!important}#leaderboard-body .leader-person{gap:4px!important}#leaderboard-body .leader-person b{font-size:10px!important}#leaderboard-body td.leader-college{font-size:9px!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{font-size:9px!important}}';
    style.textContent += '#leaderboard-list thead th,#leaderboard-body td{text-align:center!important}#leaderboard-body .leader-person{justify-content:center!important;text-align:center!important;gap:5px!important;min-width:0!important}#leaderboard-body .leader-rank-number-inline{flex:0 0 auto!important;font-size:10px!important;line-height:1!important;font-weight:900!important;color:var(--muted,#64748b)!important;white-space:nowrap!important}#leaderboard-body .leader-person>span:last-child{text-align:center!important}#leaderboard-body .leader-person b{text-align:center!important}#leaderboard-body td.leader-college,#leaderboard-body td.leader-rank-points{text-align:center!important}#leaderboard-body tr.leader-row>td{padding-top:3px!important;padding-bottom:3px!important;line-height:1.05!important}#leaderboard-body .leader-points-label{margin-top:0!important;line-height:1.05!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{margin-top:2px!important;line-height:1.05!important}';
     style.textContent += '.promotion-zone-divider td,.safe-zone-divider td{display:table-cell!important;width:auto!important;text-align:center!important;vertical-align:middle!important;padding-left:8px!important;padding-right:8px!important;white-space:normal!important}.promotion-zone-divider td:before,.promotion-zone-divider td:after,.safe-zone-divider td:before,.safe-zone-divider td:after{display:inline-block!important;vertical-align:middle!important}';
     style.textContent += '#leaderboard-body tr.promotion-zone-divider>td,#leaderboard-body tr.safe-zone-divider>td{text-align:center!important}#leaderboard-body .leader-zone-divider-content{display:flex!important;align-items:center!important;justify-content:center!important;gap:8px!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;text-align:center!important;white-space:normal!important;overflow-wrap:anywhere!important;line-height:1.3!important}#leaderboard-body .leader-zone-divider-content>i{flex:0 0 auto!important;margin:0!important}#leaderboard-body .leader-zone-divider-content>.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}';
     style.textContent += '#leaderboard-body tr.promotion-zone-divider>td:before,#leaderboard-body tr.promotion-zone-divider>td:after,#leaderboard-body tr.safe-zone-divider>td:before,#leaderboard-body tr.safe-zone-divider>td:after{content:none!important;display:none!important}#leaderboard-body .leader-zone-divider-content:before,#leaderboard-body .leader-zone-divider-content:after{content:"";display:block;flex:0 0 18px;width:18px;min-width:18px;max-width:18px;height:1px;background:currentColor;opacity:.65}#leaderboard-body .leader-zone-divider-content>span:not(.sr-only){flex:0 1 auto;min-width:0;text-align:center;overflow-wrap:anywhere}';
    /* Fresh leaderboard layout: two columns only, generous row padding, no row borders. */
    style.textContent += '#leaderboard-list{width:100%!important;background:#111827!important;border-radius:12px!important;overflow:hidden!important}#leaderboard-list .overflow-x-auto{max-height:560px!important;overflow-x:hidden!important;overflow-y:auto!important;overscroll-behavior-y:contain!important;scrollbar-width:none!important;-ms-overflow-style:none!important}#leaderboard-list .overflow-x-auto::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}#leaderboard-list table{width:100%!important;min-width:0!important;table-layout:fixed!important;border-collapse:separate!important;border-spacing:0!important}#leaderboard-list thead{display:none!important}#leaderboard-body tr.leader-row{height:auto!important;border:0!important;transition:background-color .16s ease!important}#leaderboard-body tr.leader-row>td.leader-row-cell{width:100%!important;padding:16px 24px!important;border:0!important;background:transparent!important;vertical-align:middle!important;line-height:normal!important}#leaderboard-body tr.leader-row:hover{background:rgba(148,163,184,.10)!important;border-radius:8px!important}#leaderboard-body .leader-row-layout{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:16px!important;width:100%!important;min-width:0!important;box-sizing:border-box!important}#leaderboard-body .leader-person{display:flex!important;align-items:center!important;justify-content:flex-start!important;gap:16px!important;flex:1 1 auto!important;min-width:0!important;max-width:100%!important;white-space:normal!important;overflow:visible!important;text-align:left!important}#leaderboard-body .leader-avatar{display:flex!important;align-items:center!important;justify-content:center!important;width:48px!important;height:48px!important;min-width:48px!important;flex:0 0 48px!important;border-radius:50%!important;overflow:hidden!important;background:#2A2A40!important}#leaderboard-body .leader-avatar img,#leaderboard-body .leader-avatar svg{width:100%!important;height:100%!important;max-width:100%!important;max-height:100%!important;object-fit:cover!important;border-radius:50%!important}#leaderboard-body .leader-name-wrap{display:flex!important;flex-direction:column!important;align-items:flex-start!important;justify-content:center!important;gap:3px!important;min-width:0!important;overflow-wrap:anywhere!important}#leaderboard-body .leader-person b{display:block!important;color:#fff!important;font-size:16px!important;font-weight:600!important;line-height:1.3!important;white-space:normal!important;overflow-wrap:anywhere!important;text-align:left!important}#leaderboard-body .leader-person em{font-size:10px!important;line-height:1.2!important}#leaderboard-body .leader-rank-stack{display:flex!important;flex:0 0 auto!important;flex-direction:column!important;align-items:flex-end!important;justify-content:center!important;gap:2px!important;min-width:64px!important;max-width:42%!important;text-align:right!important;line-height:1!important}#leaderboard-body .leader-rank-number{display:block!important;margin:0!important;color:#fff!important;font-size:22px!important;font-weight:800!important;line-height:1.1!important;white-space:nowrap!important}#leaderboard-body .leader-points-label{display:block!important;margin:0!important;color:#9CA3AF!important;font-size:14px!important;font-weight:400!important;line-height:1.2!important;white-space:nowrap!important}#leaderboard-body .leader-safe-status,#leaderboard-body .leader-risk-status{display:block!important;margin-top:5px!important;font-size:10px!important;line-height:1.2!important;white-space:normal!important;text-align:right!important}#leaderboard-body tr.promotion-zone-divider>td{padding:12px 8px!important;border-top:2px solid #a855f7!important;border-bottom:2px solid #a855f7!important;border-left:0!important;border-right:0!important;text-align:center!important;background:linear-gradient(90deg,rgba(139,92,246,.07),rgba(217,70,239,.08))!important;color:#a855f7!important;font-weight:950!important;letter-spacing:.12em!important}#leaderboard-body tr.safe-zone-divider>td{padding:12px 8px!important;border-top:2px solid #10b981!important;border-bottom:2px solid #10b981!important;border-left:0!important;border-right:0!important;text-align:center!important;background:rgba(16,185,129,.05)!important;color:#059669!important;font-weight:950!important;letter-spacing:.12em!important}#leaderboard-body .leader-zone-divider-content{justify-content:center!important;gap:10px!important}#leaderboard-body .leader-zone-divider-content:before,#leaderboard-body .leader-zone-divider-content:after{flex:0 0 24px!important;width:24px!important;min-width:24px!important;max-width:24px!important;height:1px!important;opacity:.85!important}#leaderboard-body tr.promotion-zone-divider .leader-zone-divider-content:before,#leaderboard-body tr.promotion-zone-divider .leader-zone-divider-content:after{background:#c084fc!important}#leaderboard-body tr.safe-zone-divider .leader-zone-divider-content:before,#leaderboard-body tr.safe-zone-divider .leader-zone-divider-content:after{background:#10b981!important}@media(max-width:520px){#leaderboard-body tr.leader-row>td.leader-row-cell{padding:14px 12px!important}#leaderboard-body .leader-row-layout{gap:10px!important}#leaderboard-body .leader-person{gap:12px!important}#leaderboard-body .leader-avatar{width:42px!important;height:42px!important;min-width:42px!important;flex-basis:42px!important}#leaderboard-body .leader-person b{font-size:14px!important}#leaderboard-body .leader-rank-stack{min-width:58px!important}#leaderboard-body .leader-rank-number{font-size:18px!important}#leaderboard-body .leader-points-label{font-size:12px!important}}html:not(.dark) #leaderboard-list{background:#fff!important;border:1px solid #E5E7EB!important;border-radius:12px!important;box-shadow:0 1px 3px rgba(15,23,42,.05)!important}html:not(.dark) #leaderboard-body tr.leader-row>td.leader-row-cell{background:#fff!important;border:0!important}html:not(.dark) #leaderboard-body tr.leader-row:hover{background:#F9FAFB!important}html:not(.dark) #leaderboard-body .leader-avatar{background:#E0F2FE!important}html:not(.dark) #leaderboard-body .leader-person b{color:#1F2937!important}html:not(.dark) #leaderboard-body .leader-rank-number{color:#111827!important}html:not(.dark) #leaderboard-body .leader-points-label{color:#6B7280!important}html:not(.dark) #leaderboard-body .leader-safe-status{color:#059669!important}html:not(.dark) #leaderboard-body .leader-risk-status{color:#dc2626!important}';
    style.textContent += '.mat-rules-dialog{width:min(100%,780px);max-height:min(84vh,860px);padding:clamp(18px,3vw,30px);border-radius:26px}.mat-rules-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;padding-right:44px}.mat-rules-heading h2{font-size:clamp(21px,2.4vw,28px);line-height:1.25;margin-bottom:8px}.mat-rules-window-actions{flex:0 0 auto}.mat-window-toggle{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:38px;padding:8px 12px;border:1px solid rgba(16,185,129,.28);border-radius:12px;background:rgba(16,185,129,.09);color:#059669;font-size:12px;font-weight:850;cursor:pointer}.mat-window-toggle:hover{background:rgba(16,185,129,.16)}.mat-rules-dialog.is-fullscreen{position:fixed;inset:10px;width:auto;max-width:none;max-height:none;height:auto;border-radius:20px;padding:clamp(16px,2.5vw,32px)}.mat-rules-dialog.is-fullscreen .mat-rule-list{grid-template-columns:minmax(0,1fr);align-items:stretch}.mat-rules-dialog.is-fullscreen .mat-rules-heading{position:sticky;top:-1px;z-index:2;background:inherit;padding:0 48px 12px 0}.mat-rules-dialog.is-fullscreen .mat-rule-list details>div{font-size:13px}.mat-rules-dialog .mat-rules-kicker{letter-spacing:.02em;font-size:11px}.mat-rules-dialog .mat-rule-list summary{padding:14px}.mat-rules-dialog .mat-rule-list summary strong{font-size:14px}.mat-rules-dialog .mat-rule-list details>div{font-size:13px;line-height:1.85}.mat-rules-dialog .mat-rules-foot{padding:12px 14px;border:1px solid rgba(16,185,129,.18);border-radius:13px;background:rgba(16,185,129,.06)}@media(max-width:680px){.mat-rules-heading{display:block;padding-right:42px}.mat-rules-window-actions{margin-top:10px}.mat-rules-dialog.is-fullscreen{inset:5px;border-radius:15px;padding:15px 12px}.mat-rules-dialog.is-fullscreen .mat-rule-list{grid-template-columns:minmax(0,1fr)}.mat-rules-dialog .mat-rule-list summary{gap:8px;padding:11px}.mat-rules-dialog .mat-rule-icon{flex-basis:32px;width:32px;height:32px}.mat-rules-dialog .mat-rule-list details>div{padding:0 12px 13px 51px;font-size:12px}}  /* Accessible, color-coded rule details: make key values and cautions easy to scan. */ .mat-rules-dialog .mat-rule-list details>div{color:var(--text,#334155)} .mat-rules-dialog .mat-rule-list details>div p{color:var(--text,#334155)} .mat-rules-dialog .mat-rule-list details>div p strong{color:#075985} .mat-rules-dialog .mat-score-card{background:linear-gradient(145deg,#ecfdf5,#f0fdfa);border-color:#a7f3d0} .mat-rules-dialog .mat-score-card i,.mat-rules-dialog .mat-score-card strong{color:#047857} .mat-rules-dialog .mat-score-card.is-wrong{background:linear-gradient(145deg,#fff1f2,#fff7ed);border-color:#fecaca} .mat-rules-dialog .mat-score-card.is-wrong i,.mat-rules-dialog .mat-score-card.is-wrong strong{color:#b91c1c} .mat-rules-dialog .mat-score-card.is-skip{background:linear-gradient(145deg,#f1f5f9,#f8fafc);border-color:#cbd5e1} .mat-rules-dialog .mat-score-card.is-skip i,.mat-rules-dialog .mat-score-card.is-skip strong{color:#475569} .mat-rules-dialog .mat-rule-highlight{color:#854d0e!important;background:#fffbeb!important;border-color:#fcd34d!important} .mat-rules-dialog .mat-rule-highlight strong{color:#92400e} .mat-rules-dialog .mat-pb-range{background:linear-gradient(145deg,#eff6ff,#f5f3ff);border-color:#c7d2fe} .mat-rules-dialog .mat-pb-range strong{color:#3730a3!important} .mat-rules-dialog .mat-pb-range span{color:#047857!important} .mat-rules-dialog .mat-rule-note{color:#075985!important;background:#eff6ff!important;border:1px solid #bfdbfe} .mat-rules-dialog .mat-rule-note i{color:#2563eb!important} .mat-rules-dialog .mat-rule-list details:nth-child(3) .mat-rule-highlight{color:#9f1239!important;background:#fff1f2!important;border-color:#fda4af!important} .mat-rules-dialog .mat-rule-list details:nth-child(3) .mat-rule-highlight strong{color:#9f1239} html.dark .mat-rules-dialog .mat-rule-list details>div,body.dark .mat-rules-dialog .mat-rule-list details>div, html.dark .mat-rules-dialog .mat-rule-list details>div p,body.dark .mat-rules-dialog .mat-rule-list details>div p{color:#e2e8f0} html.dark .mat-rules-dialog .mat-score-card,body.dark .mat-rules-dialog .mat-score-card{background:linear-gradient(145deg,#12372f,#102a36);border-color:#246653} html.dark .mat-rules-dialog .mat-score-card i,html.dark .mat-rules-dialog .mat-score-card strong,body.dark .mat-rules-dialog .mat-score-card i,body.dark .mat-rules-dialog .mat-score-card strong{color:#6ee7b7} html.dark .mat-rules-dialog .mat-score-card.is-wrong,body.dark .mat-rules-dialog .mat-score-card.is-wrong{background:linear-gradient(145deg,#451b27,#38212b);border-color:#873548} html.dark .mat-rules-dialog .mat-score-card.is-wrong i,html.dark .mat-rules-dialog .mat-score-card.is-wrong strong,body.dark .mat-rules-dialog .mat-score-card.is-wrong i,body.dark .mat-rules-dialog .mat-score-card.is-wrong strong{color:#fda4af} html.dark .mat-rules-dialog .mat-score-card.is-skip,body.dark .mat-rules-dialog .mat-score-card.is-skip{background:linear-gradient(145deg,#1e293b,#273449);border-color:#475569} html.dark .mat-rules-dialog .mat-score-card.is-skip i,html.dark .mat-rules-dialog .mat-score-card.is-skip strong,body.dark .mat-rules-dialog .mat-score-card.is-skip i,body.dark .mat-rules-dialog .mat-score-card.is-skip strong{color:#cbd5e1} html.dark .mat-rules-dialog .mat-rule-highlight,body.dark .mat-rules-dialog .mat-rule-highlight{color:#fde68a!important;background:#422d12!important;border-color:#92400e!important} html.dark .mat-rules-dialog .mat-rule-highlight strong,body.dark .mat-rules-dialog .mat-rule-highlight strong{color:#fde68a} html.dark .mat-rules-dialog .mat-pb-range,body.dark .mat-rules-dialog .mat-pb-range{background:linear-gradient(145deg,#202b50,#30264b);border-color:#4f46a5} html.dark .mat-rules-dialog .mat-pb-range strong,body.dark .mat-rules-dialog .mat-pb-range strong{color:#c7d2fe!important} html.dark .mat-rules-dialog .mat-pb-range span,body.dark .mat-rules-dialog .mat-pb-range span{color:#6ee7b7!important} html.dark .mat-rules-dialog .mat-rule-note,body.dark .mat-rules-dialog .mat-rule-note{color:#bfdbfe!important;background:#172b46!important;border-color:#1d4ed8} html.dark .mat-rules-dialog .mat-rule-note i,body.dark .mat-rules-dialog .mat-rule-note i{color:#93c5fd!important}  @media(max-width:680px){.mat-rules-dialog .mat-rule-list details>div{font-size:13px;line-height:1.9}.mat-rules-dialog .mat-score-card small{color:#334155}.mat-rules-dialog .mat-pb-range{padding:10px}.mat-rules-dialog .mat-pb-range strong{font-size:12px}} /* Text-only emphasis: remove decorative fills and borders from informational details. */ .mat-rules-dialog .mat-score-card,.mat-rules-dialog .mat-score-card.is-wrong,.mat-rules-dialog .mat-score-card.is-skip,.mat-rules-dialog .mat-rule-highlight,.mat-rules-dialog .mat-pb-range,.mat-rules-dialog .mat-rule-note,.mat-rules-dialog .mat-rule-list details:nth-child(3) .mat-rule-highlight{background:transparent!important;background-image:none!important;border-color:transparent!important;box-shadow:none!important} .mat-rules-dialog .mat-score-card,.mat-rules-dialog .mat-pb-range{border:0!important} .mat-rules-dialog .mat-rule-note{border:0!important} html.dark .mat-rules-dialog .mat-score-card,body.dark .mat-rules-dialog .mat-score-card,html.dark .mat-rules-dialog .mat-score-card.is-wrong,body.dark .mat-rules-dialog .mat-score-card.is-wrong,html.dark .mat-rules-dialog .mat-score-card.is-skip,body.dark .mat-rules-dialog .mat-score-card.is-skip,html.dark .mat-rules-dialog .mat-rule-highlight,body.dark .mat-rules-dialog .mat-rule-highlight,html.dark .mat-rules-dialog .mat-pb-range,body.dark .mat-rules-dialog .mat-pb-range,html.dark .mat-rules-dialog .mat-rule-note,body.dark .mat-rules-dialog .mat-rule-note{background:transparent!important;background-image:none!important;border-color:transparent!important;box-shadow:none!important} ';
    style.textContent += '.mat-rank-track .mat-progress-star{display:inline-flex!important;align-items:center;justify-content:center;gap:5px;width:max-content!important;min-width:58px;height:28px!important;box-sizing:border-box;padding:0 8px;border:2px solid #FFC107!important;border-radius:999px!important;background:#FFFFFF!important;color:#171717!important;font-size:12px!important;font-weight:950;line-height:1;white-space:nowrap;box-shadow:0 2px 7px rgba(15,23,42,.22),0 0 0 3px rgba(255,193,7,.12);filter:none!important;z-index:5;pointer-events:none;transition:left .35s ease,transform .35s ease,border-color .22s ease,box-shadow .22s ease}.mat-rank-track .mat-progress-star i{display:block!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;color:#D6A000!important;font-size:13px!important;line-height:1;filter:none!important}.mat-rank-track .mat-progress-star b{display:block!important;margin:0!important;padding:0!important;color:#171717!important;font-size:12px!important;font-weight:950!important;line-height:1;font-variant-numeric:tabular-nums}.mat-rank-track.is-safe .mat-progress-star{border-color:#16A36A!important;box-shadow:0 2px 7px rgba(15,23,42,.20),0 0 0 3px rgba(16,163,106,.14),0 0 10px rgba(16,185,129,.18)}.mat-rank-track.is-promotion .mat-progress-star{border-color:#A855F7!important;box-shadow:0 2px 7px rgba(15,23,42,.20),0 0 0 3px rgba(168,85,247,.15),0 0 11px rgba(168,85,247,.22)}html.dark .mat-rank-track .mat-progress-star,body.dark .mat-rank-track .mat-progress-star{background:#202020!important;color:#FFFFFF!important;border-color:#FFD700!important;box-shadow:0 2px 8px rgba(0,0,0,.48),0 0 0 3px rgba(255,215,0,.13)}html.dark .mat-rank-track .mat-progress-star b,body.dark .mat-rank-track .mat-progress-star b{color:#FFFFFF!important}html.dark .mat-rank-track .mat-progress-star i,body.dark .mat-rank-track .mat-progress-star i{color:#FFD700!important}html.dark .mat-rank-track.is-safe .mat-progress-star,body.dark .mat-rank-track.is-safe .mat-progress-star{border-color:#34D399!important;box-shadow:0 2px 8px rgba(0,0,0,.48),0 0 0 3px rgba(52,211,153,.16)}html.dark .mat-rank-track.is-promotion .mat-progress-star,body.dark .mat-rank-track.is-promotion .mat-progress-star{border-color:#C084FC!important;box-shadow:0 2px 8px rgba(0,0,0,.48),0 0 0 3px rgba(192,132,252,.16)}@media(max-width:650px){.mat-rank-track .mat-progress-star{min-width:54px;height:27px!important;padding:0 7px;font-size:11px!important}.mat-rank-track .mat-progress-star b{font-size:11px!important}}';
    style.textContent += '.mat-rank-tier{position:relative}.mat-rank-tier.is-completed{opacity:1}.mat-rank-tier.is-completed .vault-rank-trophy-svg{filter:drop-shadow(0 0 7px var(--trophy-glow)) drop-shadow(0 3px 3px rgba(16,185,129,.22))}.mat-rank-tier.is-upcoming .vault-rank-trophy-svg{filter:drop-shadow(0 0 5px var(--trophy-glow)) drop-shadow(0 2px 2px #0002);opacity:.82}.mat-rank-tier.is-current .vault-rank-trophy-svg{filter:drop-shadow(0 0 9px var(--trophy-glow)) drop-shadow(0 4px 4px rgba(250,204,21,.2))}.mat-rank-tier.is-completed:after{content:"✓";position:absolute;top:1px;right:4px;display:grid;place-items:center;width:15px;height:15px;border-radius:50%;background:#059669;color:#fff;font-size:10px;font-weight:950;line-height:1;box-shadow:0 1px 4px rgba(0,0,0,.2)}.mat-rank-milestone-track{display:flex!important;align-items:stretch;gap:3px;overflow:visible!important;background:transparent!important;box-shadow:none!important;border-radius:0!important}.mat-rank-milestone-track .mat-rank-step{position:relative;display:block;flex-basis:0;height:12px;min-width:2px;overflow:hidden;border-radius:999px;background:rgba(148,163,184,.28);box-shadow:inset 0 1px 2px rgba(15,23,42,.12)}.mat-rank-milestone-track .mat-rank-step>span{display:block;height:100%;max-width:100%;border-radius:inherit;background:linear-gradient(90deg,#10b981,#34d399);transition:width .3s ease}.mat-rank-milestone-track .mat-rank-step.is-in-progress>span,.mat-rank-milestone-track .mat-rank-step.is-current>span{background:linear-gradient(90deg,#f59e0b,#facc15)}.mat-rank-milestone-track .mat-rank-step.is-upcoming>span{width:0!important}';
    style.textContent += '.mat-rank-rp{display:inline-flex;align-items:center;justify-content:flex-end;gap:7px;color:#b7791f!important;font-weight:950;white-space:nowrap}.mat-rank-rp>i{color:#f5c542;font-size:19px!important;filter:drop-shadow(0 1px 3px rgba(245,197,66,.45))!important}.leader-rp-star{display:inline-block!important;margin-right:4px!important;color:#f5c542!important;font-size:16px!important;vertical-align:-1px!important;filter:drop-shadow(0 1px 2px rgba(245,197,66,.35))}.mat-progress-star,.mat-rank-track.is-safe .mat-progress-star,.mat-rank-zones.is-promotion .mat-progress-star{filter:none!important}.mat-rank-tier .vault-rank-trophy-svg,.mat-rank-tier.is-completed .vault-rank-trophy-svg,.mat-rank-tier.is-upcoming .vault-rank-trophy-svg,.mat-rank-tier.is-current .vault-rank-trophy-svg,.mat-student-vault-trophy svg,.leader-rank-trophy-svg{filter:none!important}.mat-rank-zone-legend,.mat-rank-zone-legend *{text-shadow:none!important}#leaderboard-body tr.promotion-zone-divider>td,#leaderboard-body tr.safe-zone-divider>td{padding:10px 12px!important;border-top:1px solid currentColor!important;border-bottom:1px solid currentColor!important;background:transparent!important;letter-spacing:0!important;font-weight:850!important}#leaderboard-body tr.promotion-zone-divider>td{color:#8b5cf6!important}#leaderboard-body tr.safe-zone-divider>td{color:#059669!important}.leader-zone-divider-content{display:flex!important;align-items:center!important;justify-content:center!important;gap:8px!important;min-height:24px!important;line-height:1.3!important;white-space:normal!important}.leader-zone-divider-content>i{font-size:12px!important;filter:none!important}.leader-zone-divider-content>span:not(.sr-only){font-size:10px!important;font-weight:900!important;letter-spacing:.06em!important}.leader-zone-empty-row>td{padding:8px 12px!important;text-align:center!important}.leader-zone-empty-message{padding:7px 10px;color:var(--muted,#94a3b8);font-size:11px;font-weight:650;line-height:1.45;text-align:center}';
    style.textContent += '.mat-rule-list details>div>p{margin:10px 0 0;padding:12px 14px;border:1px solid rgba(100,116,139,.18);border-left:3px solid #0d9488;border-radius:11px;background:linear-gradient(110deg,rgba(13,148,136,.09),rgba(13,148,136,.025));color:var(--text,#334155);font-size:12px;line-height:1.75}.mat-rule-list details>div>p:first-child{margin-top:0}.mat-rule-list details:nth-of-type(1)>div>p{border-left-color:#0d9488;background:linear-gradient(110deg,rgba(13,148,136,.10),rgba(13,148,136,.025))}.mat-rule-list details:nth-of-type(2)>div>p{border-left-color:#d97706;background:linear-gradient(110deg,rgba(217,119,6,.10),rgba(217,119,6,.025))}.mat-rule-list details:nth-of-type(3)>div>p{border-left-color:#8b5cf6;background:linear-gradient(110deg,rgba(139,92,246,.10),rgba(139,92,246,.025))}.mat-rule-list details:nth-of-type(5)>div>p{border-left-color:#0284c7;background:linear-gradient(110deg,rgba(2,132,199,.10),rgba(2,132,199,.025))}html.dark .mat-rule-list details>div>p,body.dark .mat-rule-list details>div>p{color:var(--text,#e2e8f0);border-color:rgba(148,163,184,.2);border-left-color:#2dd4bf}html.dark .mat-rule-list details:nth-of-type(2)>div>p,body.dark .mat-rule-list details:nth-of-type(2)>div>p{border-left-color:#fbbf24}html.dark .mat-rule-list details:nth-of-type(3)>div>p,body.dark .mat-rule-list details:nth-of-type(3)>div>p{border-left-color:#c4b5fd}html.dark .mat-rule-list details:nth-of-type(5)>div>p,body.dark .mat-rule-list details:nth-of-type(5)>div>p{border-left-color:#38bdf8}@media(max-width:560px){.mat-rule-list details>div>p{padding:10px 11px;font-size:11px}}';
    style.textContent += '.mat-rank-rail{display:flex;align-items:center;width:100%;max-width:none;box-sizing:border-box;gap:8px;overflow-x:auto!important;overflow-y:hidden!important;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;scroll-behavior:smooth;scroll-snap-type:x mandatory;scrollbar-width:none;user-select:none;cursor:grab}';
    style.textContent += '.premium-gold-name{display:inline-flex!important;flex-direction:row!important;flex-wrap:nowrap!important;white-space:nowrap!important;writing-mode:horizontal-tb!important;text-orientation:mixed!important;vertical-align:baseline}.premium-gold-name .gold-char{display:inline-block!important;flex:0 0 auto!important;writing-mode:horizontal-tb!important}.account-gold-name-setting{margin:8px 0 12px;padding:10px 12px;border:1px solid rgba(212,175,55,.35);border-radius:12px}.account-gold-name-setting label{display:flex;align-items:center;gap:10px;cursor:pointer}.account-gold-name-setting label span{display:flex;flex-direction:column;gap:2px}.account-gold-name-setting small{font-size:12px;opacity:.75}.account-gold-name-setting p{margin:5px 0 0;font-size:12px}.account-gold-name-setting[hidden]{display:none!important}';style.textContent += '@keyframes matPremiumGoldShimmer{0%{background-position:-200% 0}100%{background-position:300% 0}}.premium-gold-name{display:inline-flex;align-items:baseline;flex-wrap:wrap;max-width:100%;font-family:Montserrat,system-ui,sans-serif;font-weight:900;letter-spacing:.025em;text-transform:uppercase;filter:drop-shadow(1px 1px 0 #5e3307) drop-shadow(1px 2px 2px rgba(0,0,0,.32));vertical-align:baseline}.premium-gold-name .gold-char{display:inline-block;background:linear-gradient(135deg,#FFF8D0 0%,#FFD700 20%,#FFA500 40%,#FFFFFF 50%,#FFD700 60%,#B8860B 80%,#FFF2A3 100%);background-size:250% 100%;background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:transparent;animation:matPremiumGoldShimmer 3.5s linear infinite}.premium-gold-name .gold-space{width:.32em;min-width:.32em;background:none;-webkit-text-fill-color:initial}@media(prefers-reduced-motion:reduce){.premium-gold-name .gold-char{animation:none;background-position:50% 0}}.mat-directory-skeleton{display:block;width:75%;height:12px;margin:3px 0;border-radius:999px;background:linear-gradient(90deg,rgba(148,163,184,.15),rgba(148,163,184,.36),rgba(148,163,184,.15));background-size:200% 100%;animation:matPremiumGoldShimmer 1.5s linear infinite}.mat-directory-skeleton.short{width:48%}@media(prefers-reduced-motion:reduce){.mat-directory-skeleton{animation:none}}';
    style.textContent += '.mat-online-indicator{display:inline-block;flex:0 0 9px;width:9px;height:9px;margin-left:7px;vertical-align:middle;border-radius:50%;background:#22c55e;border:1.5px solid #fff;box-shadow:0 0 0 2px rgba(34,197,94,.18),0 0 8px rgba(34,197,94,.45)}.mat-student-profile-title .mat-online-indicator{width:10px;height:10px;margin-left:8px}@media(prefers-reduced-motion:no-preference){.mat-online-indicator{animation:mat-online-pulse 2s ease-in-out infinite}}@keyframes mat-online-pulse{0%,100%{box-shadow:0 0 0 2px rgba(34,197,94,.16),0 0 6px rgba(34,197,94,.3)}50%{box-shadow:0 0 0 4px rgba(34,197,94,.08),0 0 11px rgba(34,197,94,.55)}}';
    document.head.appendChild(style);
  }
  function ensureTopControls() {
    if (document.getElementById('med-rank-controls')) return;
    var root = document.createElement('div');
    root.id = 'med-rank-controls';
    root.innerHTML =
      '<button type="button" class="mat-top-icon mat-streak-control" data-med-action="streak" title="Daily study streak" aria-label="Daily study streak: 0 days"><i class="fa-solid fa-fire" aria-hidden="true"></i><strong class="mat-top-streak-count" id="med-top-streak-count">0</strong><span class="mat-streak-copy">DAY STREAK</span></button>';
    document.body.appendChild(root);
  }
  function ensureOverlays() {
    if (!document.getElementById('med-player-modal')) {
      var modal = document.createElement('div');
      modal.id = 'med-player-modal';
      modal.className = 'mat-overlay hidden';
      modal.innerHTML = '<div class="mat-dialog" role="dialog" aria-modal="true" aria-labelledby="med-player-title"><button class="mat-close" type="button" data-med-close aria-label="Close">×</button><div id="med-player-content"></div></div>';
      document.body.appendChild(modal);
    }
    if (!document.getElementById('med-rules-modal')) {
      var rules = document.createElement('div');
      rules.id = 'med-rules-modal';
      rules.className = 'mat-overlay hidden';
      rules.innerHTML = '<div class="mat-dialog mat-rules-dialog" role="dialog" aria-modal="true" aria-labelledby="med-rules-title">' +
        '<button class="mat-close" type="button" data-med-close aria-label="বন্ধ করুন">×</button>' +
        '<span class="mat-rules-kicker"><i class="fa-solid fa-book-open"></i> শিক্ষার্থী নির্দেশিকা</span>' +
        '<div class="mat-rules-heading"><div><h2 id="med-rules-title">পরীক্ষা, পুরস্কার ও র‍্যাঙ্কের নিয়ম</h2><p class="mat-dialog-note">নম্বর, XP/RP, PB বোনাস, র‍্যাঙ্ক এবং সাপ্তাহিক নিয়মগুলো সহজভাবে জেনে নিন।</p></div><div class="mat-rules-window-actions"><button type="button" class="mat-window-toggle" data-med-fullscreen-toggle aria-pressed="false" title="পূর্ণপর্দা চালু/বন্ধ"><i class="fa-solid fa-expand" aria-hidden="true"></i><span>বড় করে দেখুন</span></button></div></div>' +
        '<div class="mat-rule-list">' +
        '<details open><summary><span class="mat-rule-icon exam"><i class="fa-solid fa-clipboard-check"></i></span><span><strong>১. পরীক্ষার নম্বর</strong><small>সঠিক, ভুল ও বাদ দেওয়া প্রশ্ন</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron"></i></summary><div><div class="mat-score-grid"><div class="mat-score-card"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><span><strong>+১.০০</strong><small>সঠিক উত্তর</small></span></div><div class="mat-score-card is-wrong"><i class="fa-solid fa-circle-xmark" aria-hidden="true"></i><span><strong>−০.২৫</strong><small>ভুল উত্তর</small></span></div><div class="mat-score-card is-skip"><i class="fa-solid fa-minus-circle" aria-hidden="true"></i><span><strong>০</strong><small>উত্তর না দিলে</small></span></div></div><p>পরীক্ষা শেষে ফলাফলে আপনার নম্বর ও নির্ভুলতা দেখতে পারবেন।</p></div></details>' +
        '<details><summary><span class="mat-rule-icon reward"><i class="fa-solid fa-gift"></i></span><span><strong>২. XP, RP ও PB</strong><small>পরীক্ষা শেষ হলে পুরস্কার যোগ হবে</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron"></i></summary><div><p>পরীক্ষা সফলভাবে জমা হলে XP ও RP যোগ হবে। যোগ হতে দেরি হলে sync status দেখুন—একই পরীক্ষা আবার জমা দেওয়ার প্রয়োজন নেই।</p><p>PB আলাদা wallet-এ থাকে। Exam থেকে পাওয়া PB ২ ঘণ্টা পর স্বয়ংক্রিয়ভাবে RP হবে; অন্য সব উৎসের PB স্থায়ী। যোগ্য exam PB এই সময়ের মধ্যে XP বা RP-তে convert করতে পারবেন।</p></div></details>' +
        '<details><summary><span class="mat-rule-icon trophy"><i class="fa-solid fa-trophy"></i></span><span><strong>৩. Rank ও Trophy</strong><small>আপনার অগ্রগতি ও অর্জন দেখুন</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron"></i></summary><div><p>RP বাড়লে ধাপে ধাপে Rank উন্নত হবে। Achievement Vault-এ আপনার বর্তমান অগ্রগতি, সম্পন্ন Trophy এবং পরের Trophy-এর প্রয়োজন দেখতে পারবেন। Monthly ও Weekly Vault আলাদা সময়ের RP দেখায়।</p></div></details>' +
        '<details><summary><span class="mat-rule-icon weekly"><i class="fa-solid fa-shield-halved"></i></span><span><strong>৪. Weekly ও Monthly Rank Review</strong><small>কখন Rank বাড়বে বা কমবে</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron"></i></summary><div><ul class="mat-safe-rule-bullets"><li><strong>Immediate Promotion:</strong> পরের Rank-এর প্রয়োজনীয় অগ্রগতি পূরণ হলে সঙ্গে সঙ্গে এক ধাপ Rank বাড়বে।</li><li><strong>Weekly Review:</strong> রবিবার–শুক্রবার current week-এর RP দিয়ে Promotion review হবে। শনিবার সপ্তাহ শেষে Safe Zone থাকলেও সবাই Bronze V ও 0 RP থেকে নতুন সপ্তাহ শুরু করবে।</li><li><strong>Monthly Review:</strong> আগের বাংলাদেশি মাসের অগ্রগতি দেখে প্রয়োজন হলে এক Main Rank কমতে পারে।</li><li><strong>সময়:</strong> Weekly check প্রতিদিন প্রায় রাত ১টায়; Monthly check মাসের ১ তারিখে প্রায় রাত ১টায় (বাংলাদেশ সময়)।</li></ul></div></details>' +
        '<details><summary><span class="mat-rule-icon board"><i class="fa-solid fa-ranking-star"></i></span><span><strong>৫. Leaderboard ও Profile</strong><small>আপনার অবস্থান ও রেকর্ড দেখুন</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron"></i></summary><div><p>Monthly Leaderboard-এ চলতি বাংলাদেশি মাসের এবং Weekly Leaderboard-এ চলতি শনিবার–শুক্রবারের ফল দেখানো হয়। Friends Leaderboard-এ আপনার accepted friends-দের দেখা যায়। Profile-এ Lifetime RP, Monthly RP ও Highest Monthly RP-এর রেকর্ড থাকবে।</p></div></details>' +
        '</div><p class="mat-rules-foot"><i class="fa-solid fa-circle-info"></i> পুরস্কার যোগ না হলে sync status পরীক্ষা করুন।</p></div>';
      document.body.appendChild(rules);
    }
  }
  function renderLeaderboardSpecificInfo_() {
    var modal = document.getElementById('med-rules-modal');
    var dialog = modal && modal.querySelector('.mat-rules-dialog');
    if (!dialog) return false;
    var period = selectedPeriod === 'weekly' || selectedPeriod === 'friends' ? selectedPeriod : 'monthly';
    var configs = {
      monthly: {
        title: 'Monthly Leaderboard — তথ্য ও নিয়ম',
        subtitle: 'চলতি বাংলাদেশি মাসের RP, Monthly Rank এবং review সম্পর্কে জানুন।',
        sections: [
          ['📊 Monthly RP কীভাবে গণনা হয়?', 'চলতি বাংলাদেশি মাসের শুরু থেকে এখন পর্যন্ত অর্জিত RP এখানে গণনা হয়। সপ্তাহ শেষ হলেও Monthly RP reset হয় না; নতুন মাসের প্রথম দিন নতুন মাসের হিসাব শুরু হয়।'],
          ['🏆 Monthly Rank', 'Monthly Rank শুধু Monthly RP progression অনুসরণ করে। প্রয়োজনীয় Promotion Zone RP অর্জন করলে promotion সঙ্গে সঙ্গে কার্যকর হয়।'],
          ['🛡️ Weekly Review', 'প্রতি শনিবার বাংলাদেশ সময় রাত ২টায় Monthly Rank-এর Safe Zone review হয়। এই review Monthly Rank-এর অবস্থান যাচাই করে।'],
          ['⏳ Monthly Hard Reset', 'প্রতি মাসের ১ তারিখ বাংলাদেশ সময় রাত ১টায় Monthly Rank-এর নতুন মাসের progression শুরু হয়। Weekly Rank এতে পরিবর্তিত হয় না।']
        ]
      },
      weekly: {
        title: 'Weekly Leaderboard — তথ্য ও নিয়ম',
        subtitle: 'চলতি শনিবার–শুক্রবারের RP, Weekly Rank এবং review সম্পর্কে জানুন।',
        sections: [
          ['📊 Weekly RP কীভাবে গণনা হয়?', 'চলতি সপ্তাহের শনিবার থেকে শুক্রবার পর্যন্ত অর্জিত RP এখানে গণনা হয়। শনিবার Weekly Hard Reset-এর পর Weekly RP শূন্য থেকে শুরু হয়; Monthly RP অপরিবর্তিত থাকে।'],
          ['🏆 Weekly Rank', 'Weekly Rank শুধু চলতি সপ্তাহের RP progression অনুসরণ করে। প্রয়োজনীয় RP অর্জন করলে promotion সঙ্গে সঙ্গে কার্যকর হয়।'],
          ['🔁 Daily Review', 'শনিবার ছাড়া প্রতিদিন বাংলাদেশ সময় রাত ১টায় Weekly Rank-এর promotion review হয়। Daily Review-তে demotion হয় না।'],
          ['⏳ Weekly Hard Reset', 'প্রতি শনিবার বাংলাদেশ সময় রাত ১টায় Weekly Rank ও Weekly RP reset হয়ে নতুন সপ্তাহ শুরু হয়। Monthly Rank বা Monthly RP reset হয় না।']
        ]
      },
      friends: {
        title: 'Friends Leaderboard — তথ্য ও নিয়ম',
        subtitle: 'আপনার accepted friends-দের অবস্থান ও RP তুলনা দেখুন।',
        sections: [
          ['👥 কারা এখানে দেখা যায়?', 'আপনি এবং আপনার accepted friends-দের leaderboard এখানে দেখানো হয়। Pending বা rejected friend request accepted friends-এর তালিকায় গণ্য হয় না।'],
          ['📊 RP ও Rank', 'Friends view-তে দেখানো RP ও Rank আপনার নির্বাচিত সময়ভিত্তিক leaderboard-এর সঙ্গে সামঞ্জস্য রেখে প্রদর্শিত হয়। Friends view আলাদা কোনো RP wallet বা reset চালায় না।'],
          ['🔔 Friend Request', 'নতুন request, acceptance বা প্রাসঙ্গিক update Notifications section-এ দেখতে পারবেন।'],
          ['⏱️ Countdown', 'Friends Leaderboard-এ Weekly বা Monthly review/reset countdown দেখানো হয় না। সংশ্লিষ্ট timer দেখতে Weekly অথবা Monthly tab নির্বাচন করুন।']
        ]
      }
    };
    var config = configs[period];
    var heading = dialog.querySelector('#med-rules-title');
    var note = dialog.querySelector('.mat-rules-heading .mat-dialog-note');
    var list = dialog.querySelector('.mat-rule-list');
    var kicker = dialog.querySelector('.mat-rules-kicker');
    var foot = dialog.querySelector('.mat-rules-foot');
    if (!heading || !note || !list) return false;
    heading.textContent = config.title;
    note.textContent = config.subtitle;
    if (kicker) kicker.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> নির্বাচিত Leaderboard-এর নির্দেশিকা';
    list.innerHTML = config.sections.map(function (section, index) {
      return '<details' + (index === 0 ? ' open' : '') + '><summary><span class="mat-rule-icon board"><i class="fa-solid fa-ranking-star" aria-hidden="true"></i></span><span><strong>' + section[0] + '</strong><small>' + (index === 0 ? 'এই Leaderboard-এর মূল নিয়ম' : 'আরও বিস্তারিত জানুন') + '</small></span><i class="fa-solid fa-chevron-down mat-rule-chevron" aria-hidden="true"></i></summary><div><p>' + section[1] + '</p></div></details>';
    }).join('');
    if (foot) foot.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> এই তথ্য শুধু নির্বাচিত Leaderboard-এর জন্য প্রযোজ্য।';
    return true;
  }
  function ensureRankBanner() {
    var view = document.getElementById('view-leaderboard');
    if (!view) return;
    var podium = document.getElementById('leaderboard-podium');
    var host = document.getElementById('med-sheet-rank-banner');
    if (!host) {
      host = document.createElement('section');
      host.id = 'med-sheet-rank-banner';
      host.className = 'mat-rank-banner';
      host.setAttribute('aria-label', 'Medical Rank tier and RP progress');
      host.innerHTML = '<div class="mat-rank-head"><strong>ACHIEVEMENT VAULT</strong><small>প্রথম trophy মাঝখানে থাকবে; swipe করে বাকি rank দেখুন</small></div><div class="mat-rank-rail" id="med-rank-rail" role="tablist" aria-label="Achievement Vault trophies"></div><div id="med-rank-progress" class="mat-rank-progress"></div>';
      if (podium && podium.parentNode) podium.parentNode.insertBefore(host, podium);
      else view.appendChild(host);
    }
  }
  function getMyRankEntry(rows) { return getMe(rows || []); }
  function bindRankRailSwipe(rail) {
    if (!rail || rail.dataset.rankSwipeBound === 'true') return;
    rail.dataset.rankSwipeBound = 'true';
    var dragging = false, didDrag = false, startX = 0, startScrollLeft = 0, activePointerId = null;
    rail.addEventListener('pointerdown', function (event) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      dragging = true;
      didDrag = false;
      startX = event.clientX;
      startScrollLeft = rail.scrollLeft;
      activePointerId = event.pointerId;
      rail.classList.add('is-mouse-dragging');
    });
    document.addEventListener('pointermove', function (event) {
      if (!dragging || event.pointerId !== activePointerId) return;
      var delta = event.clientX - startX;
      if (Math.abs(delta) > 4) didDrag = true;
      if (didDrag) rail.scrollLeft = startScrollLeft - delta;
    }, true);
    document.addEventListener('pointerup', finish, true);
    document.addEventListener('pointercancel', finish, true);
    function finish(event) {
      if (!dragging || (event && event.pointerId !== activePointerId)) return;
      dragging = false;
      rail.classList.remove('is-mouse-dragging');
      if (didDrag) suppressRankClickUntil = Date.now() + 300;
      activePointerId = null;
    }
  }
  function centerFirstTrophy(rail, resetScroll) {
    if (!rail) return;
    var first = rail.querySelector('[data-med-rank]');
    if (!first) return;
    var railWidth = rail.clientWidth;
    var trophyWidth = first.getBoundingClientRect().width;
    var sideSpace = Math.max(0, Math.round((railWidth - trophyWidth) / 2));
    rail.style.paddingLeft = sideSpace + 'px';
    rail.style.paddingRight = sideSpace + 'px';
    if (resetScroll) rail.scrollLeft = 0;
  }
  function rankPromotionCostForIndex(index) {
    if (index < 0 || index >= RANKS.length - 1) return 0;
    var cost = 500;
    for (var step = 1; step <= index; step++) cost = Math.max(5, Math.round((500 + cost * 0.2) / 5) * 5);
    return cost;
  }
  function getTierRankProgressView(me) {
    var rankIndex = RANKS.indexOf(String(me && me.rank || ''));
    if (rankIndex < 0) rankIndex = 0;
    var tierStartIndex = Math.floor(rankIndex / 5) * 5;
    var tierEndIndex = Math.min(tierStartIndex + 4, RANKS.length - 1);
    var source = me && me.rankProgress && typeof me.rankProgress === 'object' ? me.rankProgress : {};
    function numeric(value, fallback) {
      if (value === null || value === undefined || value === '') return fallback;
      var number = Number(value);
      return Number.isFinite(number) ? number : fallback;
    }
    var currentRP = Math.max(0, numeric(source.currentRP, numeric(me && me.rankPoints, 0)));
    var currentRankMilestoneRP = Math.max(0, numeric(source.currentRankMilestoneRP, 0));
    if (source.currentRankMilestoneRP === null || source.currentRankMilestoneRP === undefined || source.currentRankMilestoneRP === '') {
      for (var prior = tierStartIndex; prior < rankIndex; prior++) currentRankMilestoneRP += rankPromotionCostForIndex(prior);
    }
    var isMax = rankIndex >= RANKS.length - 1;
    var milestoneCapRP = Math.max(currentRankMilestoneRP, numeric(
      source.milestoneCapRP,
      isMax ? currentRankMilestoneRP : currentRankMilestoneRP + rankPromotionCostForIndex(rankIndex)
    ));
    var tierCapRP = Math.max(0, numeric(source.tierCapRP, NaN));
    if (!Number.isFinite(tierCapRP) || tierCapRP <= 0) {
      tierCapRP = 0;
      for (var stepIndex = tierStartIndex; stepIndex < tierEndIndex; stepIndex++) tierCapRP += rankPromotionCostForIndex(stepIndex);
      if (tierEndIndex < RANKS.length - 1) tierCapRP += rankPromotionCostForIndex(tierEndIndex);
    }
    var subrankRequiredRP = isMax ? 0 : Math.max(0, milestoneCapRP - currentRankMilestoneRP);
    var subrankEarnedRP = isMax ? 0 : Math.max(0, Math.min(subrankRequiredRP, currentRP - currentRankMilestoneRP));
    var tierProgressPercent = isMax ? 100 : (tierCapRP > 0 ? Math.max(0, Math.min(100, currentRP / tierCapRP * 100)) : 0);
    var nextIndex = isMax ? -1 : rankIndex + 1;
    var isTierTransition = source.isTierTransition != null
      ? !!source.isTierTransition
      : (!isMax && Math.floor(nextIndex / 5) !== Math.floor(rankIndex / 5));
    return {
      rankIndex: rankIndex,
      tierStartIndex: tierStartIndex,
      tierEndIndex: tierEndIndex,
      tierName: String(source.tierName || RANKS[tierStartIndex].split(' ')[0]),
      currentRP: currentRP,
      totalRP: Math.max(0, Number(me && me.totalRP) || 0),
      currentRankMilestoneRP: currentRankMilestoneRP,
      milestoneCapRP: milestoneCapRP,
      tierCapRP: tierCapRP,
      subrankEarnedRP: subrankEarnedRP,
      subrankRequiredRP: subrankRequiredRP,
      tierProgressPercent: tierProgressPercent,
      nextRankName: String(source.nextRankName || (nextIndex >= 0 ? RANKS[nextIndex] : '')),
      isTierTransition: isTierTransition,
      isMax: isMax
    };
  }
  function renderRankRail(rows) {
    var banner = document.getElementById('med-sheet-rank-banner');
    if (banner) banner.style.display = selectedPeriod === 'friends' ? 'none' : '';
    if (selectedPeriod === 'friends') return;
    var rail = document.getElementById('med-rank-rail');
    if (!rail) return;
    bindRankRailSwipe(rail);
    var me = getMyRankEntry(rows || []);
    if (!me) {
      var profile = currentProfile || app.profile || null;
      if (profile && profile.rank) {
        me = {
          rank: profile.rank,
          rankPoints: profile.rankPoints,
          totalRP: profile.totalRP,
          weeklyRP: profile.weeklyRP,
          weeklyRankPoints: profile.weeklyRankPoints != null ? profile.weeklyRankPoints : profile.weeklyRP,
          rankProgress: profile.rankProgress
        };
      }
    }
    var currentRankIndex = me ? RANKS.indexOf(me.rank) : -1;
    var vault = window.MedAchievementVaultTrophies;
    var vaultRanks = vault && typeof vault.getRanks === 'function'
      ? vault.getRanks()
      : RANKS.map(function (name, index) { return { name: name, index: index }; });
    var isMainRankRail = selectedPeriod === 'weekly' || selectedPeriod === 'monthly';
    function mainRankStartIndex(index) {
      return Math.max(0, Math.min(RANKS.length - 1, Math.floor(index / 5) * 5));
    }
    function mainRankName(index) {
      return RANKS[mainRankStartIndex(index)].split(' ')[0];
    }
    var allTimeCurrentMainRankIndex = currentRankIndex >= 0 ? mainRankStartIndex(currentRankIndex) : -1;
    var railRanks = isMainRankRail
      ? vaultRanks.filter(function (item) { return item.index % 5 === 0; }).map(function (item) {
          return { name: mainRankName(item.index), index: item.index, rankValue: RANKS[item.index] };
        })
      : vaultRanks;
    if (me && currentRankIndex >= 0 && (!selectedRank || !vaultRanks.some(function (item) { return item.name === selectedRank; }))) selectedRank = me.rank;
    if (!selectedRank || !vaultRanks.some(function (item) { return item.name === selectedRank; })) selectedRank = (me && me.rank) || RANKS[0];
    if (isMainRankRail) {
      var selectedIndexForTier = RANKS.indexOf(selectedRank);
      if (selectedIndexForTier < 0) selectedIndexForTier = currentRankIndex >= 0 ? currentRankIndex : 0;
      selectedRank = RANKS[mainRankStartIndex(selectedIndexForTier)];
    }
    rail.innerHTML = railRanks.map(function (item) {
      var rank = item.name;
      var active = isMainRankRail ? mainRankName(RANKS.indexOf(selectedRank)) === rank : rank === selectedRank;
      var completed = isMainRankRail
        ? allTimeCurrentMainRankIndex >= 0 && item.index < allTimeCurrentMainRankIndex
        : currentRankIndex >= 0 && item.index < currentRankIndex;
      var current = isMainRankRail
        ? allTimeCurrentMainRankIndex === item.index
        : currentRankIndex >= 0 && item.index === currentRankIndex;
      var statusClass = completed ? ' is-completed' : (current ? ' is-current' : ((isMainRankRail || currentRankIndex >= 0) ? ' is-upcoming' : ''));
      var statusText = completed ? 'Completed' : (current ? 'Current rank' : 'Locked');
      var svg = vault && typeof vault.trophySvgForIndex === 'function'
        ? vault.trophySvgForIndex(item.index, 'vault-rank-trophy-svg')
        : '<span class="vault-trophy-pending" aria-hidden="true"></span>';
      var dataRank = isMainRankRail ? item.rankValue : rank;
      return '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" class="mat-rank-tier ' + rankClass(dataRank) + (active ? ' is-active' : '') + statusClass + '" data-med-rank="' + escapeHtml(dataRank) + '" aria-label="' + escapeHtml(rank) + ' trophy · ' + statusText + '" title="' + escapeHtml(rank + ' · ' + statusText) + '">' +
        svg + '<span>' + escapeHtml(rank) + '</span></button>';
    }).join('');
    var initialPosition = rail.dataset.initialRankPositioned !== 'true';
    centerFirstTrophy(rail, initialPosition);
    if (initialPosition) rail.dataset.initialRankPositioned = 'true';
    renderRankProgress(me);
  }
  function renderRankProgress(me) {
    var area = document.getElementById('med-rank-progress');
    if (!area) return;
    if (!me) {
      var profile = currentProfile || app.profile || null;
      if (profile && profile.rank) me = { rank: profile.rank, rankPoints: profile.rankPoints, totalRP: profile.totalRP, weeklyRP: profile.weeklyRP, weeklyRankPoints: profile.weeklyRankPoints != null ? profile.weeklyRankPoints : profile.weeklyRP, monthlyRP: profile.monthlyRP, rankProgress: profile.rankProgress };
    }
    if (!me) {
      area.innerHTML = '<div class="mat-rank-locked"><i class="fa-solid fa-circle-info"></i><span>নিজের নাম, কলেজ ও ব্যাচ পূরণ করে Save করলে Leaderboard ও trophy progress ব্যবহার করতে পারবেন।</span></div>';
      return;
    }
    var current = getTierRankProgressView(me);
    var currentRankIndex = current.rankIndex;
    var selectedRankName = RANKS.indexOf(selectedRank) >= 0 ? selectedRank : me.rank;
    var selectedRankIndex = RANKS.indexOf(selectedRankName);
    if (selectedRankIndex < 0) selectedRankIndex = currentRankIndex;
    var isWeeklyLeaderboard = selectedPeriod === 'weekly' || selectedPeriod === 'friends';
    var isMonthlyLeaderboard = selectedPeriod === 'monthly';
    var isMainRankLeaderboard = isWeeklyLeaderboard || isMonthlyLeaderboard;
    var monthlyRP = Math.max(0, Number(me.monthlyRP) || 0);
    var weeklyEarnedRP = weeklyPointsForRow(me);
    var currentRankRP = Math.max(0, Number(me.rankPoints) || 0);
    if (current.isMax && selectedRankIndex === RANKS.length - 1) {
      var immortalPeriodRP = isWeeklyLeaderboard ? weeklyEarnedRP : isMonthlyLeaderboard ? monthlyRP : currentRankRP;
      var immortalPeriodLabel = isWeeklyLeaderboard ? 'Weekly RP' : isMonthlyLeaderboard ? 'Monthly RP' : 'Current RP';
      area.innerHTML =
        '<div class="mat-rank-progress-line"><span><strong>Immortal</strong><small>Leaderboard position is based on earned RP.</small></span>' +
        '<span class="mat-rank-rp"><i class="fa-solid fa-star mat-rank-rp-star" aria-hidden="true"></i><span>' + immortalPeriodRP.toLocaleString() + ' ' + immortalPeriodLabel + '</span></span></div>';
      return;
    }
    var mainTierStartIndex = Math.floor(selectedRankIndex / 5) * 5;
    var mainTierEndIndex = Math.min(mainTierStartIndex + 5, RANKS.length);
    var mainTierStartRP = 0;
    var mainTierRequiredRP = 0;
    if (isMainRankLeaderboard) {
      for (var priorTierIndex = 0; priorTierIndex < mainTierStartIndex; priorTierIndex++) mainTierStartRP += rankPromotionCostForIndex(priorTierIndex);
      for (var tierRankIndex = mainTierStartIndex; tierRankIndex < mainTierEndIndex; tierRankIndex++) mainTierRequiredRP += rankPromotionCostForIndex(tierRankIndex);
    }
    var isFinalTrophy = isMainRankLeaderboard ? mainTierStartIndex >= RANKS.length - 5 : selectedRankIndex >= RANKS.length - 1;
    var requiredRPMultiplier = Math.max(1, Number(me.leaderboardRequiredRPMultiplier) || 5);
    var requiredRP = isMainRankLeaderboard ? mainTierRequiredRP : rankPromotionCostForIndex(selectedRankIndex) * requiredRPMultiplier;
    var progressPoints = isWeeklyLeaderboard ? weeklyEarnedRP : isMonthlyLeaderboard ? monthlyRP : currentRankRP;
    var currentMainRankStartIndex = Math.floor(currentRankIndex / 5) * 5;
    var isCompleted = isMainRankLeaderboard
      ? (isMonthlyLeaderboard && selectedRankIndex < currentMainRankStartIndex) || (requiredRP > 0 && progressPoints >= mainTierStartRP + requiredRP)
      : (selectedRankIndex < currentRankIndex || (selectedRankIndex === RANKS.length - 1 && currentRankIndex === selectedRankIndex));
    var isLocked = selectedRankIndex > currentRankIndex;
    var earnedRP = isMainRankLeaderboard
      ? (isCompleted ? requiredRP : Math.max(0, Math.min(requiredRP, progressPoints - mainTierStartRP)))
      : (isCompleted ? requiredRP : (selectedRankIndex === currentRankIndex ? current.subrankEarnedRP : 0));
    earnedRP = Math.max(0, Math.min(requiredRP, earnedRP));
    var safeThreshold = isMonthlyLeaderboard && requiredRP > 0 ? Math.ceil(requiredRP * 0.30) : 0;
    var promotionThreshold = isWeeklyLeaderboard && requiredRP > 0 ? Math.ceil(requiredRP * 0.70) : 0;
    var progressPercent = requiredRP > 0 ? Math.max(0, Math.min(100, earnedRP / requiredRP * 100)) : (isCompleted ? 100 : 0);
    var remainingToSafe = Math.max(0, safeThreshold - earnedRP);
    var remainingToPromotion = Math.max(0, promotionThreshold - earnedRP);
    var remainingToRank = Math.max(0, requiredRP - earnedRP);
    var isMinimumMainRank = isMonthlyLeaderboard && mainTierStartIndex === 0;
    var safe = isMonthlyLeaderboard ? (isMinimumMainRank || isCompleted || earnedRP >= safeThreshold) : true;
    var promotion = isWeeklyLeaderboard && (isCompleted || earnedRP >= promotionThreshold);
    var progressDisplayRP = isWeeklyLeaderboard ? weeklyEarnedRP : isMonthlyLeaderboard ? monthlyRP : currentRankRP;
    var progressDisplayLabel = isWeeklyLeaderboard ? 'Weekly RP' : isMonthlyLeaderboard ? 'Monthly RP' : 'Current Rank RP';
    var selectedRankDisplayName = isMainRankLeaderboard ? RANKS[mainTierStartIndex].split(' ')[0] : RANKS[selectedRankIndex];
    var selectedNextRank = isMainRankLeaderboard
      ? (mainTierStartIndex >= RANKS.length - 5 ? '' : RANKS[mainTierStartIndex + 5].split(' ')[0])
      : (isFinalTrophy ? '' : RANKS[selectedRankIndex + 1]);
    var currentRankDisplayName = isMainRankLeaderboard && currentRankIndex >= 0
      ? RANKS[Math.floor(currentRankIndex / 5) * 5].split(' ')[0]
      : me.rank;
    if (isLocked) {
      var previousRequiredRank = isMainRankLeaderboard
        ? (mainTierStartIndex >= 5 ? RANKS[mainTierStartIndex - 5].split(' ')[0] : RANKS[0].split(' ')[0])
        : (RANKS[selectedRankIndex - 1] || me.rank);
      area.innerHTML =
        '<div class="mat-rank-progress-line"><span><strong>' + escapeHtml(selectedRankDisplayName) +
        ' · Locked</strong><small>Current rank: ' + escapeHtml(currentRankDisplayName) + ' · ' + progressDisplayLabel + ': ' +
        progressDisplayRP.toLocaleString() + '</small></span><span class="mat-rank-rp">LOCKED</span></div>' +
        '<div class="mat-safe-zone-caption at-risk"><i class="fa-solid fa-lock"></i><span><strong>First unlock the previous trophy</strong>' +
        '<small>' + escapeHtml(previousRequiredRank) + ' unlock না হওয়া পর্যন্ত ' +
        escapeHtml(selectedRankDisplayName) + ' Trophy-এর progress শুরু হবে না।</small></span></div>';
      return;
    }
    var stateTitle, stateDetail, trackState = isWeeklyLeaderboard ? '' : (safe ? 'is-safe' : 'is-at-risk');
    if (isCompleted) {
      stateTitle = 'Completed ✓';
      stateDetail = isMonthlyLeaderboard ? 'এই Monthly Main Rank Trophy-এর RP milestone সম্পন্ন হয়েছে।' : isWeeklyLeaderboard ? 'এই Weekly Main Rank milestone সম্পন্ন হয়েছে।' : 'এই trophy milestone সম্পন্ন হয়েছে।';
      trackState = isWeeklyLeaderboard ? 'is-promotion' : 'is-completed';
    } else if (isMonthlyLeaderboard && isMinimumMainRank) {
      stateTitle = 'Minimum Main Rank';
      stateDetail = 'এর নিচে আর কোনো Main Rank নেই; Monthly Demotion প্রযোজ্য নয়।';
    } else if (isMonthlyLeaderboard && !safe) {
      stateTitle = 'Safe Zone-এর নিচে';
      stateDetail = 'Monthly Safe Zone-এ থাকতে আরও ' + remainingToSafe.toLocaleString() + ' RP দরকার।';
    } else if (isMonthlyLeaderboard) {
      stateTitle = 'Safe Zone অর্জিত';
      stateDetail = 'এই Main Rank-এর Monthly Safe Zone অর্জিত হয়েছে। Monthly Promotion Zone নেই।';
    } else if (isWeeklyLeaderboard && !promotion) {
      stateTitle = 'Promotion Zone-এর নিচে';
      stateDetail = 'Weekly Promotion Zone-এ যেতে আরও ' + remainingToPromotion.toLocaleString() + ' RP দরকার।';
    } else if (isWeeklyLeaderboard) {
      stateTitle = 'Promotion Zone অর্জিত';
      stateDetail = 'দৈনিক review-এ Promotion যাচাই হবে; শনিবার সপ্তাহ শেষে Rank আবার Bronze V ও 0 RP হবে।';
      trackState = isWeeklyLeaderboard ? 'is-promotion' : 'is-safe';
    } else {
      stateTitle = 'Progress';
      stateDetail = 'পরবর্তী milestone-এ যেতে আরও ' + remainingToRank.toLocaleString() + ' RP দরকার।';
    }
    var zoneLegend = isMonthlyLeaderboard
      ? '<div class="mat-rank-zone-legend"><span class="mat-zone-legend-safe"><i></i> Safe · ' + safeThreshold.toLocaleString() + ' RP</span></div>'
      : isWeeklyLeaderboard
        ? '<div class="mat-rank-zone-legend"><span class="mat-zone-legend-promotion"><i></i> Promotion · ' + promotionThreshold.toLocaleString() + ' RP</span></div>'
        : '';
    var track = requiredRP > 0
      ? '<div class="mat-rank-track mat-rank-zones ' + trackState + '" role="progressbar" aria-label="' +
        escapeHtml(selectedRankDisplayName + (isMainRankLeaderboard ? ' Main Rank RP progression' : ' individual sub-rank RP progression')) + '" aria-valuemin="0" aria-valuemax="' +
        requiredRP + '" aria-valuenow="' + earnedRP + '">' +
        '<span class="mat-rank-fill" style="width:' + progressPercent + '%"></span>' +
        '<span class="mat-progress-star" style="left:' + progressPercent + '%;transform:translate(-' + progressPercent +
        '%, -50%)" role="img" aria-label="' + earnedRP.toLocaleString() + ' of ' + requiredRP.toLocaleString() +
        ' RP"><i class="fa-solid fa-star" aria-hidden="true"></i><b>' + earnedRP.toLocaleString() + '</b></span></div>' + zoneLegend
      : '<div class="mat-rank-locked"><i class="fa-solid fa-trophy"></i><span>এই সর্বোচ্চ Main Rank-এর পরে আর কোনো trophy milestone নেই।</span></div>';
    area.innerHTML =
      '<div class="mat-rank-progress-line"><span><strong>' + escapeHtml(selectedRankDisplayName) + ' → ' +
      escapeHtml(selectedNextRank || 'Maximum Trophy') + '</strong><small>' +
      earnedRP.toLocaleString() + ' / ' + requiredRP.toLocaleString() + ' RP · ' +
      escapeHtml(currentRankDisplayName) + '</small></span><span class="mat-rank-rp"><i class="fa-solid fa-star mat-rank-rp-star" aria-hidden="true"></i><span>' +
      progressDisplayRP.toLocaleString() + ' ' + progressDisplayLabel + '</span></span></div>' + track +
      '<div class="mat-safe-zone-caption ' + (isCompleted ? '' : (isMonthlyLeaderboard && !safe ? 'at-risk' : (promotion ? 'is-promotion' : ''))) +
      '"><i class="fa-solid ' + (isCompleted ? 'fa-trophy' : (isMonthlyLeaderboard ? (safe ? 'fa-shield-check' : 'fa-triangle-exclamation') : (promotion ? 'fa-trophy' : 'fa-arrow-trend-up'))) +
      '"></i><span><strong>' + stateTitle + '</strong><small>' + escapeHtml(stateDetail) +
      '</small></span></div>';
  }
  function updateTopControls(me) {
    var rp = document.getElementById('med-top-rp');
    if (rp) rp.textContent = String(Math.max(0, Number(me && me.rankPoints) || Number(currentProfile && currentProfile.rankPoints) || 0)) + ' RP';
    var progress = {};
    try { progress = typeof app.getAccountProgress === 'function' ? app.getAccountProgress() : {}; } catch (_) {}
    var streakButton = document.querySelector('[data-med-action="streak"]');
    if (streakButton) {
      // Prefer the highest known value across the server snapshot and the
      // persistent local account record; stale/offline API responses must not
      // make the dashboard streak flash back to zero.
      var streak = Math.max(
        0,
        Number(me && me.streak) || 0,
        Number(currentProfile && currentProfile.streak) || 0,
        Number(progress.streak) || 0
      );
      var streakCount = document.getElementById('med-top-streak-count');
      if (streakCount) streakCount.textContent = String(streak);
      streakButton.title = 'Daily study streak: ' + streak + ' day(s)';
      streakButton.setAttribute('aria-label', 'Daily study streak: ' + streak + ' day(s)');
    }
    var dashboard = document.getElementById('view-home');
    var controls = document.getElementById('med-rank-controls');
    if (controls) controls.style.display = dashboard && !dashboard.classList.contains('hidden') ? 'flex' : 'none';
    var infoRp = document.getElementById('med-top-rp');
    var visibleRP = (selectedPeriod === 'weekly' || selectedPeriod === 'friends')
      ? weeklyPointsForRow(me)
      : Math.max(0, Number(me && me.monthlyRP) || Number(currentProfile && currentProfile.monthlyRP) || 0);
    if (infoRp) infoRp.textContent = String(visibleRP) + ' RP';
  }
  function showOverlay(id) { var el = document.getElementById(id); if (el) el.classList.remove('hidden'); }
  function closeOverlay(el) { if (el) el.classList.add('hidden'); }
  function extractEntries(response) {
    if (Array.isArray(response)) return response;
    if (!response) return [];
    // Prefer the first non-empty supported collection. Some older deployments
    // include an empty "entries" array beside a populated "users" or "weeklyEntries".
    var collections = [response.entries, response.weeklyEntries, response.users, response.leaderboard];
    for (var i = 0; i < collections.length; i++) {
      if (Array.isArray(collections[i]) && collections[i].length) return collections[i];
    }
    for (var j = 0; j < collections.length; j++) {
      if (Array.isArray(collections[j])) return collections[j];
    }
    return [];
  }
  function safeZoneThresholdFor(row) {
    var vault = window.MedAchievementVaultTrophies;
    var info = vault && typeof vault.getRankInfoForName === 'function' ? vault.getRankInfoForName(row && row.rank) : null;
    if (!info && vault && typeof vault.getRankInfoForPoints === 'function') info = vault.getRankInfoForPoints(row && row.rankPoints || 0);
    if (info && info.atMax) {
      var previous = vault && typeof vault.getRankInfoForName === 'function' ? vault.getRankInfoForName('Immortal II') : null;
      return Math.ceil(Math.max(0, Number(previous && previous.required) || 0) * 0.30);
    }
    return Math.max(0, Number(info && info.safeZoneRP) || 0);
  }
  function monthlySafeZoneThresholdFor(row) {
    var rankIndex = RANKS.indexOf(String(row && row.rank || ''));
    if (rankIndex < 0) rankIndex = 0;
    if (rankIndex >= RANKS.length - 1) return 0;
    var tierStart = Math.floor(rankIndex / 5) * 5;
    var tierEnd = Math.min(tierStart + 5, RANKS.length);
    var priorRequired = 0, required = 0;
    for (var i = 0; i < tierStart; i++) priorRequired += rankPromotionCostForIndex(i);
    for (var j = tierStart; j < tierEnd; j++) required += rankPromotionCostForIndex(j);
    return priorRequired + Math.ceil(required * 0.30);
  }
  function monthlyPointsForRow(row) {
    return Math.max(0, Number(row && (row.monthlyRP != null ? row.monthlyRP : row.monthlyRankPoints != null ? row.monthlyRankPoints : row.boardPoints)) || 0);
  }
  function isInMonthlySafeZone(row) {
    var rankIndex = RANKS.indexOf(String(row && row.rank || ''));
    if (rankIndex >= RANKS.length - 1) return true;
    // Bronze V is the entry sub-rank: users below its monthly safe-zone
    // threshold must remain below the public Safe Zone boundary as well.
    if (rankIndex > 0 && rankIndex >= 0 && Math.floor(rankIndex / 5) === 0) return true;
    return monthlyPointsForRow(row) >= monthlySafeZoneThresholdFor(row);
  }
  function promotionZoneThresholdFor(row) {
    var rankIndex = RANKS.indexOf(String(row && row.rank || ''));
    if (rankIndex < 0 || rankIndex >= RANKS.length - 1) return 0;
    // Use the effective rank shown on this leaderboard row. The API can
    // temporarily show Bronze V for a zero-Weekly-RP account while its
    // rankProgress still describes its stored (possibly terminal) rank.
    // Reusing that stale threshold can incorrectly make 0 RP look promoted.
    var tierStart = Math.floor(rankIndex / 5) * 5;
    var tierEnd = Math.min(tierStart + 4, RANKS.length - 1);
    var priorRequired = 0, tierCost = 0;
    for (var priorIndex = 0; priorIndex < tierStart; priorIndex++) priorRequired += rankPromotionCostForIndex(priorIndex);
    for (var i = tierStart; i <= tierEnd; i++) tierCost += rankPromotionCostForIndex(i);
    return priorRequired + Math.ceil(tierCost * 0.70);
  }
  function isMaxRankRow(row) {
    var vault = window.MedAchievementVaultTrophies;
    var info = vault && typeof vault.getRankInfoForName === 'function' ? vault.getRankInfoForName(row && row.rank) : null;
    return !!(info && info.atMax) || String(row && row.rank || '').trim().toLowerCase() === 'immortal';
  }
  function weeklyPointsForRow(row) {
    if (!row) return 0;
    var explicitWeekly = row.weeklyRankPoints != null ? row.weeklyRankPoints : row.weeklyRP;
    return Math.max(0, Number(explicitWeekly != null ? explicitWeekly : row.boardPoints) || 0);
  }
  // Weekly leaderboard progress and zone membership must use only RP earned
  // during the current week. Lifetime rank is still used to choose the applicable
  // The stored Rank selects the applicable threshold; Lifetime RP never drives progression.
  function subRankPointsForRow(row) {
    return weeklyPointsForRow(row);
  }
  function isInWeeklyPromotionZone(row) {
    if (isMaxRankRow(row)) return false;
    var earnedWeeklyRP = subRankPointsForRow(row);
    var threshold = promotionZoneThresholdFor(row);
    return earnedWeeklyRP > 0 && threshold > 0 && earnedWeeklyRP >= threshold;
  }
  function isInWeeklySafeZone(row) {
    return subRankPointsForRow(row) >= safeZoneThresholdFor(row);
  }
  function renderRows(rows) {
    var all = normalizeRows(rows || []);
    if (selectedPeriod === 'friends') {
      if (window.MedStudentFriends && typeof window.MedStudentFriends.getLeaderboardFriendIds === 'function') {
        var friendIds = new Set(window.MedStudentFriends.getLeaderboardFriendIds().map(String));
        all = all.filter(function (row) { return row.isMine || friendIds.has(String(row.userId)); });
      } else if (window.MedStudentFriends && typeof window.MedStudentFriends.getFriendIds === 'function') {
        var friendIds = new Set(window.MedStudentFriends.getFriendIds().map(String));
        all = all.filter(function (row) { return row.isMine || friendIds.has(String(row.userId)); });
      } else {
        // Never expose the full public leaderboard as a fallback Friends list.
        all = all.filter(function (row) { return row.isMine; });
      }
    }
    var me = getMe(all);
    if (me && (selectedPeriod === 'weekly' || selectedPeriod === 'friends')) {
      var ownWeeklyTotal = weeklyPointsForRow(me);
      if (app.profile && String(app.profile.userId || app.profile.uid || '') === String(me.userId || me.uid || '')) {
        app.profile.weeklyRP = ownWeeklyTotal;
        setText('profile-weekly-rp', ownWeeklyTotal.toLocaleString());
      }
      if (currentProfile && String(currentProfile.userId || currentProfile.uid || '') === String(me.userId || me.uid || '')) {
        currentProfile.weeklyRP = ownWeeklyTotal;
      }
    }
    if (me && !rankSelectionTouched) selectedRank = me.rank;
    else if (!selectedRank) selectedRank = (me && me.rank) || (currentProfile && currentProfile.rank) || (app.profile && app.profile.rank) || RANKS[0];
    if ((selectedPeriod === 'weekly' || selectedPeriod === 'monthly') && RANKS.indexOf(selectedRank) >= 0) {
      var selectedTierStart = Math.floor(RANKS.indexOf(selectedRank) / 5) * 5;
      var ownRankName = (me && me.rank) || (currentProfile && currentProfile.rank) || (app.profile && app.profile.rank) || RANKS[0];
      var ownRankIndex = RANKS.indexOf(ownRankName);
      var ownTierStart = ownRankIndex >= 0 ? Math.floor(ownRankIndex / 5) * 5 : 0;
      // Allow browsing locked higher Main Rank trophies. The progress panel
      // shows their locked state; the leaderboard itself naturally has no rows
      // until students reach that rank.
      selectedRank = RANKS[selectedTierStart];
    }
    // Both public leaderboards group all five sub-ranks under one Main Rank.
    // Individual sub-ranks remain exclusive to Achievement Vault.
    var displayRows = selectedPeriod === 'friends' ? all.slice() : all.filter(function (row) {
      var rowIndex = RANKS.indexOf(String(row.rank || ''));
      if (rowIndex < 0) return false;
      if (selectedPeriod === 'weekly' || selectedPeriod === 'monthly') return Math.floor(rowIndex / 5) === Math.floor(RANKS.indexOf(selectedRank) / 5);
      return String(row.rank || '') === String(selectedRank || '');
    });
    var promotionRows = [], safeRows = [], riskRows = [];
    if (selectedPeriod === 'weekly') {
      if (String(selectedRank || '').trim().toLowerCase() === 'immortal') {
        // Immortal is a single terminal rank: rank the entire group only by current Weekly RP.
        displayRows = displayRows.slice().sort(function (a, b) { return weeklyPointsForRow(b) - weeklyPointsForRow(a); });
      } else {
        promotionRows = displayRows.filter(isInWeeklyPromotionZone).sort(function (a, b) { return subRankPointsForRow(b) - subRankPointsForRow(a); });
        riskRows = displayRows.filter(function (row) { return !isInWeeklyPromotionZone(row); }).sort(function (a, b) { return subRankPointsForRow(b) - subRankPointsForRow(a); });
        displayRows = promotionRows.concat(riskRows);
      }
    } else if (selectedPeriod === 'monthly') {
      safeRows = displayRows.filter(isInMonthlySafeZone).sort(function (a, b) { return monthlyPointsForRow(b) - monthlyPointsForRow(a); });
      riskRows = displayRows.filter(function (row) { return !isInMonthlySafeZone(row); }).sort(function (a, b) { return monthlyPointsForRow(b) - monthlyPointsForRow(a); });
      displayRows = safeRows.concat(riskRows);
    }

    var body = document.getElementById('leaderboard-body');
    var podium = document.getElementById('leaderboard-podium');
    var mePanel = document.getElementById('leaderboard-me');
    if (!body) return;
    if (podium) podium.innerHTML = '';
    body.innerHTML = '';
    if (mePanel) { mePanel.innerHTML = ''; mePanel.classList.add('hidden'); }
    var safeDividerInserted = false;
    var promotionDividerInserted = false;
    function appendLeaderboardZoneDivider(kind) {
      if (selectedPeriod !== 'weekly' && selectedPeriod !== 'monthly') return;
      var isPromotion = selectedPeriod === 'weekly';
      var tr = document.createElement('tr');
      tr.className = isPromotion ? 'promotion-zone-divider' : 'safe-zone-divider';
      var icon = isPromotion ? 'fa-trophy' : 'fa-shield-halved';
      var label = isPromotion ? 'PROMOTION ZONE BOUNDARY' : 'SAFE ZONE BOUNDARY';
      tr.innerHTML = '<td colspan="2"><div class="leader-zone-divider-content"><i class="fa-solid ' + icon + '" aria-hidden="true"></i><span>' + label + '</span></div></td>';
      body.appendChild(tr);
      if (isPromotion) promotionDividerInserted = true;
      else safeDividerInserted = true;
    }
    function appendWeeklyZoneEmpty(message) {
      var tr = document.createElement('tr');
      tr.className = 'leader-zone-empty-row';
      tr.innerHTML = '<td colspan="2"><div class="leader-zone-empty-message">' + message + '</div></td>';
      body.appendChild(tr);
    }
    if (displayRows.length) {
      if (podium) {
        podium.innerHTML = displayRows.slice(0, 3).map(function (row, index) {
          return '<article class="podium-card podium-' + (index + 1) + '" data-med-player="' + escapeHtml(row.userId) + '" data-total-rp="' + Number(row.totalRP || 0) + '" data-monthly-rp="' + Number(row.monthlyRP || row.monthlyRankPoints || 0) + '" data-rank="' + escapeHtml(row.rank) + '" tabindex="0" role="button" aria-label="Open ' + escapeHtml(row.name) + ' student profile">' +
            '<div class="podium-place-label">#' + (index + 1) + '</div><div class="podium-avatar' + (row.isAdmin === true ? ' mat-admin-frame' : (row.isSubscriber === true ? ' mat-subscriber-frame' : '')) + '">' + avatarMarkup(row) + '</div>' +
            '<strong>' + subscriberNameMarkup(row.name || 'Medical Student', row.isGoldName === true || row.isAdmin === true, row.showGoldName !== false, row.isSubscriber === true) + roleIdentityBadgeMarkup(row) + onlineIndicatorMarkup(row) + '</strong><span>' + Number(row.boardPoints || 0).toLocaleString() + ' ' + ((selectedPeriod === 'weekly' || selectedPeriod === 'friends') ? 'Weekly RP' : 'Monthly RP') + '</span>' +
            '<small>' + escapeHtml(selectedPeriod === 'monthly' && RANKS.indexOf(String(row.rank || '')) >= 0 ? RANKS[Math.floor(RANKS.indexOf(String(row.rank)) / 5) * 5].split(' ')[0] : row.rank) + ' · Lv.' + Number(row.level || 1) + '</small></article>';
        }).join('');
      }
      if (selectedPeriod === 'weekly' && String(selectedRank || '').trim().toLowerCase() !== 'immortal' && promotionRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
      if (selectedPeriod === 'monthly' && safeRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
      displayRows.forEach(function (row, index) {
        if (selectedPeriod === 'weekly' && String(selectedRank || '').trim().toLowerCase() !== 'immortal' && !promotionDividerInserted && index === promotionRows.length) {
          appendLeaderboardZoneDivider('promotion');
          if (riskRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
        }
        if (selectedPeriod === 'monthly' && !safeDividerInserted && index === safeRows.length) {
          appendLeaderboardZoneDivider('safe');
          if (riskRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
        }
        // Keep the top three in the regular leaderboard list as well as the podium.
        var tr = document.createElement('tr');
        tr.className = 'leader-row' + (row.isMine ? ' is-me' : '') + ((selectedPeriod === 'monthly' && !isInMonthlySafeZone(row)) ? ' is-below-safe-zone' : '');
        tr.dataset.medPlayer = String(row.userId || '');
        tr.dataset.totalRp = String(Number(row.totalRP || 0));
        tr.dataset.monthlyRp = String(Number(row.monthlyRP || row.monthlyRankPoints || 0));
        tr.dataset.rankPoints = String(Number(row.rankPoints || 0));
        tr.dataset.weeklyRp = String(Number(row.weeklyRankPoints || 0));
        tr.dataset.monthlyRp = String(Number(row.monthlyRP || row.monthlyRankPoints || 0));
        tr.dataset.rank = String(row.rank || '');
        tr.dataset.uid = String(row.userId || '');
        tr.tabIndex = 0;
        tr.setAttribute('role', 'button');
        tr.setAttribute('aria-label', 'Open ' + row.name + ' student profile');
        var safeThreshold = monthlySafeZoneThresholdFor(row);
        var promotionThreshold = promotionZoneThresholdFor(row);
        var weeklyRP = subRankPointsForRow(row);
        var monthlyRP = monthlyPointsForRow(row);
        var isMaxRank = isMaxRankRow(row);
        var rowRankIndex = RANKS.indexOf(String(row.rank || ''));
        var isMinimumMainRank = rowRankIndex > 0 && Math.floor(rowRankIndex / 5) === 0;
        var safeStatus = selectedPeriod === 'monthly'
          ? (isMinimumMainRank
            ? '<small class="leader-safe-status" title="Minimum Main Rank; demotion is not applicable"><i class="fa-solid fa-shield-halved"></i> Minimum Main Rank</small>'
            : isInMonthlySafeZone(row)
              ? '<small class="leader-safe-status" title="Monthly Safe Zone অর্জিত"><i class="fa-solid fa-shield-halved"></i> Safe Zone Reached</small>'
              : '<small class="leader-risk-status" title="Monthly Safe Zone-এ যেতে আরও ' + Math.max(0, safeThreshold - monthlyRP).toLocaleString() + ' RP প্রয়োজন"><i class="fa-solid fa-triangle-exclamation"></i> +' + Math.max(0, safeThreshold - monthlyRP).toLocaleString() + ' RP to safe</small>')
          : selectedPeriod !== 'weekly' ? '' : isMaxRank
            ? '<small class="leader-safe-status" title="আপনি সর্বোচ্চ rank-এ আছেন"><i class="fa-solid fa-arrow-trend-up"></i> Max Rank</small>'
            : isInWeeklyPromotionZone(row)
              ? '<small class="leader-safe-status" title="Promotion Zone অর্জিত"><i class="fa-solid fa-arrow-trend-up"></i> Promotion Zone Reached</small>'
              : '<small class="leader-risk-status" title="Promotion Zone-এ যেতে আরও ' + Math.max(0, promotionThreshold - weeklyRP).toLocaleString() + ' RP প্রয়োজন"><i class="fa-solid fa-arrow-trend-up"></i> +' + Math.max(0, promotionThreshold - weeklyRP).toLocaleString() + ' RP to promote</small>';
        tr.innerHTML = '<td class="leader-row-cell" colspan="2"><div class="leader-row-layout"><div class="leader-person"><span class="leader-avatar' + (row.isAdmin === true ? ' mat-admin-frame' : (row.isSubscriber === true ? ' mat-subscriber-frame' : '')) + '">' + avatarMarkup(row) + '</span><span class="leader-name-wrap"><b>' + premiumNameMarkup(row.name || 'Medical Student', row.isGoldName === true || row.isAdmin === true, row.showGoldName !== false) + roleIdentityBadgeMarkup(row) + '</b>' + onlineIndicatorMarkup(row) + (row.isMine ? '<em>YOU</em>' : '') + '</span></div><div class="leader-rank-stack"><strong class="leader-rank-number">' + (index + 1) + '</strong><small class="leader-points-label"><i class="fa-solid fa-star leader-rp-star" aria-hidden="true"></i>' + Number(row.boardPoints || 0).toLocaleString() + ' RP</small>' + (selectedPeriod === 'friends' ? '<small class="leader-friend-subrank" style="display:block;color:#a5b4fc;font-size:11px;font-weight:700;line-height:1.2">' + escapeHtml(row.rank || 'Bronze V') + '</small>' : '') + safeStatus + '</div></div></td>';
        body.appendChild(tr);
      });
      if (selectedPeriod === 'weekly' && !promotionDividerInserted) {
        appendLeaderboardZoneDivider('promotion');
        if (riskRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
      }
      if (selectedPeriod === 'monthly' && !safeDividerInserted) {
        appendLeaderboardZoneDivider('safe');
        if (riskRows.length === 0) appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
      }
      if (mePanel && me && displayRows.some(function (row) { return row.isMine || String(row.userId) === String(me.userId); })) {
        var ownIndex = displayRows.findIndex(function (row) { return row.isMine || String(row.userId) === String(me.userId); });
        mePanel.classList.remove('hidden');
        var positionRankLabel = (selectedPeriod === 'weekly' || selectedPeriod === 'monthly')
          ? RANKS[Math.floor(RANKS.indexOf(selectedRank) / 5) * 5].split(' ')[0]
          : selectedRank;
        var positionSubRankLabel = selectedPeriod === 'monthly' && RANKS.indexOf(String(me.rank || '')) >= 0
          ? RANKS[Math.floor(RANKS.indexOf(String(me.rank)) / 5) * 5].split(' ')[0]
          : me.rank;
        mePanel.innerHTML = '<div><span>Your Position · ' + escapeHtml(positionRankLabel) + '</span><strong>#' + (ownIndex + 1) + '</strong></div><div><b>' + subscriberNameMarkup(me.name, me.isGoldName === true, me.showGoldName !== false, me.isSubscriber === true) + '</b><small>' + Number(me.boardPoints || 0).toLocaleString() + ' ' + ((selectedPeriod === 'weekly' || selectedPeriod === 'friends') ? 'Weekly RP' : 'Monthly RP') + ' · ' + escapeHtml(positionSubRankLabel) + '</small></div>';
      }
    } else if (selectedPeriod !== 'weekly') {
      var emptyText = selectedPeriod === 'friends'
        ? 'আপনার Friends leaderboard এখন খালি। অন্য student-এর profile খুলে Friend Request পাঠান।'
        : 'এই leaderboard-এ এখনো দেখানোর মতো student নেই।';
      body.innerHTML = '<tr><td colspan="2" class="py-10 text-center text-sm text-gray-500">' + emptyText + '</td></tr>';
    } else {
      appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
      appendLeaderboardZoneDivider('promotion');
      appendWeeklyZoneEmpty('এখানে দেখানোর মতো কোনো student নেই।');
    }
    renderRankRail(all);
    updateTopControls(me);
    if (selectedPeriod !== 'friends' && window.MedAchievementVaultTrophies && typeof window.MedAchievementVaultTrophies.paint === 'function') {
      window.MedAchievementVaultTrophies.paint(displayRows);
    }
    if (window.MedStudentFriends && typeof window.MedStudentFriends.renderRequestPanel === 'function') {
      window.MedStudentFriends.renderRequestPanel(selectedPeriod === 'friends');
    }
    if (me) applyProfile(Object.assign({}, currentProfile || {}, {
      userId: me.userId, name: me.name, college: me.college, batch: me.batch,
      avatar: me.avatar, xp: me.xp, rankPoints: me.rankPoints, monthlyRP: me.monthlyRP, highestMonthlyRP: me.highestMonthlyRP,
      isAdmin: me.isAdmin, isGoldName: me.isGoldName,
      level: me.level, rank: me.rank, rankProgress: me.rankProgress, accountType: me.accountType, streak: me.streak
    }));
  }
  function avatarMarkup(row) {
    var rawAvatar = safeText(row && (row.avatar || row.Avatar) || '', 20000);
    var avatar = stripAvatarDefaultMarker(rawAvatar);
    var rowId = avatarIdForRow(row);
    var isMine = String(currentUserId() || '') === rowId;
    var manualAvatar = false;
    if (isMine) {
      try { manualAvatar = localStorage.getItem('med_profile_avatar_manual_v1_' + rowId) === '1'; } catch (_) {}
    }
    if (/^https:\/\/i\.pravatar\.cc\/120\?img=\d+$/i.test(avatar) ||
        (avatar === DEFAULT_STUDENT_AVATAR && !avatarHasDefaultMarker(rawAvatar) && !avatarHasCustomMarker(rawAvatar) && !manualAvatar)) {
      avatar = defaultStudentAvatarForUser(rowId);
    }
    if (/^https:\/\//i.test(avatar) || /^data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+$/i.test(avatar) || /^data:image\/svg\+xml;charset=utf-8,%3Csvg/i.test(avatar)) {
      return '<img src="' + escapeHtml(avatar) + '" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
    }
    if (avatar && avatar.length <= 12 && !/[<>]/.test(avatar)) return escapeHtml(avatar);
    return '<img src="' + escapeHtml(defaultStudentAvatarForUser(rowId)) + '" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
  }

  function ensurePeriodTabs() {
    var tabs = document.getElementById('leaderboard-period-tabs');
    if (!tabs) {
      var view = document.getElementById('view-leaderboard');
      if (!view) return null;
      tabs = document.createElement('div');
      tabs.id = 'leaderboard-period-tabs';
      tabs.className = 'flex flex-wrap gap-2';
      tabs.setAttribute('role', 'tablist');
      tabs.setAttribute('aria-label', 'Leaderboard period');
      var anchor = document.getElementById('leaderboard-period-note') ||
        document.getElementById('leaderboard-podium') ||
        document.getElementById('leaderboard-list');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(tabs, anchor);
      else view.appendChild(tabs);
    }
    // Rebuild the period controls once per script version to remove stale/duplicate markup.
    if (tabs.dataset.medicalTabBuildVersion !== '33') {
      tabs.replaceChildren();
      tabs.dataset.medicalTabBuildVersion = '33';
    }
    var definitions = [
      { key: 'monthly', label: '🏆 Monthly' },
      { key: 'weekly', label: '📅 Weekly' },
      { key: 'friends', label: '👥 Friends' }
    ];
    definitions.forEach(function (item) {
      var button = tabs.querySelector('[data-leaderboard-period="' + item.key + '"]');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', 'false');
        button.setAttribute('data-leaderboard-period', item.key);
        button.className = 'leaderboard-period-tab px-4 py-2 rounded-xl text-sm font-bold border flex-shrink-0 whitespace-nowrap';
        button.textContent = item.label;
      }
      button.style.setProperty('display', 'inline-flex', 'important');
      button.style.setProperty('visibility', 'visible', 'important');
      button.style.setProperty('opacity', '1', 'important');
      button.style.setProperty('flex', '0 0 auto', 'important');
      button.style.setProperty('min-height', '40px', 'important');
      button.style.setProperty('padding', '10px 16px', 'important');
      button.style.setProperty('border-radius', '12px', 'important');
      button.style.setProperty('font-weight', '800', 'important');
      button.style.setProperty('cursor', 'pointer', 'important');
      button.classList.add('flex-shrink-0', 'whitespace-nowrap');
      // Always append in the canonical Monthly → Weekly → Friends order.
      tabs.appendChild(button);
    });
    tabs.classList.remove('hidden');
    tabs.removeAttribute('hidden');
    tabs.style.setProperty('display', 'flex', 'important');
    tabs.style.setProperty('visibility', 'visible', 'important');
    tabs.style.setProperty('opacity', '1', 'important');
    tabs.style.setProperty('flex-wrap', 'nowrap', 'important');
    tabs.style.setProperty('gap', '8px', 'important');
    tabs.style.setProperty('width', 'auto', 'important');
    tabs.style.setProperty('margin', '0', 'important');
    tabs.style.setProperty('min-height', '40px', 'important');
    tabs.style.setProperty('position', 'relative', 'important');
    tabs.style.setProperty('z-index', '5', 'important');
    return tabs;
  }
  function ensureWeeklyTab() {
    var tabs = ensurePeriodTabs();
    return tabs ? tabs.querySelector('[data-leaderboard-period="weekly"]') : null;
  }

  function updatePeriodTabs() {
    ensureWeeklyTab();
    document.querySelectorAll('#leaderboard-period-tabs [data-leaderboard-period]').forEach(function (button) {
      var active = button.dataset.leaderboardPeriod === selectedPeriod;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.style.setProperty('background', active ? 'linear-gradient(135deg,#059669,#0284c7)' : 'rgba(148,163,184,.10)', 'important');
      button.style.setProperty('color', active ? '#ffffff' : 'var(--text, #334155)', 'important');
      button.style.setProperty('border-color', active ? '#059669' : 'rgba(148,163,184,.38)', 'important');
      button.style.setProperty('box-shadow', active ? '0 5px 14px rgba(5,150,105,.20)' : 'none', 'important');
    });
    renderLeaderboardPeriodNote();
    var rankBanner = document.getElementById('med-sheet-rank-banner');
    if (rankBanner) rankBanner.style.display = selectedPeriod === 'friends' ? 'none' : '';
    var friendsPanel = document.getElementById('leaderboard-friends-panel');
    if (friendsPanel) friendsPanel.classList.toggle('hidden', selectedPeriod !== 'friends');
    var manageFriendsButton = document.getElementById('leaderboard-manage-friends');
    if (manageFriendsButton) {
      var showManageFriends = selectedPeriod === 'friends';
      manageFriendsButton.style.setProperty('display', showManageFriends ? 'inline-flex' : 'none', 'important');
      manageFriendsButton.style.setProperty('visibility', showManageFriends ? 'visible' : 'hidden', 'important');
      manageFriendsButton.style.setProperty('opacity', showManageFriends ? '1' : '0', 'important');
      manageFriendsButton.setAttribute('aria-hidden', showManageFriends ? 'false' : 'true');
      manageFriendsButton.tabIndex = showManageFriends ? 0 : -1;
    }
  }
  var leaderboardNoteClockStarted = false;
  function dhakaDateParts(date) {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date || new Date());
    var out = {};
    parts.forEach(function (part) { if (part.type !== 'literal') out[part.type] = part.value; });
    return { year: Number(out.year), month: Number(out.month), day: Number(out.day) };
  }
  function dateKeyFromParts(parts) {
    return String(parts.year) + '-' + String(parts.month).padStart(2, '0') + '-' + String(parts.day).padStart(2, '0');
  }
  function displayDateKey(key) {
    var parts = String(key || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return key || '';
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'short', timeZone: 'UTC'
    }).format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
  }
  function ensureLeaderboardWeekPopup() {
    var popup = document.getElementById('leaderboard-week-popup');
    if (popup) return popup;
    popup = document.createElement('div');
    popup.id = 'leaderboard-week-popup';
    popup.className = 'leaderboard-week-popup';
    popup.hidden = true;
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-modal', 'true');
    popup.setAttribute('aria-labelledby', 'leaderboard-week-popup-title');
    popup.innerHTML =
      '<div class="leaderboard-week-popup-panel">' +
        '<div class="leaderboard-week-popup-header">' +
          '<h2 id="leaderboard-week-popup-title">⏳ Weekly Ranking — নতুন সপ্তাহের countdown</h2>' +
          '<div class="leaderboard-week-popup-controls">' +
            '<button type="button" data-week-popup-fullscreen aria-label="Fullscreen on/off" title="Fullscreen on/off"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>' +
            '<button type="button" data-week-popup-close aria-label="Close popup" title="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
          '</div>' +
        '</div>' +
        '<div class="leaderboard-week-popup-tools" data-week-popup-tools></div>' + '<div class="leaderboard-week-popup-content" data-week-popup-content></div>' +
      '</div>';
    document.body.appendChild(popup);
    function closePopup() {
      popup.hidden = true;
      popup.classList.remove('is-fullscreen');
      document.body.classList.remove('leaderboard-week-popup-open');
      var toggle = popup.querySelector('[data-week-popup-fullscreen]');
      if (toggle) toggle.innerHTML = '<i class="fa-solid fa-expand" aria-hidden="true"></i>';
    }
    popup.addEventListener('click', function (event) {
      if (event.target === popup || (event.target.closest && event.target.closest('[data-week-popup-close]'))) {
        closePopup();
      }
      if (event.target.closest && event.target.closest('#leaderboard-manage-friends')) {
        closePopup();
      }
      var fullscreenButton = event.target.closest && event.target.closest('[data-week-popup-fullscreen]');
      if (fullscreenButton) {
        var enabled = popup.classList.toggle('is-fullscreen');
        fullscreenButton.innerHTML = enabled
          ? '<i class="fa-solid fa-compress" aria-hidden="true"></i>'
          : '<i class="fa-solid fa-expand" aria-hidden="true"></i>';
        fullscreenButton.title = enabled ? 'Exit fullscreen' : 'Fullscreen on/off';
        fullscreenButton.setAttribute('aria-label', fullscreenButton.title);
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !popup.hidden) closePopup();
    });
    popup._closeLeaderboardWeekPopup = closePopup;
    return popup;
  }
  function showLeaderboardCountdownPopup(title, showTools) {
    var popup = ensureLeaderboardWeekPopup();
    var heading = popup.querySelector('#leaderboard-week-popup-title');
    var tools = popup.querySelector('[data-week-popup-tools]');
    if (heading) heading.textContent = title;
    if (tools) tools.hidden = showTools !== true;
    popup.hidden = false;
    document.body.classList.add('leaderboard-week-popup-open');
    var closeButton = popup.querySelector('[data-week-popup-close]');
    if (closeButton) closeButton.focus();
  }
  function createLeaderboardCountdownPopupContent(entries, description, weekRange) {
    var fragment = document.createDocumentFragment();
    var group = document.createElement('div');
    group.className = 'leaderboard-week-popup-countdowns';

    (Array.isArray(entries) ? entries : []).forEach(function (entry) {
      var row = document.createElement('p');
      row.className = 'leaderboard-week-popup-countdown' + (entry.className ? ' ' + entry.className : '');
      row.appendChild(document.createTextNode(String(entry.label || '')));
      var value = document.createElement('strong');
      if (entry.attribute) value.setAttribute(entry.attribute, '');
      value.textContent = String(entry.value == null ? '' : entry.value);
      row.appendChild(value);
      group.appendChild(row);
    });
    fragment.appendChild(group);

    var detail = document.createElement('div');
    detail.className = 'leaderboard-week-popup-description';
    if (weekRange && typeof weekRange === 'object') {
      detail.appendChild(document.createTextNode('এই সপ্তাহ: '));
      var dates = document.createElement('strong');
      dates.textContent = String(weekRange.start || '') + ' – ' + String(weekRange.end || '');
      detail.appendChild(dates);
      detail.appendChild(document.createTextNode(' (বাংলাদেশ সময়)। শনিবার রাত ১২টায় নতুন সপ্তাহ শুরু হবে; Weekly RP নতুন সময়সীমা থেকে গণনা হবে, Monthly RP অপরিবর্তিত থাকবে।'));
    } else {
      detail.textContent = String(description || '');
    }
    if (detail.textContent) fragment.appendChild(detail);
    return fragment;
  }

  function openLeaderboardCountdownPopup(title, contentNode) {
    var popup = ensureLeaderboardWeekPopup();
    var content = popup.querySelector('[data-week-popup-content]');
    if (content) content.replaceChildren(contentNode);
    showLeaderboardCountdownPopup(title);
  }
  function matCountdownText_(seconds) {
    var value = Math.max(0, Math.floor(seconds));
    var days = Math.floor(value / 86400);
    var hours = Math.floor(value % 86400 / 3600);
    var minutes = Math.floor(value % 3600 / 60);
    var secs = value % 60;
    return days + ' দিন ' + hours + ' ঘণ্টা ' + minutes + ' মিনিট ' + secs + ' সেকেন্ড';
  }
  function matNextDhakaDailyReview_() {
    var now = new Date();
    var today = dhakaDateParts(now);
    var target = Date.UTC(today.year, today.month - 1, today.day, -5, 0, 0); // 01:00 Asia/Dhaka
    if (target <= now.getTime()) target += 86400000;
    // Saturday 01:00 is reserved for the Weekly Hard Reset, not the daily review.
    var targetDhakaDate = new Date(target + 6 * 60 * 60 * 1000);
    if (targetDhakaDate.getUTCDay() === 6) {
      target += 86400000;
      targetDhakaDate = new Date(target + 6 * 60 * 60 * 1000);
    }
    return { timestamp: target, weekday: targetDhakaDate.getUTCDay() };
  }
  function matNextDhakaWeeklyReview_() {
    var now = new Date();
    var today = dhakaDateParts(now);
    var todayUtc = new Date(Date.UTC(today.year, today.month - 1, today.day));
    var daysUntilSaturday = (6 - todayUtc.getUTCDay() + 7) % 7;
    var target = Date.UTC(today.year, today.month - 1, today.day + daysUntilSaturday, -5, 0, 0); // Saturday 01:00 Asia/Dhaka
    if (target <= now.getTime()) target += 7 * 86400000;
    return target;
  }
  function matNextDhakaMonthlyWeeklyReview_() {
    var now = new Date();
    var today = dhakaDateParts(now);
    var todayUtc = new Date(Date.UTC(today.year, today.month - 1, today.day));
    var daysUntilSaturday = (6 - todayUtc.getUTCDay() + 7) % 7;
    var target = Date.UTC(today.year, today.month - 1, today.day + daysUntilSaturday, -4, 0, 0); // Saturday 02:00 Asia/Dhaka
    if (target <= now.getTime()) target += 7 * 86400000;
    return target;
  }
  function renderMonthlyCountdown() {
    var monthlyNote = document.getElementById('leaderboard-month-countdown');
    if (!monthlyNote) return;
    var now = new Date();
    var dhakaNow = dhakaDateParts(now);
    // Monthly Hard Reset: first day of the next month, 01:00 Asia/Dhaka.
    var monthlyResetUtc = Date.UTC(dhakaNow.year, dhakaNow.month, 1, -5, 0, 0);
    var monthlyResetSeconds = Math.max(0, Math.floor((monthlyResetUtc - now.getTime()) / 1000));
    var weeklyReviewSeconds = Math.max(0, Math.floor((matNextDhakaMonthlyWeeklyReview_() - now.getTime()) / 1000));
    var monthlyResetText = matCountdownText_(monthlyResetSeconds);
    var weeklyReviewText = matCountdownText_(weeklyReviewSeconds);
    monthlyNote.className = 'leaderboard-week-countdown mat-monthly-countdown-row';
    monthlyNote.innerHTML =
      '<button type="button" class="leaderboard-week-details mat-weekly-countdown-capsule mat-weekly-countdown-capsule--week" data-open-month-reset-popup aria-haspopup="dialog"><span>⏳ মাসিক Hard Reset</span><strong data-monthly-reset-countdown>' + monthlyResetText + '</strong><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      '<button type="button" class="leaderboard-week-details mat-weekly-countdown-capsule mat-weekly-countdown-capsule--review" data-open-month-weekly-popup aria-haspopup="dialog"><span>🛡️ Weekly Review</span><strong data-monthly-weekly-review-countdown>' + weeklyReviewText + '</strong><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
    monthlyNote.setAttribute('role', 'group');
    monthlyNote.setAttribute('aria-live', 'off');
    var resetButton = monthlyNote.querySelector('[data-open-month-reset-popup]');
    if (resetButton) resetButton.addEventListener('click', function () {
      openLeaderboardCountdownPopup('⏳ মাসিক Hard Reset — countdown',
        createLeaderboardCountdownPopupContent([
          { label:'⏳ পরবর্তী Hard Reset ', value:monthlyResetText, attribute:'data-monthly-reset-popup' }
        ], 'প্রতি মাসের ১ তারিখ বাংলাদেশ সময় রাত ১টায় Monthly Ranking-এর Hard Reset হয়.'));
    });
    var weeklyButton = monthlyNote.querySelector('[data-open-month-weekly-popup]');
    if (weeklyButton) weeklyButton.addEventListener('click', function () {
      openLeaderboardCountdownPopup('🛡️ Weekly Review — countdown',
        createLeaderboardCountdownPopupContent([
          { label:'🛡️ পরবর্তী Weekly Review ', value:weeklyReviewText, attribute:'data-monthly-weekly-review-popup', className:'leaderboard-week-popup-review' }
        ], 'প্রতি শনিবার বাংলাদেশ সময় রাত ২টায় Monthly Safe Zone Weekly Review সম্পন্ন হয়।'));
    });
    var resetPopup = document.querySelector('[data-monthly-reset-popup]');
    var weeklyPopup = document.querySelector('[data-monthly-weekly-review-popup]');
    if (resetPopup) resetPopup.textContent = monthlyResetText;
    if (weeklyPopup) weeklyPopup.textContent = weeklyReviewText;
  }
  function renderLeaderboardPeriodNote() {
    startLeaderboardNoteClock();
    var note = document.getElementById('leaderboard-period-note');
    if (!note) return;
    var showWeeklyTimers = selectedPeriod === 'weekly';
    note.classList.toggle('hidden', !showWeeklyTimers);
    note.hidden = !showWeeklyTimers;
    note.setAttribute('aria-hidden', showWeeklyTimers ? 'false' : 'true');
    note.style.setProperty('display', showWeeklyTimers ? 'flex' : 'none', 'important');
    var monthlyNote = document.getElementById('leaderboard-month-countdown');
    if (!monthlyNote) {
      monthlyNote = document.createElement('div');
      monthlyNote.id = 'leaderboard-month-countdown';
      monthlyNote.className = 'leaderboard-week-countdown';
      note.parentNode.insertBefore(monthlyNote, note.nextSibling);
    }
    var showMonthlyTimers = selectedPeriod === 'monthly';
    monthlyNote.classList.toggle('hidden', !showMonthlyTimers);
    monthlyNote.hidden = !showMonthlyTimers;
    monthlyNote.setAttribute('aria-hidden', showMonthlyTimers ? 'false' : 'true');
    monthlyNote.style.setProperty('display', showMonthlyTimers ? 'flex' : 'none', 'important');
    if (showMonthlyTimers) renderMonthlyCountdown();

    var toolbarActions = document.querySelector('#view-leaderboard .leaderboard-toolbar-actions');
    var refreshButton = document.querySelector('#view-leaderboard #leaderboard-refresh-button') || document.querySelector('#view-leaderboard button[onclick*="loadLeaderboard"]');
    if (selectedPeriod !== 'weekly') {
      var rpBadgeOutsideWeekly = document.querySelector('#view-leaderboard .mat-top-rp');
      var friendsButtonOutsideWeekly = document.getElementById('leaderboard-manage-friends');
      if (toolbarActions && rpBadgeOutsideWeekly && rpBadgeOutsideWeekly.parentNode !== toolbarActions) toolbarActions.insertBefore(rpBadgeOutsideWeekly, toolbarActions.firstChild);
      if (toolbarActions && friendsButtonOutsideWeekly && friendsButtonOutsideWeekly.parentNode !== toolbarActions) toolbarActions.insertBefore(friendsButtonOutsideWeekly, refreshButton || null);
      if (toolbarActions && refreshButton && refreshButton.parentNode !== toolbarActions) toolbarActions.appendChild(refreshButton);
      return;
    }

    var now = new Date();
    var today = dhakaDateParts(now);
    var todayUtc = new Date(Date.UTC(today.year, today.month - 1, today.day));
    var weekday = todayUtc.getUTCDay();
    var daysSinceSaturday = (weekday + 1) % 7;
    var weekStartDate = new Date(todayUtc);
    weekStartDate.setUTCDate(weekStartDate.getUTCDate() - daysSinceSaturday);
    var weekEndDate = new Date(weekStartDate);
    weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
    var weekRange = {
      start: displayDateKey(dateKeyFromParts({ year:weekStartDate.getUTCFullYear(), month:weekStartDate.getUTCMonth() + 1, day:weekStartDate.getUTCDate() })),
      end: displayDateKey(dateKeyFromParts({ year:weekEndDate.getUTCFullYear(), month:weekEndDate.getUTCMonth() + 1, day:weekEndDate.getUTCDate() }))
    };
    var dailyText = matCountdownText_((matNextDhakaDailyReview_().timestamp - now.getTime()) / 1000);
    var resetText = matCountdownText_((matNextDhakaWeeklyReview_() - now.getTime()) / 1000);
    note.className = 'leaderboard-week-countdown mat-weekly-countdown-row';
    note.setAttribute('role', 'group');
    note.innerHTML =
      '<button type="button" class="leaderboard-week-details mat-weekly-countdown-capsule mat-weekly-countdown-capsule--review" data-open-daily-review-popup aria-haspopup="dialog"><span>🔁 Daily Review</span><strong data-promotion-review-countdown>' + dailyText + '</strong><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      '<button type="button" class="leaderboard-week-details mat-weekly-countdown-capsule mat-weekly-countdown-capsule--week" data-open-week-popup aria-haspopup="dialog"><span>⏳ Weekly Hard Reset</span><strong data-weekly-countdown>' + resetText + '</strong><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
    var popup = ensureLeaderboardWeekPopup();
    var popupTools = popup.querySelector('[data-week-popup-tools]');
    if (popupTools) {
      var rpBadge = document.querySelector('#view-leaderboard .mat-top-rp');
      var friendsButton = document.getElementById('leaderboard-manage-friends');
      if (rpBadge && rpBadge.parentNode !== popupTools) popupTools.appendChild(rpBadge);
      if (friendsButton && popupTools.contains(friendsButton)) {
        if (toolbarActions) toolbarActions.insertBefore(friendsButton, refreshButton || null);
        else friendsButton.remove();
      }
    }
    if (refreshButton && refreshButton.parentNode !== note) note.appendChild(refreshButton);
    var popupContent = popup.querySelector('[data-week-popup-content]');
    if (popupContent) popupContent.replaceChildren(createLeaderboardCountdownPopupContent([
      { label:'🔁 Daily Review ', value:dailyText, attribute:'data-promotion-review-countdown-popup', className:'leaderboard-week-popup-review' },
      { label:'⏳ Weekly Hard Reset ', value:resetText, attribute:'data-weekly-countdown-popup' }
    ], 'প্রতিদিন বাংলাদেশ সময় রাত ১টায় Daily Review হয়। প্রতি শনিবার রাত ১টায় Weekly Hard Reset হয়।', weekRange));
    var popupToolsForWeekly = popup.querySelector('[data-week-popup-tools]');
    if (popupToolsForWeekly) popupToolsForWeekly.hidden = false;
    var openButton = note.querySelector('[data-open-week-popup]');
    if (openButton) openButton.addEventListener('click', function () {
      var liveDaily = note.querySelector('[data-promotion-review-countdown]');
      var liveReset = note.querySelector('[data-weekly-countdown]');
      openLeaderboardCountdownPopup('⏳ Weekly Ranking — review & reset countdown',
        createLeaderboardCountdownPopupContent([
          { label:'🔁 Daily Review ', value:liveDaily ? liveDaily.textContent : dailyText, attribute:'data-promotion-review-countdown-popup', className:'leaderboard-week-popup-review' },
          { label:'⏳ Weekly Hard Reset ', value:liveReset ? liveReset.textContent : resetText, attribute:'data-weekly-countdown-popup' }
        ], 'প্রতিদিন বাংলাদেশ সময় রাত ১টায় Daily Review হয়। প্রতি শনিবার রাত ১টায় Weekly Hard Reset হয়।', weekRange));
      showLeaderboardCountdownPopup('⏳ Weekly Ranking — review & reset countdown', true);
    });
    var dailyButton = note.querySelector('[data-open-daily-review-popup]');
    if (dailyButton) dailyButton.addEventListener('click', function () {
      var currentReview = matNextDhakaDailyReview_();
      openLeaderboardCountdownPopup('🔁 Daily Review — countdown',
        createLeaderboardCountdownPopupContent([
          { label:'🔁 পরবর্তী Daily Review ', value:matCountdownText_((currentReview.timestamp - Date.now()) / 1000), attribute:'data-promotion-review-countdown-popup', className:'leaderboard-week-popup-review' }
        ], 'প্রতিদিন বাংলাদেশ সময় রাত ১টায় Daily Review সম্পন্ন হয়; শনিবার Weekly Hard Reset-এর জন্য আলাদা।'));
    });
  }
  function renderWeeklyCountdown() {
    if (selectedPeriod !== 'weekly') return;
    var mainCountdown = document.querySelector('[data-weekly-countdown]');
    var popupCountdown = document.querySelector('[data-weekly-countdown-popup]');
    var dailyMain = document.querySelector('[data-promotion-review-countdown]');
    var dailyPopup = document.querySelector('[data-promotion-review-countdown-popup]');
    if (!mainCountdown && !popupCountdown && !dailyMain && !dailyPopup) return;

    var now = new Date();
    var resetValue = matCountdownText_((matNextDhakaWeeklyReview_() - now.getTime()) / 1000);
    if (mainCountdown) mainCountdown.textContent = resetValue;
    if (popupCountdown) popupCountdown.textContent = resetValue;
    var review = matNextDhakaDailyReview_();
    var reviewValue = matCountdownText_((review.timestamp - now.getTime()) / 1000);
    [dailyMain, dailyPopup].forEach(function (reviewCapsule) {
      if (!reviewCapsule) return;
      var reviewLabel = reviewCapsule.querySelector('[data-review-label]');
      var reviewCountdown = reviewCapsule.querySelector('strong');
      if (reviewLabel) reviewLabel.textContent = '🔁 Daily Review';
      if (reviewCountdown) reviewCountdown.textContent = reviewValue;
    });
  }
  function startLeaderboardNoteClock() {
    if (leaderboardNoteClockStarted) return;
    leaderboardNoteClockStarted = true;
    window.setInterval(function () {
      if (selectedPeriod === 'monthly') renderMonthlyCountdown();
    }, 1000);
    window.setInterval(function () {
      if (selectedPeriod === 'weekly') renderWeeklyCountdown();
    }, 1000);
  }
  function cachedRowsForDisplay() {
    // Monthly, Friends and Weekly each get their own cache so one tab never
    // flashes another tab's result while its own request is syncing.
    var cached = getCache(selectedPeriod);
    return cached.length ? cached : [];
  }
  var leaderboardRefreshTimer = null;
  var leaderboardRefreshOriginalHtml = '';
  var leaderboardManualRefreshActive = false;
  function setLeaderboardRefreshBusy(busy, success) {
    var view = document.getElementById('view-leaderboard');
    var button = view && (view.querySelector('#leaderboard-refresh-button') || view.querySelector('button[onclick*="loadLeaderboard"]'));
    if (!button) return;
    if (busy) {
      if (leaderboardRefreshTimer) { clearTimeout(leaderboardRefreshTimer); leaderboardRefreshTimer = null; }
      if (!leaderboardRefreshOriginalHtml) leaderboardRefreshOriginalHtml = button.innerHTML;
      leaderboardManualRefreshActive = true;
      button.disabled = true;
      button.classList.add('is-refreshing');
      button.setAttribute('aria-busy', 'true');
      button.innerHTML = '<i class="fa-solid fa-rotate mat-refresh-spin" aria-hidden="true"></i>';
      return;
    }
    if (!leaderboardManualRefreshActive) {
      button.classList.remove('is-refreshing');
      button.setAttribute('aria-busy', 'false');
      var idleIcon = button.querySelector('i');
      if (idleIcon) idleIcon.classList.remove('mat-refresh-spin');
      return;
    }
    button.classList.remove('is-refreshing');
    button.setAttribute('aria-busy', 'false');
    button.disabled = false;
    leaderboardManualRefreshActive = false;
    if (success !== true) {
      button.innerHTML = leaderboardRefreshOriginalHtml || '<i class="fa-solid fa-rotate" aria-hidden="true"></i> Refresh';
      leaderboardRefreshOriginalHtml = '';
      return;
    }
    button.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Refreshed';
    leaderboardRefreshTimer = setTimeout(function () {
      var currentView = document.getElementById('view-leaderboard');
      var currentButton = currentView && currentView.querySelector('button[onclick*="loadLeaderboard"]');
      if (currentButton) {
        currentButton.innerHTML = leaderboardRefreshOriginalHtml || '<i class="fa-solid fa-rotate" aria-hidden="true"></i> Refresh';
        currentButton.disabled = false;
        currentButton.classList.remove('is-refreshing');
        currentButton.setAttribute('aria-busy', 'false');
      }
      leaderboardRefreshOriginalHtml = '';
      leaderboardRefreshTimer = null;
    }, 1800);
  }
  function renderLeaderboardLoadingSkeleton() {
    var podium = document.getElementById('leaderboard-podium');
    var body = document.getElementById('leaderboard-body');
    var mePanel = document.getElementById('leaderboard-me');
    if (podium) {
      podium.innerHTML = Array.from({ length: 3 }, function () {
        return '<article class="podium-card animate-pulse" aria-hidden="true">' +
          '<div class="h-3 w-10 mx-auto rounded bg-gray-200 dark:bg-gray-700"></div>' +
          '<div class="h-14 w-14 mx-auto my-3 rounded-full bg-gray-200 dark:bg-gray-700"></div>' +
          '<div class="h-3 w-24 mx-auto rounded bg-gray-200 dark:bg-gray-700"></div>' +
          '<div class="h-3 w-16 mx-auto mt-2 rounded bg-gray-200 dark:bg-gray-700"></div>' +
          '</article>';
      }).join('');
    }
    if (body) {
      body.innerHTML = Array.from({ length: 5 }, function () {
        var cell = '<div class="h-3 w-20 mx-auto rounded bg-gray-200 dark:bg-gray-700"></div>';
        return '<tr class="animate-pulse" aria-hidden="true">' +
          '<td class="py-4 px-3"><div class="flex items-center gap-3"><div class="h-9 w-9 shrink-0 rounded-full bg-gray-200 dark:bg-gray-700"></div><div class="h-3 w-24 rounded bg-gray-200 dark:bg-gray-700"></div></div></td>' +
          '<td class="py-4 px-3">' + cell + '</td><td class="py-4 px-3">' + cell + '</td>' +
          '<td class="py-4 px-3">' + cell + '</td><td class="py-4 px-3">' + cell + '</td></tr>';
      }).join('');
    }
    if (mePanel) {
      mePanel.innerHTML = '';
      mePanel.classList.add('hidden');
    }
  }

  function waitForLeaderboardStep(promise, label, timeoutMs) {
    var timer = 0;
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function (_, reject) {
        timer = setTimeout(function () {
          reject(new Error(label + ' timed out after ' + Math.round(timeoutMs / 1000) + ' seconds.'));
        }, timeoutMs);
      })
    ]).finally(function () { clearTimeout(timer); });
  }

  async function refreshLeaderboardCacheForPeriod(period) {
    if (!navigator.onLine || !API_URL() || (period !== 'weekly' && period !== 'monthly')) return false;
    var ownId = String(currentUserId() || '');
    // Ask the backend to include this account even when it is outside the public Top-N list.
    var payload = { action: 'leaderboard', period: period, includeUserIds: ownId ? [ownId] : [] };
    var response = await request(payload, { method: 'GET' });
    var entries = extractEntries(response);
    var responsePeriod = String(response && (response.period || response.scope) || '').toLowerCase();
    if (responsePeriod && responsePeriod !== period) throw new Error('Leaderboard period mismatch: ' + responsePeriod);
    if (period === 'weekly' && entries.length && !entries.every(function (entry) {
      return entry && (Object.prototype.hasOwnProperty.call(entry, 'weeklyRP') ||
        Object.prototype.hasOwnProperty.call(entry, 'weeklyRankPoints') ||
        Object.prototype.hasOwnProperty.call(entry, 'rankScore') ||
        Object.prototype.hasOwnProperty.call(entry, 'score') ||
        Object.prototype.hasOwnProperty.call(entry, 'boardPoints'));
    })) throw new Error('Weekly RP fields missing in background refresh.');
    var previousSelectedPeriod = selectedPeriod;
    selectedPeriod = period;
    var rows;
    try { rows = normalizeRows(entries); }
    finally { selectedPeriod = previousSelectedPeriod; }
    saveCache(rows, period);
    if (period === 'weekly') {
      var ownId = String(currentUserId() || '');
      var ownWeeklyRow = ownId ? rows.find(function (row) {
        return String(row.userId || row.uid || row.playerId || '') === ownId;
      }) : null;
      if (ownWeeklyRow) {
        var latestWeeklyRP = weeklyPointsForRow(ownWeeklyRow);
        if (app.profile && String(app.profile.userId || app.profile.uid || '') === ownId) {
          app.profile.weeklyRP = latestWeeklyRP;
        }
        if (currentProfile && String(currentProfile.userId || currentProfile.uid || '') === ownId) {
          currentProfile.weeklyRP = latestWeeklyRP;
        }
        if (String(app.profile && (app.profile.userId || app.profile.uid) || '') === ownId) {
          setText('profile-weekly-rp', latestWeeklyRP.toLocaleString());
        }
      }
    }
    if (selectedPeriod === period && !document.hidden) {
      rawRows = entries.slice();
      renderRows(rows);
      setStatus('Leaderboard background sync complete.', false);
    }
    return true;
  }

  function preloadOtherLeaderboardPeriod() {
    ['monthly', 'weekly'].forEach(function (period) {
      if (period === selectedPeriod) return;
      refreshLeaderboardCacheForPeriod(period).catch(function (error) {
        console.warn('[Leaderboard] Background ' + period + ' cache refresh failed:', error);
      });
    });
  }

  async function loadLeaderboard(silent) {
    // Only an explicit refresh-button click should animate; tab changes and background syncs are silent.
    // If a silent refresh supersedes a manual refresh, release the old button state immediately.
    if (!silent) setLeaderboardRefreshBusy(true);
    else if (leaderboardManualRefreshActive) setLeaderboardRefreshBusy(false, false);
    ensureUI();
    var periodForRequest = selectedPeriod;
    if (periodForRequest === 'friends' && (!app.authStateResolved || isAccountFreeVisitor())) {
      renderRows([]);
      setStatus('Friends Leaderboard দেখতে Guest Account তৈরি করুন অথবা Sign Up করুন।', false);
      setLeaderboardRefreshBusy(false);
      setBackgroundSyncIndicator(false, false);
      return;
    }
    // The public leaderboard is readable even when a previous Guest session expired.
    // Invalidate the previous tab request immediately, before any asynchronous Friends sync.
    // Otherwise a slow friendConnections call leaves the old Monthly request valid long enough
    // to repaint the table after the user has already switched to Friends.
    var requestId = ++loadSequence;
    // Leaderboard access never depends on optional personal profile details.
    // Students can participate with the default account display name.

    // Do not paint a cached leaderboard as if it were current.
    // Keep the skeleton until a live response is validated for this exact period.
    setBackgroundSyncIndicator(true, false);
    rawRows = [];
    renderLeaderboardLoadingSkeleton();

    // Offline data cannot be verified as current; never display an old ranking snapshot.
    if (!navigator.onLine) {
      renderRows([]);
      setStatus('আপনি offline আছেন। Live leaderboard data verify করা যায়নি; Internet এলে আবার চেষ্টা হবে।', true);
      setLeaderboardRefreshBusy(false);
      setBackgroundSyncIndicator(false, false);
      return false;
    }

    if (periodForRequest === 'friends' && window.MedStudentFriends && typeof window.MedStudentFriends.loadConnections === 'function') {
      // Refresh connections in parallel; never hold the leaderboard request for them.
      Promise.resolve().then(function () {
        return window.MedStudentFriends.loadConnections(true);
      }).catch(function (friendError) {
        console.warn('[Friends] Background connection refresh failed:', friendError);
      });
    }
    var activeLeaderboardEndpoint = periodForRequest === 'friends' ? API_URL() : String(window.MED_SUPABASE_API_URL || '').trim();
    if (!activeLeaderboardEndpoint) {
      renderRows([]);
      setStatus('Leaderboard backend URL সেট করা নেই; live data verify করা যায়নি।', true);
      setLeaderboardRefreshBusy(false);
      setBackgroundSyncIndicator(false, false);
      return false;
    }
    var refreshSucceeded = false;
    // Bound the visible loading state without falling back to stale cached rankings.
    var leaderboardFallbackTimer = window.setTimeout(function () {
      if (requestId !== loadSequence || refreshSucceeded) return;
      // Keep the skeleton visible while the latest server response is still pending.
      setStatus('Latest leaderboard data আসতে সময় লাগছে। Live data পাওয়া পর্যন্ত loading চলবে—পুরোনো ranking দেখানো হবে না।', false);
    }, 25000);
    try {
      // Public leaderboard fetch does not wait for Firebase or Guest identity sync.
      if (app.authStateResolved && (app.authUser || getGuestToken())) {
        syncIdentity().catch(function (identityError) {
          console.warn('[Medical API] Background identity refresh failed:', identityError);
        });
      }
      var apiPeriod = periodForRequest === 'weekly' ? 'weekly' : 'monthly';
      var leaderboardPayload = { action: 'leaderboard', period: apiPeriod };
      if (periodForRequest !== 'friends' && currentUserId()) {
        // The notification center can request exact global positions for accepted friends,
        // including those outside the public Top-100 list. Normal navigation stays unchanged.
        var activityFriendIds = periodForRequest === 'weekly'
          ? (Array.isArray(window.__medActivityFriendIdsForWeeklyRefresh) ? window.__medActivityFriendIdsForWeeklyRefresh : [])
          : (Array.isArray(window.__medActivityFriendIdsForMonthlyRefresh) ? window.__medActivityFriendIdsForMonthlyRefresh : []);
        leaderboardPayload.includeUserIds = Array.from(new Set([currentUserId()].concat(activityFriendIds.map(String).filter(Boolean)))).slice(0, 500);
      }
      if (periodForRequest === 'friends') {
        var friendIds = window.MedStudentFriends && typeof window.MedStudentFriends.getLeaderboardFriendIds === 'function'
          ? window.MedStudentFriends.getLeaderboardFriendIds().map(String)
          : (window.MedStudentFriends && typeof window.MedStudentFriends.getFriendIds === 'function' ? window.MedStudentFriends.getFriendIds().map(String) : []);
        var myId = currentUserId();
        if (myId) friendIds.push(String(myId));
        leaderboardPayload.userIds = Array.from(new Set(friendIds)).slice(0, 500);
        if (!leaderboardPayload.userIds.length) {
          renderRows([]);
          setStatus('Friends Leaderboard-এর জন্য account connection load হচ্ছে।', false);
          setLeaderboardRefreshBusy(false);
          setBackgroundSyncIndicator(false, false);
          return false;
        }
      }
      var requestController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var requestTimedOut = false, requestTimeoutId = 0;
      var leaderboardRequestOptions = { method: periodForRequest === 'friends' ? 'POST' : 'GET' };
      if (requestController) leaderboardRequestOptions.signal = requestController.signal;
      var leaderboardRequestPromise = request(leaderboardPayload, leaderboardRequestOptions);
      var leaderboardTimeoutPromise = new Promise(function (_, reject) {
        requestTimeoutId = setTimeout(function () {
          requestTimedOut = true;
          if (requestController) requestController.abort();
          reject(new Error('Leaderboard request timed out after 15 seconds.'));
        }, 15000);
      });
      var response;
      try {
        response = await Promise.race([leaderboardRequestPromise, leaderboardTimeoutPromise]);
      } catch (requestError) {
        if (requestTimedOut) throw new Error('Leaderboard request timed out after 15 seconds. Please try again.');
        throw requestError;
      } finally {
        clearTimeout(requestTimeoutId);
      }
      if (requestId !== loadSequence) return;
      var entries = extractEntries(response);
      var responsePeriod = String(response && (response.period || response.scope) || '').toLowerCase();
      var hasWeeklyScores = entries.length > 0 && entries.every(function (entry) {
        return entry && (
          Object.prototype.hasOwnProperty.call(entry, 'weeklyRP') ||
          Object.prototype.hasOwnProperty.call(entry, 'weeklyRankPoints') ||
          Object.prototype.hasOwnProperty.call(entry, 'rankScore') ||
          Object.prototype.hasOwnProperty.call(entry, 'score') ||
          Object.prototype.hasOwnProperty.call(entry, 'boardPoints')
        );
      });
      var explicitWrongPeriod = !!responsePeriod && responsePeriod !== 'weekly';
      if (periodForRequest === 'weekly' && response && explicitWrongPeriod) {
        throw new Error('Weekly tab-এ API থেকে Monthly data এসেছে। Backend period handling যাচাই করুন।');
      }
      if (periodForRequest === 'monthly' && response && responsePeriod && responsePeriod !== 'monthly') {
        throw new Error('Monthly tab-এ API থেকে ভুল period-এর data এসেছে। Backend period handling যাচাই করুন।');
      }
      // An empty weekly board is a valid result. Legacy deployments may omit period
      // metadata, so only reject populated rows that contain no weekly/period score.
      if (periodForRequest === 'weekly' && entries.length > 0 &&
          response.weekly !== true && !hasWeeklyScores) {
        throw new Error('Weekly RP fields পাওয়া যায়নি। Supabase leaderboard response-এর weekly score fields যাচাই করুন।');
      }
      rawRows = entries.slice();
      var rows = normalizeRows(entries);
      saveCache(rows, periodForRequest);
      if (periodForRequest === 'monthly') {
        var directoryQuery = String((document.getElementById('leaderboard-friend-search') || {}).value || '').trim();
        // Search results come from the full server-side directory; never replace
        // them with only the public Top-100 leaderboard cache.
        if (directoryQuery.length < 2) renderFriendDirectory(directoryQuery);
      }
      renderRows(rows);
      var weekLabel = periodForRequest === 'weekly' && response && response.weekStart ? ' · week of ' + response.weekStart :
        periodForRequest === 'monthly' && response && response.monthStart ? ' · month of ' + response.monthStart : '';
      setStatus('Medical leaderboard synced' + weekLabel + '.', false);
      refreshSucceeded = true;
    } catch (error) {
      if (requestId !== loadSequence) return false;
      // Never present an old leaderboard snapshot as current data after a failed initial sync.
      rawRows = [];
      renderRows([]);
      setStatus('Medical leaderboard data could not be verified. ' + apiErrorMessage(error), true);
    } finally {
      window.clearTimeout(leaderboardFallbackTimer);
      // A newer silent/background/tab refresh must also stop an animation started by a manual refresh.
      if (requestId === loadSequence) {
        setLeaderboardRefreshBusy(false, refreshSucceeded);
        setBackgroundSyncIndicator(false, false);
      }
    }
    return refreshSucceeded;
  }
  function queueResult(item) {
    var queue = getQueue();
    if (!queue.some(function (entry) { return entry && entry.attemptId === item.attemptId && entry.userId === item.userId; })) queue.push(item);
    saveQueue(queue);
  }
  async function submitResult(item) {
    var creds = await credentialsForCurrentUser();
    var currentId = currentUserId();
    if (item.userId && currentId && String(item.userId) !== String(currentId)) {
      throw new Error('এই attempt অন্য account-এ শুরু হয়েছিল। Reward sync করতে সেই account-এ ফিরে যান।');
    }
    var apiAttemptId = 'MAT-' + safeText(item.userId || currentUserId() || 'guest', 80) + '-' + safeText(item.attemptId || '', 48);
    var response = await request(Object.assign({}, creds, {
      action: 'submitExam',
      attemptId: apiAttemptId,
      examMode: safeText(item.examMode || 'Exam', 60),
      totalQuestions: Math.max(1, Number(item.totalQuestions) || 1),
      correctCount: Math.max(0, Number(item.correctCount) || 0),
      wrongCount: Math.max(0, Number(item.wrongCount) || 0),
      score: Math.max(0, Number(item.score != null ? item.score : item.quizPoints) || 0),
      subject: safeText(item.subject || '', 80),
      year: safeText(item.year || '', 40),
      timeUsed: safeText(item.timeUsed || '', 20),
      questionIds: Array.isArray(item.questionIds) ? item.questionIds.slice(0, 1000) : [],
      // Include the latest browser-persisted streak snapshot so a backend
      // deployment that stores streak metadata can keep the server in sync.
      streak: Math.max(0, Number((app.getAccountProgress && app.getAccountProgress() || {}).streak) || 0),
      lastExamDate: String((app.getAccountProgress && app.getAccountProgress() || {}).lastExamDate || ''),
      highestStreak: Math.max(0, Number((app.getAccountProgress && app.getAccountProgress() || {}).highestStreak) || 0)
    }));
    var user = response.user || response.profile || null;
    if (user) applyProfile(user);
    var reward = {
      success: true, synced: true, pending: false,
      attemptId: String(item.attemptId || response.attemptId || ''),
      xpGained: Number(response.xpGained || 0),
      rankPointsDelta: Number(response.rankPointsDelta || 0),
      pbGained: Number(response.pbGained || 0),
      rank: (user && user.rank) || response.rankAfter || response.rank || (currentProfile && currentProfile.rank) || '',
      rankPoints: user && user.rankPoints != null ? Number(user.rankPoints) : (response.rankPoints == null ? null : Number(response.rankPoints)),
      totalRP: user && user.totalRP != null ? Number(user.totalRP) : (response.totalRP == null ? null : Number(response.totalRP)),
      level: user && user.level != null ? Number(user.level) : (response.level == null ? null : Number(response.level)),
      duplicate: !!response.duplicate,
      message: response.message || 'Medical reward synced.'
    };
    saveReward(reward);
    return reward;
  }
  async function recordLeaderboardResult(meta) {
    meta = meta || {};
    var attemptId = String(meta.attemptId || (app.examState && app.examState.startedAt) || Date.now());
    var saved = getSavedReward(attemptId);
    if (saved) return saved;
    var item = {
      attemptId: attemptId,
      userId: currentUserId(),
      totalQuestions: Math.max(1, Number(meta.totalQuestions) || 1),
      correctCount: Math.max(0, Number(meta.correctCount) || 0),
      wrongCount: Math.max(0, Number(meta.wrongCount) || 0),
      quizPoints: Math.max(0, Number(meta.quizPoints) || 0),
      score: Math.max(0, Number(meta.score != null ? meta.score : meta.quizPoints) || 0),
      examMode: safeText(meta.examMode || (app.examState && app.examState.mode) || 'Exam', 60),
      subject: safeText(meta.subject || (app.examState && app.examState.subject) || '', 80),
      year: safeText(meta.year || (app.examState && app.examState.year) || '', 40),
      timeUsed: safeText(meta.timeUsed || '', 20),
      questionIds: Array.isArray(meta.questionIds) ? Array.from(new Set(meta.questionIds.map(id => safeText(id, 160)).filter(Boolean))).slice(0, 1000) : []
    };
    // A public Visitor may complete exams and keep their learning history locally.
    // Do not call the Medical API, open the account dialog, or queue an anonymous result.
    if (!app.authUser && (!getGuestToken() || readExpiredGuest())) {
      return saveReward({
        success: false,
        pending: false,
        synced: false,
        localOnly: true,
        attemptId: attemptId,
        xpGained: null,
        rankPointsDelta: null,
        pbGained: null,
        message: 'Visitor mode: এই exam result শুধু এই device-এ localভাবে সংরক্ষিত। Server-এ verified profile, result, XP/RP ও leaderboard progress রাখতে Guest বা Registered Account তৈরি করুন।'
      });
    }
    try {
      await syncIdentity();
      item.userId = currentUserId();
      var reward = await submitResult(item);
      await loadLeaderboard(true);
      return reward;
    } catch (error) {
      queueResult(item);
      var pending = {
        success: false, pending: true, synced: false, attemptId: attemptId,
        xpGained: null, rankPointsDelta: null,
        message: 'Medical API-তে result sync হয়নি; attempt pending queue-তে রাখা হয়েছে। ' + apiErrorMessage(error)
      };
      saveReward(pending);
      setStatus(pending.message, true);
      return pending;
    }
  }
  async function flushQueue() {
    if (!navigator.onLine) return;
    if (!app.authUser && (!getGuestToken() || readExpiredGuest())) return;
    var queue = getQueue();
    if (!queue.length) return;
    try { await syncIdentity(); } catch (_) { return; }
    var activeId = currentUserId();
    var keep = [];
    var sent = false;
    for (var i = 0; i < queue.length; i++) {
      var item = queue[i];
      if (!item || String(item.userId || '') !== String(activeId || '')) { keep.push(item); continue; }
      try {
        var reward = await submitResult(item);
        if (reward && reward.success) sent = true;
      } catch (_) { keep.push(item); }
    }
    saveQueue(keep);
    if (sent) await loadLeaderboard(true);
  }
  function showPublicProfile(userId) {
    var targetId = String(userId || '');
    var row = normalizeRows(rawRows).find(function (entry) { return String(entry.userId) === targetId; }) ||
      normalizeRows(friendDirectoryRows).find(function (entry) { return String(entry.userId) === targetId; }) ||
      normalizeRows(getCache('monthly')).find(function (entry) { return String(entry.userId) === targetId; });
    if (!row && window.MedStudentFriends && typeof window.MedStudentFriends.getConnectionData === 'function') {
      var connectionData = window.MedStudentFriends.getConnectionData();
      var person = (connectionData.friends || []).find(function (item) { return String(item.userId || item.uid || item.playerId || '') === targetId; });
      if (!person) {
        var request = (connectionData.incoming || []).find(function (item) { return String(item.fromUid) === targetId; }) ||
          (connectionData.outgoing || []).find(function (item) { return String(item.toUid) === targetId; });
        if (request) person = {
          userId: targetId, name: request.fromUid === targetId ? request.fromName : request.toName,
          college: request.fromUid === targetId ? request.fromCollege : '', batch: request.fromUid === targetId ? request.fromBatch : ''
        };
      }
      if (person) row = normalizeRows([person])[0] || null;
    }
    if (!row) return;
    if (window.MedStudentProfile && typeof window.MedStudentProfile.open === 'function') {
      window.MedStudentProfile.open(row);
      return;
    }
    var view = document.getElementById('view-student-profile');
    if (view && typeof app.showView === 'function') {
      app.__pendingStudentProfile = row;
      app.showView('student-profile');
    }
  }
  function leaderboardProfileFields() {
    var local = app.profile || {};
    var remote = currentProfile || {};
    return {
      name: safeText(local.name || remote.name || profileName(), 80),
      college: safeText(local.college || remote.college || '', 120),
      batch: safeText(local.batch || remote.batch || local.class || '', 40)
    };
  }
  // Profile details are optional; leaderboard access is tied to the account identity only.
  function ensureFriendManageButton() {
    var view = document.getElementById('view-leaderboard');
    if (!view) return null;
    var button = document.getElementById('leaderboard-manage-friends');
    if (!button) {
      var refresh = view.querySelector('button[onclick*="loadLeaderboard"]');
      if (!refresh || !refresh.parentNode) return null;
      button = document.createElement('button');
      button.id = 'leaderboard-manage-friends';
      button.type = 'button';
      button.className = 'mat-manage-friends-button';
      button.setAttribute('data-med-action', 'manage-friends');
      button.innerHTML = '<i class="fa-solid fa-user-group" aria-hidden="true"></i> Friends &amp; Requests';
      refresh.parentNode.insertBefore(button, refresh);
    }
    var showButton = selectedPeriod === 'friends';
    button.style.setProperty('display', showButton ? 'inline-flex' : 'none', 'important');
    button.style.setProperty('visibility', showButton ? 'visible' : 'hidden', 'important');
    button.style.setProperty('opacity', showButton ? '1' : '0', 'important');
    button.setAttribute('aria-hidden', showButton ? 'false' : 'true');
    button.tabIndex = showButton ? 0 : -1;
    return button;
  }

  function ensureFriendDirectory() {
    var panel = document.getElementById('leaderboard-friends-panel');
    var list = document.getElementById('leaderboard-friend-request-list');
    if (!panel) return null;
    var region = document.getElementById('leaderboard-friend-directory');
    if (!region) {
      region = document.createElement('section');
      region.id = 'leaderboard-friend-directory';
      region.className = 'mat-friend-directory';
      region.innerHTML = '<label for="leaderboard-friend-search">Find students to add</label>' +
        '<input id="leaderboard-friend-search" type="search" autocomplete="off" maxlength="80" placeholder="Search by name, college or batch…" aria-describedby="leaderboard-friend-search-help">' +
        '<p id="leaderboard-friend-search-help">Search the global student list, not just the currently selected rank.</p>' +
        '<div id="leaderboard-friend-search-results" role="list" aria-live="polite"><p>Student directory থেকে নাম, কলেজ বা batch দিয়ে খুঁজুন।</p></div>';
      if (list && list.parentNode === panel) panel.insertBefore(region, list);
      else panel.appendChild(region);
      var input = region.querySelector('#leaderboard-friend-search');
      if (input) input.addEventListener('input', function () {
        if (friendDirectorySearchTimer) clearTimeout(friendDirectorySearchTimer);
        friendDirectoryRows = [];
        renderFriendDirectory(input.value);
        var searchTerm = String(input.value || '').trim();
        if (searchTerm.length < 2) return;
        friendDirectorySearchTimer = setTimeout(function () {
          loadFriendDirectoryRows(searchTerm).catch(function () {});
        }, 350);
      });
    }
    return region;
  }

  function formatStudentBatch(value) {
    return String(value || '').trim()
      .replace(/\bhsc\b/gi, 'HSC')
      .replace(/\bssc\b/gi, 'SSC');
  }

  function renderFriendDirectory(query) {
    var region = ensureFriendDirectory();
    if (!region) return;
    var results = region.querySelector('#leaderboard-friend-search-results');
    if (!results) return;
    var term = String(query || '').trim().toLowerCase();
    if (term.length < 2) {
      results.innerHTML = '<p class="mat-profile-empty">কাউকে খুঁজতে নাম, কলেজ বা batch-এর অন্তত ২টি অক্ষর লিখুন।</p>';
      return;
    }
    if (!friendDirectoryRows.length) {
      results.innerHTML = '<div class="mat-profile-empty" aria-hidden="true"><span class="mat-directory-skeleton"></span><span class="mat-directory-skeleton short"></span></div>';
      return;
    }
    var matches = friendDirectoryRows.filter(function (row) {
      if (!row || row.isMine || String(row.userId) === String(currentUserId())) return false;
      return [row.name, row.college, row.batch].some(function (value) {
        return String(value || '').toLowerCase().indexOf(term) >= 0;
      });
    }).slice(0, 10);
    if (!matches.length) {
      results.innerHTML = '<p class="mat-profile-empty">কোনো student মেলেনি। বানান বা college/batch দিয়ে আবার খুঁজুন।</p>';
      return;
    }
    var connections = window.MedStudentFriends && typeof window.MedStudentFriends.getConnectionData === 'function'
      ? window.MedStudentFriends.getConnectionData() : { incoming: [], outgoing: [] };
    var outgoing = Array.isArray(connections.outgoing) ? connections.outgoing : [];
    var incoming = Array.isArray(connections.incoming) ? connections.incoming : [];
    results.innerHTML = matches.map(function (row) {
      var uid = String(row.userId || '');
      var relation = window.MedStudentFriends && typeof window.MedStudentFriends.getRelationship === 'function'
        ? window.MedStudentFriends.getRelationship(uid) : 'unknown';
      var serverRelation = relation;
      var sentStateKey = 'med_friend_request_sent_v1_' + accountKey() + '_' + uid;
      var locallyConfirmedSent = false;
      try { locallyConfirmedSent = localStorage.getItem(sentStateKey) === 'sent'; } catch (_) {}
      // Keep the success state visible if the connection refresh briefly returns stale data.
      // Do not clear the local confirmation just because this render temporarily used it
      // to present "outgoing"; clear it only when the connection API itself confirms a state.
      if (locallyConfirmedSent && relation !== 'friends' && relation !== 'incoming' && relation !== 'outgoing') relation = 'outgoing';
      if (serverRelation === 'friends' || serverRelation === 'incoming' || serverRelation === 'outgoing') {
        try { localStorage.removeItem(sentStateKey); } catch (_) {}
      }
      var outRequest = outgoing.find(function (item) { return String(item.toUid) === uid; });
      var inRequest = incoming.find(function (item) { return String(item.fromUid) === uid; });
      var relationLabel = '';
      if (relation === 'friends') {
        relationLabel = '<span class="mat-friend-state">Friends</span><button type="button" class="mat-row-friend-button danger" data-med-friend-remove="' + escapeHtml(uid) + '"><i class="fa-solid fa-user-minus" aria-hidden="true"></i> Remove Friend</button>';
      } else if (relation === 'outgoing') {
        var outgoingRequestId = String(outRequest && outRequest.id || '');
        relationLabel = '<span class="mat-friend-state pending"><i class="fa-solid fa-clock" aria-hidden="true"></i> ' +
          (outgoingRequestId ? 'Request Sent · Pending' : outRequest && outRequest.idSyncFailed ? 'Request Sent · ID unavailable' : 'Request Sent · Syncing') +
          '</span><button type="button" class="mat-row-friend-button" data-med-friend-cancel-request="' + escapeHtml(outgoingRequestId) + '"' +
          (!outgoingRequestId ? ' disabled title="' + (outRequest && outRequest.idSyncFailed ? 'Backend request ID পাওয়া যায়নি; API deployment পরীক্ষা করুন' : 'Request ID sync হচ্ছে; একটু পরে আবার দেখুন') + '"' : '') +
          '><i class="fa-solid fa-xmark" aria-hidden="true"></i> Cancel Request</button>';
      } else if (relation === 'incoming') {
        relationLabel = '<span class="mat-friend-state incoming">Incoming Request</span><button type="button" class="mat-row-friend-button" data-med-friend-accept-request="' + escapeHtml(inRequest && inRequest.id || '') + '"><i class="fa-solid fa-user-check" aria-hidden="true"></i> Accept</button><button type="button" class="mat-row-friend-button danger" data-med-friend-reject-request="' + escapeHtml(inRequest && inRequest.id || '') + '">Reject</button>';
      } else {
        relationLabel = (window.MedStudentFriends && typeof window.MedStudentFriends.canManageFriends === 'function' && window.MedStudentFriends.canManageFriends())
          ? '<button type="button" class="mat-row-friend-button" data-med-friend-send="' + escapeHtml(uid) + '" data-med-friend-name="' + escapeHtml(row.name || 'Student') + '"><i class="fa-solid fa-user-plus" aria-hidden="true"></i> Add Friend</button>'
          : '<span class="mat-friend-state">Open Profile</span>';
      }
      var details = [
        row.college ? 'College: ' + row.college : '',
        formatStudentBatch(row.batch) ? 'Class/Batch: ' + formatStudentBatch(row.batch) : '',
        row.rank ? 'Rank: ' + row.rank + ' · Level ' + Math.max(1, Number(row.level) || 1) : ''
      ].filter(Boolean);
      return '<article class="mat-friend-search-result" data-med-friend-open-profile="' + escapeHtml(uid) + '" role="button" tabindex="0" aria-label="Open ' + escapeHtml(row.name || 'Student') + ' profile">' +
        '<span class="mat-friend-search-avatar' + (row.isAdmin === true ? ' mat-admin-frame' : (row.isSubscriber === true ? ' mat-subscriber-frame' : '')) + '">' + avatarMarkup(row) + '</span>' +
        '<div class="mat-friend-search-copy"><strong>' + subscriberNameMarkup(row.name || 'Student', row.isGoldName === true || row.isAdmin === true, row.showGoldName !== false, row.isSubscriber === true) + roleIdentityBadgeMarkup(row) + '</strong><small>' +
        escapeHtml(details.join(' | ') || 'Medical student') +
        '</small></div><div class="mat-friend-search-action">' + relationLabel + '</div></article>';
    }).join('');
  }

  async function loadFriendDirectoryRows(query) {
    ensureFriendDirectory();
    var input = document.getElementById('leaderboard-friend-search');
    var searchTerm = safeText(query != null ? query : (input ? input.value : ''), 80);
    if (searchTerm.length < 2) {
      friendDirectoryRows = [];
      renderFriendDirectory(searchTerm);
      return [];
    }
    var sequence = ++friendDirectorySearchSequence;
    friendDirectoryRows = [];
    renderFriendDirectory(searchTerm);
    var results = document.getElementById('leaderboard-friend-search-results');
    var load = (async function () {
      try {
        await syncIdentity();
        var credentials = await credentialsForCurrentUser();
        const response = await request(Object.assign({
          action: 'searchStudents', query: searchTerm, limit: 20
        }, credentials), { method: 'POST' });
        const entries = extractEntries(response);
        if (sequence !== friendDirectorySearchSequence) return [];
        const currentQuery = String((document.getElementById('leaderboard-friend-search') || {}).value || '').trim();
        if (currentQuery.toLowerCase() !== searchTerm.toLowerCase()) return [];
        friendDirectoryRows = normalizeRows(entries);
        renderFriendDirectory(searchTerm);
        return friendDirectoryRows;
      } catch (error) {
        if (sequence === friendDirectorySearchSequence && results) {
          results.innerHTML = '<p class="mat-profile-empty">Student directory load হয়নি: ' + escapeHtml(apiErrorMessage(error)) + '</p>';
        }
        throw error;
      } finally {
        if (friendDirectoryLoadPromise === load) friendDirectoryLoadPromise = null;
      }
    })();
    friendDirectoryLoadPromise = load;
    return load;
  }

  function setFriendActionStatus(message, isError) {
    var el = document.getElementById('leaderboard-friend-status');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.remove('hidden', 'text-red-600', 'text-emerald-700');
    el.classList.add(isError ? 'text-red-600' : 'text-emerald-700');
  }

  function markFriendRequestSentButton(button, friendsApi, targetId) {
    if (!button) return '';
    var connections = friendsApi && typeof friendsApi.getConnectionData === 'function'
      ? friendsApi.getConnectionData() : { outgoing: [] };
    var pending = (Array.isArray(connections.outgoing) ? connections.outgoing : [])
      .find(function (request) { return String(request.toUid || '') === String(targetId || ''); });
    var requestId = String(pending && pending.id || '');
    button.classList.remove('is-loading');
    button.classList.add('is-success');
    button.removeAttribute('data-med-friend-send');
    button.removeAttribute('data-med-friend-name');
    button.setAttribute('aria-label', requestId
      ? 'Friend request sent. Activate to cancel.'
      : 'Friend request sent. Waiting for cancellation details to sync.');
    if (requestId) {
      button.setAttribute('data-med-friend-cancel-request', requestId);
      button.innerHTML = '<i class="fa-solid fa-clock" aria-hidden="true"></i> Request Sent · Cancel';
      button.disabled = false;
    } else {
      button.removeAttribute('data-med-friend-cancel-request');
      var syncFailed = !!(pending && pending.idSyncFailed);
      button.innerHTML = '<i class="fa-solid fa-' + (syncFailed ? 'triangle-exclamation' : 'clock') + '" aria-hidden="true"></i> Request Sent · ' + (syncFailed ? 'ID unavailable' : 'Syncing');
      button.title = syncFailed ? 'Backend request ID পাওয়া যায়নি; API deployment পরীক্ষা করুন' : 'Request ID sync হচ্ছে';
      button.disabled = true;
    }
    return requestId;
  }

  // Public visitors can browse every section; account-dependent actions are gated.
  var visitorAccessUIInstalled = false;
  // Show the one-time Visitor prompt 30 seconds after page entry, but
  // defer it while the student is actively interacting with the site.
  var visitorAccessEntryAt = MED_VISITOR_PAGE_ENTRY_AT;
  var visitorAccessAutoPrompted = false;
  var visitorAccessAutoTimer = null;
  var visitorAccessLastActivityAt = Date.now();
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'click', 'input', 'change'].forEach(function (eventName) {
    document.addEventListener(eventName, function () {
      visitorAccessLastActivityAt = Date.now();
    }, { capture: true, passive: true });
  });
  function scheduleVisitorAccessPrompt(delayOverride) {
    if (visitorAccessAutoPrompted || visitorAccessAutoTimer || !app.authStateResolved) return;
    var remaining = typeof delayOverride === 'number'
      ? delayOverride
      : Math.max(0, 30000 - (Date.now() - visitorAccessEntryAt));
    visitorAccessAutoTimer = window.setTimeout(function () {
      visitorAccessAutoTimer = null;
      if (visitorAccessAutoPrompted) return;
      if (!isAccountFreeVisitor()) { visitorAccessAutoPrompted = true; return; }
      var modal = document.getElementById('mat-visitor-access-modal');
      if (modal && !modal.hidden) { visitorAccessAutoPrompted = true; return; }
      var active = document.activeElement;
      var editing = !!(active && (active.matches('input,textarea,select,[contenteditable="true"]') ||
        active.closest && active.closest('form')));
      var recentlyActive = Date.now() - visitorAccessLastActivityAt < 8000;
      var busy = !!document.querySelector('[aria-busy="true"],button:disabled,[data-loading="true"]');
      if (editing || recentlyActive || busy) {
        scheduleVisitorAccessPrompt(5000);
        return;
      }
      visitorAccessAutoPrompted = true;
      openVisitorAccess('choices');
    }, remaining);
  }
  function isAccountFreeVisitor() {
    return app.authStateResolved === true && !app.authUser && (!getGuestToken() || !!readExpiredGuest());
  }
  function restoreVisitorLocalProfile() {
    if (!isAccountFreeVisitor()) return false;
    var saved = parseJson(localStorage.getItem('med_sheet_profile_v1_visitor'), null);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return false;
    var visitorProfile = Object.assign({}, saved, {
      accountType: 'VISITOR', localOnly: true, uid: '', userId: '', email: ''
    });
    app.profile = visitorProfile;
    currentProfile = null;
    if (typeof app.renderAccountProfile === 'function') {
      try { app.renderAccountProfile(); } catch (error) { console.warn('[Visitor profile] Restore UI refresh failed:', error); }
    }
    updateTopControls(visitorProfile);
    var nameInput = document.getElementById('medical-profile-name');
    var collegeInput = document.getElementById('medical-profile-college');
    var batchInput = document.getElementById('medical-profile-batch');
    if (nameInput && document.activeElement !== nameInput) nameInput.value = safeText(visitorProfile.name || '', 80);
    if (collegeInput && document.activeElement !== collegeInput) collegeInput.value = safeText(visitorProfile.college || '', 120);
    if (batchInput && document.activeElement !== batchInput) batchInput.value = safeText(visitorProfile.batch || '', 40);
    return true;
  }
  function updateVisitorAccessUI() {
    // Account creation is offered only after an explicit account-dependent
    // action or when the Visitor opens the account entry point.
    var oldNudge = document.getElementById('mat-visitor-access-bar');
    if (oldNudge) oldNudge.remove();
  }
  function openVisitorAccess(mode) {
    visitorAccessAutoPrompted = true;
    if (visitorAccessAutoTimer) { clearTimeout(visitorAccessAutoTimer); visitorAccessAutoTimer = null; }
    ensureVisitorAccessUI();
    var modal = document.getElementById('mat-visitor-access-modal');
    if (!modal) return;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    renderVisitorAccessStep(mode || 'choices');
  }
  function closeVisitorAccess() {
    var modal = document.getElementById('mat-visitor-access-modal');
    if (modal) { modal.hidden = true; modal.setAttribute('aria-hidden', 'true'); }
  }
  function renderVisitorAccessStep(mode) {
    var panel = document.getElementById('mat-visitor-access-panel');
    if (!panel) return;
    var close = '<button type="button" data-va-close aria-label="Close" style="position:absolute;top:12px;right:14px;z-index:2;width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:9px;background:transparent;font-size:23px;line-height:1;color:#64748b;cursor:pointer">×</button>';
    var intro = '<div style="text-align:center;margin-bottom:18px"><div style="font-size:27px;margin-bottom:8px">🎓</div><h2 style="font-size:21px;font-weight:850;margin:0;color:var(--mat-va-title,#0f172a)">নিজের তথ্য Server-এ সংরক্ষণ করুন</h2></div>';
    var fieldStyle = 'width:100%;box-sizing:border-box;padding:12px 13px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;color:#0f172a;font:inherit;margin-top:6px';
    var labelStyle = 'display:block;font-size:13px;font-weight:700;color:var(--mat-va-title,#334155);margin:12px 0 0';
    var back = '<button type="button" data-va-back style="border:0;background:transparent;color:#64748b;font-weight:700;padding:8px 0;cursor:pointer">← Back</button>';
    if (mode === 'choices') {
      var choiceIntro = '<div style="position:relative;text-align:center;margin:8px 0 18px;padding:0 42px 0 0"><button type="button" data-va-info aria-label="Account information" title="Account সম্পর্কে জানুন" style="position:absolute;right:0;top:2px;width:30px;height:30px;display:grid;place-items:center;border:1px solid #cbd5e1;border-radius:50%;background:transparent;color:#64748b;font-size:15px;font-weight:800;cursor:pointer">i</button><div style="font-size:27px;margin-bottom:8px">🎓</div><h2 style="font-size:21px;font-weight:850;margin:0;color:var(--mat-va-title,#0f172a)">নিজের তথ্য Server-এ সংরক্ষণ করুন</h2></div>';
      var latestGuest = getSavedGuestAccounts().sort(function (a, b) { return Number(b.savedAt || 0) - Number(a.savedAt || 0); })[0];
      var latestGuestButton = '';
      if (latestGuest) {
        var displayName = String(latestGuest.name || 'Previous Guest').replace(/[&<>"']/g, function (ch) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]); });
        var details = [latestGuest.college, latestGuest.batch].filter(Boolean).join(' · ').replace(/[&<>"']/g, function (ch) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]); });
        latestGuestButton = '<button type="button" data-va-resume-guest="0" style="width:100%;text-align:left;border:1px solid #a7f3d0;border-radius:12px;padding:13px;background:#ecfdf5;color:#065f46;font-weight:800;cursor:pointer">আগের Guest account-এ ফিরে যান: ' + displayName + '<small style="display:block;margin-top:4px;font-weight:500;color:#64748b">' + details + '</small></button>';
      }
      panel.innerHTML = close + choiceIntro +
        '<div style="display:grid;gap:11px">' +
          (latestGuest ? '<p style="font-size:13px;color:var(--mat-va-muted,#64748b);margin:0">এই ডিভাইসে সর্বশেষ ব্যবহৃত Guest account:</p>' + latestGuestButton : '') +
          '<button type="button" data-va-mode="guest" style="border:0;border-radius:12px;padding:14px;background:linear-gradient(135deg,#059669,#0d9488);color:#fff;font-weight:800;cursor:pointer">' + (latestGuest ? 'নতুন Guest Account' : 'Continue as Guest') + '</button>' +
          '<button type="button" class="mat-va-choice-signup" data-va-mode="signup" style="border:1px solid #cbd5e1;border-radius:12px;padding:14px;background:#fff;color:#0f172a;font-weight:800;cursor:pointer">Sign Up</button>' +
          '<button type="button" data-va-mode="login" style="border:0;background:transparent;color:#0284c7;padding:8px;font-weight:700;cursor:pointer">আগে Account থাকলে Login করুন</button>' +
        '</div>';
      return;
    }
    if (mode === 'info') {
      var infoTitle = 'font-size:14px;font-weight:800;color:var(--mat-va-title,#0f172a);margin:0 0 5px';
      var infoText = 'font-size:12px;line-height:1.65;color:var(--mat-va-muted,#64748b);margin:0';
      panel.innerHTML = close + back +
        '<div style="text-align:center;margin:0 0 14px"><h2 style="font-size:19px;font-weight:850;margin:0;color:var(--mat-va-title,#0f172a)">Account সম্পর্কে জানুন</h2><p style="font-size:12px;color:var(--mat-va-muted,#64748b);margin:5px 0 0">Visitor, Guest ও Registered Account-এর পার্থক্য</p></div>' +
        '<div style="display:grid;gap:10px">' +
          '<section class="mat-va-info-card"><h3 style="' + infoTitle + '">Visitor — Account ছাড়াই</h3><p style="' + infoText + '">Public information, latest leaderboard, public profile ও practice ব্যবহার করতে পারবে। তোমার practice history, progress, profile ও avatar শুধু এই browser/device-এ local থাকবে; server-এ save বা sync হবে না। Browser-এর data মুছে গেলে local data হারাতে পারো।</p></section>' +
          '<section class="mat-va-info-card"><h3 style="' + infoTitle + '">Guest Account</h3><p style="' + infoText + '">নাম, College ও Batch নিশ্চিত করলে এই Medical Admission Tracker-এই server-side Guest Account তৈরি হবে। Email বা Password লাগবে না। তোমার account-এর profile, exam result, XP/RP ও progress server-এ save ও sync হবে।</p></section>' +
          '<section class="mat-va-info-card"><h3 style="' + infoTitle + '">Registered Account</h3><p style="' + infoText + '">নাম, College ও Batch নিশ্চিত করার পর আলাদা secure Login page-এ Email ও Password দিয়ে Registered Account তৈরি করবে। এরপর profile, exam result ও progress তোমার account-এর সঙ্গে server-এ sync থাকবে।</p></section>' +
        '</div>';
      return;
    }
    if (mode === 'guest') {
      var savedGuests = getSavedGuestAccounts();
      if (savedGuests.length) {
        var savedGuestButtons = savedGuests.map(function (item, index) {
          var displayName = String(item.name || 'Previous Guest').replace(/[&<>"']/g, function (ch) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]); });
          var details = [item.college, item.batch].filter(Boolean).join(' · ').replace(/[&<>"']/g, function (ch) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]); });
          return '<button type="button" data-va-resume-guest="' + index + '" style="width:100%;text-align:left;border:1px solid #a7f3d0;border-radius:12px;padding:13px;background:#ecfdf5;color:#065f46;font-weight:800;cursor:pointer">Continue as ' + displayName + '<small style="display:block;margin-top:4px;font-weight:500;color:#64748b">' + details + '</small></button>';
        }).join('');
        panel.innerHTML = close + back + intro + '<div style="display:grid;gap:10px"><p style="font-size:13px;color:var(--mat-va-muted,#64748b);margin:0">এই ডিভাইসে আগের Guest account পাওয়া গেছে। চালু থাকলে সেটি দিয়েই continue করতে পারবেন।</p>' + savedGuestButtons + '<button type="button" data-va-new-guest style="border:1px dashed #94a3b8;border-radius:12px;padding:13px;background:transparent;color:var(--mat-va-title,#334155);font-weight:800;cursor:pointer">Create a new Guest Account</button><p id="mat-va-status" role="status" style="font-size:13px;color:#dc2626"></p></div>';
        return;
      }
      mode = 'guest-form';
    }
    if (mode === 'guest-form') {
      panel.innerHTML = close + back + intro + '<form id="mat-visitor-guest-form"><label style="' + labelStyle + '">নাম *<input name="name" maxlength="80" autocomplete="name" required style="' + fieldStyle + '"></label><label style="' + labelStyle + '">College *<input name="college" maxlength="120" required style="' + fieldStyle + '"></label><label style="' + labelStyle + '">Batch *<input name="batch" maxlength="40" placeholder="যেমন: HSC 2027" required style="' + fieldStyle + '"></label><p style="font-size:12px;color:#64748b;line-height:1.6;margin:12px 0">তিনটি তথ্য পূরণ করার পর confirmation দিলে Guest Account তৈরি হবে।</p><p id="mat-va-status" role="status" style="font-size:13px;color:#dc2626"></p><button id="mat-va-submit" type="submit" style="width:100%;border:0;border-radius:12px;padding:14px;background:#059669;color:#fff;font-weight:800;cursor:pointer">Continue</button></form>';
      return;
    }
    if (mode === 'signup') {
      panel.innerHTML = close + back + intro + '<form id="mat-visitor-signup-form"><label style="' + labelStyle + '">নাম *<input name="name" maxlength="80" autocomplete="name" required style="' + fieldStyle + '"></label><label style="' + labelStyle + '">College *<input name="college" maxlength="120" required style="' + fieldStyle + '"></label><label style="' + labelStyle + '">Batch *<input name="batch" maxlength="40" placeholder="যেমন: HSC 2027" required style="' + fieldStyle + '"></label><p style="font-size:12px;color:#64748b;line-height:1.6;margin:12px 0">প্রথমে আপনার Personal Information নিশ্চিত করুন। এরপর আলাদা secure Login page-এ Email ও Password দিয়ে account তৈরি করবেন।</p><p id="authMessage" role="status" style="font-size:13px;color:#dc2626;margin:10px 0"></p><button id="mat-va-submit" type="submit" style="width:100%;border:0;border-radius:12px;padding:14px;background:#059669;color:#fff;font-weight:800;cursor:pointer">Continue to Secure Sign Up</button></form>';
      return;
    }
    if (mode === 'login') {
      panel.innerHTML = close + back + intro + '<p style="font-size:13px;color:var(--mat-va-muted,#64748b);line-height:1.6;margin:12px 0">আপনার existing account-এ নিরাপদে Login করতে আলাদা Login page-এ যান।</p><button type="button" data-va-external-login style="width:100%;border:0;border-radius:12px;padding:14px;background:#059669;color:#fff;font-weight:800;cursor:pointer">Open Login Page</button>';
    }
  }
  function ensureVisitorAccessUI() {
    if (visitorAccessUIInstalled) { updateVisitorAccessUI(); return; }
    visitorAccessUIInstalled = true;
    var style = document.createElement('style');
    style.id = 'mat-visitor-access-styles';
    style.textContent = '#mat-visitor-access-modal[hidden]{display:none!important}#mat-visitor-access-modal{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(2,6,23,.68);backdrop-filter:blur(7px)}#mat-visitor-access-panel{position:relative;width:min(100%,430px);max-height:min(88vh,760px);overflow:auto;box-sizing:border-box;padding:54px 22px 22px;border:1px solid rgba(148,163,184,.3);border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(0,0,0,.3);font-family:system-ui,sans-serif}html.dark #mat-visitor-access-panel,body.dark #mat-visitor-access-panel{background:#111827;--mat-va-title:#f8fafc;--mat-va-muted:#cbd5e1}html.dark #mat-visitor-access-panel .mat-va-choice-card,body.dark #mat-visitor-access-panel .mat-va-choice-card{background:#1f2937!important;border-color:#374151!important;color:#f9fafb!important}html.dark #mat-visitor-access-panel .mat-va-choice-card strong,body.dark #mat-visitor-access-panel .mat-va-choice-card strong{color:#f8fafc!important}html.dark #mat-visitor-access-panel .mat-va-choice-card small,body.dark #mat-visitor-access-panel .mat-va-choice-card small{color:#cbd5e1!important}html.dark #mat-visitor-access-panel .mat-va-visitor-note,body.dark #mat-visitor-access-panel .mat-va-visitor-note{background:#1f2937!important;color:#cbd5e1!important}#mat-visitor-access-panel .mat-va-choice-card:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(15,23,42,.09)}#mat-visitor-access-panel form{margin:0}#mat-visitor-access-panel button:disabled{opacity:.65;cursor:wait}.mat-va-dots{display:inline-flex;gap:2px;margin-left:3px}.mat-va-dots i{font-style:normal;animation:mat-va-dot 1s infinite ease-in-out}.mat-va-dots i:nth-child(2){animation-delay:.16s}.mat-va-dots i:nth-child(3){animation-delay:.32s}@keyframes mat-va-dot{0%,60%,100%{opacity:.25;transform:translateY(0)}30%{opacity:1;transform:translateY(-3px)} }.mat-va-info-card{padding:12px 13px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc}.mat-va-choice-signup{background:#fff;color:#0f172a}html.dark #mat-visitor-access-panel .mat-va-info-card,body.dark #mat-visitor-access-panel .mat-va-info-card{background:#1f2937;border-color:#374151}html.dark #mat-visitor-access-panel .mat-va-choice-signup,body.dark #mat-visitor-access-panel .mat-va-choice-signup{background:#1f2937!important;border-color:#374151!important;color:#f9fafb!important}#mat-visitor-access-panel button:focus-visible{outline:3px solid rgba(14,165,233,.55);outline-offset:2px}@media(max-width:480px){#mat-visitor-access-panel{padding:54px 18px 18px}}';
    document.head.appendChild(style);
    var modal = document.createElement('div');
    modal.id = 'mat-visitor-access-modal';
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = '<div id="mat-visitor-access-panel" role="dialog" aria-modal="true" aria-label="Create account"></div>';
    document.body.appendChild(modal);
    document.addEventListener('click', async function (event) {
      var target = event.target && event.target.closest ? event.target.closest('[data-va-mode],[data-va-info],[data-va-back],[data-va-close],[data-va-resume-guest],[data-va-new-guest],[data-va-external-login]') : null;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.hasAttribute('data-va-close')) { closeVisitorAccess(); return; }
      if (target.hasAttribute('data-va-back')) { renderVisitorAccessStep('choices'); return; }
      if (target.hasAttribute('data-va-info')) { renderVisitorAccessStep('info'); return; }
      if (target.hasAttribute('data-va-new-guest')) { renderVisitorAccessStep('guest-form'); return; }
      if (target.hasAttribute('data-va-external-login')) { window.location.href = 'https://serakib.github.io/Medical-Admission-Tracker-login/?mode=login'; return; }
      if (target.hasAttribute('data-va-resume-guest')) {
        var index = Number(target.getAttribute('data-va-resume-guest')) || 0;
        var status = document.getElementById('mat-va-status');
        target.disabled = true;
        if (status) status.textContent = 'আগের Guest account যাচাই করা হচ্ছে…';
        try { await restoreSavedGuestAccount(index); }
        catch (error) {
          if (status) status.textContent = error && error.message || 'Guest account restore হয়নি।';
          target.disabled = false;
          if (/validity শেষ|delete হয়েছে/i.test(String(error && error.message || ''))) renderVisitorAccessStep('guest');
        }
        return;
      }
      var mode = target.getAttribute('data-va-mode');
      if (mode) renderVisitorAccessStep(mode);
    }, true);
    document.addEventListener('submit', async function (event) {
      var form = event.target;
      if (!form || !form.id || !form.id.startsWith('mat-visitor-')) return;
      event.preventDefault();
      event.stopPropagation();
      var status = form.querySelector('[role="status"]') || document.getElementById('authMessage');
      var button = form.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      try {
        if (form.id === 'mat-visitor-guest-form') {
          var values = Object.fromEntries(new FormData(form).entries());
          var name = safeText(values.name || '', 80), college = safeText(values.college || '', 120), batch = safeText(values.batch || '', 40);
          if (!name || !college || !batch) throw new Error('নাম, College ও Batch পূরণ করুন।');
          if (!window.confirm('এই তথ্য দিয়ে Guest Account তৈরি করবেন?\n\nনাম: ' + name + '\nCollege: ' + college + '\nBatch: ' + batch)) {
            if (button) button.disabled = false;
            return;
          }
          if (status) { status.style.color = '#059669'; status.textContent = 'Guest Account তৈরি হচ্ছে…'; }
          if (button) button.innerHTML = 'Guest Account তৈরি হচ্ছে <span class="mat-va-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>';
          if (!window.MedGlobalLeague || typeof window.MedGlobalLeague.createGuestAccount !== 'function') throw new Error('Guest account service এখনো প্রস্তুত নয়।');
          await window.MedGlobalLeague.createGuestAccount({ name: name, college: college, batch: batch });
          app.authStateResolved = true;
          app.authUser = null;
          closeVisitorAccess();
          updateVisitorAccessUI();
          window.dispatchEvent(new CustomEvent('student-auth-state-resolved', { detail: { user: null, guest: true } }));
          var successToast = document.getElementById('mat-visitor-success-toast');
          if (!successToast) { successToast = document.createElement('div'); successToast.id = 'mat-visitor-success-toast'; successToast.setAttribute('role', 'status'); successToast.setAttribute('aria-live', 'polite'); successToast.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:22px;transform:translateX(-50%);max-width:calc(100vw - 28px);padding:13px 18px;border-radius:13px;background:#047857;color:#fff;box-shadow:0 12px 35px rgba(0,0,0,.25);font:700 14px/1.5 system-ui,sans-serif;text-align:center'; document.body.appendChild(successToast); }
          successToast.textContent = '✓ Guest Account সফলভাবে তৈরি হয়েছে। এখন Guest mode চালু।';
          window.setTimeout(function () { if (successToast && successToast.parentNode) successToast.parentNode.removeChild(successToast); }, 4500);
          return;
        }
        if (form.id === 'mat-visitor-signup-form') {
          var signupValues = Object.fromEntries(new FormData(form).entries());
          var signupProfile = {
            name: safeText(signupValues.name || '', 80),
            college: safeText(signupValues.college || '', 120),
            batch: safeText(signupValues.batch || '', 40)
          };
          if (signupProfile.name.length < 2 || !signupProfile.college || !signupProfile.batch) {
            throw new Error('নাম, College ও Batch সঠিকভাবে পূরণ করুন।');
          }
          if (!window.confirm('আপনার Personal Information নিশ্চিত করবেন?\n\nনাম: ' + signupProfile.name + '\nCollege: ' + signupProfile.college + '\nBatch: ' + signupProfile.batch + '\n\nএরপর আলাদা Login page-এ account তৈরি করবেন।')) {
            if (button) button.disabled = false;
            return;
          }
          localStorage.setItem('med_pending_registration_v1', JSON.stringify(Object.assign({}, signupProfile, { createdAt: Date.now() })));
          if (status) { status.style.color = '#059669'; status.textContent = 'তথ্য নিশ্চিত হয়েছে। Secure Sign Up page-এ নেওয়া হচ্ছে…'; }
          window.location.href = 'https://serakib.github.io/Medical-Admission-Tracker-login/?mode=signup';
          return;
        }
        if (form.id === 'mat-visitor-login-form') {
          window.location.href = 'https://serakib.github.io/Medical-Admission-Tracker-login/?mode=login';
          return;
        }
      } catch (error) {
        if (status) { status.style.color = '#dc2626'; status.textContent = error && error.message || 'Account তৈরি করা যায়নি।'; }
        if (button) button.disabled = false;
      }
    }, true);
    // Only explicitly marked actions are gated here. Feature APIs that need an
    // identity call credentialsForCurrentUser(), which opens this same choice
    // dialog at the point the protected action is submitted. Never intercept
    // ordinary buttons, navigation, theme toggles, public settings, or form focus.
    document.addEventListener('click', function (event) {
      if (!isAccountFreeVisitor()) return;
      var target = event.target && event.target.closest
        ? event.target.closest('[data-va-requires-account],[data-auth-required]')
        : null;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      openVisitorAccess('choices');
    }, true);
    window.addEventListener('student-auth-state-resolved', function () {
      restoreVisitorLocalProfile();
      updateVisitorAccessUI();
      scheduleVisitorAccessPrompt();
    });
    window.addEventListener('student-profile-loaded', updateVisitorAccessUI);
    window.MedVisitorAccess = Object.freeze({
      open: function () { openVisitorAccess('choices'); },
      openGuestForm: function () { openVisitorAccess('guest'); },
      openSignupForm: function () { openVisitorAccess('signup'); },
      close: closeVisitorAccess
    });
    restoreVisitorLocalProfile();
    updateVisitorAccessUI();
    scheduleVisitorAccessPrompt();
  }

  function ensureUI() {
    injectStyles();
    ensureTopControls();
    ensureFriendManageButton();
    ensureFriendDirectory();
    ensureOverlays();
    ensureRankBanner();
    ensureVisitorAccessUI();
    // selectedPeriod is the live UI state. Do not overwrite it here during
    // refreshes or background syncs; only boot/storage/tab events may change it.
    updatePeriodTabs();
  }
  window.addEventListener('resize', function () {
    var rail = document.getElementById('med-rank-rail');
    if (rail) centerFirstTrophy(rail, false);
  });
  function bindEvents() {
    document.addEventListener('click', async function (event) {
      if (suppressRankClickUntil > Date.now() && event.target.closest && event.target.closest('#med-rank-rail')) {
        suppressRankClickUntil = 0;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      var periodButton = event.target.closest && event.target.closest('[data-leaderboard-period]');
      if (periodButton) {
        event.preventDefault();
        event.stopImmediatePropagation();
        var requestedPeriod = periodButton.dataset.leaderboardPeriod;
        var nextPeriod = requestedPeriod === 'weekly' || requestedPeriod === 'friends' ? requestedPeriod : 'monthly';
        // Do not carry a stale manually selected trophy into another tab. Default to
        // the signed-in student's authoritative rank so Weekly never opens on an empty league.
        if (nextPeriod !== selectedPeriod) {
          rankSelectionTouched = false;
          var identityRows = rawRows.length ? normalizeRows(rawRows) : getCache(selectedPeriod);
          var identityRow = getMe(identityRows);
          selectedRank = (identityRow && identityRow.rank) || (currentProfile && currentProfile.rank) || (app.profile && app.profile.rank) || '';
          if (selectedRank) {
            try { localStorage.setItem(SELECTED_RANK_KEY + accountKey(), selectedRank); } catch (_) {}
          }
        }
        selectedPeriod = savePeriod(nextPeriod);
        updatePeriodTabs();
        await loadLeaderboard();
        if (selectedPeriod === 'friends') {
          loadFriendDirectoryRows().catch(function () {});
          var friendPanel = document.getElementById('leaderboard-friends-panel');
          if (friendPanel) friendPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      var rankButton = event.target.closest && event.target.closest('[data-med-rank]');
      if (rankButton) {
        var requestedRank = rankButton.dataset.medRank;
        var vaultRanks = window.MedAchievementVaultTrophies && typeof window.MedAchievementVaultTrophies.getRanks === 'function'
          ? window.MedAchievementVaultTrophies.getRanks().map(function (item) { return item.name; }) : RANKS;
        if (vaultRanks.indexOf(requestedRank) < 0) return;
        selectedRank = requestedRank;
        rankSelectionTouched = true;
        try { localStorage.setItem(SELECTED_RANK_KEY + accountKey(), selectedRank); } catch (_) {}
        renderRows(rawRows);
        var rail = document.getElementById('med-rank-rail');
        var active = rail && rail.querySelector('[data-med-rank="' + selectedRank + '"]');
        if (!active && selectedPeriod === 'weekly' && rail) {
          var selectedMainRank = RANKS[Math.floor(RANKS.indexOf(selectedRank) / 5) * 5].split(' ')[0];
          active = Array.from(rail.querySelectorAll('[data-med-rank]')).find(function (button) { return button.textContent.trim() === selectedMainRank; });
        }
        if (active) active.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        return;
      }
      var friendActionButton = event.target.closest && event.target.closest(
        '[data-med-friend-send],[data-med-friend-cancel-request],[data-med-friend-remove],[data-med-friend-accept-request],[data-med-friend-reject-request]'
      );
      if (friendActionButton) {
        event.preventDefault();
        event.stopImmediatePropagation();
        var friendsApi = window.MedStudentFriends;
        if (!friendsApi) {
          setFriendActionStatus('Friends system এখনও load হয়নি। পেজ refresh করে আবার চেষ্টা করুন।', true);
          return;
        }
        var friendAction = friendActionButton.hasAttribute('data-med-friend-send') ? 'send'
          : friendActionButton.hasAttribute('data-med-friend-cancel-request') ? 'cancel'
          : friendActionButton.hasAttribute('data-med-friend-remove') ? 'remove'
          : friendActionButton.hasAttribute('data-med-friend-accept-request') ? 'accept' : 'reject';
        var targetId = String(friendActionButton.dataset.medFriendSend || friendActionButton.dataset.medFriendRemove || '');
        var requestId = String(friendActionButton.dataset.medFriendCancelRequest || friendActionButton.dataset.medFriendAcceptRequest || friendActionButton.dataset.medFriendRejectRequest || '');
        var friendName = String(friendActionButton.dataset.medFriendName || 'Student');
        if (friendAction === 'remove' && !window.confirm('এই student-কে Friends list থেকে remove করবেন?')) return;
        var busyText = friendAction === 'send' ? 'Friend request পাঠানো হচ্ছে…'
          : friendAction === 'cancel' ? 'Friend request cancel হচ্ছে…'
          : friendAction === 'remove' ? 'Friend remove হচ্ছে…'
          : friendAction === 'accept' ? 'Friend request accept হচ্ছে…' : 'Friend request reject হচ্ছে…';
        var successText = friendAction === 'send' ? 'Friend request successfully sent. এখন SENT REQUESTS-এ pending দেখাবে; চাইলে Cancel করতে পারবেন।'
          : friendAction === 'cancel' ? 'Friend request cancelled successfully. এখন চাইলে আবার Add Friend করতে পারবেন।'
          : friendAction === 'remove' ? 'Friend removed successfully. চাইলে আবার Friend Request পাঠাতে পারবেন।'
          : friendAction === 'accept' ? 'Friend request accepted successfully. এখন Friends list-এ দেখা যাবে।'
          : 'Friend request rejected successfully.';
        setFriendActionStatus(busyText, false);
        friendActionButton.disabled = true;
        var friendRequestSendSucceeded = false;
        if (friendAction === 'send') {
          // Show progress on the actual search-result button immediately, not only
          // in the shared status line below the directory.
          friendActionButton.classList.remove('is-success');
          friendActionButton.classList.add('is-loading');
          friendActionButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Sending Request…';
          friendActionButton.setAttribute('aria-label', 'Sending friend request');
        } else {
          friendActionButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ' + busyText;
        }
        try {
          if (friendAction === 'send') {
            // Keep this button loading until sendRequest's API/duplicate reconciliation
            // has finished; only then change the same button into Cancel.
            await friendsApi.sendRequest({ userId: targetId, uid: targetId, name: friendName });
            friendRequestSendSucceeded = true;
            try { localStorage.setItem('med_friend_request_sent_v1_' + accountKey() + '_' + targetId, 'sent'); } catch (_) {}
            markFriendRequestSentButton(friendActionButton, friendsApi, targetId);
            setFriendActionStatus('✓ Friend request sent to ' + friendName + '. Requestটি pending; চাইলে Cancel করতে পারবেন।', false);
          } else if (friendAction === 'cancel') {
            var cancelRow = friendActionButton.closest('.mat-friend-search-result');
            var cancelTargetId = cancelRow ? String(cancelRow.dataset.medFriendOpenProfile || '') : '';
            await friendsApi.cancelRequest(requestId);
            if (cancelTargetId) { try { localStorage.removeItem('med_friend_request_sent_v1_' + accountKey() + '_' + cancelTargetId); } catch (_) {} }
          }
          else if (friendAction === 'remove') await friendsApi.removeFriend(targetId);
          else if (friendAction === 'accept') await friendsApi.acceptRequest(requestId);
          else await friendsApi.rejectRequest(requestId);
          if (friendAction === 'cancel') {
            friendActionButton.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Cancelled';
            friendActionButton.classList.add('is-success');
            friendActionButton.setAttribute('aria-label', 'Friend request cancelled successfully');
            setFriendActionStatus(successText, false);
          }
          // Friend mutations already apply the backend's authoritative connection snapshot.
          // Reuse it instead of forcing a second read that can race and revert the new state.
          await friendsApi.loadConnections();
          renderFriendDirectory((document.getElementById('leaderboard-friend-search') || {}).value || '');
          setFriendActionStatus(successText, false);
          await loadLeaderboard(true);
        } catch (error) {
          if (friendAction === 'send' && !friendRequestSendSucceeded) {
            var sendErrorMessage = String(error && error.message || error || 'Friend request পাঠানো যায়নি। আবার চেষ্টা করুন।');
            // Reconcile first: a request can succeed server-side even when the client
            // doesn't receive a valid response, and a duplicate error means it exists.
            try { await friendsApi.loadConnections(true); } catch (_) {}
            var connectionSnapshot = friendsApi.getConnectionData && friendsApi.getConnectionData();
            var isPendingAfterError = !!(connectionSnapshot &&
              Array.isArray(connectionSnapshot.outgoing) &&
              connectionSnapshot.outgoing.some(function (request) { return String(request.toUid || '') === targetId; }));
            if (isPendingAfterError || (friendsApi.getRelationship && friendsApi.getRelationship(targetId) === 'outgoing')) {
              try { localStorage.setItem('med_friend_request_sent_v1_' + accountKey() + '_' + targetId, 'sent'); } catch (_) {}
              // Preserve the pending UI, but never hide the actual API error.
              markFriendRequestSentButton(friendActionButton, friendsApi, targetId);
            } else {
              try { localStorage.removeItem('med_friend_request_sent_v1_' + accountKey() + '_' + targetId); } catch (_) {}
              friendActionButton.innerHTML = '<i class="fa-solid fa-user-plus" aria-hidden="true"></i> Add Friend';
              friendActionButton.classList.remove('is-success', 'is-loading');
              friendActionButton.removeAttribute('aria-label');
              friendActionButton.disabled = false;
            }
            renderFriendDirectory((document.getElementById('leaderboard-friend-search') || {}).value || '');
            try { await loadLeaderboard(true); } catch (_) {}
            setFriendActionStatus(sendErrorMessage, true);
          } else if (friendAction === 'send' && friendRequestSendSucceeded) {
            // Sending succeeded even if a later background refresh failed. Preserve Cancel.
            markFriendRequestSentButton(friendActionButton, friendsApi, targetId);
            setFriendActionStatus('✓ Friend request sent to ' + friendName + '. Requestটি pending আছে।', false);
          } else {
            setFriendActionStatus(String(error && error.message || error || 'Friend action সম্পন্ন হয়নি।'), true);
            friendActionButton.disabled = false;
          }
        }
        return;
      }
      var friendOpenProfile = event.target.closest && event.target.closest('[data-med-friend-open-profile]');
      if (friendOpenProfile) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showPublicProfile(friendOpenProfile.dataset.medFriendOpenProfile);
        return;
      }
      var action = event.target.closest && event.target.closest('[data-med-action]');
      if (action) {
        if (action.dataset.medAction === 'manage-friends') {
          // This control is valid only while the Friends leaderboard is selected.
          if (selectedPeriod !== 'friends') return;
          selectedPeriod = 'friends';
          try { localStorage.setItem(PERIOD_KEY, selectedPeriod); } catch (_) {}
          rankSelectionTouched = false;
          updatePeriodTabs();
          var leaderboardView = document.getElementById('view-leaderboard');
          if (leaderboardView && leaderboardView.classList.contains('hidden') && typeof app.showView === 'function') app.showView('leaderboard');
          ensureFriendDirectory();
          // Open the cached request list immediately; refresh connection/leaderboard data in the background.
          // loadLeaderboard refreshes the friend connection snapshot and renders it when the request completes.
          loadLeaderboard(true).catch(function () {});
          loadFriendDirectoryRows().catch(function () {});
          var requestList = document.getElementById('leaderboard-friend-request-list');
          if (requestList) requestList.scrollIntoView({ behavior: 'smooth', block: 'start' });
          else {
            var friendsPanel = document.getElementById('leaderboard-friends-panel');
            if (friendsPanel) friendsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
        if (action.dataset.medAction === 'rules') {
          var activeLeaderboard = document.getElementById('view-leaderboard');
          if (activeLeaderboard && !activeLeaderboard.classList.contains('hidden')) renderLeaderboardSpecificInfo_();
          showOverlay('med-rules-modal');
        }
        else if (action.dataset.medAction === 'streak') {
          var progress = {};
          try { progress = typeof app.getAccountProgress === 'function' ? app.getAccountProgress() : {}; } catch (_) {}
          setStatus('📚 Current daily study streak: ' + Math.max(0, Number(progress.streak) || 0) + ' day(s).', false);
        } else {
          var view = document.getElementById('view-leaderboard');
          if (view && view.classList.contains('hidden') && typeof app.showView === 'function') app.showView('leaderboard');
          await loadLeaderboard(true);
        }
        return;
      }
      var friendProfileButton = event.target.closest && event.target.closest('[data-leaderboard-open-profile]');
      if (friendProfileButton) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showPublicProfile(friendProfileButton.dataset.leaderboardOpenProfile);
        return;
      }
      var player = event.target.closest && event.target.closest('[data-med-player]');
      if (player) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showPublicProfile(player.dataset.medPlayer);
        return;
      }
      var fullscreenToggle = event.target.closest && event.target.closest('[data-med-fullscreen-toggle]');
      if (fullscreenToggle) {
        var rulesDialog = document.querySelector('#med-rules-modal .mat-rules-dialog');
        if (rulesDialog) {
          var expanded = rulesDialog.classList.toggle('is-fullscreen');
          fullscreenToggle.setAttribute('aria-pressed', String(expanded));
          fullscreenToggle.innerHTML = expanded
            ? '<i class="fa-solid fa-compress" aria-hidden="true"></i><span>ছোট করে দেখুন</span>'
            : '<i class="fa-solid fa-expand" aria-hidden="true"></i><span>বড় করে দেখুন</span>';
          fullscreenToggle.title = expanded ? 'পূর্ণপর্দা বন্ধ করুন' : 'পূর্ণপর্দা চালু করুন';
        }
        return;
      }
      var close = event.target.closest && event.target.closest('[data-med-close]');
      if (close) { closeOverlay(close.closest('.mat-overlay')); return; }
      if (event.target.classList && event.target.classList.contains('mat-overlay')) closeOverlay(event.target);
    }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var searchResult = event.target.closest && event.target.closest('.mat-friend-search-result[data-med-friend-open-profile]');
      if (searchResult && !(event.target.closest && event.target.closest('button'))) {
        event.preventDefault(); event.stopImmediatePropagation(); showPublicProfile(searchResult.dataset.medFriendOpenProfile); return;
      }
      var player = event.target.closest && event.target.closest('[data-med-player]');
      if (player) { event.preventDefault(); event.stopImmediatePropagation(); showPublicProfile(player.dataset.medPlayer); }
    });
    var profileForm = document.getElementById('medical-profile-form');
    if (profileForm && profileForm.dataset.saveHandlerBound !== '1') {
      profileForm.dataset.saveHandlerBound = '1';
      profileForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var status = document.getElementById('medical-profile-save-status');
        var button = document.getElementById('medical-profile-save');
        var nameField = document.getElementById('medical-profile-name');
        var collegeField = document.getElementById('medical-profile-college');
        var batchField = document.getElementById('medical-profile-batch');
        var submittedName = safeText((nameField || {}).value || '', 80);
        var submittedCollege = safeText((collegeField || {}).value || '', 120);
        var submittedBatch = safeText((batchField || {}).value || '', 40);
        if (submittedName && submittedName.length < 2) {
          if (status) status.textContent = 'নাম দিলে কমপক্ষে ২ অক্ষরের হতে হবে; না চাইলে ফাঁকা রাখতে পারেন।';
          if (nameField) nameField.focus();
          return;
        }
        if (button) {
          if (!button.dataset.originalLabel) button.dataset.originalLabel = button.textContent.trim() || 'Save Profile';
          button.disabled = true;
          button.setAttribute('aria-busy', 'true');
          button.innerHTML = 'Saving profile<span class="medical-save-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>';
        }
        if (status) {
          status.className = 'text-sm text-blue-600 dark:text-blue-400';
          status.textContent = 'Profile save হচ্ছে…';
          status.removeAttribute('title');
        }
        try {
          // Supabase is the canonical profile store for new Guest and registered users.
          // applyProfile mirrors the saved data to Firebase in the background for registered users.
          var profileChanges = {
            college: submittedCollege,
            batch: submittedBatch
          };
          if (submittedName) profileChanges.name = submittedName;
          var updated = await updateProfile(profileChanges);
          var savedName = safeText(updated.name || submittedName, 80);
          var savedCollege = safeText(updated.college != null ? updated.college : submittedCollege, 120);
          var savedBatch = safeText(updated.batch != null ? updated.batch : submittedBatch, 40);
          if (status) {
            status.className = 'text-sm font-semibold text-emerald-600 dark:text-emerald-400';
            status.textContent = updated.localOnly === true
              ? 'এই device-এ localভাবে save হয়েছে ✓ — server-এ verified বা synced নয়।'
              : 'Server-এ save হয়েছে ✓ — Leaderboard-এর জন্য কোনো personal information বাধ্যতামূলক নয়।';
            status.title = updated.localOnly === true
              ? 'Visitor profile is stored only in this browser and is not server-verified.'
              : 'Profile successfully saved to Medical Sheets. Firebase mirror syncs in the background.';
          }
          // A leaderboard refresh is secondary; it must not change the confirmed save result.
          if (updated.localOnly !== true) {
            loadLeaderboard(true).catch(function (refreshError) {
              console.warn('[Profile save] Leaderboard refresh failed after profile was saved:', refreshError);
            });
          }
        } catch (error) {
          var message = apiErrorMessage(error);
          if (status) {
            status.className = 'text-sm font-semibold text-red-600 dark:text-red-400';
            status.textContent = 'Not saved ✕ — ' + message;
            status.title = message;
          }
          setStatus('Profile update হয়নি। ' + message, true);
        } finally {
          if (button) {
            button.disabled = false;
            button.removeAttribute('aria-busy');
            button.textContent = button.dataset.originalLabel || 'Save Profile';
          }
        }
      });
    }
  }

  async function verifyPublicAvatar(userId) {
    var targetId = String(userId || currentUserId() || '');
    if (!targetId) return null;
    var response = await request({ action: 'leaderboard', period: 'monthly', includeUserIds: [targetId] }, { method: 'GET' });
    var entries = extractEntries(response);
    return entries.find(function (entry) {
      return String(entry.userId || entry.uid || entry.playerId || entry.UserID || '') === targetId;
    }) || null;
  }


  app.getDemoLeaderboardRows = function () { return []; };
  app.getLocalLeaderboardRows = function () { return getCache('monthly'); };
  app.setLocalLeaderboardRows = function (rows) { return saveCache(rows, 'monthly'); };
  app.mergeLeaderboardRows = function (rows) { return normalizeRows(rows); };
  app.recordLeaderboardResult = recordLeaderboardResult;
  app.getServerProgress = getServerProgress;
  app.loadLeaderboard = loadLeaderboard;
  app.syncPendingLeaderboard = flushQueue;
  app.syncLeaderboardUser = syncIdentity;
  app.renderLeaderboardRows = renderRows;
  app.updateMedicalProfile = updateProfile;

  window.MedGlobalLeague = Object.freeze({
    loadLeaderboard: loadLeaderboard,
    recordLeaderboardResult: recordLeaderboardResult,
    getProgress: getServerProgress,
    applyAccountSnapshot: applyProfile,
    convertPB: convertPB,
    getProfile: getProfile,
    getPromoInfo: getPromoInfo,
    redeemPromoCode: redeemPromoCode,
    getNotificationState: getNotificationState,
    getActivityNotifications: getActivityNotifications,
    saveNotificationState: saveNotificationState,
    deleteNotificationState: deleteNotificationState,
    deleteAccount: deleteAccount,
    getAccountSettings: getAccountSettings,
    requestGuestDeletion: requestGuestDeletion,
    cancelGuestDeletion: cancelGuestDeletion,
    saveAccountSettings: saveAccountSettings,
    setGoldNameVisibility: setGoldNameVisibility,
    syncIdentity: syncIdentity,
    refreshAccountSnapshot: refreshAccountSnapshotIfDue,
    registerUser: registerUser,
    createGuestAccount: createNewGuestAccount,
    restoreGuestAccount: restoreSavedGuestAccount,
    preserveActiveGuestForRegisteredLogin: function () {
      var profile = app.profile || currentProfile || {};
      if (String(profile.accountType || '').toUpperCase() !== 'GUEST' || !getGuestToken()) return false;
      return rememberActiveGuest();
    },
    restoreMostRecentGuestAccount: async function () {
      if (!getSavedGuestAccounts().length) return false;
      await restoreSavedGuestAccount(0);
      return true;
    },
    logoutGuestAccount: logoutGuestAccount,
    updateProfile: updateProfile,
    getCachedRows: getCache,
    verifyPublicAvatar: verifyPublicAvatar,
    refreshFriendDirectory: function () {
      var input = document.getElementById('leaderboard-friend-search');
      renderFriendDirectory(input ? input.value : '');
    },
    getRanks: function () { return RANKS.slice(); },
    flushPending: flushQueue,
    reload: function () { return loadLeaderboard(true); }
  });
  window.dispatchEvent(new Event('medical-leaderboard-adapter-ready'));

  var originalShowViewWithLeaderboardGate = app.showView.bind(app);
  app.showView = function (viewName, force) {
    // Opening the leaderboard defaults the rank filter to this user's current
    // authoritative subrank, rather than a previously browsed subrank.
    // Manual rank selection remains available after the leaderboard opens.
    if (viewName === 'leaderboard') {
      rankSelectionTouched = false;
      var ownRank = (currentProfile && currentProfile.rank) || (app.profile && app.profile.rank) || '';
      if (RANKS.indexOf(ownRank) >= 0) selectedRank = ownRank;
    }
    // Opening the leaderboard must not be blocked by optional profile fields.
    var result = originalShowViewWithLeaderboardGate(viewName, force);
    var controls = document.getElementById('med-rank-controls');
    if (controls) controls.style.display = viewName === 'home' ? 'flex' : 'none';
    // Returning from a student profile should restore the already-rendered
    // leaderboard DOM, not replace it with a fresh loading skeleton.
    // Initial loading and explicit Refresh/tab changes already have their own paths.
    return result;
  };
  app.openLeaderboard = function () {
    app.showView('leaderboard');
    return true;
  };
  ensureUI();
  updateTopControls(currentProfile || app.profile || {});
  // Render saved leaderboard data immediately; online refresh runs independently.
  loadLeaderboard(true);
  if (app.authStateResolved) {
    Promise.resolve().then(function () {
      if (app.authUser || getGuestToken()) return syncIdentity();
      return null;
    }).then(preloadOtherLeaderboardPeriod).catch(function (error) {
      console.warn('[Leaderboard] Background startup preparation failed:', error);
    });
  }
  document.addEventListener('student-progress-updated', function () {
    updateTopControls(currentProfile || app.profile || {});
    if (navigator.onLine) syncDailyStreak();
  });
  bindEvents();
  document.addEventListener('change', async function (event) {
    var toggle = event.target && event.target.closest ? event.target.closest('#account-gold-name-visible') : null;
    if (!toggle) return;
    var previous = !toggle.checked;
    toggle.disabled = true;
    var status = document.getElementById('account-gold-name-status');
    try {
      await setGoldNameVisibility(toggle.checked);
      if (status) status.textContent = toggle.checked ? 'Golden Name is visible.' : 'Golden Name is hidden.';
    } catch (error) {
      toggle.checked = previous;
      if (status) status.textContent = error && error.message || 'Could not update Golden Name visibility.';
    } finally { toggle.disabled = false; }
  });

  window.addEventListener('online', function () { syncDailyStreak(); flushQueue(); loadLeaderboard(true); });
  window.addEventListener('student-auth-state-resolved', function () { syncDailyStreak(); });
  window.addEventListener('student-profile-loaded', function () { syncDailyStreak(); });
  window.addEventListener('student-auth-state-resolved', function () {
    selectedRank = '';
    loadLeaderboard(true);
    syncIdentity().then(preloadOtherLeaderboardPeriod).catch(function (error) {
      console.warn('[Leaderboard] Background identity/preload failed:', error);
    });
  });
  window.addEventListener('student-profile-loaded', function () {
    loadLeaderboard(true);
    syncIdentity().then(preloadOtherLeaderboardPeriod).catch(function (error) {
      console.warn('[Leaderboard] Background profile/preload failed:', error);
    });
  });
  window.addEventListener('storage', function (event) {
    if (event.key && event.key.indexOf(CACHE_KEY + '_v3_') === 0) {
      delete leaderboardCacheMemory[event.key];
      if (event.key === cacheKeyForPeriod(selectedPeriod)) loadLeaderboard(true);
    } else if (event.key === PERIOD_KEY) {
      // An explicit selection made in another tab is allowed to sync here; a
      // same-tab refresh never re-reads stale localStorage over the active choice.
      selectedPeriod = normalizePeriod(event.newValue) || readPeriod();
      try { sessionStorage.setItem(PERIOD_KEY, selectedPeriod); } catch (_) {}
      loadLeaderboard(true);
    } else if (event.key === GUEST_TOKEN_KEY) {
      loadLeaderboard(true);
    } else if (event.key === 'med_sheet_profile_v1_' + accountKey() && event.newValue) {
      // Another tab saved this same account's profile. Apply its confirmed server
      // snapshot without writing it back or starting another mirror cycle.
      var sharedProfile = parseJson(event.newValue, null);
      var sharedUserId = String(sharedProfile && (sharedProfile.userId || sharedProfile.uid) || '');
      if (sharedProfile && sharedUserId && sharedUserId === currentUserId()) {
        applyProfile(sharedProfile, { skipStorage: true, skipMirror: true });
      }
    }
  });
  if (app.authStateResolved) {
    syncIdentity().then(function () { return loadLeaderboard(true); }).catch(function (error) { setStatus(apiErrorMessage(error), true); });
  }
  var lastForegroundRefreshAt = 0;
  function refreshLeaderboardWhenVisible() {
    if (document.hidden || Date.now() - lastForegroundRefreshAt < 12000) return;
    lastForegroundRefreshAt = Date.now();
    var view = document.getElementById('view-leaderboard');
    if (view && !view.classList.contains('hidden')) loadLeaderboard(true);
  }
  window.addEventListener('focus', refreshLeaderboardWhenVisible);
  document.addEventListener('visibilitychange', refreshLeaderboardWhenVisible);
  window.addEventListener('online', function () {
    var view = document.getElementById('view-leaderboard');
    if (view && !view.classList.contains('hidden')) loadLeaderboard(true);
    flushQueue();
  });
  var presenceHeartbeatInFlight = false;
  async function sendPresenceHeartbeat() {
    if (presenceHeartbeatInFlight || !navigator.onLine || document.hidden || !currentUserId() || !API_URL()) return;
    presenceHeartbeatInFlight = true;
    try {
      var credentials = await credentialsForCurrentUser();
      await request(Object.assign({ action: 'presenceHeartbeat' }, credentials), { method: 'POST' });
    } catch (error) {
      console.warn('[Presence] Heartbeat refresh failed:', error);
    } finally {
      presenceHeartbeatInFlight = false;
    }
  }
  // Presence is based on an authenticated heartbeat, not merely a stale profile timestamp.
  sendPresenceHeartbeat();
  window.setInterval(function () {
    if (document.hidden || !navigator.onLine) return;
    sendPresenceHeartbeat();
    var leaderboardView = document.getElementById('view-leaderboard');
    if (leaderboardView && !leaderboardView.classList.contains('hidden')) loadLeaderboard(true);
  }, 45000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      sendPresenceHeartbeat();
      var leaderboardView = document.getElementById('view-leaderboard');
      if (leaderboardView && !leaderboardView.classList.contains('hidden')) loadLeaderboard(true);
    }
  });
  window.setInterval(function () { syncDailyStreak(); flushQueue(); }, 30000);
})();