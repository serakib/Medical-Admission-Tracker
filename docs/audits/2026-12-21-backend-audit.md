# MAT backend audit — 21 December 2026

## Scope and source revisions

- Repository: `serakib/Medical-Admission-Tracker`
- Audited branch: `main`
- Audited repository commit before this report: `1ec143c2a4652d7a0efd9825287698e7bb067cc3`
- Supabase project: `fdxyuutghjhnwoyntbmi` (`ACTIVE_HEALTHY`, PostgreSQL 17.12)
- Deployed Edge Function: `mat-api`, version 16
- Production site: https://medical-admission-tracker.pages.dev/

This is a read-only inventory except for the separately recorded default-privilege hardening migration. No application records were changed or deleted during the audit.

## 1. Runtime and service boundary

- Cloudflare Pages serves the production static website.
- The frontend's shared Medical API adapter points to the Supabase Edge Function.
- Apps Script is not a runtime fallback for the shared Medical API. Unsupported actions return `501 FEATURE_NOT_MIGRATED`.
- Firebase Auth remains the registered-account identity provider; Guest sessions use a hashed Guest token.
- The deployed Worker proxy is not configured as the production API route; the existing CORS/cache gap remains a reason not to route production through it.
- Static question-bank JSON and assets remain on Pages; they do not need to be moved into Postgres.

## 2. Supabase schema inventory

The live `public` schema contains 22 MAT tables:

- `mat_students`, `mat_user_state`
- `mat_exam_attempts`, `mat_reward_ledger`, `mat_pb_entries`, `mat_rank_history`
- `mat_friend_connections`, `mat_activity_events`, `mat_user_presence`, `mat_site_likes`
- `mat_admin_members`, `mat_admin_audit`, `mat_premium_name_access`
- `mat_promo_configs`, `mat_member_promos`, `mat_promo_redemptions`
- `mat_guest_deletion_requests`, `mat_guest_deletion_audit`, `mat_user_notification_states`, `mat_user_notification_states`
- `mat_idempotency_keys`, `mat_system_state`, `mat_leaderboard_snapshots`

Primary keys, unique constraints and validation checks exist across these tables. PB source lifecycle constraints require exam PB to have a two-hour conversion timestamp and non-exam PB to remain permanent.

### Current row counts (21 Dec 2026)

| Table | Rows |
|---|---:|
| mat_students | 1 |
| mat_user_state | 5 |
| mat_exam_attempts | 16 |
| mat_reward_ledger | 26 |
| mat_activity_events | 14 |
| mat_friend_connections | 4 |
| mat_site_likes | 6 |
| mat_promo_redemptions | 36 |
| mat_admin_members | 0 |
| mat_premium_name_access | 0 |

These counts are snapshots, not migration-completion evidence. No record values or personal information are reproduced here.

### Referential-integrity status

The following existing rows currently have no matching `mat_students` profile:

- `mat_user_state`: 4
- `mat_exam_attempts`: 4
- `mat_reward_ledger`: 13
- `mat_activity_events.user_id`: 10
- `mat_friend_connections` (checked user side): 4

These are existing records and were not deleted. A set of `NOT VALID` foreign keys now enforces that new/updated rows reference a real `mat_students` profile while deliberately preserving historical orphans. The constraints remain unvalidated until those identities are reconciled; then validate them.

### Duplicate state surfaces

Both `mat_students` and `mat_user_state` contain overlapping balances, rank, streak, PB and account-state fields. Current Edge Function handlers and leaderboard/exam RPCs primarily use `mat_students`, while `mat_user_state` still contains rows without matching profiles. Do not treat these two tables as reconciled or independently authoritative. A later migration must choose one canonical state model and reconcile existing records before retiring the duplicate.

## 3. Security findings and remediation

- RLS is enabled on all 21 MAT tables.
- No direct table policies exist. This is intentional for the current server-only access model: the live table grants show only `service_role` has table privileges; `anon` and `authenticated` have no MAT table grants.
- Privileged RPCs (`mat_submit_exam`, `mat_get_leaderboard`, Drive sync and monthly cleanup) are executable only by `service_role` and database owner roles. Publicly executable rank/level helper functions are pure calculations and do not access private records.
- Supabase's security advisor reports 21 informational `RLS enabled, no policy` findings. These are documented as server-only tables, not silently treated as unresolved public access.
- The audit found a default-privilege issue: new objects created by the `postgres` role in `public` would inherit table/sequence/function grants for `anon` and `authenticated`, despite existing MAT tables having explicit revocations. This has now been corrected.

