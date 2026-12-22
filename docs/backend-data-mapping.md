# MAT storage authority — current approved direction (21 December 2026)

> **This section supersedes older Drive-authority decisions later in this historical mapping wherever they conflict.** The target is near-zero Google Drive/Sheets runtime dependency, not a permanent Drive-backed profile model.

## Target architecture and non-negotiable guardrails

- **Cloudflare Pages** serves the static application, question-bank data and versioned assets. Keep static content static; do not move large public MCQ datasets into the database or add an API hop for files Pages can serve directly.
- **Supabase Postgres** is the intended sole source of truth for all MAT application records: student profiles/identity metadata, operational state, exam attempts, rewards/PB, ranks, presence, friends, notifications/activity, likes, promo data and admin/access grants.
- **Supabase Edge Functions** own authenticated reads/writes, validation, authorization and atomic business workflows. Keep service-role credentials server-side only; browser roles must not gain direct table access.
- **Firebase Auth** may remain as the registered-user identity provider during and after the migration. It is not a Google Drive dependency; verify ID tokens server-side and map the verified UID to mat_students.user_id.
- **Cloudflare Workers** are optional infrastructure, not a mandatory API proxy. Use one only where it provides measured value (for example, a bounded public-read cache, edge rate limit or a genuinely shared gateway). Do not proxy every request merely to consume free quota. Never cache authenticated/personalized responses or writes.
- **Cloudflare KV** is optional and limited to short-lived, non-sensitive public cache/config data if measured traffic justifies it. It must not become a second source of truth for balances, profiles, rewards, permissions or exam records.
- **Cloudflare R2** is the intended encrypted off-site destination for database backups. It is currently blocked until R2 is enabled and bucket-scoped credentials are configured; backup automation is not active until a backup and restore drill both pass.
- **Do not add D1** for the current relational workload. It would duplicate Supabase state and create a synchronization boundary without a demonstrated need.
- **Google Drive/Sheets** become one-time migration input and optional manually retained archive/export only. After verified cutover, no production request, scheduled job or authorization decision may require Drive/Apps Script.
- **Free-tier only:** no paid plan upgrades, paid add-ons or new billable dependencies. Prefer fewer services and less duplicated data over using every available product.

## Runtime status and historical-data boundary (21 December 2026)

The core website API now routes to Supabase only. The shared frontend adapter does not use Apps Script as a fallback; unsupported actions return HTTP 501 `FEATURE_NOT_MIGRATED`. The deployed `mat-api` health endpoint returned HTTP 200, database `ok`, API version `2026.12.21.16`.

Implemented Supabase handler families include registered signup/login mapping, Guest creation/recovery, own profile/progress/update, exam submission through `mat_submit_exam`, account settings, Golden Name visibility, streak sync, leaderboard, presence, site likes, student search, Friends lifecycle, public profile and 24-hour note. See [backend action migration inventory](./backend-action-migration-inventory.md) for exact boundaries.

The 21 December live audit found `mat_students` contains 1 row while other operational tables already contained rows (`mat_user_state` 5, `mat_exam_attempts` 16, `mat_reward_ledger` 26, `mat_activity_events` 14, `mat_friend_connections` 4, `mat_site_likes` 6, `mat_promo_redemptions` 36). These are prior audit counts, not a current live count and not proof of source reconciliation. The historical Students sheet has not been imported. New Supabase views can therefore be empty or contain only new records. No old data was deleted.

**The following data/feature areas remain gated or incomplete:**

1. A complete, stable export of the current canonical Students source and the small access-control lists is available.
2. A read-only preview passes: no duplicate user IDs, invalid rows, unexplained empty privileged lists or missing required configuration.
3. A non-destructive, idempotent import completes; source and target counts and profile-owned fields reconcile. Operational balances and ledgers are reconciled independently and must not be overwritten by profile sync.
4. Firebase UID and Guest token mappings are preserved; existing accounts are not silently recreated or assigned new IDs.
5. The core frontend adapter routes supported actions to Supabase and fails fast for unsupported actions; no Apps Script fallback is used.
6. Automated and safe production smoke tests pass for registered and guest flows, profile privacy, exam/reward idempotency, PB timing, leaderboard periods, friend lifecycle, likes, promo/admin controls, account deletion and scheduled jobs.
7. A verified encrypted backup exists and a restore drill succeeds in a separate empty database before legacy source retirement.

Keep legacy Sheets and Apps Script source intact as historical migration input; do not route normal core website API requests back to it. Do not delete Sheets, Supabase rows, accounts or old operational tabs as part of this preparation.

## Ordered implementation plan

1. **Inventory and freeze the boundary:** enumerate every frontend action, Apps Script action/trigger, Edge Function handler and remaining Drive read/write. Label each as migrated, partially migrated or legacy.
2. **Make Supabase the profile target:** use mat_students as the canonical profile table; move PromoAdmins and PremiumNameAccess authority to protected Supabase tables after explicit reconciliation and server-side admin bootstrap. The old Drive bridge is temporary migration tooling only, not the final runtime sync.
3. **Complete API coverage:** port remaining profile, guest, search, friend, notification, promo, admin and deletion workflows to Edge Functions with equivalent validation, RLS/service-role boundaries, audit and idempotency.
4. **Switch frontend routes incrementally:** only after each action has matching tests and verified data. Remove Apps Script fallback only after no production caller depends on it.
5. **Retire Drive runtime dependencies:** retain an optional offline archive/export; do not make routine app operation depend on it.
6. **Optimize only measured bottlenecks:** keep static assets on Pages; use minimal selected columns, pagination and bounded client/public caching; add Worker/KV only if measured latency or quota data proves a benefit.
7. **Verify backup/recovery:** enable R2 in the dashboard, configure repository secrets privately, run a manual encrypted backup, verify checksum and perform a restore drill before enabling recurring backups.

