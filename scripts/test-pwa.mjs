import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));
const html = read('index.html');
const offline = read('offline.html');
const fallback404 = read('404.html');
const legal = read('legal.html');

const redirects = read('_redirects');
const medicalPreparationRoute = read('preparation/admission/medical/index.html');
const duPreparationRoute = read('preparation/admission/dhaka-university/a-unit/index.html');
const preparationRouteFiles = [
  read('preparation/index.html'),
  read('preparation/question-bank/index.html'),
  read('preparation/practice/index.html'),
  read('preparation/syllabus/index.html'),
  read('preparation/medical-information/index.html')
];
const worker = read('service-worker.js');
const pwaScript = read('js/features/pwa.js');
const app = read('js/app.js');
const browserSmokeTest = read('scripts/smoke-test-browser.mjs');
const tools = read('js/features/system-tools.js');
const scrollReveal = read('js/features/scroll-reveal.js');
const styles = read('css/style.css');
const globalLeague = read('js/integrations/global-league-system.js');
const leaderboardExperience = read('js/integrations/leaderboard-experience.js');
const profileUi = read('js/integrations/leaderboard-experience.js');
const promoUi = read('js/features/promo-code-system.js');
const studentAi = read('js/features/student-ai.js');
const integratedFeatures = read('js/integrations/integrated-features.js');
const guestRecoveryGuide = read('docs/guest-mode-recovery.md');
const activityNotifications = read('js/features/activity-notifications.js');
const promoCodeSystem = read('js/features/promo-code-system.js');
const studentGuide = read('student-guide.html');

assert.doesNotMatch(activityNotifications, /IMPORTANT GUEST ANNOUNCEMENT|গেস্ট অ্যাকাউন্ট মুছে ফেলার নিয়ম|Guest account policy announcement/i,
  'The live notification center must not expose archived Guest policy content.');
assert.match(activityNotifications, /const count = signedIn \? unreadCount\(\) : 0;/,
  'Logged-out visitors must not receive a phantom Guest announcement badge.');
assert.match(activityNotifications, /function signedOutNotificationState\(\)/,
  'Logged-out visitors must see a neutral sign-in message, not Guest content.');
assert.doesNotMatch(studentGuide, /Guest|Visitor mode/i,
  'The live Student Guide must not mention archived Guest or Visitor modes.');
assert.doesNotMatch(promoCodeSystem, /Promo Code redeem করতে Guest Account তৈরি করুন/i,
  'Promo errors must only direct users to Registered Login.');
for (const [label, source] of [['main', html], ['offline', offline], ['404', fallback404]]) {
  assert.doesNotMatch(source, /account-guest-delete-card|Delete Guest Account|Delete Guest account/i,
    label + ' shell must not contain Guest account deletion UI.');
}
assert.doesNotMatch(promoCodeSystem, /label:'Guest Deletion'/,
  'The live Admin navigation must not expose Guest deletion management.');

assert.doesNotMatch(legal, /Guest|guest token/i,
  'The public Legal page must describe the current Registered-only account experience.');
assert.doesNotMatch(promoCodeSystem, /Guest বা Registered Account প্রয়োজন|Guest Account তৈরি করুন/i,
  'Public Promo UI must not mention Guest accounts.');
for (const [label, source] of [['main', html], ['offline', offline], ['404', fallback404]]) {
  assert.doesNotMatch(source, /guest-deletion-countdown|Delete Guest Account|Delete Guest account|Guest account deletion is a separate request/i,
    label + ' shell must not expose Guest deletion UI or policy.');
  assert.doesNotMatch(source, /guest-two-mode/i,
    label + ' shell must not retain Guest-branded cache-busting labels.');
}
const rewardRendererStart = app.indexOf('window.updateExamRewardDisplay = function (reward) {');
const rewardRendererEnd = app.indexOf('\n};', rewardRendererStart);
assert.ok(rewardRendererStart >= 0 && rewardRendererEnd > rewardRendererStart,
  'Exam reward renderer must exist.');
const rewardRenderer = app.slice(rewardRendererStart, rewardRendererEnd);
assert.doesNotMatch(rewardRenderer, /Guest|Visitor/i,
  'Exam result UI must not expose legacy account-mode wording.');
