import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const backend = await readFile(new URL('../apps-script/Medical_Admission_Tracker_Backend.gs', import.meta.url), 'utf8');
const start = backend.indexOf('function matSupabaseConfig_()');
const end = backend.indexOf('function matSupabaseParseJson_', start);
assert.ok(start >= 0 && end > start, 'Supabase REST helper block must exist.');
const helper = backend.slice(start, end);
const shared = new Map();
const calls = [];
const ttlValues = [];
const cache = {
  get: key => shared.get(key) || null,
  put: (key, value, ttl) => { shared.set(key, value); ttlValues.push(ttl); },
  remove: key => shared.delete(key)
};
function createRuntime() {
  const source = 'var MAT_SUPABASE_CACHE_ = Object.create(null);\\n' + helper +
    '\\n;({ selectAll: matSupabaseSelectAll_, upsert: matSupabaseUpsert_ })';
  return runInNewContext(source, {
    CacheService: { getScriptCache: () => cache },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key =>
      key === 'MAT_DRIVE_SUPABASE_URL' ? 'https://example.supabase.co' :
      key === 'MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY' ? 'test-service-role-key-long-enough-for-tests-123456' : ''
    }) },
    UrlFetchApp: { fetch: (url, options) => {
      calls.push({ url, method: options.method });
      const body = options.method === 'post' ? [{ user_id: 'u1', value: 2 }] : [{ user_id: 'u1', value: 1 }];
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
    } }
  });
}
const first = createRuntime();
assert.equal(first.selectAll('mat_user_state')[0].value, 1);
assert.equal(calls.length, 1, 'First cache miss should make one Supabase request.');
const second = createRuntime();
assert.equal(second.selectAll('mat_user_state')[0].value, 1);
assert.equal(calls.length, 1, 'A new Apps Script execution must reuse the shared script cache.');
assert.deepEqual(ttlValues, [5], 'Shared operational snapshots must have a short five-second TTL.');
second.upsert('mat_user_state', { user_id: 'u1', value: 2 }, 'user_id', false);
assert.equal(calls.length, 2, 'The write should make one Supabase request.');
assert.equal(shared.size, 0, 'A successful write must invalidate the cross-execution table snapshot.');
const third = createRuntime();
assert.equal(third.selectAll('mat_user_state')[0].value, 1);
assert.equal(calls.length, 3, 'The next execution must re-fetch after write invalidation.');
assert.deepEqual(calls.map(call => call.method), ['get', 'post', 'get']);
console.log('Apps Script shared Supabase read-cache tests passed: cross-execution reuse, short TTL and write invalidation.');