## Current blockers that must remain visible

- The Students source has not yet been imported/reconciled into mat_students; the last audited target count was zero.
- The Apps Script sync bridge is present but the user's Apps Script UrlFetch daily quota was exhausted. Do not repeatedly call it or treat the bridge as executed.
- Unsupported Supabase actions return FEATURE_NOT_MIGRATED; remaining work includes PB conversion/settlement, account/Guest deletion, promo/admin, complete notification processing and scheduled rank/PB workflows.
- The current Worker proxy has a known production-origin CORS gap and no-store behavior; do not route production traffic through it until both CORS and a safe cache/rate-limit policy are reviewed.
- R2 is disabled and no backup upload/restore drill has been verified.
- Do not describe the Drive migration as complete until the cutover gate above is satisfied.

---

# Medical Admission Tracker — backend data map

Checked: 18 December 2026  
Repository: `serakib/Medical-Admission-Tracker`  
Supabase project: `fdxyuutghjhnwoyntbmi`

## Scope and ownership rule

The intended final storage boundary is:

- Google Drive/Sheets: historical source records retained for a later, user-authorized migration/reconciliation. No current core API request depends on reading them.
- Supabase: new student profiles and supported runtime application records, including exam/reward history, activity, friends, site likes, presence and leaderboard data. Promo/admin/deletion and some scheduled workflows remain incomplete; do not assume every target table is populated or active.
- Firebase remains the registered-user identity provider. Firebase tokens are verified by the Edge Function.
- Secrets (service-role key, Firebase private credentials, Telegram bot credentials and other API secrets) stay in Supabase Function secrets, never in browser code or ordinary database rows.

The Apps Script source currently configures two spreadsheets and code-defined tabs. These are code-defined storage surfaces; access to the live Drive files was not available for direct inspection in this mapping pass.

## Legacy Google Sheets storage surfaces (historical migration input; not core runtime authority)

| Existing surface | Current purpose / record content | Target |
|---|---|---|
| `Students` | User ID, name, account type, email, college, batch, avatar, bio/address, profile note/status/interests and privacy/display preferences | **Remain in Drive** as profile/identity source |
| `Students` non-profile columns | XP/RP/TotalRP/PB/PromoPB, rank/level, streaks, PB entries, guest token, guest lifecycle, review markers, last seen and account preferences | `mat_user_state`, `mat_pb_entries`, `mat_user_presence`, `mat_rank_history` |
| `ExamAttempts` rows with `RecordType=EXAM` | Exam history, score, question IDs, time, XP/RP/PB earned, rank before/after and reward status | `mat_exam_attempts`; reward deltas in `mat_reward_ledger`; PB source lifecycle in `mat_pb_entries` |
| `ExamAttempts` rows with RP/reward event types | RP/XP/PB adjustment history and rank transitions | `mat_reward_ledger`, `mat_rank_history` |
| `ExamAttempts` rows with `RecordType=ACTIVITY` | Activity messages, notification queue state, sent/retry/error metadata | `mat_activity_events` |
| `StudentFriends` | Friend requests, accepted/rejected/cancelled/removed connections | `mat_friend_connections` |
| `SiteLikes` | Hashed visitor/account like identity and like state | `mat_site_likes` |
| `PromoAdmins` | Small manually managed admin allowlist/role list, status, suspension and who added/updated the member | **Remain in Drive as source of truth**; sync a protected runtime mirror to `mat_admin_members` for fast server-side authorization. Never authorize from client-provided sheet values; only trusted server-side sync may update the mirror. |
| `PromoRedemptions` | Promo redemptions and per-period redemption evidence | `mat_promo_redemptions` |
| `AdminGuestDeletionRequests` | Guest-deletion request/approval queue | `mat_guest_deletion_requests` |
| `GuestDeletionAudit` | Guest-deletion decision/deadline audit | `mat_guest_deletion_audit` |
| `PremiumNameAccess` | Small manually managed Premium/Golden Name grant/revoke list | **Remain in Drive as source of truth**; sync a protected runtime mirror to `mat_premium_name_access` for fast eligibility checks. Drive edits are authoritative; mirror updates are server-only and idempotent. |
| `PromoGlobalSettings` | Global promo code, PB reward, limit, period, enabled state | `mat_promo_configs` |
| `PromoMemberSettings` | Member-specific promo and admin-only promo overrides | `mat_member_promos` |

The old `Students` sheet currently mixes profile columns and operational columns. The later cutover must leave the profile columns there and move the operational columns to the target tables. This schema migration does not yet move or delete any Google Sheets rows.

**Promo redemption storage rule (confirmed):** all new promo redemption records must be written directly to Supabase `mat_promo_redemptions`; do not write new redemption rows to Google Drive / Google Sheets. The legacy `PromoRedemptions` tab is read-only migration input solely for one-time export, backfill and reconciliation. After reconciliation and API cutover, it can be retired with the other operational tabs. Each successful redemption must persist its idempotency key, user, hashed promo code, reward snapshot, redemption timestamp and applicable promo/period/limit metadata in Supabase. The redemption write and its reward/balance/PB ledger updates must be atomic and idempotent; a failed redemption must not leave a partial reward or redemption record.

## Supabase data model

### Existing tables retained

