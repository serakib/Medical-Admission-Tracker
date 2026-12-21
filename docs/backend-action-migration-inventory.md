# MAT backend action migration inventory

**Reviewed:** 21 December 2026  
**Production:** https://medical-admission-tracker.pages.dev/  
**Latest rechecked repository commit:** `28b6e9a4ce16fa42752605d22e51df01ebdaa7c7`  
**Supabase API:** `mat-api`, version `2026.12.21.18`

## Important distinction

The browser's core Medical API adapter now points to Supabase only. This does **not** mean every feature is implemented there yet: supported actions execute on Supabase, while actions without a Supabase handler return HTTP 501 with `FEATURE_NOT_MIGRATED`. The Edge Function never proxies those actions to Apps Script.

Apps Script remains in the repository as a legacy source and controlled historical-data/import tool. It is not a required runtime dependency for the core website API. The separate contact/feedback submission endpoint is outside this Medical API and may remain separately configured.

## Verified Supabase frontend routes and handlers

| Action family | Frontend | Supabase handler / storage | Current status |
|---|---|---|---|
| Health/capabilities | API diagnostics | `health`, `capabilities` | Live; health returned HTTP 200, database `ok` |
| Weekly/monthly leaderboard | Shared API adapter | `leaderboard` / `getLeaderboard`, `mat_get_leaderboard` | Supabase route; new Supabase student records only |
| Presence heartbeat | Shared API adapter | `presenceHeartbeat`, `mat_students` | Supabase route |
| Site likes | `js/features/site-feedback.js` | `siteLikes`, `setSiteLike`, `mat_site_likes` | Supabase route |
| Registered account bootstrap | Shared API adapter | `registerUser` / `signup` / `login`, Firebase ID-token verification, `mat_students` | Handler implemented; legacy profile history is not imported |
| Guest create/recovery | Shared API adapter | `createGuest` / `guestCreate`, hashed Guest token in `mat_students` | Handler implemented for new Supabase Guest records |
| Own profile and progress | Shared API adapter | `profile`, `getProfile`, `progress`, `getProgress` | Handler implemented; reads Supabase records |
| Profile update and privacy fields | Shared API adapter | `updateProfile` / `saveProfile` | Handler implemented |
| Exam submission and rewards | Shared API adapter | `submitExam` / `recordExam` / `gameEnd`, `mat_submit_exam` RPC | Handler implemented; end-to-end real-account parity still requires testing |
| Account settings | Shared API adapter | `getAccountSettings`, `saveAccountSettings` | Handler implemented |
| Golden Name visibility | Shared API adapter | `setGoldNameVisibility` | Handler implemented; access grant source/reconciliation remains a separate concern |
| Daily streak sync | Shared API adapter | `syncStreak` | Handler implemented |
| Student search and Friends lifecycle | `js/integrations/leaderboard-experience.js` | `searchStudents`, `friendConnections`, send/accept/reject/cancel/remove | Supabase route |
| Public profile and 24-hour note | Friends integration | `getPublicProfile`, `publishProfileNote` | Supabase route |
| Friend-request event | Supabase friend handler | `mat_activity_events` insert | Event write implemented; notification feed is now readable through recipient-scoped Supabase API |\n| Activity notification feed | Notification Center + shared adapter | `getActivityNotifications`, `mat_activity_events` | Implemented in API v17; recipient-scoped query; registered/Guest real-account E2E still pending |\n| Admin role bootstrap | Account deletion safety check | `adminBootstrapStatus`, `mat_admin_members`, `MAT_SUPER_ADMIN_EMAIL` | Implemented in API v18; no-credential probe correctly rejected; authenticated role E2E pending |

## Not yet migrated / not safe to claim complete

These workflows must not be described as Supabase-ready until an explicit handler, frontend integration, authorization and regression test exist:

- PB conversion / settlement and all legacy PB wallet operations.
- Account deletion and Guest deletion request/approval workflows.
- Promo redemption, per-period limits and admin promo configuration.
- Full Admin management, role/access-list synchronization and privileged audit workflows.
- Complete notification-center feed/read-state synchronization and scheduled notification processing.
- Scheduled weekly rank review and other legacy scheduled jobs.
- Any legacy-only maintenance or Telegram notification workflow.

The Supabase gateway returns a structured HTTP 501 response for unsupported actions. This is deliberate fail-fast behavior; it avoids hanging core website requests on the quota-limited Apps Script service.

## Data boundary and historical data

