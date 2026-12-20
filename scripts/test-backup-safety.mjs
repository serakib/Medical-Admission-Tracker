import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const backup = await readFile(new URL('./backup-supabase.sh', import.meta.url), 'utf8');
const restore = await readFile(new URL('./restore-supabase-backup.sh', import.meta.url), 'utf8');
const workflow = await readFile(new URL('../.github/workflows/backup-supabase.yml', import.meta.url), 'utf8');

assert.match(backup, /pg_dump .*--format=custom .*--schema=public/s);
assert.match(backup, /gpg .*--symmetric .*--cipher-algo AES256/s);
assert.match(backup, /aws s3 cp/);
assert.match(backup, /head-object/);
assert.match(restore, /pg_restore --list/);
assert.match(restore, /--exit-on-error --single-transaction/);
assert.doesNotMatch(restore, /pg_restore[^\n]*--clean/);
assert.doesNotMatch(restore, /DROP\s+(DATABASE|SCHEMA|TABLE)/i);
assert.match(workflow, /workflow_dispatch:/);
assert.doesNotMatch(workflow, /^\s+schedule:/m);
assert.match(workflow, /MAT_BACKUP_ENCRYPTION_KEY/);
assert.match(workflow, /MAT_R2_ACCESS_KEY_ID/);
assert.match(workflow, /MAT_R2_SECRET_ACCESS_KEY/);
console.log('Backup safety tests passed: encrypted public-schema dump, remote checksum verification, safe non-destructive restore and manual-only workflow until credentials are configured.');