| Table | Responsibility |
|---|---|
| `mat_exam_attempts` | Durable exam attempt history and reward-processing status |
| `mat_reward_ledger` | Idempotent XP/RP/TotalRP/PB delta ledger |
| `mat_activity_events` | Activity feed plus notification queue/retry/sent state |
| `mat_friend_connections` | Friend requests and connection state |
| `mat_site_likes` | Privacy-preserving like identity and state |
| `mat_promo_configs` | Global promo configuration records |
| `mat_member_promos` | Member/admin promo overrides (extended with promo kind and target metadata) |
| `mat_promo_redemptions` | Promo redemption ledger (extended with type/window/reward columns) |
| `mat_admin_audit` | Administrative action audit |
| `mat_idempotency_keys` | Request-level idempotency |
| `mat_students` | **Legacy compatibility table only**; not the future profile authority. It was empty during this check and is intentionally not dropped while the deployed Edge Function still references it. |

### Tables added by `20261218095038_complete_operational_data_schema` (with PB timing enforcement in `20261218095241_enforce_exam_pb_two_hour_conversion` and state/promo constraints in `20261218095324_complete_state_and_promo_constraints`)

| Table | Responsibility |
|---|---|
| `mat_user_state` | Operational balances, XP/level, RP/rank, TotalRP, streaks, guest token/lifecycle, review markers, account/PB settings and last processing error. No FK to `mat_students`. |
| `mat_pb_entries` | PB provenance; exam-sourced PB is marked pending and eligible at `earned_at + 2 hours`; non-exam PB is permanent. There is deliberately no expiry column or PB-expiry setting. |
| `mat_user_presence` | Live heartbeat and presence expiry |
| `mat_rank_history` | Instant promotions, weekly reset/promotion and monthly demotion history |
| `mat_admin_members` | Server-maintained runtime mirror/cache of Drive `PromoAdmins` (Drive is authoritative); authorization reads this protected mirror after trusted sync |
| `mat_premium_name_access` | Server-maintained runtime mirror/cache of Drive `PremiumNameAccess` (Drive is authoritative); eligibility reads this protected mirror after trusted sync |
| `mat_guest_deletion_requests` | Guest deletion request, review decision and schedule |
| `mat_guest_deletion_audit` | Guest deletion deadline and action audit |
| `mat_system_state` | Durable replacement for non-secret Apps Script system properties and scheduled-job markers |
| `mat_leaderboard_snapshots` | Durable Top-10 / leaderboard snapshot cache |

All newly added tables have RLS enabled. Browser roles `anon` and `authenticated` receive no direct table privileges; only the server-side `service_role` is granted access. The Edge Function must authenticate/authorize each request before using service-role access.

## API action map

The public Apps Script dispatcher currently defines these action families and aliases:

| Action(s) | Data responsibility / target |
|---|---|
| `health`, `capabilities` | API health/capability metadata; no user table |
| `siteLikes`, `setSiteLike` | `mat_site_likes` |
| `createGuest`, `guestCreate`; `registerUser`, `signup`, `login` | Profile row in Drive `Students`; guest token and operational state in `mat_user_state` |
| `profile`, `getProfile`, `getPublicProfile`, `updateProfile`, `saveProfile`, `publishProfileNote`, `setGoldNameVisibility` | Profile fields remain in `Students`; balances/state are joined from Supabase; eligibility uses `mat_premium_name_access` and `mat_admin_members` |
| `presenceHeartbeat` | Direct Supabase Edge route; authenticated heartbeat writes a 2-minute lease to `mat_user_presence` and updates `mat_user_state.last_seen_at` without Apps Script UrlFetch |
| `progress`, `getProgress` | `mat_exam_attempts` + `mat_user_state` |
| `syncStreak` | `mat_user_state` |
| `convertPB` | `mat_pb_entries`, `mat_reward_ledger`, `mat_user_state`; only exam PB after two hours converts; all non-exam PB is permanent |
| `submitExam`, `recordExam`, `gameEnd` | `mat_exam_attempts`, `mat_reward_ledger`, `mat_pb_entries`, `mat_user_state`, `mat_rank_history`, `mat_activity_events` |
| `leaderboard`, `getLeaderboard` | `mat_user_state`, `mat_reward_ledger`, `mat_exam_attempts`, `mat_leaderboard_snapshots`; display names/profile snippets resolved from Students |
| `getAccountSettings`, `saveAccountSettings` | Operational settings in `mat_user_state.account_settings`; profile/privacy fields remain in Students when they are profile attributes |
| `searchStudents` | Search the canonical Drive Students profile source; do not duplicate the profile directory as the authority |
| `friendConnections`, `sendFriendRequest`, `acceptFriendRequest`, `rejectFriendRequest`, `cancelFriendRequest`, `removeFriend` | `mat_friend_connections`; public names/colleges are resolved from Students |
| `requestGuestDeletion`, `cancelGuestDeletion` | Existing Guest self-service deletion/cancellation flow with the existing waiting period; the new seven-day automatic expiry is disabled. Guest data is transferred to the verified Registered UID during sign-in. `deleteAccount` remains a separate Registered-account action. |
| `getPromoInfo`, `redeemPromoCode` | `mat_promo_configs`, `mat_member_promos`, `mat_promo_redemptions`, `mat_user_state`, `mat_pb_entries`, `mat_reward_ledger` |
| `adminBootstrapStatus`, `adminListMembers`, `adminAddMember`, `adminRemoveMember`, `adminSuspendMember`, `adminReactivateMember` | Drive `PromoAdmins` is the authoritative admin allowlist; sync changes to `mat_admin_members` for server-side authorization; audit in `mat_admin_audit`; verified Firebase identity required |
| `adminListPremiumNameAccess`, `adminSetPremiumNameAccess` | Drive `PremiumNameAccess` is authoritative; sync to `mat_premium_name_access` for runtime checks; audit in `mat_admin_audit` |
| `adminListGuestDeletionTargets`, `adminCreateGuestDeletionRequest`, `adminListGuestDeletionRequests`, `adminResolveGuestDeletionRequest`, `adminCancelGuestDeletion`, `adminExtendGuestDeletion`, `adminListGuestDeletionAudit`, `adminDeleteGuestDeletionAudit` | `mat_guest_deletion_requests`, `mat_guest_deletion_audit`, `mat_user_state`, `mat_admin_audit` |
| `adminPromoStatus`, `adminSetUnlimitedEnabled`, `adminSaveFixedPromoCode`, `adminGetPromoConfig`, `adminSavePromoConfig`, `adminListPromoTargets`, `adminSaveMemberPromo`, `adminDeleteMemberPromo` | `mat_promo_configs`, `mat_member_promos`, `mat_promo_redemptions`, `mat_admin_audit` |

