# MAT backend action migration inventory

**Reviewed:** 21 December 2026  
**Production:** https://medical-admission-tracker.pages.dev/  
**Purpose:** Record what the browser actually calls today, separately from handlers that merely exist in the Edge Function.

## Routing rule

A server handler existing in `supabase/functions/mat-api/index.ts` does **not** mean the frontend uses it. The shared adapter in `js/integrations/global-league-system.js` selects Supabase only for non-Friends leaderboard reads and `presenceHeartbeat`. The feedback panel independently calls Supabase for `siteLikes` and `setSiteLike`.

## Verified direct Supabase routes

| Action family | Browser caller | Edge handler | Status |
|---|---|---|---|
| Weekly/monthly (non-Friends) leaderboard reads | `global-league-system.js` shared request adapter | `leaderboard` / `getLeaderboard` → `mat_get_leaderboard` RPC | Direct Supabase |
| Presence heartbeat | `global-league-system.js` shared request adapter | `presenceHeartbeat` | Direct Supabase |
| Site like read/write | `js/features/site-feedback.js` | `siteLikes`, `setSiteLike` | Direct Supabase |

Friends leaderboard is explicitly excluded from the direct leaderboard selector and still uses the compatibility API.

## Implemented in Edge Function, but not switched in the shared frontend adapter

The following handler families exist in the deployed source, but the shared adapter currently routes these actions to the legacy Apps Script URL. Do not call them "migrated" until frontend routing and parity tests are verified.

| Action family | Edge handler exists | Frontend routing today | Cutover blocker |
|---|---:|---|---|
| Registered signup/login | Yes: `registerUser`, `signup`, `login` | Legacy Apps Script | `mat_students` was empty in the last audit; preserve existing Firebase UID/profile mapping |
| Guest create/recovery | Yes: `createGuest`, `guestCreate` | Legacy Apps Script | `mat_students` empty; Guest token hash/ID continuity must be reconciled |
| Own profile read | Yes: `profile`, `getProfile` | Legacy Apps Script | Canonical profile import and privacy parity |
| Progress/history | Yes: `progress`, `getProgress` | Legacy Apps Script | Profile and exam-history parity; pagination/retention behavior |
| Profile update | Yes: `updateProfile`, `saveProfile` | Legacy Apps Script | Field/visibility parity and source reconciliation |
| Exam submission/rewards | Yes: `submitExam`, `recordExam`, `gameEnd` | Legacy Apps Script | Existing student rows, attempt idempotency, reward/PB ledger reconciliation |

These handlers must not be activated merely because their code exists. In particular, signup/Guest/profile/exam paths rely on `mat_students`, and exam rewards must not be duplicated or reset during import.

## Still legacy Apps Script workflows

The current frontend continues to call the Apps Script compatibility URL for these shared-adapter actions:

- Guest and registered account bootstrap, profile/progress refresh and profile edits.
- Guest deletion request/cancel, account settings, Gold Name visibility.
- PB conversion, streak synchronization, exam submission and student search.
- Friends directory/requests/connections and public profile detail fetches (the Friends integration independently posts to the Apps Script URL).
- Promo redemption, admin management, guest-deletion administration and related privileged operations remain Apps Script dispatcher capabilities; each UI caller still needs an individual route audit before migration.

The Apps Script dispatcher currently retains actions for promo/admin, profile, friends, account settings, guest deletion, exam, and maintenance. See `apps-script/Medical_Admission_Tracker_Backend.gs` for the current switch and capability implementation.

## Separate systems — not MAT API routes

- In-site notification state is partly maintained in Firebase Firestore/browser storage; it is not the Apps Script Telegram activity queue.
- Feedback form submission uses the separate `MED_CONTACT_ENDPOINT`; do not move it into the reward/profile API.
- Firebase Auth can remain the identity provider; eliminating Drive/Sheets does not require removing Firebase Auth.
- The Worker proxy is not selected by the current frontend config. Do not route traffic through it until production CORS and cache/rate-limit policy are corrected.

## Safe cutover gates

1. Obtain a complete Students source snapshot and read-only preview after Apps Script quota reset.
2. Require unique and reconciled user IDs, registered Firebase UIDs, Guest IDs/token hashes, and access-control lists.
3. Import idempotently into `mat_students`; reconcile profile-owned fields separately from operational state and reward ledgers.
4. Test each action against a safe test account and compare legacy vs Supabase outputs before switching that action family.
5. Verify authorization, privacy, idempotency, retry behavior and failure recovery; never expose service-role credentials.
6. Keep the legacy route available until the migrated frontend action has production smoke coverage.
7. Do not delete or clear Drive/Sheets data as part of this migration.

## Automated routing regression

`npm run test:api-routing` checks that the three verified direct Supabase families stay direct, Friends remains legacy, unverified profile/auth/exam actions are not accidentally switched by the common adapter, and the Edge handler/legacy compatibility boundaries still exist.