- New application records use Supabase `mat_students` and the corresponding operational tables.
- The previous audit found `mat_students` empty while some operational tables already contained historical rows. Those old rows have not been imported or declared reconciled.
- The user has chosen to add/reconcile historical student data separately later. Until then, existing historical profiles, balances and history may not appear in the new Supabase-backed views.
- Do not overwrite, clear or delete legacy Google Sheets or existing Supabase rows as part of this work.
- Firebase Auth remains the registered-account identity provider; verified Firebase UID maps to `mat_students.user_id`.
- Static question-bank data and assets remain on Pages, not in Postgres.

## Operational verification recorded

- Supabase health endpoint returned HTTP 200, `database: "ok"`, API version `2026.12.21.10`.
- Weekly and monthly leaderboard endpoints returned HTTP 200; empty results are expected until new student records exist.
- Unsupported action probe returned HTTP 501 rather than attempting Apps Script fallback.
- Latest GitHub Pages workflow passed build/validation, live smoke test and Chromium startup test.
- Latest Cloudflare Pages deployment for the production project reached `success` on commit `9e6e6f71d29c460ccf0c6faf2d2baf322fd35868`.

These checks confirm deployment and endpoint availability, not complete real-account end-to-end parity for every feature.

## Next migration gates

1. Test registration and Guest creation using dedicated test identities; verify resulting `mat_students` rows without exposing personal data.
2. Test profile save/read, exam submission idempotency and reward ledger consistency using a disposable test account.
3. Finish PB conversion/settlement, account/Guest deletion, promo/admin, notifications and scheduled workflows.
4. Reconcile legacy Students and operational history only when the user provides/authorizes the historical import window; preserve UID and Guest identity mappings.
5. Complete encrypted backup upload and a separate-target restore drill before retiring legacy source material.

## Automated routing regression

`npm run test:api-routing` verifies Supabase endpoint configuration, the shared adapter's Supabase-only routing, Friends and Likes routing, absence of Apps Script proxy/fallback code in the Edge Function, and the expected core action handlers. It is a routing guard, not a substitute for authenticated end-to-end tests.


## Live audit correction — 21 December 2026

The live Supabase project now reports `mat-api` deployment version 10. The source health response previously advertised version 7; the source has been corrected to report build identifier `2026.12.21.11` for the next deployment. Current live table counts and database security findings are recorded in [the 21 December backend audit](./audits/2026-12-21-backend-audit.md).

The database now has hardened default privileges for future `postgres`-owned objects in `public`. Exam PB uses a normalized `mat_pb_entries` provenance ledger and minute-scheduled settlement. Manual PB conversion is now implemented in Supabase: `mat_convert_pb` performs idempotent, transactional PB→XP/PB→RP conversion, spends Promo PB first, settles already-matured exam PB, maintains source/reward/rank history, and blocks wallet/source-ledger mismatches. Production `mat-api` version 19 exposes the authenticated `convertPB` action; the frontend persists a conversion ID for safe retries. Rollback-only transactional tests cover partial/full conversion, duplicate retries, early manual exam-PB conversion and matured PB settlement. Remaining migration gaps include Firestore profile compatibility, admin/promo management, Guest deletion review, scheduled maintenance parity and Registered/Guest/Admin end-to-end verification.


## Account, profile and notification migration update — 21 December 2026

- New profile writes use Supabase. Private `mobile` and `blood_group` fields are stored on `mat_students` and excluded from public profile responses. Existing Firestore profile documents are read once per browser/account only as a compatibility import; no new Firestore profile mirror is written.
- Notification state uses `mat_user_notification_states` via authenticated Supabase API actions. Local browser state remains a fallback if the API is unavailable.
- Registered account deletion uses recent Firebase reauthentication and the Supabase `mat_delete_user_operational_data` RPC; it no longer calls Apps Script. The client best-effort removes old Firestore profile/notification documents after Supabase confirms deletion.
- Guest deletion request/cancel is now handled by Supabase. A 72-hour grace period is enforced and a 15-minute scheduled job processes due Guest deletions.
- Admin promo management, promo redemption, permanent-PB manual conversion and full Admin review workflows remain incomplete. Real account-level end-to-end tests are still required.


## Database identity constraints and migration history

- 22 user/profile foreign keys have been added as `NOT VALID`, with supporting indexes. New records are now checked against `mat_students`; legacy orphan rows are preserved until identity reconciliation. The constraints must be validated after historical data is reconciled.
- Supabase currently records 23 applied migrations, while the repository contains 17 migration files. Only 8 timestamps match exactly; 8 file timestamps differ, 7 applied versions have no matching file, and one extra duplicate promo migration file is not applied. No migration files were deleted in this pass. Do not use Supabase CLI migration push/reset until this history is repaired.


## Promo redemption update — 21 December 2026