Trigger-only / scheduled Apps Script responsibilities to move to Supabase scheduling:

| Existing function | Future backing store / behavior |
|---|---|
| `processPendingActivityNotifications` / `matDrainActivityQueue_` | Claim and retry pending `mat_activity_events`; preserve sent/retry/error metadata |
| `processMaturedExamPBs` / `matSettleMaturedExamPBs_` | Process due `mat_pb_entries`; create idempotent RP ledger event after two hours |
| `processDailyWeeklyPromotionReview` | Read/update `mat_user_state`, write `mat_rank_history`; Saturday hard reset only current RP/rank while preserving lifetime TotalRP |
| `processMonthlyRankReview` | Read `mat_reward_ledger`, update `mat_user_state`, write `mat_rank_history` |
| `cleanupExpiredGuestAccounts` | Use `mat_user_state` and approved deletion requests; never delete registered users |
| `cleanupMonthlyActivityLogs` | Existing Supabase monthly cleanup removes only sent old activity events; unsent queue rows and all profiles/balances/exams/friends/ledgers remain |
| `matBuildTop10_`, `matSaveTop10Snapshot_`, `matEnqueueTop10Changes_` | `mat_leaderboard_snapshots` and `mat_activity_events` |

Apps Script properties that must be moved are configuration/state only. Super Admin membership moves to `mat_admin_members`; promo settings move to the promo tables; top-10/weekly-processing markers move to `mat_leaderboard_snapshots` / `mat_system_state`. Secrets must instead be Supabase Function secrets.

## Apps Script UrlFetch quota mitigation (21 December 2026)

The Apps Script backend is still the public API entry point for profile/authentication and several operational workflows. Each authenticated request previously called Firebase Identity Toolkit to verify the same still-valid ID token again, and the virtual Supabase-backed sheet adapter repeatedly fetched full operational tables across separate Apps Script executions.

The backend now applies two bounded caches:

- **Firebase verification cache:** stores only the verified identity response under a SHA-256-derived cache key for 60 seconds. The raw Firebase ID token is never stored in CacheService or used as a cache key. Failed/disabled identities are not cached.
- **Supabase table snapshot cache:** shares small read-only table snapshots across Apps Script executions for 5 seconds. Successful upsert, patch and delete helpers invalidate the affected table snapshot. Snapshots above 30,000 JSON characters bypass shared caching to stay safely below CacheService's per-value limit.

These are quota-pressure mitigations, not a completed backend migration. CacheService can evict entries, so a cache miss still uses UrlFetchApp. Telegram notifications and the first Firebase verification for a token also still use UrlFetchApp. The live Apps Script deployment must receive the updated source before the mitigation affects production.

**Important architecture boundary:** do not point the frontend wholesale at `mat-api` yet. The deployed Edge Function's current auth/profile handlers depend on `mat_students`, which is currently empty; the canonical user identity/profile records remain in the Drive `Students` sheet. A safe cutover must first provide an authenticated server-side Students-sheet bridge (or a verified, complete profile mirror), seed and reconcile operational state, migrate each action, and only then remove the Apps Script fallback. Never bypass Firebase verification or infer account identity from client-provided IDs.

## Shared site likes migration (21 December 2026)

The `siteLikes` and `setSiteLike` actions now have direct handlers in the tracked `supabase/functions/mat-api/index.ts` source. They use `mat_site_likes` and no longer need the legacy Apps Script fallback after the updated Edge Function is deployed.

Identity compatibility is preserved:

- Registered accounts: verify the Firebase ID token and hash `account:REGISTERED:<Firebase localId>`, matching the Students-sheet UserID convention.
- Guest accounts: hash the supplied guest token, resolve its UserID from `mat_user_state.guest_token_hash`, then hash `account:GUEST:<UserID>`.
- Anonymous visitors: validate the existing browser visitor ID format and hash the visitor ID exactly as the Apps Script implementation did.

The frontend now sends these two actions to `MED_SUPABASE_API_URL` first. Until the updated Edge Function is deployed, the currently deployed function routes these unknown actions through its existing legacy fallback, preserving compatibility. The Edge Function deployment is a separate required step; do not claim that production UrlFetch traffic for likes has stopped before deployment and a live smoke test confirm it.

No like rows were rewritten or deleted. Current Supabase snapshot at implementation time: 6 rows, all 6 liked. The new regression test covers registered, guest and visitor identity hashing plus like/unlike and count behavior.

## Existing Edge Function gap

The deployed `mat-api` currently has direct Supabase handling for health/capabilities, registration/login/guest creation, basic profile/progress, leaderboard and exam submission. Other requests still use the legacy Apps Script fallback. This pass does **not** claim that the API cutover is complete; the action map above is the target contract for the next implementation phase.