assert.match(rewardRenderer, /sanitizeExamRewardStatusMessage\(reward\.message/,
  'Previously cached reward messages must be sanitized before display.');
assert.match(globalLeague, /function sanitizeRewardErrorMessage\(value\)/,
  'Legacy server errors must be sanitized before being saved or shown.');
assert.match(globalLeague, /var cleanMessage = sanitizeRewardErrorMessage\(reward\.message\)/,
  'Previously saved reward-cache messages must be scrubbed on read.');

assert.match(worker, /shell-v54/,
  'The PWA shell cache must be bumped so previously cached Guest announcement content is discarded.');

assert.equal(manifest.display, 'standalone');
assert.equal(manifest.start_url, './index.html');
assert.equal(manifest.scope, './');
for (const size of ['192x192', '512x512']) {
  const icon = manifest.icons.find(item => item.sizes === size);
  assert.ok(icon, 'Missing PWA icon size ' + size);
  assert.ok(fs.existsSync(path.join(root, icon.src.replace(/^\.\//, ''))), 'Missing PWA icon file ' + icon.src);
}
for (const required of ['rel="manifest"', 'js/features/pwa.js', 'js/features/system-tools.js']) {
  assert.ok(html.includes(required), 'index.html must include ' + required);
}
for (const required of [
  'id="app-sidebar"',
  'id="view-home"',
  'id="view-question-bank"',
  'id="view-exam"',
  'id="view-profile"',
  'js/vendor/app.bundle.js',
  'js/features/site-feedback.js'
]) {
  assert.ok(offline.includes(required), 'offline page must include main website element ' + required);
}
assert.ok(offline.includes('window.MAT_OFFLINE_ENTRY = true;'));

const indexScriptSources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(match => match[1]);
const offlineScriptSources = [...offline.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(match => match[1]);
for (const source of indexScriptSources.filter(value => value.startsWith('./'))) {
  assert.ok(offlineScriptSources.includes(source), 'Offline page must load the same current app script: ' + source);
}
for (const required of [
  'id="mat-mobile-community-more-styles"',
  'id="mat-mobile-ux-final"',
  'class="mat-mobile-menu-item"',
  'Redemption Center',
  'Refer &amp; Earn',
  'mat-live-dashboard',
  'id="question-bank-list"',
  'id="previous-year-list"',
  'id="mat-offline-mode-notice"'
]) {
  assert.ok(offline.includes(required), 'Offline page must include the current responsive app shell element ' + required);
}
assert.ok(html.includes('js/features/study-command-center.js'), 'Main app must load the study command center feature.');
assert.ok(offline.includes('js/features/study-command-center.js'), 'Offline app must load the study command center feature.');

assert.ok(offline.includes('id="mat-initial-entry-loader"'));
assert.match(html, /startupFailsafeTimer=window\.setTimeout/);
assert.match(offline, /startupFailsafeTimer=window\.setTimeout/);
assert.match(fallback404, /startupFailsafeTimer=window\.setTimeout/);
assert.match(offline, /Continuing without unverified data/);
assert.match(html, /readiness coordinator owns completion/);
assert.match(offline, /readiness coordinator owns completion/);
assert.match(fallback404, /readiness coordinator owns completion/);
for (const [label, page] of [['main', html], ['offline', offline], ['404', fallback404]]) {
  if (label === 'main') {
    assert.match(page, /medical-initial-loading-stage/, 'Main loader must follow explicit startup stages.');
    assert.match(page, /leaderboard:\{label:'Leaderboard',start:0,end:10\}/, 'Leaderboard must occupy 0% to 10%.');
    assert.match(page, /questions:\{label:'Questions Bank',start:10,end:20\}/, 'Questions Bank must occupy 10% to 20%.');
    assert.match(page, /records:\{label:'User Records',start:20,end:35\}/, 'User Records must occupy 20% to 35%.');
    assert.match(page, /performance:\{label:'Performance',start:35,end:50\}/, 'Performance must occupy 35% to 50%.');
    assert.match(page, /history:\{label:'Exam History',start:50,end:70\}/, 'Exam History must occupy 50% to 70%.');
    assert.match(page, /rewards:\{label:'RP & Rewards',start:70,end:85\}/, 'RP & Rewards must occupy 70% to 85%.');
    assert.match(page, /remaining:\{label:'Remaining data',start:85,end:100\}/, 'Remaining data must occupy 85% to 100%.');
    assert.match(page, /Load failed/, 'Failed stages must display Load failed.');
    assert.match(page, /function showNextFailure\(\)/, 'Failed stages must be visibly reported before continuing.');
    assert.match(page, /mat-entry-loader-status\{display:flex!important/, 'The active stage label must be visible.');
  } else {
    assert.match(page, /sectionStartedAt/, label + ' fallback loader must track section start times.');
    assert.match(page, /displayedProgress/, label + ' fallback loader must ease progress between readiness events.');
    assert.match(page, /elapsed\/45000/, label + ' fallback loader must continue moving gradually during slow requests.');
    if (label !== '404') assert.match(page, /function showNextFailure\(\)/, label + ' fallback loader must handle failed sections.');
  }
}
assert.doesNotMatch(html, /},18\d{3}\);/, 'Main loader must not have an independent short timeout.');
assert.doesNotMatch(offline, /},18\d{3}\);/, 'Offline loader must not have an independent short timeout.');
assert.doesNotMatch(fallback404, /},18\d{3}\);/, '404 loader must not have an independent short timeout.');
assert.ok(!offline.includes('offline-hero'), 'The old standalone quiz-only UI must not remain.');
assert.doesNotMatch(offline, /<script[^>]+https?:\/\//i, 'Offline page must not load remote scripts.');
assert.ok(fs.existsSync(path.join(root, 'public/assets/pwa-icon.svg')));
assert.match(worker, /pwa-icon\.svg/);
assert.match(worker, /addEventListener\(['"]install['"]/);
assert.match(worker, /addEventListener\(['"]activate['"]/);
assert.match(worker, /addEventListener\(['"]fetch['"]/);
assert.match(worker, /offline\.html/);
assert.match(worker, /const isOfflineDocument = requestedUrl\.pathname === new URL\('\.\/offline\.html', self\.registration\.scope\)\.pathname;[\s\S]*?return await fetchAndStore\(cache, request, cacheKey, 'no-cache'\)/,
  'The dedicated offline entry must refresh from the network when online and use its cached shell when offline.');
assert.match(worker, /data\/questions\.json/);
assert.match(worker, /data\/du-ka-questions\.json/);
assert.match(worker, /du-ka-questions/);
assert.match(worker, /shell-v53/);
assert.match(html, /integrated-features\.js\?v=public-mode-50q-20261222-1/);
assert.match(offline, /integrated-features\.js\?v=public-mode-50q-20261222-1/);
assert.match(fallback404, /integrated-features\.js\?v=public-mode-50q-20261222-1/);
assert.match(worker, /data-v9/);
assert.ok(app.includes('mat-option-analysis__explanation'), 'Option explanations must use readable semantic UI classes.');
assert.ok(styles.includes('.mat-option-analysis__explanation'), 'Option explanation typography must have dedicated readable styles.');
assert.ok(worker.includes('STATIC_FILE_RE'));
assert.ok(worker.includes('discoverAppAssets'));
assert.ok(worker.includes('url.hash ='));
assert.ok(worker.includes('const concurrency = 6'));
assert.ok(worker.includes('cache.match(request, { ignoreSearch: true })'));
assert.match(worker, /cache\.match\(request\) \|\| await cache\.match\(request, \{ ignoreSearch: true \}\)/);
assert.ok(worker.includes('X-MAT-Background-Refresh'));
assert.ok(worker.includes('MAT_REFRESH_APP_CACHE'));
assert.match(worker, /async function refreshAllCachedAssets\(\) \{[\s\S]*const assets = await discoverAppAssets\(\)/);
assert.ok(worker.includes('@import'));
assert.ok(worker.includes('url\\('));
assert.match(worker, /request\.method !== 'GET'/);
assert.match(worker, /url\.origin !== self\.location\.origin/);
assert.match(scrollReveal, /:scope > div:not\(#question-bank-list\)/,
  'The full-height Question Bank list must not be hidden by scroll-reveal observation.');
assert.match(styles, /#question-bank-list\.mat-scroll-reveal\s*\{\s*opacity:\s*1;/,
  'The Question Bank list must remain visible if a cached script adds the reveal class.');
assert.match(scrollReveal, /:scope > div:not\(#question-bank-list\):not\(#previous-browser\)/,
  'The long Previous Year paper wrapper must not be hidden by scroll-reveal observation.');
assert.match(styles, /#previous-browser\.mat-scroll-reveal\s*\{\s*opacity:\s*1;/,
  'The Previous Year paper wrapper must remain visible if a cached script adds the reveal class.');
assert.match(html, /scroll-reveal\.js\?v=answer-review-visible-20261221-1/,
  'The fixed scroll-reveal script must bypass previously cached versions.');
assert.match(pwaScript, /serviceWorker\.register/);
assert.match(pwaScript, /CACHE_REFRESH_INTERVAL/);
assert.match(pwaScript, /MAT_REFRESH_APP_CACHE/);
assert.match(pwaScript, /setInterval/);
assert.match(app, /startBackgroundQuestionRefresh/);
assert.match(app, /refreshQuestionBankInBackground/);
assert.match(app, /X-MAT-Background-Refresh/);
assert.match(html, /minimumDisplayMs\s*=\s*1200/, 'Startup splash must remain visible briefly after app readiness.');
assert.match(html, /setInterval\(updateProgress,\s*180\)/);
assert.match(app, /this\.__initialQuestionBankPromise\s*=\s*this\.loadQuestionBank\(\{ forceNetwork: true \}\)/,
  'Initial Question Bank data must be fetched from the network rather than accepted from an old browser cache.');
assert.match(app, /runSection\('dashboard'/);
assert.match(app, /runSection\('question-bank', \(\) => this\.__initialQuestionBankPromise, 25000\)/, 'Question Bank may take longer to fetch and is bounded at 25 seconds.');
assert.match(app, /\}, 15000\);/, 'Performance and exchange startup requests must have bounded 15-second timeouts.');
assert.match(app, /minimumStageDisplayMs = failed \? 900 : 550/, 'Each startup stage must remain visible briefly, with a longer failed-stage notice.');
assert.match(app, /finally\(\(\) => window\.clearTimeout\(timeoutId\)\)/, 'Successful requests must clear their timeout timers.');
assert.match(app, /this\.__initialProfileLoadError = e;[\s\S]*?throw e;/, 'A failed profile request must not be reported as a successful profile load.');
assert.match(app, /runSection\('leaderboard'/);
assert.match(app, /runSection\('notifications'/);
assert.match(app, /runSection\('redemption'/);
assert.match(app, /runSection\('exchange'/);
assert.match(app, /runSection\('profile'/);
assert.match(app, /runSection\('model-test'/);
assert.match(app, /runSection\('practice'/);
assert.match(app, /runSection\('question-bank'/);
assert.match(app, /runSection\('other'/);
assert.match(app, /medical-sections-ready/);
assert.match(app, /medical-section-status/);
assert.match(app, /timeoutMs = 16000/, 'A failed startup section must not hold the whole offline app behind the splash indefinitely.');
assert.match(app, /requiredServices = \['MedGlobalLeague', 'MedStudentFriends', 'MedStudentProfile', 'MedActivityNotifications'\]/);
assert.match(app, /__initialProfileLoadError/);
assert.match(app, /Live leaderboard data could not be verified/);
assert.match(app, /medical-app-instance-ready/);
assert.match(app, /medical-leaderboard-adapter-ready/);
assert.match(app, /requiredServices\.every\(name => Boolean\(window\[name\]\)\)/);
assert.doesNotMatch(app, /mat:integrations-ready/);
assert.match(browserSmokeTest, /assertPublicEntry/);
assert.match(browserSmokeTest, /getAccessibleQuestionBank/);
assert.match(browserSmokeTest, /mat-login-required-modal/);
assert.match(browserSmokeTest, /Main app entry/);
assert.match(browserSmokeTest, /Offline entry/);
assert.match(browserSmokeTest, /Direct Registered Login route/);
assert.match(browserSmokeTest, /Firebase SDK modules did not reach the CI proxy/);
assert.match(globalLeague, /medical-app-instance-ready/);
assert.match(globalLeague, /medical-leaderboard-adapter-ready/);
assert.match(globalLeague, /Do not paint a cached leaderboard as if it were current/);
assert.match(globalLeague, /Keep the skeleton visible while the latest server response is still pending/);
assert.match(globalLeague, /Latest leaderboard data আসতে সময় লাগছে/);
assert.match(globalLeague, /Leaderboard request timed out after 15 seconds/);
assert.match(globalLeague, /Medical leaderboard data could not be verified/);
assert.match(globalLeague, /var credentials = await credentialsForCurrentUser\(\);[\s\S]*?payload = Object\.assign\(\{\}, payload, credentials\);[\s\S]*?request\(payload, \{ method: 'POST' \}\)/, 'Background leaderboard refresh must include the authenticated Firebase ID token in a POST body.');
assert.match(globalLeague, /var leaderboardCredentials = await credentialsForCurrentUser\(\);[\s\S]*?leaderboardPayload = Object\.assign\(\{\}, leaderboardPayload, leaderboardCredentials\);[\s\S]*?leaderboardRequestOptions = \{ method: 'POST' \}/, 'Monthly, Weekly and Friends leaderboard requests must send the active Firebase ID token.');

assert.doesNotMatch(globalLeague, /Saved data দেখানো হচ্ছে/);
assert.match(html, /data-loader-section="dashboard"/);
assert.match(html, /data-loader-section="leaderboard"/);
assert.match(html, /data-loader-section="notifications"/);
assert.match(html, /data-loader-section="redemption"/);
assert.match(html, /data-loader-section="exchange"/);
assert.match(html, /data-loader-section="profile"/);
assert.match(html, /data-loader-section="model-test"/);
assert.match(html, /data-loader-section="practice"/);
assert.match(html, /data-loader-section="question-bank"/);
assert.match(html, /data-loader-section="other"/);
assert.match(offline, /data-loader-section="question-bank"/);
assert.match(fallback404, /data-loader-section="notifications"/);
assert.match(offline, /medical-sections-ready/);
assert.match(fallback404, /medical-sections-ready/);
assert.match(promoUi, /window\.MedPromoInitialReady=new Promise\(resolve=>\{resolveInitialPromoReady=resolve;\}\)/,
  'Redemption Center readiness must be registered before deferred module initialization.');
assert.match(promoUi, /mat-promo-initial-ready/,
  'Redemption Center must signal the actual initial promo-data request result.');
assert.match(app, /medical-sections-ready/);
assert.match(tools, /medical-admission-pro-progress-backup/);
assert.match(tools, /identityFingerprint/);
assert.match(tools, /med_history_/);
assert.match(tools, /med_answered_questions_/);
assert.doesNotMatch(tools, /med_sheet_guest_token_v1|firebaseConfig|password.*export/i,
  'Progress backup must not include credentials or Firebase secrets.');

assert.match(globalLeague, /function renderLeaderboardSpecificInfo_\(\)/,
  'Leaderboard info must render content for the currently selected leaderboard.');
assert.match(globalLeague, /monthly: \{[\s\S]*?weekly: \{[\s\S]*?friends: \{/,
  'Leaderboard info must have separate Monthly, Weekly and Friends content.');
assert.match(globalLeague, /activeLeaderboard && !activeLeaderboard\.classList\.contains\('hidden'\)\) renderLeaderboardSpecificInfo_\(\)/,
  'The info button must load context-specific content when Leaderboard is active.');
assert.match(globalLeague, /var showWeeklyTimers = selectedPeriod === 'weekly'/,
  'Weekly and Monthly views must explicitly select the Weekly timer group.');
assert.match(globalLeague, /var showMonthlyTimers = selectedPeriod === 'monthly'/,
  'Weekly and Monthly views must explicitly select the Monthly timer group.');
assert.match(globalLeague, /note\.hidden = !showWeeklyTimers[\s\S]*?note\.style\.setProperty\('display', showWeeklyTimers \? 'flex' : 'none', 'important'\)/,
  'Non-weekly views must hide Weekly timers at both semantic and visual levels.');
assert.match(globalLeague, /monthlyNote\.hidden = !showMonthlyTimers[\s\S]*?monthlyNote\.style\.setProperty\('display', showMonthlyTimers \? 'flex' : 'none', 'important'\)/,
  'Non-monthly views must hide Monthly timers at both semantic and visual levels.');
assert.match(globalLeague, /data-open-daily-review-popup[\s\S]*?data-open-week-popup/,
  'Weekly view must contain Daily Review and Weekly Hard Reset.');
assert.match(globalLeague, /data-open-month-reset-popup[\s\S]*?data-open-month-weekly-popup/,
  'Monthly view must contain Monthly Hard Reset and Weekly Review only.');
assert.match(globalLeague, /Leaderboard request timed out after 15 seconds[\s\S]*?\}, 15000\)/,
  'Leaderboard requests must allow slow live data to arrive before timing out.');
assert.doesNotMatch(globalLeague, /setTimeout\(function\s*\(\)\s*\{[\s\S]{0,120}?\}, 60000\)/,
  'Leaderboard must not retain a 60-second loading wait.');
assert.doesNotMatch(globalLeague, /await new Promise\(function \(resolve\) \{ setTimeout\(resolve, 1800\)/,
  'Friend actions must continue immediately after the server confirms the action.');
assert.match(profileUi, /profileController\.abort\(\), 15000/,
  'Public Profile requests must time out instead of leaving an endless spinner.');
assert.doesNotMatch(profileUi, /await new Promise\(resolve => setTimeout\(resolve, 1800\)/,
  'Profile friend actions must not wait after a successful server response.');
assert.doesNotMatch(promoUi, /await new Promise\(resolve=>setTimeout\(resolve,(?:900|1200)\)\)/,
  'Promo admin panels must refresh immediately after server confirmation.');
assert.doesNotMatch(studentAi, /STREAM_CHUNK_MS|setTimeout\(tick/,
  'AI responses must render immediately when the complete server response arrives.');
assert.match(studentAi, /body\.innerHTML = renderMarkdown\(fullText\)/,
  'AI response renderer must display the complete returned text immediately.');
assert.doesNotMatch(integratedFeatures, /await new Promise\(resolve => window\.setTimeout\(resolve, 700\)\)/,
  'Avatar UI must not pause after a successful save response.');

console.log('PWA checks passed: first-entry precache, instant cached shell, silent refresh and offline fallback.');

assert.ok(app.includes('mat-option-analysis__prep'), 'Option analysis must render topic-level preparation notes.');
assert.ok(styles.includes('.mat-option-analysis__prep'), 'Topic revision notes must have dedicated readable styles.');

assert.ok(styles.includes('.mat-subscriber-frame'), 'Subscriber avatars must use a gold frame.');
assert.ok(styles.includes('.mat-subscriber-profile-badge.hidden{display:none!important}'), 'Subscriber stars must stay hidden for non-subscribers.');
assert.ok(styles.includes('.mat-admin-frame'), 'Admin avatars must use a distinct sapphire frame.');
assert.ok(styles.includes('.mat-subscriber-profile-badge'), 'Subscriber profile badge must use compact icon styling.');
assert.ok(globalLeague.includes("row.isAdmin === true ? ' mat-admin-frame'"), 'Leaderboard admin avatars must use the admin frame.');
assert.ok(profileUi.includes("avatar.classList.toggle('mat-admin-frame', row.isAdmin === true)"), 'Public admin profiles must use the admin frame.');
assert.ok(!globalLeague.includes('> Subscriber</span>'), 'Subscriber must not be shown as a large text label.');

assert.match(styles, /#leaderboard-podium \.podium-avatar[\s\S]*?overflow:hidden!important[\s\S]*?border-radius:50%!important/,
  'Leaderboard avatar frames must clip portraits inside a circular frame.');
assert.match(styles, /#leaderboard-list \.leader-avatar img[\s\S]*?object-fit:cover!important[\s\S]*?border-radius:50%!important/,
  'Leaderboard row portraits must be cropped to the avatar frame, never square.');
assert.match(styles, /#student-profile-avatar img[\s\S]*?clip-path:circle\(50% at 50% 50%\)/,
  'Public profile portraits must remain circular and inside their frame.');

assert.match(styles, /\.mat-subscriber-frame::after,[\s\S]*?\.mat-admin-frame::after,[\s\S]*?content:none!important/,
  'Admin/subscriber role icons must not overlay avatar frames.');
assert.ok(styles.includes('.mat-role-name-badge.mat-role-admin'), 'Admin identity must have a badge beside the profile name.');
assert.ok(styles.includes('.mat-role-name-badge.mat-role-subscriber'), 'Subscriber identity must have a badge beside the profile name.');
assert.ok(globalLeague.includes('roleIdentityBadgeMarkup(row)'), 'Leaderboard names must show role badges after the name.');
assert.ok(profileUi.includes('mat-role-name-badge mat-role-admin'), 'Public profile role badges must be rendered beside the name.');


const loginPage = read('login/index.html');
const registerPage = read('register/index.html');
assert.ok(app.includes('href="./login/"') && app.includes('requireRegisteredAccess'),
  'Main MAT sign-in must open a login CTA inside the restricted-feature modal.');
assert.ok(app.includes('new URL("./register/", document.baseURI).href'),
  'Main MAT registration must open the dedicated register page under the current app base path.');
assert.ok(html.includes('href="./login/"') && html.includes('href="./register/"'),
  'Main header must expose separate clean Login and Register URLs.');
assert.ok(globalLeague.includes('window.redirectToRegister()'),
  'Registered-account registration action must navigate to the dedicated Register page.');
for (const base of ["https://medical-admission-tracker.pages.dev/", "https://serakib.github.io/Medical-Admission-Tracker/"]) {
  assert.equal(new URL("./login/", base).pathname, new URL(base).pathname + "login/",
    'Login route must preserve the hosting base path: ' + base);
  assert.equal(new URL("./register/", base).pathname, new URL(base).pathname + "register/",
    'Register route must preserve the hosting base path: ' + base);
}
assert.ok(loginPage.includes("else window.setAuthView('login')") && loginPage.includes("window.switchTab('signup')"),
  'Login page must default to Login and link to the dedicated Register route.');
assert.ok(registerPage.includes("if (isRegisterRoute) window.setAuthView('signup')") && registerPage.includes("switchTab('login')"),
  'Register page must default to Registration and link to the dedicated Login route.');
assert.ok(loginPage.includes("params.get('mode') === 'signup'"),
  'Legacy mode=signup links must continue redirecting to the dedicated Register route.');
assert.ok(app.includes('browserLocalPersistence') && loginPage.includes('browserLocalPersistence') && registerPage.includes('browserLocalPersistence'),
  'Main app, Login, and Register must use Firebase LOCAL persistence.');
assert.ok(app.includes('authDomain: "medical-admission-pro.firebaseapp.com"') &&
  loginPage.includes('authDomain: "medical-admission-pro.firebaseapp.com"') &&
  registerPage.includes('authDomain: "medical-admission-pro.firebaseapp.com"'),
  'Main app, Login, and Register must use the same Firebase project configuration.');
assert.ok(loginPage.includes('setPersistence(auth, browserLocalPersistence)') &&
  registerPage.includes('setPersistence(auth, browserLocalPersistence)'),
  'Both auth pages must explicitly use Firebase LOCAL persistence.');

assert.match(worker, /const SHELL_CACHE = CACHE_PREFIX \+ 'shell-v53'/,
  'The Preparation URL history fix must activate a fresh shell cache for existing PWA installs.');
assert.ok(app.includes("this.setPreparationRoute(route, 'question-bank', item.id)"),
  'Selecting a Question Bank category must update the URL to its matching Preparation route.');
assert.match(app, /window\.addEventListener\('popstate', event =>[\s\S]*?state\.matPreparationRoute[\s\S]*?this\.renderQuestionBank\(\)/,
  'Browser Back and Forward must restore the selected Question Bank category and view.');
for (const route of [
  './preparation/admission/medical/',
  './preparation/admission/dhaka-university/a-unit/'
]) {
  assert.ok(worker.includes("'" + route + "'"), 'Preparation route must be precached for offline navigation: ' + route);
}
assert.ok(html.includes("const appRoot = appPath.startsWith('/Medical-Admission-Tracker/')"), 'Main app assets must resolve from the application root on all nested URLs.');
assert.ok(fallback404.includes('id="view-home"') && fallback404.includes('js/vendor/app.bundle.js'), 'Static-host 404 fallback must render the real app shell instead of a 404 screen.');
assert.ok(fallback404.includes("const appRoot = appPath.startsWith('/Medical-Admission-Tracker/')"), '404 fallback must resolve app assets from the root on deep links.');
assert.ok(redirects.includes('/exams/* / 200') && redirects.includes('/community/* / 200') && redirects.includes('/more/* / 200'), 'Cloudflare Pages must route every nested section URL to the app shell.');
assert.ok(html.includes("const appRoot = appPath.startsWith('/Medical-Admission-Tracker/')"), 'Main app assets must resolve from the application root on deep URLs.');
assert.ok(offline.includes("const preparationRoot = window.location.pathname.indexOf('/preparation/')"), 'Offline app assets must resolve from the root on deep Preparation URLs.');
assert.ok(redirects.includes('/preparation/admission/medical/ / 200'),
  'The Medical Preparation URL must resolve directly to the existing Medical Question Bank.');
assert.ok(redirects.includes('/preparation/admission/dhaka-university/a-unit/ / 200'),
  'The DU A Unit Preparation URL must resolve directly to the existing Question Bank category.');
assert.ok(medicalPreparationRoute.includes("fetch(appBase + 'index.html'"), 'Medical Preparation direct URL must load the existing app shell.');
assert.ok(duPreparationRoute.includes("fetch(appBase + 'index.html'"), 'DU A Unit Preparation direct URL must load the existing app shell.');
assert.ok(medicalPreparationRoute.includes('document.write(rootedAppHtml)'), 'Medical Preparation route must preserve its URL and use the deployment-aware app base.');
assert.ok(medicalPreparationRoute.includes("const baseTag = '<base href=\"'"), 'Medical Preparation route must inject a base URL so root assets load from nested URLs.');
assert.ok(duPreparationRoute.includes('document.write(rootedAppHtml)'), 'DU A Unit Preparation route must preserve its URL and use the deployment-aware app base.');
assert.ok(duPreparationRoute.includes("const baseTag = '<base href=\"'"), 'DU A Unit Preparation route must inject a base URL so root assets load from nested URLs.');
assert.equal(preparationRouteFiles.length, 5, 'Every top-level Preparation menu URL must have a direct route entry.');
for (const routeFile of preparationRouteFiles) {
  assert.ok(routeFile.includes("fetch(appBase + 'index.html'"), 'Every Preparation menu route must load the existing app shell directly.');
  assert.ok(routeFile.includes('document.write(rootedAppHtml)'), 'Every Preparation menu route must preserve its requested URL and deployment-aware asset base.');
  assert.ok(routeFile.includes("const baseTag = '<base href=\"'"), 'Every Preparation menu route must inject the deployment-aware base URL.');
}
const appSectionRoutes = [
  ['/exams/', "action: 'menu'"],
  ['/exams/model-tests/', "action: 'model-test'"],
  ['/exams/previous-year-questions/', "action: 'previous'"],
  ['/community/', "action: 'menu'"],
  ['/community/discussions/', "feature: 'Discussions'"],
  ['/community/refer-earn/', "feature: 'Refer & Earn'"],
  ['/community/leaderboard/', "action: 'leaderboard'"],
  ['/community/notifications/', "action: 'notifications'"],
  ['/more/', "action: 'menu'"],
  ['/more/exchange/', "view: 'exchange'"],
  ['/more/rewards/', "feature: 'Rewards'"],
  ['/more/redemption-center/', "view: 'redemption-center'"],
  ['/more/feedback/', "action: 'feedback'"],
  ['/more/contact/', "action: 'contact'"],
  ['/more/admin-management/', "action: 'admin-management'"]
];
for (const [route, behavior] of appSectionRoutes) {
  assert.ok(app.includes(route.replace(/\/$/, '')), 'App must recognise section route ' + route);
  assert.ok(redirects.includes(route + ' / 200'), 'Section route must resolve directly: ' + route);
  assert.ok(worker.includes("'" + '.' + route + "'"), 'Section route must be precached: ' + route);
  assert.ok(app.includes(behavior), 'Section route must restore the correct destination: ' + route);
}
assert.match(app, /navigateAppRoute\(path, route\)/, 'Section navigation must share seamless route refresh behavior.');
assert.ok(html.includes("menuPaths={exams:'/exams/',community:'/community/',more:'/more/'}"),
  'Opening the Exams, Community or More dropdown must update its own section URL without a reload.');
assert.ok(html.includes("initialMenuPaths={'/exams/':'exams','/community/':'community','/more/':'more'}"),
  'Direct section URLs must reopen the matching desktop dropdown.');
assert.match(worker, /shell-v53/, 'Top-level and nested section URLs must be available in a fresh PWA shell cache.');
assert.ok(app.includes("'/community/notifications'"), 'Community notifications must retain a direct route.');
assert.match(app, /history\.pushState\(\{[\s\S]*matPreparationRoute: true/,
  'App route changes must create browser history entries.');
assert.ok(app.includes('this.activateAppRoute(route);'), 'Navigating to an app section must activate its view without a document reload.');
assert.ok(!app.slice(app.indexOf('setPreparationRoute(path'), app.indexOf('navigateAppRoute(path')).includes('window.location.reload()'), 'In-app route changes must not hard reload or replay the startup UI.');
assert.ok(app.includes("const categoryPath=item.id==='medical'?'medical':'dhaka-university';") && app.includes("this.setPreparationRoute('/exams/previous-year-questions/'+categoryPath+'/"), 'Previous-year category and year selections must create nested URLs.');
assert.ok(app.includes('previousRouteMatch = currentPath.match(/^\\/exams\\/previous-year-questions\\/(medical|dhaka-university)'), 'Previous-year routes must match their nested category/year URL.');
assert.ok(app.includes('const previousRouteMatch = currentPath.match(') && app.includes('const previousYearPathMatch = preparationPath.match('),
  'Browser Back and direct visits must restore nested previous-year category routes.');
assert.match(html, /window\.history\.pushState[\s\S]*matHeaderMenu/,
  'Top-level menu clicks must create browser history entries so Back restores the previous URL.');
assert.match(html, /window\.addEventListener\('popstate'/,
  'Top-level menus must restore or close when browser history changes.');
assert.match(worker, /shell-v53/, 'The silent route/history update must use a fresh PWA shell cache.');
assert.ok(redirects.includes('/exams/previous-year-questions/* / 200'),
  'Nested previous-year routes must resolve directly.');
assert.match(app, /activateAppRoute\(preparationPathRoute\)/, 'Direct section URLs must open their matching app view.');
assert.match(app, /triggerAppControl\(selector\)/, 'Routed notifications and feedback must trigger their existing controls without recursive route handling.');
assert.ok(app.includes("'/preparation/question-bank/'"), 'Question Bank must use its Preparation URL.');
assert.match(app, /refreshQuestionBankInBackground\(\)/, 'Route changes must refresh shared data quietly in the background.');
assert.ok(!app.slice(app.indexOf('setPreparationRoute(path'), app.indexOf('navigateAppRoute(path')).includes('window.location.reload()'), 'Route navigation must not reload the whole website.');
assert.match(html, /silentRouteRefresh&&overlay[\s\S]*?overlay\.remove\(\)/, 'Route refresh must suppress the startup splash on the main page.');
assert.match(offline, /silentRouteRefresh&&overlay[\s\S]*?overlay\.remove\(\)/, 'Route refresh must suppress the startup splash on the offline page.');
assert.ok(app.includes("'/preparation/practice/'"), 'Practice must use its Preparation URL.');
assert.ok(app.includes("'/preparation/syllabus/'"), 'Syllabus must use its Preparation URL.');
assert.ok(app.includes("'/preparation/medical-information/'"), 'Medical Information must use its Preparation URL.');
assert.ok(html.includes("setPreparationRoute('/preparation/','home')"), 'Opening the Preparation menu must update the URL.');
assert.ok(app.includes('navigateHome()'), 'Dashboard navigation must restore the root URL.');
assert.ok(html.includes("navigateHome();matCloseHeaderMenus()"), 'Desktop Dashboard must update the URL.');
assert.ok(html.includes("navigatePreparationView('syllabus');closeAppSidebar()"), 'Mobile Syllabus must update the URL.');
assert.ok(html.includes("navigatePreparationView('medical-hsc-info');closeAppSidebar()"), 'Mobile Medical Information must update the URL.');
assert.ok(html.includes("navigatePreparationView('syllabus')"), 'Syllabus menu item must update the URL.');
assert.ok(html.includes("navigatePreparationView('medical-hsc-info')"), 'Medical Information menu item must update the URL.');
for (const route of [
  '/preparation/',
  '/preparation/question-bank/',
  '/preparation/practice/',
  '/preparation/syllabus/',
  '/preparation/medical-information/'
]) {
  assert.ok(redirects.includes(route + ' / 200'), 'Preparation route must resolve directly: ' + route);
}
assert.ok(!app.includes('/study/'), 'Question Bank navigation must not generate Study URLs.');
assert.match(worker, /url\.pathname\.endsWith\('\/'\)/,
  'Service worker must treat directory-style Preparation URLs as app documents.');
assert.ok(app.includes('Deep links from the public Preparation pages'), 'Main app must support Preparation routes deep links.');
assert.ok(!html.includes("window.location.href='./preparation/'"), 'Preparation URL routing must not add a visible Preparation item to the main app.');
assert.ok(!offline.includes("window.location.href='./preparation/'"), 'Preparation URL routing must not add a visible Preparation item to the offline app.');
assert.match(worker, /Never substitute the main app shell for a real route such as \/login\//,
  'Service-worker navigation must preserve the dedicated same-origin login route.');
assert.match(worker, /const isAppRoot = requestedUrl\.pathname === appRootUrl\.pathname/,
  'Only the actual app root may fall back to the cached index shell.');

assert.match(html, /app\.bundle\.js\?v=registered-progress-sync-20261223-1/, 'Main app bundle must bypass stale browser and PWA cache entries after the account and question-count synchronization change.');
assert.match(offline, /app\.bundle\.js\?v=registered-progress-sync-20261223-1/, 'Offline app must use the same fresh app bundle version.');


const matApi = read('supabase/functions/mat-api/index.ts');
const loginHtml = read('login/index.html');
const guestClaimMigration = read('supabase/migrations/20261222172000_guest_data_claim_and_disable_guest_deletion.sql');

assert.doesNotMatch(html, /Guest Mode · Syncing session|Guest mode • Your progress is saved on this device|>Guest Student</,
  'The public UI must not advertise Guest Mode while it is paused.');
assert.match(app, /Sign in to manage and sync your profile/,
  'Visitors must see registered-account sign-in copy instead of Guest account status.');
assert.match(leaderboardExperience, /Friend features-এর জন্য Registered Account দিয়ে Login করুন/,
  'Friend features must require a Registered Account.');
assert.ok(globalLeague.includes("row.accountType || ''") && globalLeague.includes("guest_/i"),
  'Guest profiles must be excluded from the public leaderboard.');
assert.ok(!read('student-guide.html').includes('Guest হিসেবে Question Bank'),
  'Student Guide must not advertise Guest Mode.');
assert.match(globalLeague, /var GUEST_MODE_ENABLED = false;/,
  'Guest Mode must be disabled through a reversible feature switch.');
assert.match(globalLeague, /if \(!GUEST_MODE_ENABLED\) return null;/,
  'Unauthenticated startup must not create new Guest identities.');
assert.match(globalLeague, /Guest Mode is unavailable\. Please sign in with a Registered Account\./,
  'Manual Guest creation must remain disabled with Registered-only guidance.');
const currentCredentialsStart = globalLeague.indexOf('async function credentialsForCurrentUser()');
const currentCredentialsEnd = globalLeague.indexOf('\n  // Refresh the signed-in/Guest account snapshot', currentCredentialsStart);
assert.ok(currentCredentialsStart >= 0 && currentCredentialsEnd > currentCredentialsStart,
  'Current-user credential resolver must exist.');
const currentCredentialsBlock = globalLeague.slice(currentCredentialsStart, currentCredentialsEnd);
assert.ok(!currentCredentialsBlock.includes('return { guestToken: token }'),
  'Production requests must never reuse legacy Guest tokens.');
assert.match(globalLeague, /Registered account login is required for this action/ ,
  'Unauthenticated server actions must require Registered login.');
assert.ok(!leaderboardExperience.includes('Start Guest Session') &&
  !leaderboardExperience.includes('guest account থেকেও friend request'),
  'Live friend UI must not advertise Guest access.');
assert.match(globalLeague, /if \(!GUEST_MODE_ENABLED\) \{ closeVisitorAccess\(\); return; \}/,
  'Guest access modal must not be mounted while Guest Mode is paused.');
assert.ok(!loginHtml.includes('signInAnonymously'),
  'Login portal must not import Firebase anonymous sign-in.');
assert.match(app, /Guest Mode is paused\. Use the dedicated Registered Login\/Register routes\./,
  'Authentication buttons must route directly to Registered Login/Register.');
assert.match(guestClaimMigration, /mat_claim_guest_account/,
  'A reviewed migration must define the Guest-to-Registered transfer transaction.');
assert.match(guestClaimMigration, /cron\.unschedule/,
  'The migration must unschedule legacy Guest deletion jobs.');
assert.match(guestClaimMigration, /returns integer[\s\S]*?return 0/,
  'Legacy Guest cleanup entry points must become harmless no-ops.');
assert.match(guestClaimMigration, /cron\.unschedule/,
  'The historical migration must retain the controls that stop legacy Guest schedulers.');
assert.match(worker, /shell-v53/,
  'The PWA shell cache must be invalidated for the logged-out public mode.');
assert.match(app, /const REGISTERED_ACCOUNT_REQUIRED = true;/,
  'Registered Account access must remain a reversible, explicit feature switch.');
assert.doesNotMatch(app, /if \(REGISTERED_ACCOUNT_REQUIRED && !activeUser\)/,
  'Unauthenticated visitors must remain in the public app instead of being redirected.');
assert.match(app, /const PUBLIC_QUESTION_LIMIT = 50;/,
  'Logged-out access must be capped at exactly 50 questions.');
assert.match(app, /getAccessibleQuestionBank\(\)/,
  'All public question views must use the session-limited question set.');
assert.match(app, /requireRegisteredAccess\('exam'\)/,
  'Exam preparation and launch must require a registered account.');
assert.match(app, /requireRegisteredAccess\('practice quiz'\)/,
  'Public practice browsing must not allow quiz/exam mode.');
assert.match(app, /Login \/ Register/,
  'Restricted features must offer the login popup action.');
assert.match(app, /if \(!this\.isRegisteredAccount\(\)\) return false;/,
  'The app must not load leaderboard data for logged-out visitors.');
assert.doesNotMatch(matApi, /Guest Mode is permanently unavailable|Guest Mode has been removed from production|suppliedGuestToken|mat_claim_guest_account/,
  'The production API source must not expose legacy account-mode authentication or claim routes.');
assert.match(matApi, /Public visitors cannot perform server-side account actions/,
  'Unauthenticated feature API actions must be denied server-side.');
assert.equal(fs.existsSync(path.join(root, '.github/workflows/restore-guest-mode.yml')), false,
  'Guest Mode recovery must remain assistant-led; do not add a one-click workflow.');
assert.match(guestRecoveryGuide, /No one-click workflow is required/,
  'Guest Mode recovery documentation must describe the assistant-led restoration process.');
assert.match(guestRecoveryGuide, /guest-mode-archive/,
  'The assistant-led recovery guide must point to the preserved source archive.');
assert.match(guestRecoveryGuide, /Never overwrite current application files wholesale/,
  'Guest Mode recovery must integrate into current production code rather than overwrite it.');
assert.match(globalLeague, /if \(!app\.authUser \|\| app\.authUser\.isAnonymous === true\)/,
  'The leaderboard adapter must not fetch public leaderboard data for logged-out visitors.');
assert.match(app, /Login required for notifications/,
  'Logged-out startup must skip server-backed notifications.');
assert.match(app, /Login required for Redemption Center/,
  'Logged-out startup must skip server-backed redemption data.');
assert.doesNotMatch(html, /practising as a Guest|start practising as a Guest|>Visitor<\/span>/i,
  'The main app must not advertise anonymous Guest or Visitor access.');
assert.doesNotMatch(read('student-guide.html'), /Visitor হিসেবে দেখা যায়|Guest হিসেবে Question Bank/i,
  'Student Guide must require a Registered Account.');


assert.match(styles, /#question-bank-content\.mat-scroll-reveal\s*\{[^}]*opacity:\s*1/s, 'Question Bank wrapper must not remain transparent after category selection.');


assert.ok(integratedFeatures.includes('mat-avatar-preview-footer'),
  'Avatar reset must sit in the preview footer rather than overlay the avatar.');
assert.ok(integratedFeatures.includes('position: static !important'),
  'Avatar reset must remain in normal layout flow.');
assert.ok(integratedFeatures.includes('fill: #ffeba5 !important'),
  'Avatar SVG background must match the full pale-yellow preview panel.');
assert.ok(integratedFeatures.includes('padding-top: max(28px, env(safe-area-inset-top))'),
  'Avatar builder heading must stay clear of the top safe area.');
assert.ok(integratedFeatures.includes('@media (max-width: 900px)'),
  'Avatar builder must switch to a usable single-column layout on narrow desktop/tablet widths.');