- Public daily/weekly promo info and member promo redemption are now Supabase-backed. The atomic RPC enforces per-user/per-code/per-period limits, adds permanent PB, and records redemption, PB provenance and reward ledger rows in one transaction.
- The UI routes public promo info and member redemption through Supabase. Admin promo configuration/member override actions remain on the legacy path and are not yet migrated.


## Recheck — 21 December 2026 (API v18)

- Cloudflare Pages production deployment was confirmed successful for commit `b4d840ffc4dad0598b05e83d3d319c3c3e83bf2f`; the production homepage returned HTTP 200.
- Supabase `mat-api` v17 returned health HTTP 200 with database `ok`. v18 was then deployed with authenticated `adminBootstrapStatus`; the live health response now advertises `2026.12.21.18`.
- An unauthenticated request to `adminBootstrapStatus` was rejected. This verifies the endpoint does not return role information to a Visitor; a real authenticated Admin/non-Admin browser test remains outstanding.
- The activity feed now has an authenticated recipient-scoped read endpoint. A live registered/Guest event round-trip and read/archive/delete synchronization test remain outstanding.
- The current Supabase database has 22 MAT tables with RLS enabled and zero direct `anon`/`authenticated` table grants. It has 24 foreign keys, of which 23 are intentionally `NOT VALID` pending identity reconciliation.
- Current identity reconciliation remains blocked: `mat_students` has 1 profile, while orphaned operational records remain (4 user-state, 4 exam-attempt, 13 reward-ledger, 10 activity-actor and 3 friend-sender rows in the checked joins).
- Migration reproducibility remains blocked: 23 migrations are applied in Supabase, while 17 SQL migration files are present in the repository. Fifteen applied versions do not have an exact filename match; do not run `db push` or reset.
- The owner Drive mirror script is committed but not installed/executed in the owner's Apps Script project; no populated mirror has been verified.
- The free encrypted GitHub artifact backup still fails PostgreSQL password authentication; no verified backup artifact or restore drill exists. R2 remains disabled, as required by the no-billing constraint.


## Current status correction — 21 December 2026 (live recheck after API v18)

This section supersedes earlier status bullets in this document where later migration work changed the state:

- **Implemented on Supabase:** registered account deletion (recent Firebase reauthentication + server-side operational cleanup RPC); Guest self-deletion request/cancel with a 72-hour grace period and scheduled processing; public promo information and member promo redemption with atomic PB ledger; notification-state persistence; recipient-scoped activity notification feed; and admin role bootstrap. These are implemented routes, not proof of full real-account E2E parity.
- **Still incomplete:** manual conversion of permanent PB; Admin Management/member administration and privileged audit workflows; Admin promo configuration/member overrides; Golden Name grant/revoke administration; Guest deletion admin review/approval; notification read/archive/delete cross-device conflict reconciliation and scheduled notification processing; weekly/monthly rank review and other legacy scheduled maintenance; and authenticated Registered/Guest/Admin end-to-end tests.
- **Current live API:** `mat-api` v18 is active. An unauthenticated `adminBootstrapStatus` probe was rejected. Do not infer authenticated role correctness from that negative probe.
- **Current database:** 22 MAT tables with RLS enabled and zero direct `anon`/`authenticated` table grants; 24 foreign keys, 23 still `NOT VALID`; 1 `mat_students` profile; historical orphan rows remain unreconciled. Do not delete them or validate the pending constraints until identity mapping is complete.
- **Migration reproducibility:** 23 applied Supabase migrations versus 17 repository SQL files; 8 exact filename matches, 8 repository files with timestamp/name drift, 7 applied definitions absent from the repository, and 1 extra unapplied duplicate promo migration. Historical path lookups did not recover the missing original files. Do not run `supabase db push`, reset, or a blind baseline import.
- **Production verification:** Cloudflare Pages production deployment for commit `fd668e4c9b223363f53c6f26b0229b845ae407e5` succeeded. A fresh production fetch returned HTTP 200 for the homepage, `/offline.html`, and `/404.html`; all three showed the correct 72-hour Guest deletion grace period and no obsolete 24-hour wording. GitHub Actions run `50736013923` passed build, validation, Pages artifact/deployment, live smoke test and Chromium startup test.
- **Owner-side gates still open:** the Supabase → Drive mirror has not been installed/populated in Apps Script; the encrypted database backup still needs a valid private Session Pooler connection string in the GitHub secret and a successful separate-target restore drill. No secret should be pasted into chat.
- **Safety boundaries unchanged:** no data was deleted/imported, no Supabase migration was pushed/reset, no paid service or R2 billing was enabled, and no production auto-deployment was enabled through the Supabase GitHub integration.