The deployed Edge Function currently references `mat_students`. That table remains intact for compatibility until authentication/profile reads and writes are migrated to the Students-sheet bridge plus `mat_user_state`. Do not drop `mat_students` before that code is replaced and verified.

## Verification snapshot

Exact row counts checked after the schema migration:

| Table | Rows |
|---|---:|
| `mat_exam_attempts` | 16 |
| `mat_reward_ledger` | 25 |
| `mat_activity_events` | 11 |
| `mat_friend_connections` | 3 |
| `mat_students` | 0 |
| `mat_site_likes`, promo, admin audit/idempotency and all new tables | 0 |

The existing historical records were not deleted or rewritten by this schema migration. The historical counts above establish the state of Supabase only; Drive sheet rows were not readable in this pass and must be reconciled during the data-backfill/cutover phase.


## Cutover status (verified 18 December 2026)

- The deployed Edge Function source is now tracked at `supabase/functions/mat-api/index.ts`.
- The website's `js/config/leaderboard-config.js` still points directly to the legacy Apps Script Web App. The frontend has **not** been switched to Supabase.
- The deployed `mat-api` still contains `legacyFallback`; unimplemented actions still reach the full legacy Apps Script API. Therefore the no-fallback cutover is **not complete**.
- `mat_students` has 0 rows and `mat_user_state` has 0 rows at this verification. The existing Supabase operational history remains: 16 committed exam attempts, 25 reward ledger rows, 11 sent activity events, and 3 pending friend requests. The 25 ledger rows include historical `PB-EXPIRY` entries; do not reinterpret or duplicate those as new PB credits.
- The live Google Drive sheets could not be read through the available connector in this session. Consequently, no complete sheet-to-Supabase backfill or reconciliation was performed. Do not delete `ExamAttempts.xlsx`, `ExamAttempts`, `StudentFriends`, or any other legacy data until the complete export/import counts and checksums reconcile.
- No website config, UI, live Apps Script deployment, or live Google Drive data was changed in this pass.

### Required gates before declaring 100% complete

1. Obtain a current, complete read/export of all legacy operational tabs and the operational columns in `Students`, including exact row counts and stable record IDs.
2. Backfill into Supabase idempotently; reconcile every source record against its target table. Preserve existing records and avoid double-crediting historical RP/PB conversions.
3. Seed `mat_user_state` from authoritative current balances and account state, not merely by summing ledger deltas. The ledger may not include opening balances.
4. Finish the Edge Function action contract so only profile/identity reads and writes use the Students-sheet bridge; every operational action must use Supabase. Remove the generic legacy fallback only after all frontend actions and scheduled jobs are implemented.
5. Switch `js/config/leaderboard-config.js` to the Supabase Edge Function only after the profile bridge, auth, CORS, all action handlers, and data backfill are verified.
6. Run regression tests for registered and guest login, profile privacy, exams/reward idempotency, PB maturity and permanent PB, all leaderboard periods, friend lifecycle, site likes, streaks, presence, account deletion, promo limits/admin controls, guest deletion, scheduled rank reviews, activity queue, and monthly cleanup.
7. Only after all gates pass may the non-Students legacy tabs and workbook be retired. Keep the Students sheet as the sole Google Sheets source.

## Not part of this pass

- No Google Drive sheet rows or workbook files were deleted.
- No Apps Script deployment was changed.
- No Edge Function code or website UI was changed.
- No account/profile data was imported from Drive.
- No existing `mat_students` table was dropped.


## Regression checks (18 December 2026)

### Passed — read-only / rollback-only checks

- Confirmed the deployed `mat-api` Edge Function is active (version 2, JWT gateway verification disabled as previously configured).
- Confirmed monthly and weekly `mat_get_leaderboard` RPC smoke tests return valid success payloads. Both returned empty result sets because the operational state tables have no migrated users yet; this is a transport/SQL smoke test, not a populated leaderboard test.
- Confirmed RLS is enabled on all 10 new operational tables. The inspected table grants include only `postgres` and `service_role`; no `anon` or `authenticated` grants appeared.
- Ran a rollback-only PB constraint test: valid EXAM PB with exactly two hours and valid PROMO PB with no conversion timestamp were accepted; an EXAM PB with a 1-second-short conversion interval was rejected by the database constraint. The transaction was rolled back, leaving no test rows.
- Rechecked the monthly activity cleanup function: it deletes only rows with non-null `sent_at` older than the current Bangladesh month boundary. Pending/unsent activity is preserved.
- Rechecked Supabase row counts: 16 exam attempts, 25 reward ledger rows, 11 activity events, 3 friend connections; `mat_user_state`, `mat_pb_entries`, `mat_students`, `mat_site_likes`, `mat_admin_members`, and `mat_guest_deletion_requests` each remain at 0 rows.

### Failed / blocked — do not declare regression suite complete

- **Exam submission is not cutover-ready:** the deployed `mat_submit_exam` SQL function still reads and updates `mat_students`, which currently has 0 rows, and still contains the old configurable PB expiry logic. It does not use the new `mat_user_state` / `mat_pb_entries` lifecycle. Therefore authenticated exam submission, reward idempotency against migrated accounts, and the required fixed two-hour exam-PB settlement are not proven by the live API.
- **Profile/auth bridge is missing:** the Edge Function authenticates and reads/writes `mat_students`; the canonical Drive `Students` sheet is not yet bridged. Registered/guest login and profile privacy tests cannot safely pass against the intended storage boundary.
- **Frontend still calls Apps Script directly** via `js/config/leaderboard-config.js`; the website was not switched to the Edge Function.
- **No live Google Drive export is available** in this session. Complete source row counts, stable IDs, current authoritative balances, and source-to-target checksums cannot be verified.

### Regression suite status

