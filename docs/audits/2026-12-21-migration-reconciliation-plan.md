# Supabase migration reconciliation plan — 21 December 2026

## Scope and safety

This is a read-only reconciliation record for project `fdxyuutghjhnwoyntbmi` and repository `serakib/Medical-Admission-Tracker`.

- Production migration push/reset was **not** run.
- No migration history row, schema object, application data, or orphan row was changed.
- This document distinguishes exact filename/version matches from likely content-equivalent timestamp/name drift. A semantic match is not permission to mark a migration applied or rewrite history.
- The 17 repository migration paths include one duplicate promo migration. There are 23 applied migration history rows.

## Observed history

Applied versions returned by Supabase:

| Applied version | Applied name | Repository correspondence | Classification |
|---|---|---|---|
| 20261215213132 | initial_scalable_backend_schema | Not present in current migration directory | Missing source |
| 20261215213202 | service_role_sequence_access_and_fk_indexes | Not present in current migration directory | Missing source |
| 20261215213251 | atomic_idempotent_exam_reward_rpc | Not present in current migration directory | Missing source |
| 20261215213313 | correct_rank_threshold_calculation | Not present in current migration directory | Missing source |
| 20261215213512 | server_side_leaderboard_aggregation | Not present in current migration directory | Missing source |
| 20261215213535 | harden_helper_function_search_paths | Not present in current migration directory | Missing source |
| 20261218093424 | monthly_activity_events_cleanup | `20261218000000_monthly_activity_events_cleanup.sql` | Timestamp drift; verify SQL equivalence |
| 20261218094022 | decouple_user_data_from_drive_students_sheet | `20261218000100_decouple_supabase_records_from_students_sheet.sql` | Timestamp/name drift; verify SQL equivalence |
| 20261218095038 | complete_operational_data_schema | `20261218095038_complete_operational_data_schema.sql` | Exact filename/version |
| 20261218095241 | enforce_exam_pb_two_hour_conversion | `20261218095241_enforce_exam_pb_two_hour_conversion.sql` | Exact filename/version |
| 20261218095324 | complete_state_and_promo_constraints | `20261218095324_complete_state_and_promo_constraints.sql` | Exact filename/version |
| 20261218100935 | drive_access_snapshot_sync | `20261218100935_drive_access_snapshot_sync.sql` | Exact filename/version |
| 20261218101023 | drive_profile_sync_rpc | `20261218101023_drive_profile_sync_rpc.sql` | Exact filename/version |
| 20261221042445 | harden_public_schema_default_privileges | `20261221042445_harden_public_schema_default_privileges.sql` | Exact filename/version |
| 20261221042655 | enforce_fixed_exam_pb_conversion_ledger | `20261221042655_enforce_fixed_exam_pb_conversion_ledger.sql` | Exact filename/version |
| 20261221042926 | add_supabase_notification_state_store | `20261221043000_add_supabase_notification_state_store.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043108 | add_private_profile_contact_fields | `20261221043200_add_private_profile_contact_fields.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043247 | add_registered_account_deletion_rpc | No corresponding source file found | Missing source |
| 20261221043301 | complete_registered_account_deletion_cleanup | `20261221043600_complete_registered_account_deletion_cleanup.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043336 | fix_account_deletion_hash_schema | `20261221043700_fix_account_deletion_hash_schema.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043404 | schedule_guest_account_deletion | `20261221044000_schedule_guest_account_deletion.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043650 | enforce_new_user_relations_not_valid | `20261221044500_enforce_new_user_relations_not_valid.sql` | Timestamp drift; verify SQL equivalence |
| 20261221043904 | add_atomic_promo_redemption | `20261221043904_add_atomic_promo_redemption.sql` | Exact filename/version |

## Counts

- Applied migration rows: **23**
- Current repository SQL files: **17**
- Exact filename/version matches: **8**
- Applied rows with likely renamed/timestamp-drifted repository candidates: **8**
- Applied rows with no source file in the current repository: **7**
- Extra repository file: **1** — `20261221045000_add_atomic_promo_redemption.sql`, whose contents were verified byte-for-byte identical to the applied-version candidate `20261221043904_add_atomic_promo_redemption.sql`; the 45000 version is not present in applied history.

## Safe next reconciliation procedure

1. Recover the six early migration source files from an authoritative backup, prior repository commit, local developer checkout, or Supabase migration artifact. Do not synthesize historical SQL from the current schema.
2. Recover the original `20261221043247_add_registered_account_deletion_rpc` definition. The later cleanup migration is not a substitute for the original source.
3. For each of the eight timestamp/name drift pairs, compare complete SQL text and database object effects. Do not treat matching names as proof of equivalence.
4. Establish a reproducible baseline from a clean disposable Supabase/PostgreSQL project and compare its schema, functions, policies, indexes, constraints, extensions and scheduled jobs against production.
5. Decide on a documented migration-history repair strategy only after the above evidence exists. Any change to production migration history requires explicit approval and a verified rollback/recovery plan.
6. Do not run `supabase db push`, `supabase db reset`, `migration repair`, or bulk `NOT VALID` constraint validation during reconciliation.

## Additional database integrity observations

- 24 foreign keys exist; 23 are `NOT VALID`. Existing rows therefore remain unvalidated while new/updated rows are checked.
- The current audit query found orphan counts: `mat_user_state=4`, `mat_exam_attempts=4`, `mat_reward_ledger=13`, activity actor references `10`, friend sender references `3`. These are not deletion candidates; reconcile identities first.
- Supabase reports identical single-column indexes `mat_fk_friend_user_b_idx` and `mat_friend_connections_user_b_idx` on `mat_friend_connections(user_b)`. No index was dropped.
- The project has 22 MAT tables with RLS enabled and no direct `anon` or `authenticated` table grants, per the preceding audit.

## Completion gate

Migration reconciliation is complete only when every applied migration has an authoritative source or a reviewed baseline equivalent, the clean-project replay succeeds, production schema comparison is documented, and the migration history repair plan is approved. Until then, database migration deployment remains blocked.

---

## Follow-up verification — 22 December 2026

### Current source/history inventory

A fresh read-only check of the production migration ledger and the current main migration directory found:

- Production applied migration rows: **26**.
- SQL migration files currently in supabase/migrations: **21**.
- Exact filename/version matches: **8**.
- Applied rows with candidate source files whose timestamp/name differs: **11**. These remain candidates, not verified equivalents.
- Applied rows with no authoritative source file in the repository: **7** (the six early migrations listed above, plus 20261221043247_add_registered_account_deletion_rpc).
- Repository files not represented by a matching applied migration row: **2**:
  - 20261221045000_add_atomic_promo_redemption.sql — duplicate-content promo migration previously identified; it is not an applied version.
  - 20261222172000_guest_data_claim_and_disable_guest_deletion.sql — current source file, but version 20261222172000 is not in the production migration ledger.

The three additional applied rows since the earlier inventory are 20261221060459_add_atomic_pb_conversion, 20261221060534_preserve_consumed_pb_source_amount, and 20261222100225_guest_seven_day_retention. Their current repository candidates have different timestamp prefixes; exact source equivalence has not been proven.

GitHub path-history checks for the seven missing source filenames returned no historical file commits. This does not prove no external backup exists, but it means the current GitHub history did not recover them. Do not recreate those historical migrations from the live schema.

### Read-only production observations

The production project fdxyuutghjhnwoyntbmi is healthy and currently exposes the following relevant Guest deletion state:

- The cron job mat-process-due-guest-deletions is active on */15 * * * *, calling mat_process_due_guest_deletions().
- No cron job named mat-expire-guest-accounts-seven-days is present.
- mat_process_expired_guest_accounts() currently returns 0 and does not perform seven-day expiry.
- mat_process_due_guest_deletions() remains implemented and scheduled.
- mat_claim_guest_account() exists in production and contains the Guest-to-Registered data-transfer logic.

This is consistent with the required behavior of disabling only the newly introduced seven-day expiry while preserving the existing scheduled Guest deletion workflow. However, the production migration ledger does not contain the current corrective migration version 20261222172000; the live state and migration history therefore still need an authoritative reconciliation record. No production SQL was changed during this check.

### Clean replay and comparison status

A clean replay was **not run**. The linked Supabase account currently exposes only the production branch for this project; creating a separate Supabase development branch may incur charges and was not authorized. The available execution environment also has no PostgreSQL server, Docker, or Supabase CLI installed, and network access does not permit cloning the repository. Therefore a clean-database replay cannot honestly be marked as passed.

Production introspection was read-only. The current database reports:
- 22 MAT tables with RLS enabled and no policies reported by the Supabase linter; this is default-deny for direct client table access, but the intended service-role/API access model still needs review.
- One duplicate-index warning for mat_fk_friend_user_b_idx and mat_friend_connections_user_b_idx. Neither index was removed.
- No migration repair, schema push/reset, data deletion, migration-history edit, or deployment was performed.

### Updated completion status

**Source recovery: blocked** — seven authoritative migration sources remain missing from GitHub history.

**Timestamp/name drift review: incomplete** — eleven candidate pairs still need exact source/effect comparison.

**Clean replay: blocked** — no authorized disposable PostgreSQL/Supabase environment is available.

**Production comparison: partial** — read-only function, cron, migration-ledger, table/RLS, and constraint observations were collected; a full clean-baseline diff is still unavailable.

**Production safety: passed** — no production data, schema, migration history, deployment settings, or scheduled jobs were changed.

The migration deployment gate remains **blocked** until the missing source files are recovered from an authoritative backup and a clean replay plus complete schema comparison can be performed safely.