### Applied database hardening

Migration `20261221042445_harden_public_schema_default_privileges` was applied successfully and committed to the repository. Migration `20261221042655_enforce_fixed_exam_pb_conversion_ledger` was also applied and committed. It changes only future default privileges for objects created by `postgres` in `public`:

- Future tables/sequences: revoke `PUBLIC`, `anon`, and `authenticated`; grant to `service_role`.
- Future functions: revoke default execute from `PUBLIC`, `anon`, and `authenticated`; grant execute to `service_role`.

Verification confirmed the defaults now contain only owner and `service_role`, and existing MAT table grants remain restricted to `service_role`. No existing rows or table definitions were changed by this migration.

## 4. Migration reproducibility gap

Supabase reports 23 applied migrations, while the repository contains 17 migration SQL files. Only 8 filenames exactly match applied migration versions; 8 repository migration filenames have timestamps that differ from Supabase history, 7 applied versions have no matching file, and one extra duplicate promo migration file (`20261221045000_add_atomic_promo_redemption.sql`) is not applied. Do not run `supabase db push` or attempt a clean-project rebuild until the migration history is reconciled. This means a clean project cannot yet reproduce the live schema from repository migrations alone. Recover the missing migration definitions or create a reviewed baseline snapshot before calling the database foundation fully reproducible.

## 5. Additional legacy storage dependencies found

- `js/app.js` still reads and writes Firestore `students/{uid}` for profile data, including mobile and blood-group fields.
- Cross-device notification state now persists in Supabase `mat_user_notification_states`; the old Firestore collection is no longer read or written by the current notification adapter.
- Registered account deletion now calls the Supabase Edge Function and a server-side cleanup RPC; the old Firestore profile document is best-effort legacy cleanup only.
- Firebase Auth is still used for identity and may remain. Firestore data storage is not yet fully migrated to Supabase.
- Apps Script still contains legacy spreadsheet accessors, time-based triggers, and Admin/promo configuration paths. The shared Medical API does not use Apps Script as a runtime fallback, but old Apps Script triggers/deployments must be audited and retired only after their Supabase replacements are verified.
- `MAT_driveSyncPreview/Now` currently implements Drive → Supabase for Students, Admin and Premium Name Access. The user's target is Supabase-authoritative with Supabase → Drive human-readable mirroring of only User Data, Admin Management Data and Golden Name/Subscriber data. The direction and sync semantics must be redesigned before enabling this bridge.
- Apps Script's current `matPromoConfigSheets_` still refers to Drive-backed `PromoGlobalSettings` and `PromoMemberSettings`; these are not yet proven to fit the final three-category Drive scope.

## 6. Backend action coverage

### Existing Supabase handlers

Health/capabilities, leaderboard, presence, likes, registered signup/login, Guest create/recovery, public and own profile, progress/history, profile update, account settings, Golden Name visibility, streak sync, exam submission, student search, friend lifecycle and profile notes.

### Known missing or incomplete Supabase workflows

- Manual conversion of permanent PB into XP/RP remains unsupported. Automatic exam PB settlement is implemented for new attempts: fixed two-hour maturity, normalized `mat_pb_entries` provenance, idempotent reward ledger and a one-minute `pg_cron` job. Promo PB redemption is now Supabase-backed and creates permanent `PROMO` PB ledger entries. Existing historical PB JSON has not been rewritten.
- Admin promo configuration, custom/member promo code administration and full Admin management workflows remain incomplete. Public daily/weekly promo info and member redemption are now Supabase-backed with an atomic PB ledger and per-user/per-period limits.
- Admin bootstrap, member management, Guest deletion review/audit and Premium/Golden Name access management.
- Admin review/approval/rejection workflows for Guest deletion remain incomplete. Guest self-request and cancellation are now Supabase-backed with a 72-hour grace period and a 15-minute scheduled cleanup job.
- Notification state storage now syncs through Supabase for signed-in users, with local browser fallback. A complete server-side notification feed and full read/archive/delete cross-device conflict reconciliation still need end-to-end verification.
- Scheduled PB conversion, weekly/monthly rank review and other legacy maintenance jobs.
- Real authenticated end-to-end parity tests for registered and Guest identities.

The frontend currently calls several of these actions, but the Edge Function returns `501 FEATURE_NOT_MIGRATED`. Do not report them as complete until handler, authorization, data model, frontend and regression tests all exist.

## 7. Database foundation status

