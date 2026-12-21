import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const suppliedUrl = process.argv[2];
const siteOnly = process.argv.includes('--site-only');
if (!suppliedUrl) {
  console.error('Usage: node scripts/smoke-test-live.mjs <deployed-url>');
  process.exit(2);
}

const baseUrl = new URL(suppliedUrl);
if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') {
  throw new Error('The deployed site URL must use HTTP or HTTPS.');
}
// GitHub Pages may return an HTTP page_url; always test the secure canonical origin.
baseUrl.protocol = 'https:';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeoutMs = 15000;
const attempts = 12;

async function requestWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'user-agent': 'Medical-Admission-Tracker-Live-Smoke-Test' }
      });
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(5000);
      continue;
    }

    if (response.ok) return response;
    lastError = new Error(`HTTP ${response.status} for ${url}`);
    if (response.status < 500 && response.status !== 429) break;
    if (attempt < attempts) await sleep(5000);
  }
  throw lastError || new Error(`Could not reach ${url}`);
}

console.log(`Checking live website: ${baseUrl.href}`);
const homeResponse = await requestWithRetry(baseUrl);
const html = await homeResponse.text();

assert.match(html, /<html[^>]+lang=["']en["']/i, 'The live page defaults to English and should declare its primary language.');
assert.match(html, /<title>[^<]+<\/title>/i, 'The live page should have a title.');
assert.match(html, /id=["']view-home["']/i, 'The main home view should exist.');
assert.match(html, /id=["']dash-total-questions["']/i, 'The question-count dashboard element should exist.');

// Verify the actual published PWA entry points and offline study resources.
const manifest = await fetchJson('manifest.webmanifest');
assert.equal(manifest.display, 'standalone', 'PWA manifest must use standalone display mode.');
assert.equal(manifest.start_url, './index.html', 'PWA start URL is incorrect.');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.some(icon => icon.sizes === '192x192') &&
  manifest.icons.some(icon => icon.sizes === '512x512'), 'PWA manifest must provide 192px and 512px icons.');

for (const icon of manifest.icons) {
  const iconResponse = await requestWithRetry(new URL(icon.src, baseUrl));
  assert.ok(iconResponse.ok, 'PWA icon is not published: ' + icon.src);
}
const offlineResponse = await requestWithRetry(new URL('offline.html', baseUrl));
const offlineHtml = await offlineResponse.text();
for (const required of ['id="app-sidebar"','id="view-home"','id="view-question-bank"','id="view-exam"','id="view-profile"','js/vendor/app.bundle.js']) {
  assert.ok(offlineHtml.includes(required), 'Offline entry must contain main website element ' + required);
}
assert.ok(offlineHtml.includes('window.MAT_OFFLINE_ENTRY = true;'), 'Offline entry must identify itself as the offline app shell.');
assert.ok(offlineHtml.includes('id="mat-offline-mode-notice"'), 'Offline page must clearly identify offline mode.');
assert.match(offlineHtml, /This Is Not the Live Website|এটি Live Website নয়/i, 'Offline page must explain that it is not the live website.');
assert.match(offlineHtml, /What You Can Do Here|এখানে যা করতে পারবেন/i, 'Offline page must explain available actions.');
assert.match(offlineHtml, /What You Cannot Do Here|এখানে যা করা যাবে না/i, 'Offline page must explain unavailable actions.');
assert.ok(offlineHtml.includes('id="mat-offline-notice-contrast-fix"'), 'Offline explanation must include scoped contrast safeguards.');
assert.ok(offlineHtml.includes('#mat-offline-mode-notice h2 { color: #0f172a !important; }'), 'Offline title must remain readable in light mode.');
assert.ok(offlineHtml.includes('html.dark #mat-offline-mode-notice h2'), 'Offline title must have a dark-mode contrast rule.');
assert.ok(offlineHtml.includes('id="mat-back-to-live-website"'), 'Offline notice must provide a direct Live Website link.');
assert.ok(offlineHtml.includes('#mat-back-to-live-website {'), 'Live Website link must have explicit visible button styling.');
assert.ok(offlineHtml.includes('visibility: visible !important;') && offlineHtml.includes('background: #047857 !important;'), 'Live Website button must remain visible with a high-contrast background.');
assert.doesNotMatch(offlineHtml, /<script\b[^>]*\bsrc=["']https?:\/\//i, 'Offline entry must load scripts locally.');
assert.doesNotMatch(offlineHtml, /<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["']https?:\/\/)[^>]*>/i, 'Offline entry must load stylesheets locally.');

const [serviceWorkerResponse, pwaScriptResponse] = await Promise.all([
  requestWithRetry(new URL('service-worker.js', baseUrl)),
  requestWithRetry(new URL('js/features/pwa.js', baseUrl))
]);
const serviceWorkerSource = await serviceWorkerResponse.text();
const pwaScriptSource = await pwaScriptResponse.text();
assert.match(serviceWorkerSource, /addEventListener\(['"]install['"]/);
assert.match(serviceWorkerSource, /addEventListener\(['"]fetch['"]/);
assert.match(serviceWorkerSource, /data\/questions\.json/);
assert.match(serviceWorkerSource, /discoverAppAssets/);
assert.match(serviceWorkerSource, /STATIC_FILE_RE/);
assert.match(pwaScriptSource, /serviceWorker\.register/);
assert.match(html, /rel=["']manifest["']/i, 'Published homepage must reference the PWA manifest.');
assert.match(html, /id=["']mat-home-offline-link["']/, 'Home dashboard must expose Offline Practice.');
assert.match(html, /js\/features\/system-tools\.js/, 'Published homepage must load the system tools module.');
console.log('OK PWA: manifest, service worker and full main-website offline shell are published.');

// Validate the live question bank and its dashboard metadata, not only asset URLs.
async function fetchJson(relativePath) {
  const response = await requestWithRetry(new URL(relativePath, baseUrl));
  const contentType = response.headers.get('content-type') || '';
  assert.match(contentType, /json/i, `${relativePath} should be served as JSON.`);
  return response.json();
}

const [questions, metadata] = await Promise.all([
  fetchJson('data/questions.json'),
  fetchJson('data/question-bank-info.json')
]);

assert.ok(Array.isArray(questions) && questions.length > 0, 'Live question bank must be a non-empty array.');
assert.ok(metadata && typeof metadata === 'object', 'Live question-bank metadata must be an object.');

const questionIds = new Set();
const subjectCounts = {};
let practiceTagged = 0;
let yearTagged = 0;
let untaggedYear = 0;

for (const [index, question] of questions.entries()) {
  const label = question?.id || `row ${index + 1}`;
  assert.ok(question && typeof question === 'object', `Invalid question record: ${label}.`);
  assert.ok(typeof question.id === 'string' && question.id.trim(), `Question ID missing: ${label}.`);
  assert.ok(!questionIds.has(question.id), `Duplicate question ID: ${label}.`);
  questionIds.add(question.id);
  assert.ok(typeof question.question === 'string' && question.question.trim(), `Question text missing: ${label}.`);
  assert.ok(typeof question.subject === 'string' && question.subject.trim(), `Question subject missing: ${label}.`);
  subjectCounts[question.subject] = (subjectCounts[question.subject] || 0) + 1;
  assert.ok(question.options && ['A', 'B', 'C', 'D'].every(key =>
    typeof question.options[key] === 'string' && question.options[key].trim()
  ), `Four valid answer options required: ${label}.`);
  assert.ok(['easy', 'medium', 'hard'].includes(String(question.difficulty || '').toLowerCase()),
    `Invalid difficulty: ${label}.`);

  if (String(question.year || '').toLowerCase() === 'practice') practiceTagged++;
  else if (question.year) yearTagged++;
  else untaggedYear++;
}

const sortedCounts = counts => Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
assert.equal(metadata.totalQuestions, questions.length, 'Live question total does not match metadata.');
assert.deepEqual(sortedCounts(metadata.subjects || {}), sortedCounts(subjectCounts),
  'Live subject counts do not match question-bank metadata.');
assert.equal(metadata.practiceTaggedQuestions, practiceTagged, 'Practice-tagged count does not match metadata.');
assert.equal(metadata.yearTaggedQuestions, yearTagged, 'Year-tagged count does not match metadata.');
assert.equal(metadata.untaggedYearQuestions, untaggedYear, 'Untagged-year count does not match metadata.');

const displayedCount = html.match(/id=["']dash-total-questions["'][^>]*>([^<]*)</i);
assert.ok(displayedCount && displayedCount[1].trim() === `${questions.length}+`,
  'Live dashboard question count does not match the published question bank.');

const leaderboardSource = await readFile(new URL('../js/integrations/global-league-system.js', import.meta.url), 'utf8');
assert.ok(leaderboardSource.includes('function formatLastActive(value)'), 'Leaderboard must format last-active timestamps.');
assert.ok(leaderboardSource.includes('lastActiveAt: safeText('), 'Leaderboard rows must normalize last-active timestamps.');
assert.ok(!leaderboardSource.includes('শেষ সক্রিয়:'), 'Last Active must not be displayed directly on leaderboard rows; it belongs inside the public profile.');

const supabaseApi = await readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8');
const presenceUi = await readFile(new URL('../js/integrations/global-league-system.js', import.meta.url), 'utf8');
const profileUi = await readFile(new URL('../js/integrations/leaderboard-experience.js', import.meta.url), 'utf8');
assert.ok(supabaseApi.includes('async function recordPresenceHeartbeat(payload:'), 'Supabase API must implement authenticated presence heartbeat.');
assert.ok(supabaseApi.includes('if (action === "presenceHeartbeat")'), 'Supabase API must route presence heartbeat.');
assert.ok(supabaseApi.includes('async function resolvePresenceIdentity(payload:'), 'Presence must resolve verified Firebase or Guest identity.');
assert.ok(presenceUi.includes('function isRecentlyOnline(lastActiveAt)'), 'Leaderboard must calculate fresh online presence.');
assert.ok(presenceUi.includes('mat-online-indicator'), 'Leaderboard must render Messenger-style online indicators.');
assert.ok(presenceUi.includes("action: 'presenceHeartbeat'"), 'Frontend must send authenticated presence heartbeats.');
assert.ok(profileUi.includes("onlineDot.className = 'mat-online-indicator'"), 'Student profile must show the online indicator.');
assert.ok(supabaseApi.includes('if (action === "getPublicProfile")'), 'Supabase API must expose public profile reads.');
assert.ok(supabaseApi.includes('if (action === "publishProfileNote")'), 'Supabase API must expose 24-hour profile note writes.');
assert.ok(supabaseApi.includes('noteExpiresAt'), 'Supabase profile notes must have an expiry timestamp.');
assert.ok(profileUi.includes('Last Active: '), 'Last Active must be shown on the public profile.');
assert.ok(profileUi.includes('function renderProfilePresence(row, profile)'), 'Public profile must render Messenger-style presence.');
assert.ok(profileUi.includes("active.textContent = online ? '● Active now'"), 'Public profile must show Active now or last active text.');
assert.ok(profileUi.includes('mat-profile-avatar-presence'), 'Public profile avatar must show a green online dot.');
assert.ok(profileUi.includes('inline-block max-w-full rounded-2xl rounded-tl-sm'), 'Public 24-hour note must render as a Messenger-style chat bubble.');
assert.ok(profileUi.includes('student-profile-status-line'), 'Public profile must show the separate profile status beneath the name.');
assert.ok(profileUi.includes('student-profile-privacy-form'), 'Profile owner must have privacy controls.');
assert.ok(profileUi.includes('student-profile-note-form'), 'Profile owner must be able to share a note.');
assert.ok(supabaseApi.includes('interests'), 'Supabase profile must support interests.');
assert.ok(supabaseApi.includes('statusExpiresAt'), 'Supabase profile must support expiring status.');
assert.ok(supabaseApi.includes('showStudySummary'), 'Supabase profile must support study-summary privacy.');
assert.ok(profileUi.includes('name="interests"'), 'Profile owner must be able to edit interests.');
assert.ok(profileUi.includes('name="statusExpiresAt"'), 'Profile owner must be able to choose status expiry.');
assert.ok(profileUi.includes('name="showStudySummary"'), 'Profile owner must control study summary visibility.');
assert.ok(profileUi.includes('Completed Quiz'), 'Public study summary must show completed quizzes.');
assert.ok(supabaseApi.includes('if (["getNotificationState","saveNotificationState","deleteNotificationState"].includes(action))'),
  'Supabase API must expose the account-scoped notification-state routes.');
assert.ok(supabaseApi.includes('mat_user_notification_states'),
  'Notification state must be stored in Supabase, not a browser-only or Firestore-only store.');
assert.ok(supabaseApi.includes('if (action === "getNotificationState")') &&
  supabaseApi.includes('if (action === "deleteNotificationState")'),
  'Notification state read and deletion routes must remain available.');
assert.ok(supabaseApi.includes('createFriendNotification(user.user_id,targetId,"friend_request"'),
  'Sending a friend request must create a recipient activity event.');
assert.ok(supabaseApi.includes('createFriendNotification(user.user_id,request.from_user_id,"friend_request_accepted"'),
  'Accepting a friend request must notify its original sender.');
assert.ok(presenceUi.includes("action:'getNotificationState'") &&
  presenceUi.includes("action:'saveNotificationState'"),
  'Frontend must read and persist notification state through the Supabase API.');
const notificationUi = await readFile(new URL('../js/features/activity-notifications.js', import.meta.url), 'utf8');
assert.ok(notificationUi.includes('function addIncomingFriendRequestNotifications(friendsData)'),
  'Notification center must convert incoming friend requests into visible notifications.');
assert.ok(notificationUi.includes('refreshFriendRequestNotifications(false)'),
  'Notification center must refresh incoming friend requests while the user is browsing.');
assert.ok(supabaseApi.includes('if (action === "adminBootstrapStatus")'),
  'Supabase API must expose authenticated server-side Admin/Super Admin role verification.');
assert.ok(supabaseApi.includes('MAT_SUPER_ADMIN_EMAIL') &&
  supabaseApi.includes('from("mat_admin_members")'),
  'Admin role verification must use the private Super Admin bootstrap and Supabase admin membership.');
assert.ok(supabaseApi.includes('if (action === "getActivityNotifications")'),
  'Supabase API must expose the authenticated activity notification feed.');
assert.ok(supabaseApi.includes('.eq("recipient_user_id", user.user_id)'),
  'Activity notification feed must be scoped to the authenticated recipient.');
assert.ok(presenceUi.includes("action:'getActivityNotifications'"),
  'Frontend adapter must request the Supabase activity notification feed.');
assert.ok(notificationUi.includes('async function refreshSupabaseActivityEvents()') &&
  notificationUi.includes('await refreshSupabaseActivityEvents();'),
  'Notification center must hydrate persistent Supabase activity events.');



console.log(`OK live question bank: ${questions.length} questions across ${Object.keys(subjectCounts).length} subjects.`);

// Check the read-only backend health endpoint so stale Apps Script deployments are visible.
if (!siteOnly) {
  const backendSource = await readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8');
  const sourceVersion = backendSource.match(/apiVersion:\s*['"]([^'"]+)['"]/);
  const sourceCapabilitiesBlock = backendSource.match(/capabilities:\s*\[([\s\S]*?)\]/);
  assert.ok(sourceVersion, 'Supabase Edge Function source API version is missing.');
  assert.ok(sourceCapabilitiesBlock, 'Supabase Edge Function source capability list is missing.');
  const expectedCapabilities = [...sourceCapabilitiesBlock[1].matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]);

  const leaderboardConfigResponse = await requestWithRetry(new URL('js/config/leaderboard-config.js', baseUrl));
  const leaderboardConfigSource = await leaderboardConfigResponse.text();
  const apiUrlMatch = leaderboardConfigSource.match(/MED_LEADERBOARD_API_URL\s*=\s*['"]([^'"]+)['"]/);
  assert.ok(apiUrlMatch, 'Live leaderboard API URL is missing from its configuration.');

  const apiUrl = new URL(apiUrlMatch[1]);
  assert.equal(apiUrl.protocol, 'https:', 'Leaderboard API must use HTTPS.');
  assert.equal(apiUrl.hostname, 'fdxyuutghjhnwoyntbmi.supabase.co', 'Medical API must use the configured Supabase project host.');
  assert.equal(apiUrl.pathname, '/functions/v1/mat-api', 'Medical API must use the deployed Supabase Edge Function route.');
  apiUrl.searchParams.set('action', 'health');

  const backendResponse = await requestWithRetry(apiUrl);
  const backendHealth = await backendResponse.json();
  console.log('Backend health payload:', JSON.stringify(backendHealth));
  assert.equal(backendHealth.success, true, 'Medical backend health endpoint did not report success.');
  assert.equal(backendHealth.status, 'ok', 'Medical backend is not healthy.');
  assert.equal(backendHealth.backend, 'Supabase Postgres + Edge Functions', 'Unexpected backend service response.');
  assert.equal(backendHealth.database, 'ok', 'Supabase database health is not ok.');
  assert.equal(backendHealth.apiVersion, sourceVersion[1],
    'Live backend version ' + (backendHealth.apiVersion || 'unknown') + ' does not match repository source ' + sourceVersion[1] + '. Deploy the matching Supabase Edge Function version.');

  const backendCapabilities = new Set(Array.isArray(backendHealth.capabilities) ? backendHealth.capabilities : []);
  const missingCapabilities = expectedCapabilities.filter(capability => !backendCapabilities.has(capability));
  assert.deepEqual(missingCapabilities, [],
    'Live backend is missing repository capabilities: ' + missingCapabilities.join(', ') + '. Redeploy the existing Apps Script Web App.');
  console.log('OK backend health: API ' + backendHealth.apiVersion + ', all ' + expectedCapabilities.length + ' source capabilities are deployed.');
} else {
  console.log('Backend health check skipped for site-only deployment verification.');
}

const references = new Set();
for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
  const raw = match[1].trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('//') ||
      /^(?:data:|blob:|javascript:|mailto:|tel:)/i.test(raw) ||
      /^[a-z][a-z\d+.-]*:/i.test(raw)) continue;
  const target = new URL(raw, baseUrl);
  if (target.origin !== baseUrl.origin) continue;
  target.hash = '';
  references.add(target.href);
}

const failures = [];
for (const url of references) {
  try {
    const response = await requestWithRetry(url);
    console.log(`OK ${response.status} ${new URL(url).pathname}`);
    await response.body?.cancel();
  } catch (error) {
    failures.push(error.message);
    console.error(`FAIL ${error.message}`);
  }
}

assert.equal(failures.length, 0, `Live asset checks failed:\\n${failures.join('\\n')}`);
console.log(`Live smoke test passed: homepage + ${references.size} local HTML references checked.`);
