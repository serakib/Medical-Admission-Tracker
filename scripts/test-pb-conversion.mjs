import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [migration, followup, edge, adapter] = await Promise.all([
  readFile(new URL('../supabase/migrations/20261221053000_add_atomic_pb_conversion.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261221053600_preserve_consumed_pb_source_amount.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/functions/mat-api/index.ts', import.meta.url), 'utf8'),
  readFile(new URL('../js/integrations/global-league-system.js', import.meta.url), 'utf8')
]);

assert.match(migration, /lifecycle_status in \('PERMANENT','CONVERTED','REVOKED'\)/);
assert.match(migration, /converted_at is null or converted_at >= earned_at/);
assert.match(migration, /create or replace function public\.mat_process_matured_exam_pb_for_user/);
assert.match(migration, /create or replace function public\.mat_convert_pb/);
assert.match(migration, /pg_advisory_xact_lock\(hashtext\(p_user_id\)\)/);
assert.match(migration, /pb-manual-conversion:/);
assert.match(migration, /manualConversionHistory/);
assert.match(followup, /amount=case when v_new_amount=0 then v_entry\.amount else v_new_amount end/);
assert.match(migration, /promo PB is spent before other PB/);
assert.match(migration, /wallet provenance does not match its source ledger/);
assert.match(migration, /rank history compares|mat_rank_history/);
assert.match(migration, /grant execute on function public\.mat_convert_pb\(text,text,bigint,text\) to service_role/);
assert.doesNotMatch(migration, /drop table|truncate|delete from public\.mat_students/i);
assert.doesNotMatch(migration, /v_rank_after is distinct from v_entry\.user_id/);

const convertHandler = edge.slice(edge.indexOf('if (action === "convertPB")'), edge.indexOf('if (action === "getPublicProfile")'));
assert.ok(convertHandler.length > 0, 'Edge Function must expose convertPB.');
assert.match(convertHandler, /await authenticate\(payload\)/);
assert.match(convertHandler, /supabase\.rpc\("mat_convert_pb"/);
assert.match(convertHandler, /p_conversion_id: conversionId/);
assert.match(convertHandler, /publicProfile\(latest, true\)/);
assert.ok(edge.includes('apiVersion:'), 'Health response must expose the current API version.');
assert.match(edge, /supabase-atomic-pb-conversion/);

const adapterFunction = adapter.slice(adapter.indexOf('function getOrCreatePBConversionId'), adapter.indexOf('async function getPromoInfo'));
assert.match(adapterFunction, /localStorage\.setItem\(storageKey/);
assert.match(adapterFunction, /localStorage\.removeItem\(pending\.storageKey\)/);
assert.match(adapterFunction, /conversionId: pending\.conversionId/);
assert.match(adapter, /function createPBConversionId/);
assert.match(adapterFunction, /আগের PB conversion request/);
assert.match(adapterFunction, /HTTP 4\\d\\d/);

console.log('MAT atomic PB conversion safety and integration tests passed.');