The checks above are limited smoke/invariant tests. The full requested suite remains **BLOCKED**, including registered/guest login, profile privacy, exam/reward idempotency, live PB maturity, all leaderboard periods (especially friends), friend lifecycle, likes, streaks, presence, account deletion, promo/admin controls, guest deletion, scheduled rank reviews, activity queue processing, and end-to-end browser flows.

No live user data, frontend config, Apps Script deployment, or legacy workbook/tab was changed during these checks. The next safe implementation gate is the canonical Students-sheet bridge plus complete source export and reconciliation; after that, the API handlers and frontend can be migrated and the full regression suite rerun.


## Refined Drive-managed control lists (decision confirmed 18 December 2026)

The user approved keeping the following small, admin-maintained lists in Google Drive:

- `PromoAdmins`: authoritative source for admin membership, role, active/suspended status and suspension deadline.
- `PremiumNameAccess`: authoritative source for Premium/Golden Name grants and revocations.

The matching Supabase tables `mat_admin_members` and `mat_premium_name_access` remain useful as protected runtime mirrors so Edge Functions can authorize quickly without a spreadsheet read on every request. They are **not** independent sources of truth and must not be directly writable by browser roles. A trusted server-side sync must copy Drive changes idempotently, preserve stable user IDs, and fail closed for privileged actions when the mirror is stale or cannot be refreshed. Admin mutations must update the Drive source first and then synchronize the mirror; audit events remain in Supabase.

Guest account deletion is different: `AdminGuestDeletionRequests` and `GuestDeletionAudit` stay Supabase-native because they are transactional workflow and audit records with status transitions, deadlines and processing. They should not be dual-written to Drive. The profile row itself remains in the Drive `Students` sheet until a separately verified account-deletion policy removes it.

Promo redemption remains Supabase-only for all new writes. The old `PromoRedemptions` sheet is migration input only and must never receive new redemption records after cutover.

No live Drive sheet, Supabase row, website configuration or deployed API was modified by this architecture decision. The workbook supplied for review was inspected for its sheet names, headers and sample rows; it is not a verified full live Drive export.


## Drive bridge implementation update (18 December 2026)

A separate, non-destructive Apps Script bridge has now been added at `apps-script/Drive_Supabase_Sync.gs`. It is intentionally separate from the legacy 210 KB backend so the old API can remain available while migration proceeds.

- `MAT_driveSyncPreview()` reads and validates the three Drive tabs without writing anything.
- `MAT_driveSyncNow()` syncs Students identity/profile fields through `mat_sync_drive_profiles` in batches of 100, then reconciles `PromoAdmins` and `PremiumNameAccess` through `mat_sync_drive_access_snapshot`.
- Profile sync merges the JSON profile object and updates only identity/profile columns. It does not include XP, RP, TotalRP, PB, PromoPB, PB entries, exam history or reward ledgers in its payload.
- Access reconciliation marks missing admin rows `REMOVED` and missing premium rows `REVOKED`; it does not physically delete records.
- Empty Students sync is blocked. Empty PromoAdmins sync is also blocked unless `MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC=YES` is explicitly set; empty PremiumNameAccess remains blocked unless `MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC=YES` is explicitly set. `MAT_SUPER_ADMIN_EMAIL` is required.
- The read-only preview now reports `readyToSync`, validates each source row using the same profile/admin/premium converters as the write path, and returns row numbers plus safe validation reasons for invalid rows (including invalid enum values and malformed dates). Any invalid row blocks readiness. It also checks duplicate Student UserIDs, lists repeated admin/premium keys, and reports explicit empty-snapshot confirmations. It also checks the Supabase URL, service-key presence/length and root-admin email configuration without revealing secret values. Missing configuration blocks `readyToSync`. The preview never calls Supabase or writes data.
- Duplicate Students UserIDs block sync because Students is the canonical identity source. Repeated PromoAdmins emails and PremiumNameAccess UserIDs are intentionally collapsed to the latest sheet row, matching the bridge's established snapshot semantics.
- The write path repeats the duplicate Student ID check immediately before any Supabase call, so duplicate canonical identities cannot silently overwrite one another in batch order.
- Both Supabase RPCs are executable by `service_role` only; grants to `anon` and `authenticated` are revoked.

### Script Properties required before running

Set these in the Apps Script project's **Project Settings → Script Properties**:

