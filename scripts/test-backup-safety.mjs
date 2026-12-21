import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const backup = await readFile(new URL('./backup-supabase.sh', import.meta.url), 'utf8');
const artifactBackup = await readFile(new URL('./backup-supabase-artifact.sh', import.meta.url), 'utf8');
const restore = await readFile(new URL('./restore-supabase-backup.sh', import.meta.url), 'utf8');
const workflow = await readFile(new URL('../.github/workflows/backup-supabase.yml', import.meta.url), 'utf8');
const artifactWorkflow = await readFile(new URL('../.github/workflows/backup-supabase-artifact.yml', import.meta.url), 'utf8');
const mirror = await readFile(new URL('../apps-script/Supabase_Drive_Mirror.gs', import.meta.url), 'utf8');
const legacyDriveSync = await readFile(new URL('../apps-script/Drive_Supabase_Sync.gs', import.meta.url), 'utf8');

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

const shellCheck = spawnSync('bash', ['-n', new URL('./backup-supabase-artifact.sh', import.meta.url).pathname], { encoding: 'utf8' });
assert.equal(shellCheck.status, 0, 'Free backup script must pass bash -n: ' + (shellCheck.stderr || ''));

assert.match(artifactBackup, /--schema=public/);
assert.match(artifactBackup, /pooler\\.supabase\\.com/);
assert.match(artifactBackup, /postgres\\.<project-ref>/);
assert.match(artifactBackup, /--cipher-algo AES256/);
assert.match(artifactBackup, /temporary local PostgreSQL 17 container/);
assert.match(artifactBackup, /--exit-on-error --single-transaction/);
assert.match(artifactBackup, /25000000/);
assert.doesNotMatch(artifactBackup, /aws s3|r2\.cloudflarestorage\.com/i);
assert.match(artifactWorkflow, /schedule:/);
assert.match(artifactWorkflow, /retention-days: 7/);
assert.match(artifactWorkflow, /upload-artifact@v4/);
assert.match(artifactWorkflow, /SUPABASE_DB_URL/);
assert.match(artifactWorkflow, /MAT_BACKUP_ENCRYPTION_KEY/);
assert.match(artifactWorkflow, /no R2, no paid service/i);

assert.match(mirror, /Supabase -> Google Sheets/);
assert.match(mirror, /mat_students/);
assert.match(mirror, /mat_admin_members/);
assert.match(mirror, /mat_admin_audit/);
assert.match(mirror, /mat_premium_name_access/);
assert.doesNotMatch(mirror, /mat_exam_attempts|mat_reward_ledger|mat_promo_redemptions|guest_token_hash/);
assert.match(mirror, /triggersInstalled: 0/);
assert.match(legacyDriveSync, /MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED/);

console.log('MAT backup and Drive-mirror safety tests passed.');
