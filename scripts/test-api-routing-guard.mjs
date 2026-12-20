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

assert.match(config, /window\.MED_LEADERBOARD_API_URL\s*=\s*'https:\/\/script\.google\.com\/macros\//,
  'The legacy API URL remains configured for actions not yet migrated.');
assert.match(config, /window\.MED_SUPABASE_API_URL\s*=\s*'https:\/\/[^']+\/functions\/v1\/mat-api'/,
  'The Supabase Edge Function URL must remain configured.');

assert.match(adapter, /var useSupabaseLeaderboard\s*=\s*\(actionName === 'leaderboard' \|\| actionName === 'getleaderboard'\)/,
  'Leaderboard requests must use the bounded Supabase Edge Function gateway.');
assert.match(adapter, /one-time import is verified; otherwise Supabase returns empty rows|canonical legacy Students source with a bounded timeout and circuit breaker/,
  'The temporary canonical-source fallback must document its removal condition.');
assert.match(adapter, /useSupabaseApi \? 12000 : 25000/,
  'Gateway requests must have a bounded client timeout.');
assert.match(adapter, /var useSupabasePresence\s*=\s*actionName === 'presenceheartbeat';/,
  'Presence heartbeat must use the direct Supabase route.');
assert.match(adapter, /var useSupabaseApi\s*=\s*useSupabaseLeaderboard \|\| useSupabasePresence;/,
  'The common API selector must not silently expand to unverified actions.');
assert.match(adapter, /var endpoint = useSupabaseApi\s*\?\s*String\(window\.MED_SUPABASE_API_URL/,
  'Only the explicitly selected actions may use the Supabase endpoint.');
assert.match(adapter, /: API_URL\(\);/,
  'All other shared adapter actions must continue using the compatibility API.');

assert.match(feedback, /window\.MED_SUPABASE_API_URL/,
  'Site likes must use the Supabase endpoint directly.');
assert.match(feedback, /action: 'siteLikes'/,
  'Site like reads must use the Supabase action.');
assert.match(feedback, /action: 'setSiteLike'/,
  'Site like writes must use the Supabase action.');

assert.match(edge, /const LEGACY_REQUEST_TIMEOUT_MS = 6500;/,
  'The legacy gateway timeout must stay bounded below the browser timeout.');
const leaderboardStart = edge.indexOf('if (action === "leaderboard" || action === "getLeaderboard")');
const leaderboardEnd = edge.indexOf('if (action === "presenceHeartbeat")', leaderboardStart);
assert.ok(leaderboardStart >= 0 && leaderboardEnd > leaderboardStart, 'Expected leaderboard gateway dispatch.');
const leaderboardDispatch = edge.slice(leaderboardStart, leaderboardEnd);
assert.match(leaderboardDispatch, /legacyFallback\(request,payload,action\)/,
  'All leaderboard periods must use the canonical source through the gateway until import verification.');
assert.doesNotMatch(leaderboardDispatch, /mat_get_leaderboard/,
  'Do not read the empty Supabase student mirror for leaderboard results.');
const fallbackMarker = edge.indexOf('// Keep not-yet-migrated features working against their existing authoritative API.');
assert.ok(fallbackMarker > 0, 'Expected compatibility fallback boundary in Edge Function.');
const edgeDispatch = edge.slice(0, fallbackMarker);
for (const action of ['leaderboard','presenceHeartbeat','siteLikes','setSiteLike','registerUser','createGuest','profile','progress','updateProfile','submitExam']) {
  assert.ok(edgeDispatch.includes('"' + action + '"'),
    'Edge Function handler missing before compatibility fallback: ' + action);
}
assert.match(friends, /const endpoint = String\(window\.MED_LEADERBOARD_API_URL/,
  'Friends actions must remain on the existing API until their migration is verified.');
assert.match(friends, /action: 'getPublicProfile'/,
  'Public profile details currently use the legacy API.');
for (const action of ['createGuest','registerUser','profile','progress','updateProfile','submitExam','friendConnections','sendFriendRequest','getPublicProfile']) {
  assert.ok(gas.includes("case '" + action + "'"), 'Legacy dispatcher compatibility action missing: ' + action);
}

assert.ok(!config.includes('medical-admission-api'), 'Do not route through the unreviewed Worker proxy.');
console.log('MAT API routing guard passed: verified direct Supabase routes remain bounded; Friends and identity/profile/exam workflows retain the legacy path until data and parity gates pass.');
