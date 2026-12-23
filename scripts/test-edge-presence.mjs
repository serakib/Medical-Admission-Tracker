import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8');
const frontend = await readFile(new URL('../js/integrations/global-league-system.js', import.meta.url), 'utf8');
const start = source.indexOf('async function resolvePresenceIdentity');
const end = source.indexOf('\nasync function resolveSiteLikeIdentity', start);
assert.ok(start >= 0 && end > start, 'Direct Supabase presence handlers must exist.');
const helpers = source.slice(start, end).replaceAll(': Record<string, unknown>', '');
const writes = [];
class Query {
  constructor(table) { this.table = table; this.filters = {}; this.write = null; this.operation = ''; }
  select() { return this; }
  eq(key, value) { this.filters[key] = value; return this; }
  maybeSingle() {
    const userId = this.filters.user_id;
    const accountType = userId === 'firebase-user-1' ? 'REGISTERED' : 'VISITOR';
    return Promise.resolve({ data: this.table === 'mat_students' ? { user_id:userId,account_type:accountType } : null, error:null });
  }
  upsert(row) { this.operation='upsert'; this.write=row; writes.push({table:this.table,operation:this.operation,filters:this.filters,write:this.write}); return Promise.resolve({error:null}); }
  update(row) { this.operation='update'; this.write=row; return this; }
  then(resolve,reject) {
    writes.push({table:this.table,operation:this.operation,filters:this.filters,write:this.write});
    return Promise.resolve({error:null}).then(resolve,reject);
  }
}
const supabase = { from: table => new Query(table) };
const jwtVerify = async token => ({ payload:{sub:token==='unregistered-token'?'firebase-user-2':'firebase-user-1'} });
const { resolvePresenceIdentity,recordPresenceHeartbeat } = new Function(
  'supabase','jwtVerify','firebaseJwks','PROJECT_ID',
  helpers+'\nreturn {resolvePresenceIdentity,recordPresenceHeartbeat};'
)(supabase,jwtVerify,{},'medical-admission-pro');

await assert.rejects(() => resolvePresenceIdentity({}),/Registered account sign-in is required/);
await assert.rejects(() => resolvePresenceIdentity({idToken:'unregistered-token'}),/Registered profile not found/);
assert.equal(await resolvePresenceIdentity({idToken:'valid-firebase-token'}),'firebase-user-1');
const result = await recordPresenceHeartbeat({idToken:'valid-firebase-token'});
assert.equal(result.success,true);
assert.equal(result.userId,'firebase-user-1');
assert.equal(result.online,true);
assert.ok(Date.parse(result.lastActiveAt)>0);
assert.ok(writes.some(w=>w.table==='mat_user_presence'&&w.operation==='upsert'&&w.write.expires_at),
  'Heartbeat must upsert a bounded presence lease in Supabase.');
assert.ok(writes.some(w=>w.table==='mat_students'&&w.operation==='update'&&w.filters.user_id==='firebase-user-1'),
  'Heartbeat must update the operational last-seen timestamp.');
assert.ok(source.includes('if (action === "presenceHeartbeat")'),
  'Presence heartbeat must be handled directly by the Supabase-only gateway.');
assert.ok(frontend.includes('var useSupabaseApi = true;'),
  'All core API actions including presence must use the Supabase endpoint.');
assert.ok(frontend.includes('var endpoint = useSupabaseApi'),
  'Presence must use the common Supabase endpoint.');
console.log('Supabase presence regression tests passed: registered identity, expiring presence lease, canonical student last-seen update, direct Edge route and frontend routing.');