| Property | Value |
|---|---|
| `MAT_DRIVE_SUPABASE_URL` | `https://fdxyuutghjhnwoyntbmi.supabase.co` |
| `MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key; keep it only in Script Properties, never in source code |
| `MAT_SUPER_ADMIN_EMAIL` | Existing configured Super Admin email |
| `MAT_DRIVE_PROFILE_SPREADSHEET_ID` | Optional override; default reuses the existing backend's profile workbook ID |

Run `MAT_driveSyncPreview()` first and require `readyToSync: true`; inspect counts, invalid rows, duplicate keys and warnings. Only then run `MAT_driveSyncNow()`. After a sync, run `MAT_driveSyncVerify()` to compare current Drive source rows with Supabase. Verification is read-only, paginates target reads, reports mismatch counts and source row numbers, and never repairs or deletes records. If PromoAdmins is intentionally empty and all non-root admin access should be revoked, set `MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC=YES` for that run. If PremiumNameAccess is intentionally empty and all existing grants should be revoked, set `MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC=YES`. These confirmations are explicit safeguards, not routine settings.

### Post-sync verification

`MAT_driveSyncVerify()` performs a read-only reconciliation of the Students, PromoAdmins and PremiumNameAccess snapshots against `mat_students`, `mat_admin_members` and `mat_premium_name_access`. It checks profile-owned fields only (never balances or operational ledgers), checks access roles/statuses, includes the configured Super Admin, and returns counts plus affected source row numbers without printing IDs, names or emails. It paginates Supabase reads in 1,000-row ranges, stops at 50,000 rows per table, and flags target-only profile rows for manual review; it never deletes or repairs anything. Run it after `MAT_driveSyncNow()` and review `verified`, `missingInSupabase`, `mismatchedInSupabase`, `sourceRowsToReview` and `targetOnlyRows`.

### Current limitation

The Apps Script bridge source and both Supabase RPC migrations are committed, and the RPCs were applied and smoke-tested with empty snapshots. The RPC permission check confirms service_role can execute while anon/authenticated cannot. No live Drive rows were imported because the Drive connector is unavailable in this session; the user must configure the Script Properties and run the preview/sync from the Apps Script project.

This is **not** the final API cutover. The legacy Apps Script backend remains unchanged and may still write operational data to Sheets; the frontend still has legacy Apps Script dependencies and the Edge Function still has legacy fallback actions. Do not delete old tabs or replace the old backend until all operational actions are migrated, the live Drive export is reconciled, and end-to-end tests pass.


## Direct Supabase API cutover — presence heartbeat

The `presenceHeartbeat` action is handled directly by `mat-api` before the legacy fallback. Registered users are authenticated by Firebase ID-token verification; Guests are resolved by hashing the supplied guest token and matching `mat_user_state.guest_token_hash`. The handler upserts a two-minute presence lease in `mat_user_presence` and updates the operational last-seen timestamp in `mat_user_state`. The frontend now selects `MED_SUPABASE_API_URL` for this action, so the 45-second foreground heartbeat no longer calls Apps Script. It does not read or write the canonical Drive Students profile sheet and does not create or delete account records.

Production verification: Supabase `mat-api` version 7 reports API version `2026.12.21.3`, database `ok`, and the `supabase-presence-heartbeat` capability on the health endpoint (HTTP 200). The Cloudflare Pages production deployment for the frontend routing change completed successfully. The live route was health-checked; authenticated user heartbeat write behavior is covered by automated regression tests, not by mutating real user records.

Regression coverage: `npm run test:edge-presence`.


## Encrypted Supabase backup and recovery

The current Supabase organization is on the Free plan. Supabase's current backup documentation states that automatic daily database backups are included on Pro, Team and Enterprise plans; Free projects should export data regularly with `supabase db dump` and keep off-site backups. We will not upgrade the plan.

A manual GitHub Actions workflow has been added at `.github/workflows/backup-supabase.yml`. It creates a PostgreSQL custom-format export of the `public` schema, encrypts it with OpenPGP AES-256 before upload, stores it in a private Cloudflare R2 bucket, and verifies the uploaded object's SHA-256 metadata. It does not configure automatic object deletion or retention cleanup. The workflow is manual-only until R2 is enabled and the required GitHub Actions secrets/variables are configured; do not treat it as an active recurring backup yet.

Required GitHub repository Actions secrets:
- `SUPABASE_DB_URL`: direct PostgreSQL connection string for the project; keep it private and URL-encode special characters in the password.
- `MAT_BACKUP_ENCRYPTION_KEY`: a strong, unique backup encryption passphrase; store a separate offline copy securely.
- `MAT_R2_ACCESS_KEY_ID` and `MAT_R2_SECRET_ACCESS_KEY`: an R2 S3 token scoped only to the dedicated backup bucket.

Required GitHub Actions variables:
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID.
- `MAT_BACKUP_R2_BUCKET`: private R2 bucket name.

Scripts:
- `scripts/backup-supabase.sh`: creates, encrypts, uploads and checksum-verifies a backup.
- `scripts/restore-supabase-backup.sh`: decrypts and restores to an explicitly supplied empty PostgreSQL database. It intentionally does not use `DROP`, `--clean`, or destructive replacement.

The archive covers the `public` schema (MAT operational tables and database functions), not Cloudflare R2 objects, external Firebase Auth accounts, Google Sheets/Drive source files, or Cloudflare configuration. Those need separate recovery procedures. A successful upload plus `pg_restore --list` verifies archive integrity; a full restore drill into a separate empty target is still required before declaring recovery tested.

Cloudflare R2 is not enabled on the account yet: the read-only bucket-list request returned Cloudflare error 10042 ("Please enable R2 through the Cloudflare Dashboard"). R2 must be enabled in the Dashboard and a private bucket created before the backup workflow can run. No paid subscription or database plan upgrade was made.

Regression coverage: `npm run test:backup-safety`.


## Current production routing note

As of 21 December 2026, the browser's shared core API adapter, Friends integration and Likes integration point to Supabase. The deployed Edge Function reports `2026.12.21.7`. Unsupported actions return HTTP 501 and are not proxied to Apps Script. This is a runtime decoupling milestone, not a declaration that every historical dataset or feature has been migrated.

New student data is written to `mat_students`. Historical Students/profile/attempt/reward data remains a separate import task. When that import is authorized, use an idempotent preview/reconcile/import/verify process and preserve Firebase UID, Guest token mapping, all balances and ledgers. Never overwrite current operational state with a stale profile snapshot.


## 21 December 2026 database security and PB corrections

- All 21 MAT tables have RLS enabled and direct table grants restricted to `service_role`; no browser-role table policies are intended because the Edge Function is the only data access boundary.
- Future public-schema table, sequence and function defaults created by `postgres` now revoke access from `PUBLIC`, `anon` and `authenticated`, granting the server role explicitly. See migration `20261221042445_harden_public_schema_default_privileges`.
- Exam-earned PB now has a fixed two-hour maturity period independent of per-user PB settings. New exam attempts create normalized `mat_pb_entries` rows and a minute-scheduled settlement function credits RP exactly once. See migration `20261221042655_enforce_fixed_exam_pb_conversion_ledger`.
- Historical PB rows and orphaned identity rows were not rewritten. Existing `mat_students` / `mat_user_state` overlap and missing foreign-key reconciliation remain open.


## Additional legacy storage findings — 21 December 2026

The frontend still uses Firestore for `students/{uid}` profile reads/writes and `studentActivityNotificationStates/{uid}` cross-device notification state. Registered account deletion also directly calls the legacy API and removes those Firestore documents. Firebase Auth may remain as identity provider, but Firestore operational/profile storage still needs a Supabase migration. See [the live audit](./audits/2026-12-21-backend-audit.md).

The current Drive bridge is Drive → Supabase, whereas the final target is Supabase-authoritative with a one-way human-readable Supabase → Drive mirror for only User Data, Admin Management Data and Golden Name/Subscriber data. Do not enable a new mirror direction until the sync conflict, retry and deletion semantics are reviewed.


## 21 December 2026 live migration corrections

- `mat-api` deployment version 15 is healthy. Supabase stores the operational profile and notification state; private mobile/blood-group fields are not returned by public profile reads.
- Firestore is no longer a profile write mirror or notification-state store. It is temporarily read for one-time legacy profile import and best-effort cleanup after account deletion. Remove that last read/cleanup path only after legacy profile import is verified.
- Registered account deletion and Guest self-deletion request/cancel now use Supabase. Scheduled Guest cleanup runs every 15 minutes after the 72-hour grace period.
- Automatic exam PB conversion uses a normalized ledger and a one-minute scheduled job. Manual conversion of permanent PB remains to be migrated.
- Live audit: 22 MAT tables, all RLS-enabled and no direct `anon`/`authenticated` table grants. The repository has 15 migration SQL files versus 21 applied in Supabase; six historical migration definitions still need recovery.


## Referential integrity and reproducibility

The live database has 22 user/profile foreign keys marked `NOT VALID` so all new/updated rows must reference a real Supabase student profile while existing orphaned legacy rows remain untouched. The current orphan counts and required reconciliation are recorded in the [backend audit](./audits/2026-12-21-backend-audit.md). Supabase reports 23 applied migrations but only 17 repository SQL files; 8 filenames mismatch, 7 applied versions are missing, and one duplicate promo file is not applied. Reconcile before any CLI-based rebuild or migration push.


## Promo PB data flow

New promo redemptions are handled by the Supabase Edge Function and atomic `mat_redeem_promo_atomic` RPC. The RPC updates `mat_students.pb` and `mat_students.promo_pb`, writes a permanent `mat_pb_entries` row with `source_type='PROMO'`, and creates matching `mat_promo_redemptions` and `mat_reward_ledger` records. The automatic two-hour settlement job only processes `source_type='EXAM'`, so promo PB remains permanent. Admin configuration and member override writes still need migration.


## Final owner storage contract and Step 4/5 implementation status — 21 December 2026

### Authoritative storage boundary

- Supabase is the only authoritative website database for all application data, including profile/user records, Admin Management, Golden Name access, operational state, exams, rewards/PB, notifications/activity, Friends, Likes and Promo records.
- Google Drive is only a private owner-facing mirror of three categories: User Data profile fields, Admin Management membership/audit, and Golden Name/subscriber grants.
- All other operational records remain Supabase-only. The mirror excludes XP/RP/PB, exam attempts, rewards, activity/notifications, Friends, Likes, Promo settings/redemptions, guest tokens and secrets.
- The website does not call the Drive mirror. The owner mirror is manually refreshed from Supabase; no Apps Script time trigger is installed.
- Historical Drive sheets remain intact for later reconciliation. The old Drive → Supabase bridge is disabled by default and requires `MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED=YES` to run. Do not delete historical tabs or run a backfill without source/target reconciliation.

See [Supabase → Drive owner mirror guide](./guides/SUPABASE_DRIVE_OWNER_MIRROR.md).

### Backup and availability boundary

- Added a free GitHub Actions encrypted artifact backup path with daily scheduling, a 25 MB encrypted archive cap, 7-day retention, and a temporary PostgreSQL restore drill.
- Required private repository secrets: `SUPABASE_DB_URL` and `MAT_BACKUP_ENCRYPTION_KEY`. The workflow skips safely until both are present. It has not yet been proven operational until a successful artifact/restore-drill run exists.
- Cloudflare R2 remains disabled because the owner does not want billing authorization. Do not activate R2 or any paid service.
- The existing stable backup branch protects source-code history, not database records. GitHub Actions encrypted artifacts protect database exports for a short retention window. The owner should download a verified artifact periodically for a separate offline copy.
- Cloudflare Pages and the PWA cache static study content; they do not provide live write failover. The primary Supabase database remains the only write authority. A second active MAT database and automatic active-active failover are not configured.

### Free-tier operating target

The live database is about 13 MB, far below Supabase Free's 500 MB database quota. Supabase Free includes 50,000 MAU and 5 GB egress; 100 daily users is a plausible target if API payloads stay small, static question-bank assets remain on Pages/PWA cache, and monthly egress remains below quota. This is a capacity target, not a load-test guarantee or uptime SLA. Monitor database size, egress and function errors before increasing traffic.

### Outstanding work

The Drive mirror must still be installed and run by the owner. The encrypted backup must still be activated by adding the two repository secrets and verifying one workflow run. Legacy Apps Script notification and rank jobs, Admin Management handlers, historical identity reconciliation and migration-history repair remain open. Do not call the full backend cutover or disaster recovery complete yet.