Completed/verified:
- 21-table operational schema exists.
- RLS enabled on all MAT tables.
- Existing table grants are server-only.
- Unique/check constraints and core exam/leaderboard RPCs exist.
- Default privileges for future `postgres`-owned public objects are hardened and verified.
- No destructive migration or data cleanup was performed during this audit.

Still required before Step 2 can be called fully complete:
- Recover the six missing migration SQL definitions or establish a reviewed baseline.
- Reconcile the orphaned identity/state rows without losing history.
- Resolve the overlapping `mat_students` / `mat_user_state` authority model.
- Add/validate appropriate foreign keys after reconciliation.
- Manual permanent-PB conversion remains to be migrated; automatic exam PB conversion is implemented and transaction-tested.
- Complete the remaining one-time legacy Firestore profile import and remove Firestore read/cleanup dependencies after migration verification.
- Run authenticated registered/Guest integration tests and re-run all advisors after changes.

## 8. Next work

1. Keep this report as the baseline for Step 1.
2. Finish the reproducible database migration history and identity relationships.
3. Complete Step 3 handlers in small, testable feature groups, starting with PB conversion/settlement and account lifecycle.
4. Keep Drive outside runtime. Its eventual role is a human-readable mirror of only User Data, Admin Management Data and Golden Name/Subscriber data; Supabase remains authoritative.
5. No historical import, destructive cleanup, billing activation or paid service is performed without the user's explicit approval.


## Latest verification update — 21 December 2026

- Current `mat-api` is deployed as function version 15 and health returns HTTP 200 with database `ok`.
- `mat_user_notification_states` is the Supabase store for signed-in users' cross-device notification state. The table has RLS enabled, no browser-role table grants and currently contains 0 rows (no real authenticated sync has yet been verified).
- `mat_students.mobile` and `mat_students.blood_group` now store private contact fields; the Edge Function returns them only in owner/private profile responses, not public profile responses.
- New registered profile writes go to Supabase. A one-time read-only Firestore compatibility import copies missing legacy profile fields to Supabase; new profile writes do not mirror back to Firestore.
- Registered account deletion now uses a recent Firebase reauthentication token and a server-side Supabase cleanup RPC. A transaction-scoped fixture test verified deletion of profile, notification state, friend link, activity event, idempotency record and site-like identity; all fixture changes were rolled back.
- Guest self-deletion request/cancel is Supabase-backed with a 72-hour cancellation window. A 15-minute cron job processes due Guest deletions. A transaction-scoped fixture verified cleanup; all fixture changes were rolled back.
- Cron inventory: monthly activity cleanup (`0 0 1 * *`), exam PB settlement (`* * * * *`), Guest deletion cleanup (`*/15 * * * *`).
- Security advisor now shows 22 informational RLS/no-policy findings; all 22 MAT tables have RLS enabled, and direct `anon`/`authenticated` table grants remain zero. The service role has the required grants. Performance advisor shows 11 informational unused-index findings; no indexes were dropped before load testing.
- API authentication endpoints were checked without credentials and correctly rejected access. Real registered/Guest authenticated browser flows remain unverified.


## Referential integrity update — 21 December 2026

A migration now adds 22 user/profile foreign-key relationships with `NOT VALID`, plus supporting indexes; the live database reports 23 unvalidated MAT foreign keys in total (including a pre-existing relationship). This preserves the existing orphan rows but rejects new writes that reference nonexistent users. A transaction test verified that deleting a test profile cascades to its notification state, and a separate orphan insert was rejected with PostgreSQL FK error 23503. The existing historical orphan counts remain: `mat_user_state` 4, `mat_exam_attempts` 4, `mat_reward_ledger` 13, `mat_activity_events` 10, `mat_friend_connections` 4, `mat_promo_redemptions` 6, and `mat_guest_deletion_requests` 20. No historical row was deleted or rewritten.

## Migration history reconciliation requirement

The repository currently has 15 SQL migration files but Supabase has 22 applied versions. Exact matches are only 7; 8 repository filenames use different version timestamps from the live history, and 7 applied versions have no matching file. The mismatch includes the two December 18 legacy migration names and several December 21 additions. This is a deployment/reproducibility blocker: do not run Supabase CLI migration push/reset or recreate a clean project from these files until the exact version mapping is repaired. The live database is working; this is a repository migration-history problem, not evidence that current production tables are missing.


## Promo redemption update — 21 December 2026

