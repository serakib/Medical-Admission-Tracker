import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [config, adapter, edge, friends, feedback, systemTools, promoUi, app] = await Promise.all([
  read('js/config/leaderboard-config.js'),
  read('js/integrations/global-league-system.js'),
  read('supabase/functions/mat-api/index.ts'),
  read('js/integrations/leaderboard-experience.js'),
  read('js/features/site-feedback.js'),
  read('js/features/system-tools.js'),
  read('js/features/promo-code-system.js'),
  read('js/app.js')
]);

assert.ok(config.includes("window.MED_LEADERBOARD_API_URL = 'https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api'"),
  'The compatibility endpoint alias must point to Supabase.');
assert.ok(config.includes("window.MED_SUPABASE_API_URL = 'https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api'"),
  'The Supabase Edge Function URL must be configured.');
assert.ok(!config.includes('script.google.com'),
  'Apps Script must not be configured as a website runtime endpoint.');
assert.ok(adapter.includes('var useSupabaseApi = true;'),
  'All shared adapter actions must route through Supabase.');
assert.ok(adapter.includes('var requestTimeoutMs = 12000;'),
  'Supabase requests must have a bounded client timeout.');
const registeredIdentityStart = adapter.indexOf('async function registerUser(fields)');
const registeredIdentityEnd = adapter.indexOf('async function syncIdentity()', registeredIdentityStart);
assert.ok(registeredIdentityStart >= 0 && registeredIdentityEnd > registeredIdentityStart,
  'Registered identity sync must be present.');
const registeredIdentityBlock = adapter.slice(registeredIdentityStart, registeredIdentityEnd);
assert.ok(registeredIdentityBlock.includes('idToken: idToken') && !registeredIdentityBlock.includes('guestToken'),
  'Registered login must not send stale Guest tokens; legacy Guest data remains stored and recoverable.');
assert.ok(!edge.includes('guestToken') && !edge.includes('createGuest') && !edge.includes('requestGuestDeletion'),
  'The production API must not expose legacy account-mode authentication or actions.');
assert.ok(friends.includes('window.MED_SUPABASE_API_URL'),
  'Friends and public profile actions must use Supabase.');
assert.ok(friends.includes("friendApi('friendConnections')"),
  'Friends connection reads must use the gateway.');
assert.ok(friends.includes("action: 'getPublicProfile'"),
  'Public profile details must use the gateway.');
assert.ok(feedback.includes('window.MED_SUPABASE_API_URL'),
  'Site likes must use Supabase directly.');
assert.ok(!edge.includes('script.google.com') && !edge.includes('legacyFallback') &&
  !edge.includes('fetchLegacy') && !edge.includes('LEGACY_API'),
  'The Edge Function must not proxy website traffic to Apps Script.');
assert.ok(edge.includes('FEATURE_NOT_MIGRATED'),
  'Unsupported features must fail fast rather than blocking on Apps Script.');
const requiredActions = [
  'leaderboard','presenceHeartbeat','siteLikes','setSiteLike','registerUser',
  'profile','progress','updateProfile','submitExam','getPublicProfile','friendConnections',
  'sendFriendRequest','acceptFriendRequest','rejectFriendRequest','cancelFriendRequest',
  'removeFriend','publishProfileNote','searchStudents','getAccountSettings','saveAccountSettings',
  'setGoldNameVisibility','syncStreak'
];
for (const action of requiredActions) {
  assert.ok(edge.includes('"' + action + '"') || edge.includes("=== \"" + action + "\""),
    'Supabase action handler missing: ' + action);
}
assert.ok(!config.includes('medical-admission-api'), 'Do not route through the unreviewed Worker proxy.');
console.log('MAT API routing guard passed: new core website activity uses Supabase; Apps Script is not a runtime dependency.');

assert.ok(systemTools.includes("add('Supabase API'"), 'Health checks must test Supabase, not mislabel the API as Apps Script.');
assert.ok(!systemTools.includes("add('Apps Script API'"), 'Apps Script must not appear as a core health dependency.');
assert.ok(app.includes('One-time compatibility import') && app.includes('Firestore is never updated'), 'Legacy Firestore access must remain read-only and one-time.');
assert.ok(promoUi.includes("window.MedGlobalLeague.getPromoInfo") && promoUi.includes("Supabase API service পাওয়া যায়নি") && !promoUi.includes('Apps Script execution logs'), 'Promo reads and redemption must use the Supabase API boundary, not Apps Script.');
