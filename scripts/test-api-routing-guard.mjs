import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [config, adapter, edge, friends, feedback] = await Promise.all([
  read('js/config/leaderboard-config.js'),
  read('js/integrations/global-league-system.js'),
  read('supabase/functions/mat-api/index.ts'),
  read('js/integrations/leaderboard-experience.js'),
  read('js/features/site-feedback.js')
]);

assert.match(config, /window\\.MED_LEADERBOARD_API_URL\\s*=\\s*'https:\\/\\/[^']+\\/functions\\/v1\\/mat-api'/,
  'The compatibility endpoint alias must point to Supabase.');
assert.match(config, /window\\.MED_SUPABASE_API_URL\\s*=\\s*'https:\\/\\/[^']+\\/functions\\/v1\\/mat-api'/,
  'The Supabase Edge Function URL must be configured.');
assert.doesNotMatch(config, /script\\.google\\.com/,
  'Apps Script must not be configured as a website runtime endpoint.');
assert.match(adapter, /var useSupabaseApi\\s*=\\s*true;/,
  'All shared adapter actions must route through Supabase.');
assert.match(adapter, /var requestTimeoutMs = 12000;/,
  'Supabase requests must have a bounded client timeout.');
assert.match(friends, /window\\.MED_SUPABASE_API_URL/,
  'Friends and public profile actions must use Supabase.');
assert.match(friends, /action: 'friendConnections'/,
  'Friends connection reads must use the gateway.');
assert.match(friends, /action: 'getPublicProfile'/,
  'Public profile details must use the gateway.');
assert.match(feedback, /window\\.MED_SUPABASE_API_URL/,
  'Site likes must use Supabase directly.');
assert.doesNotMatch(edge, /script\\.google\\.com|legacyFallback|fetchLegacy|LEGACY_API/,
  'The Edge Function must not proxy website traffic to Apps Script.');
assert.match(edge, /FEATURE_NOT_MIGRATED/,
  'Unsupported features must fail fast rather than blocking on Apps Script.');
const requiredActions = [
  'leaderboard','presenceHeartbeat','siteLikes','setSiteLike','registerUser','createGuest',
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