- Public daily/weekly promo information now comes from the Supabase Edge Function. Visitor requests return only public code/reward information.
- Member promo redemption now calls the Supabase API and an atomic SQL RPC. The RPC enforces per-user/per-code/per-period limits under a database lock, updates the PB wallet, writes a permanent `PROMO` PB entry and reward-ledger record, and uses an idempotent redemption key.
- A transaction-scoped test redeemed a fixture promo, verified PB/promoPB balances and permanent ledger records, and rolled back all fixture rows.
- The browser promo UI routes public promo information and member redemption through Supabase. Admin promo configuration and Admin member overrides still use legacy actions and remain to be migrated.
- Live `mat-api` version 16 returns HTTP 200; public promo info returns HTTP 200; unauthenticated redemption is rejected.


## Migration filename reconciliation note

Current repository files include the correct applied promo migration `20261221043904_add_atomic_promo_redemption.sql` plus an extra duplicate `20261221045000_add_atomic_promo_redemption.sql` that is not applied. Several other files have timestamps different from the applied Supabase migration versions. Do not run CLI migration push until the duplicate/mismatched files are renamed or removed and the seven missing applied versions are recovered. No migration file was deleted in this pass.


## Recheck after owner-mirror and free-backup work — 21 December 2026

### Live database snapshot

A fresh read-only query returned 22 MAT tables, RLS enabled on every MAT table, zero direct table grants to `anon` or `authenticated`, 23 unvalidated foreign keys, and a 13 MB database. Current selected row counts: `mat_students` 1, `mat_user_state` 5, `mat_exam_attempts` 16, `mat_reward_ledger` 27, `mat_activity_events` 14, `mat_friend_connections` 4, `mat_site_likes` 6, `mat_promo_redemptions` 37, `mat_admin_members` 0, `mat_admin_audit` 0, `mat_premium_name_access` 0. These counts are a snapshot only; operational rows without profile identity remain unresolved and were not deleted.

Active Supabase scheduled jobs are currently limited to monthly activity cleanup, matured exam-PB settlement every minute, and due Guest deletion every 15 minutes. Legacy notification and weekly/monthly rank processing still require migration and verification before old Apps Script triggers can be retired.

### Owner Drive mirror

A new manual-only Apps Script exporter has been added at `apps-script/Supabase_Drive_Mirror.gs`. It exports only User Data profile fields, Admin Management membership/audit, and Golden Name access from Supabase to a private owner workbook. It excludes operational balances, exam history, rewards, tokens, Friends, Likes, notifications and Promo redemption/configuration. No trigger is installed and no website request calls it.

The reverse Drive → Supabase importer is now disabled by default and requires the explicit Script Property `MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED=YES` before a historical import can run. No Drive workbook or row was deleted. The owner must install the mirror script in Apps Script, create the workbook, review the read-only preview and run the manual sync; until then, the mirror is not populated or verified.

### Free encrypted database backup

A second backup path has been added: `.github/workflows/backup-supabase-artifact.yml` and `scripts/backup-supabase-artifact.sh`. It is scheduled daily at 08:00 Bangladesh time and can also be run manually. It creates a public-schema PostgreSQL custom dump, encrypts it with OpenPGP AES256 before upload, caps the encrypted archive at 25 MB, verifies decryption, and performs a restore drill in a temporary PostgreSQL 17 container. The encrypted artifact is retained for 7 days. The workflow uses only GitHub Actions and requires repository secrets `SUPABASE_DB_URL` and `MAT_BACKUP_ENCRYPTION_KEY`; if either is missing, the run skips backup creation with a warning.

This is not yet an operational backup until the two secrets are configured and at least one workflow run uploads an artifact with a passing restore drill. R2 remains disabled; no card, PayPal authorization or paid service was activated. GitHub Free currently includes 500 MB Actions artifact storage; the 25 MB per-backup cap and 7-day retention limit storage exposure, but other repository artifacts share that allowance.

### Remaining cutover/recovery blockers

- Migration reproducibility is still blocked: 23 applied migrations vs 17 repository SQL files; 8 filename mismatches, 7 applied versions missing from the repository, and one extra unapplied duplicate Promo migration. Do not run Supabase CLI migration push/reset until reconciled.
- The owner Drive mirror is not yet installed or populated.
- Admin Management/Promo Admin workflows and Golden Name administration still need full Supabase API handler coverage and real-account tests.
- Legacy Apps Script notification and weekly/monthly rank triggers are not yet safe to retire.
- There is no second active MAT database or live database failover. Cloudflare Pages and the PWA can continue serving cached/static study content during an API outage, but authenticated writes still depend on the primary Supabase database. Encrypted backups provide disaster recovery, not active-active failover.
- No authenticated real Registered/Guest end-to-end test was performed during this recheck.
