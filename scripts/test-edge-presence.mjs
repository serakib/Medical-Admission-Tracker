import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8');
const frontend = await readFile(new URL('../js/integrations/global-league-system.js', import.meta.url), 'utf8');
const start = source.indexOf('async function resolvePresenceIdentity');
const end = source.indexOf('\nasync function resolveSiteLikeIdentity', start);
assert.ok(start >= 0 && end > start, 'Direct Supabase presence handlers must exist.');
const helpers = source.slice(start, end).replaceAll(': Record<string, unknown>', '');
const guestHash = createHash('sha256').update('guest-token').digest('hex');
const guestState = { user_id: 'guest_123' };
const writes = [];
class Query {
  constructor(table) { this.table = table; this.filters = {}; this.write = null; this.operation = ''; }
  select() { return this; }
  eq(key, value) { this.filters[key] = value; return this; }
  maybeSingle() {
    return Promise.resolve({ data: this.table === 'mat_user_state' && this.filters.guest_token_hash === guestHash ? guestState : null, error: null });
  }
  upsert(row) { this.operation = 'upsert'; this.write = row; writes.push({ table: this.table, operation: this.operation, filters: this.filters, write: this.write }); return Promise.resolve({ error: null }); }
  update(row) { this.operation = 'update'; this.write = row; return this; }
  then(resolve, reject) {
    writes.push({ table: this.table, operation: this.operation, filters: this.filters, write: this.write });
    return Promise.resolve({ error: null }).then(resolve, reject);
  }
}
const supabase = { from: table => new Query(table) };
const sha256 = async value => createHash('sha256').update(value).digest('hex');
const jwtVerify = async () => ({ payload: { sub: 'firebase-user-1' } });
const { resolvePresenceIdentity, recordPresenceHeartbeat } = new Function(
  'supabase', 'sha256', 'jwtVerify', 'firebaseJwks', 'PROJECT_ID',
  helpers + '\nreturn { resolvePresenceIdentity, recordPresenceHeartbeat };'
)(supabase, sha256, jwtVerify, {}, 'medical-admission-pro');

assert.equal(await resolvePresenceIdentity({ guestToken: 'guest-token' }), 'guest_123');
assert.equal(await resolvePresenceIdentity({ idToken: 'valid-firebase-token' }), 'firebase-user-1');
const result = await recordPresenceHeartbeat({ idToken: 'valid-firebase-token' });
assert.equal(result.success, true);
assert.equal(result.userId, 'firebase-user-1');
assert.equal(result.online, true);
assert.ok(Date.parse(result.lastActiveAt) > 0);
assert.ok(writes.some(w => w.table === 'mat_user_presence' && w.operation === 'upsert' && w.write.expires_at),
  'Heartbeat must upsert a bounded presence lease in Supabase.');
assert.ok(writes.some(w => w.table === 'mat_user_state' && w.operation === 'update' && w.filters.user_id === 'firebase-user-1'),
  'Heartbeat must update the operational last-seen timestamp.');
assert.ok(source.includes('if (action === "presenceHeartbeat")') &&
  source.indexOf('if (action === "presenceHeartbeat")') < source.indexOf('// Keep not-yet-migrated features working against their existing authoritative API.'),
  'Presence heartbeat must be routed before the legacy fallback.');
assert.ok(frontend.includes("var useSupabasePresence = actionName === 'presenceheartbeat';"),
  'Presence heartbeat must select the Supabase endpoint in the frontend.');
assert.ok(frontend.includes('var endpoint = useSupabaseApi'),
  'Presence must use the common Supabase endpoint selection.');
console.log('Supabase presence regression tests passed: Firebase/guest auth, expiring presence lease, operational last-seen update, direct Edge route and frontend routing.');
