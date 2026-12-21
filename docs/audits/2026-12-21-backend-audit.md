# MAT backend audit — 21 December 2026

## Scope and source revisions

- Repository: `serakib/Medical-Admission-Tracker`
- Audited branch: `main`
- Audited repository commit before this report: `1ec143c2a4652d7a0efd9825287698e7bb067cc3`
- Supabase project: `fdxyuutghjhnwoyntbmi` (`ACTIVE_HEALTHY`, PostgreSQL 17.12)
- Deployed Edge Function: `mat-api`, version 10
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

The live `public` schema contains 21 MAT tables:

- `mat_students`, `mat_user_state`
- `mat_exam_attempts`, `mat_reward_ledger`, `mat_pb_entries`, `mat_rank_history`
- `mat_friend_connections`, `mat_activity_events`, `mat_user_presence`, `mat_site_likes`
- `mat_admin_members`, `mat_admin_audit`, `mat_premium_name_access`
- `mat_promo_configs`, `mat_member_promos`, `mat_promo_redemptions`
- `mat_guest_deletion_requests`, `mat_guest_deletion_audit`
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

### Referential-integrity blockers

The following existing rows currently have no matching `mat_students` profile:

- `mat_user_state`: 4
- `mat_exam_attempts`: 4
- `mat_reward_ledger`: 13
- `mat_activity_events.user_id`: 10
- `mat_friend_connections` (checked user side): 4

These are existing records and were not deleted. Foreign keys were not added because doing so without identity reconciliation could reject valid historical rows or break account cleanup. Resolve/import the identities first, then add and validate the appropriate foreign keys.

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

Supabase reports 14 applied migrations, while the repository currently contains only 8 migration SQL files. Six applied migrations are not represented as files in `supabase/migrations`. This means a clean project cannot yet reproduce the live schema from repository migrations alone. Recover the missing migration definitions or create a reviewed baseline snapshot before calling the database foundation fully reproducible.

## 5. Additional legacy storage dependencies found

- `js/app.js` still reads and writes Firestore `students/{uid}` for profile data, including mobile and blood-group fields.
- The notification UI persists its full cross-device state in Firestore `studentActivityNotificationStates/{uid}`.
- Registered account deletion still calls the legacy `MED_LEADERBOARD_API_URL` directly and then deletes those Firestore documents.
- Firebase Auth is still used for identity and may remain. Firestore data storage is not yet fully migrated to Supabase.
- Apps Script still contains legacy spreadsheet accessors, time-based triggers, and Admin/promo configuration paths. The shared Medical API does not use Apps Script as a runtime fallback, but old Apps Script triggers/deployments must be audited and retired only after their Supabase replacements are verified.
- `MAT_driveSyncPreview/Now` currently implements Drive → Supabase for Students, Admin and Premium Name Access. The user's target is Supabase-authoritative with Supabase → Drive human-readable mirroring of only User Data, Admin Management Data and Golden Name/Subscriber data. The direction and sync semantics must be redesigned before enabling this bridge.
- Apps Script's current `matPromoConfigSheets_` still refers to Drive-backed `PromoGlobalSettings` and `PromoMemberSettings`; these are not yet proven to fit the final three-category Drive scope.

## 6. Backend action coverage

### Existing Supabase handlers

Health/capabilities, leaderboard, presence, likes, registered signup/login, Guest create/recovery, public and own profile, progress/history, profile update, account settings, Golden Name visibility, streak sync, exam submission, student search, friend lifecycle and profile notes.

### Known missing or incomplete Supabase workflows

- PB conversion/settlement. The current exam RPC still writes the legacy `mat_students.pb_entries` JSON and uses configurable `pb_settings`; it does not yet create corresponding `mat_pb_entries` ledger rows. This does not yet enforce the fixed user rule that exam PB converts after exactly two hours and all non-exam PB remains permanent end-to-end.
- Promo information, redemption, per-code/per-period limits and Admin promo configuration.
- Admin bootstrap, member management, Guest deletion review/audit and Premium/Golden Name access management.
- Registered account deletion and Guest deletion request/cancel/approval/scheduled execution.
- Complete notification feed, read/unread state, delete/archive state and cross-device synchronization. Friend-request event writes exist, but the current notification feature still has a local/Firestore synchronization path.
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
- Migrate Firestore profile and notification-state storage to Supabase, and remove the direct legacy account-deletion request path.
- Run authenticated registered/Guest integration tests and re-run all advisors after changes.

## 8. Next work

1. Keep this report as the baseline for Step 1.
2. Finish the reproducible database migration history and identity relationships.
3. Complete Step 3 handlers in small, testable feature groups, starting with PB conversion/settlement and account lifecycle.
4. Keep Drive outside runtime. Its eventual role is a human-readable mirror of only User Data, Admin Management Data and Golden Name/Subscriber data; Supabase remains authoritative.
5. No historical import, destructive cleanup, billing activation or paid service is performed without the user's explicit approval.
