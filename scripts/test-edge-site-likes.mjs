import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8');
const start = source.indexOf('async function resolveSiteLikeIdentity');
const end = source.indexOf('\nfunction publicProfile', start);
assert.ok(start >= 0 && end > start, 'Supabase site-like handlers must exist.');
const helpers = source.slice(start, end).replaceAll(': Record<string, unknown>', '');
const rows = new Map();
const guests = new Map();
class Query {
  constructor(table) { this.table = table; this.filters = {}; this.options = {}; this.write = null; }
  select(columns, options = {}) { this.columns = columns; this.options = options; return this; }
  eq(key, value) { this.filters[key] = value; return this; }
  maybeSingle() { return Promise.resolve(this.resolveSingle()); }
  upsert(row) { this.write = row; return Promise.resolve(this.resolveWrite()); }
  resolveSingle() {
    if (this.table === 'mat_students') return { data: guests.get(this.filters.guest_token_hash) || null, error: null };
    const row = rows.get(this.filters.visitor_hash);
    return { data: row ? { liked: row.liked, created_at: row.created_at } : null, error: null };
  }
  resolveWrite() {
    const prior = rows.get(this.write.visitor_hash);
    rows.set(this.write.visitor_hash, { ...this.write, created_at: prior?.created_at || this.write.created_at });
    return { error: null };
  }
  then(resolve, reject) {
    if (this.options.count === 'exact' && this.options.head) {
      const count = [...rows.values()].filter(row => row.liked === true).length;
      return Promise.resolve({ count, error: null }).then(resolve, reject);
    }
    return Promise.resolve(this.resolveSingle()).then(resolve, reject);
  }
}
const supabase = { from: table => new Query(table) };
const sha256 = async value => createHash('sha256').update(value).digest('hex');
guests.set(await sha256('guest-token'), { user_id: 'guest_123' });
const jwtVerify = async () => ({ payload: { sub: 'firebase-user-1' } });
const { resolveSiteLikeIdentity, getSiteLikes, setSiteLike } = new Function(
  'supabase', 'sha256', 'jwtVerify', 'firebaseJwks', 'PROJECT_ID',
  helpers + '\nreturn { resolveSiteLikeIdentity, getSiteLikes, setSiteLike };'
)(supabase, sha256, jwtVerify, {}, 'medical-admission-pro');

const visitorId = '00000000-0000-4000-8000-000000000001';
const visitorHash = await resolveSiteLikeIdentity({ visitorId });
assert.equal(visitorHash, await sha256(visitorId), 'Visitor identity hash must match the legacy hash contract.');
const registeredHash = await resolveSiteLikeIdentity({ idToken: 'valid-firebase-token' });
assert.equal(registeredHash, await sha256('account:REGISTERED:firebase-user-1'), 'Registered identity hash must match the legacy contract.');
const guestHash = await resolveSiteLikeIdentity({ guestToken: 'guest-token' });
assert.equal(guestHash, await sha256('account:GUEST:guest_123'), 'Guest identity must resolve through the new canonical mat_students profile.');

const first = await setSiteLike({ visitorId, liked: true });
assert.equal(first.success, true);
assert.equal(first.count, 1);
assert.equal(first.liked, true);
const snapshot = await getSiteLikes({ visitorId });
assert.equal(snapshot.count, 1);
assert.equal(snapshot.liked, true);
const unlike = await setSiteLike({ visitorId, liked: false });
assert.equal(unlike.count, 0);
assert.equal(unlike.liked, false);
assert.equal(rows.size, 1, 'Unlike should retain the identity row and preserve its unique key.');
assert.ok(source.includes('if (action === "siteLikes")') && source.includes('if (action === "setSiteLike")'),
  'Both actions must be handled directly by the Supabase-only gateway.');
console.log('Supabase site-like regression tests passed: visitor, Firebase and guest identity; like/unlike; global count; legacy hash compatibility.');
