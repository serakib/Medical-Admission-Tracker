import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [config, adapter, edge, friends, feedback, gas] = await Promise.all([
  read('js/config/leaderboard-config.js'),
  read('js/integrations/global-league-system.js'),
  read('supabase/functions/mat-api/index.ts'),
  read('js/integrations/leaderboard-experience.js'),
  read('js/features/site-feedback.js'),
  read('apps-script/Medical_Admission_Tracker_Backend.gs')
]);

assert.match(config, /window\\.MED_LEADERBOARD_API_URL\\s*=\\s*'https:\\/\\/[^']+\\/functions\\/v1\\/mat-api'/,
  'The legacy-compatible endpoint alias must point to Supabase, not Apps Script.');
assert.match(config, /window\\.MED_SUPABASE_API_URL\\s*=\\s*'https:\\/\\/[^']+\\/functions\\/v1\\/mat-api'/,
  'The Supabase Edge Function URL must remain configured.');
assert.doesNotMatch(config, /script\\.google\\.com/,
  'Apps Script must not be configured as a website runtime endpoint.');

assert.match(adapter, /var useSupabaseApi\\s*=\\s*true;/,
  'All shared adapter actions must route through Supabase.');
assert.match(adapter, /Supabase is the only runtime backend for all new website activity/,
  'The API routing policy must explicitly exclude Apps Script runtime dependency.');
assert.match(adapter, /var endpoint = useSupabaseApi\\s*\\?\\s*String\\(window\\.MED_SUPABASE_API_URL/,
  'All shared adapter actions must use the Supabase endpoint.');
assert.match(adapter, /var requestTimeoutMs = 12000;/,
  'Supabase requests must have a bounded client timeout.');
assert.match(friends, /window\\.MED_SUPABASE_API_URL/,
  'Friends actions must use the Supabase endpoint.');
assert.match(edge, /supabase-only-runtime/,'Health capabilities must identify Supabase-only runtime.');
assert.doesNotMatch(edge, /script\\.google\\.com|legacyFallback|fetchLegacy|LEGACY_API/,
  'The Edge Function must never proxy normal website requests to Apps Script.');
assert.match(edge, /FEATURE_NOT_MIGRATED/,
  'Unmigrated actions must fail fast with a clear migration status.');
const leaderboardStart = edge.indexOf('if (action === "leaderboard" || action === "getLeaderboard")');
const leaderboardEnd = edge.indexOf('if (action === "presenceHeartbeat")', leaderboardStart);
assert.ok(leaderboardStart >= 0 && leaderboardEnd > leaderboardStart, 'Expected leaderboard Supabase dispatch.');
assert.match(edge.slice(leaderboardStart, leaderboardEnd), /mat_get_leaderboard/,
  'All leaderboard periods must read new data from Supabase.');
assert.match(feedback, /window\.MED_SUPABASE_API_URL/,
  'Site likes must use the Supabase endpoint directly.');
assert.match(feedback, /action: 'siteLikes'/,
  'Site like reads must use the Supabase action.');
assert.match(feedback, /action: 'setSiteLike'/,
  'Site like writes must use the Supabase action.');

assert.match(friends, /const endpoint = String\(window\.MED_LEADERBOARD_API_URL/,
  'Friends actions must remain on the existing API until their migration is verified.');
assert.match(friends, /action: 'getPublicProfile'/,
  'Public profile details currently use the legacy API.');
for (const action of ['createGuest','registerUser','profile','progress','updateProfile','submitExam','friendConnections','sendFriendRequest','getPublicProfile']) {
  assert.ok(gas.includes("case '" + action + "'"), 'Legacy dispatcher compatibility action missing: ' + action);
}

assert.ok(!config.includes('medical-admission-api'), 'Do not route through the unreviewed Worker proxy.');
console.log('MAT API routing guard passed: all new website runtime requests use Supabase; Apps Script is not a runtime dependency.');
