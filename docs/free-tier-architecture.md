# MAT free-tier architecture and migration runbook

**Last reviewed:** 21 December 2026  
**Production site:** https://medical-admission-tracker.pages.dev/  
**Repository:** serakib/Medical-Admission-Tracker  
**Supabase project:** fdxyuutghjhnwoyntbmi

## Objective

Move Medical Admission Tracker to a near-zero Google Drive/Sheets runtime dependency while staying on free tiers, preserving all existing accounts and records, and minimizing duplicated services and API hops.

## Target responsibility map

| Layer | Owns | Explicitly does not own |
|---|---|---|
| Cloudflare Pages | Static UI, question-bank JSON/data, images, fonts, versioned assets | User profiles, rewards, exam records |
| Supabase Postgres | Canonical student profiles, user state, exam/reward ledgers, PB, ranks, friends, notifications, presence, likes, promo and admin/access records | Static public question-bank files |
| Supabase Edge Functions | Authentication verification, authorization, validation, transactional workflows, scheduled backend logic | Browser-delivered secrets |
| Firebase Auth | Registered-user authentication identity | Profile database or application balances |
| Cloudflare Workers | Only measured edge gateway/cache/rate-limit needs | Mandatory proxy for every API request |
| Cloudflare KV | Optional bounded public cache/config only | Canonical or sensitive application data |
| Cloudflare R2 | Encrypted database backup archives | Live transactional database |
| Google Drive/Sheets | One-time migration source and optional manually retained archive/export | Runtime profile lookup, app writes, admin authorization, scheduled jobs |

**No D1 for now.** The current data is relational and already resides in Supabase. Adding D1 would introduce a second database and synchronization cost without an established use case.

## Free-tier efficiency rules

1. Serve static assets directly from Pages. Do not fetch static question data through an Edge Function or Worker.
2. Keep one canonical copy of each mutable record in Supabase.
3. Select only required columns and paginate history/list endpoints.
4. Cache only public, non-personalized reads with short, explicit TTLs. Never cache authenticated profile responses, authorization decisions, reward balances or writes.
5. Do not add a Worker hop unless measurements show a benefit. Worker free quotas are shared across deployed Workers; unnecessary proxying adds latency and consumes requests.
6. Use KV only if public read traffic justifies a small cache. Do not mirror Postgres tables into KV.
7. Keep scheduled jobs idempotent and bounded; monthly cleanup may remove only eligible old activity-log rows, never user profiles, balances, exam attempts or ledgers.
8. No paid upgrades, no unapproved data deletion, and no secrets in source control or chat.

## Current implementation snapshot

- mat-api Edge Function is deployed and its health endpoint has previously returned HTTP 200 with database status ok.
- Confirmed frontend direct-to-Supabase cutovers currently include public weekly/monthly leaderboard, presence heartbeat and site likes.
- The deployed Edge Function also contains handler code for registered signup/login, Guest creation, profile/progress, profile updates and exam submission. **Handler code is not proof of a production frontend cutover or safe activation**: the frontend must be checked per action, and these paths depend on mat_students, which was empty in the last audit.
- The remaining Apps Script dispatcher still exposes profile, search, friend, account settings, promo/admin, deletion, notification-queue and scheduled rank/PB actions. Treat each as legacy until the frontend route, server implementation, data parity and tests are verified together.
- Other workflows still use the Apps Script compatibility path; do not infer full migration from the three direct routes or from the mere presence of an Edge Function handler.
- mat_students was empty in the last read-only audit, while operational tables already contained records. Profile/auth/exam/reward cutover is therefore blocked.
- The Apps Script Drive-to-Supabase bridge exists for a controlled, one-time import but has not completed live source reconciliation. The Apps Script UrlFetch daily quota was exhausted at last report.
- The current Worker proxy was found to omit the production Pages origin from its CORS allowlist and returns Cache-Control: no-store. Do not route production traffic through it until reviewed and fixed.
- Cloudflare R2 was not enabled during the last account audit. The encrypted backup workflow is manual-only and has not completed a live upload or restore drill.

For exact action ownership and the current cutover gate, see [backend data mapping](./backend-data-mapping.md).

## Migration phases and release gates

### Phase A — inventory (safe to do now)

- Inventory every frontend action, Apps Script dispatcher action, trigger and Edge Function route.
- Mark each as DIRECT_SUPABASE, EDGE_PARTIAL, LEGACY_APPS_SCRIPT or STATIC_PAGES.
- Identify every remaining Drive/Sheets read/write and its caller.
- Add tests for routing and ensure no sensitive response is cached.

### Phase B — profile and identity import (blocked on source access)

- Obtain a complete source snapshot of Students and access-control lists.
- Run the read-only Apps Script preview; require readyToSync: true.
- Import in idempotent batches while preserving Firebase UIDs, Guest IDs and token hashes.
- Reconcile row counts and profile-owned fields. Never let profile import overwrite XP/RP/PB, exam history or reward ledgers.
- Move admin and Premium Name access authority to protected Supabase tables only after explicit count and role reconciliation.

### Phase C — complete Edge Function coverage

Migrate and test profile read/update, signup/login mapping, Guest lifecycle, student search, friend requests, notifications, promo redemption/admin, account deletion, scheduled PB settlement, rank reviews and activity queue. Every mutation needs server-side identity checks, authorization, idempotency where retryable, and audit coverage where privileged.

### Phase D — incremental frontend cutover

Switch one action family at a time after parity tests pass. Keep legacy fallback for untouched actions. Remove fallback only after static search and runtime telemetry show no remaining caller.

### Phase E — Drive runtime retirement

After all production paths and scheduled jobs are Supabase-native, stop Apps Script runtime calls. Retain Drive exports only as a manually managed archive if desired. Do not delete the old workbook as part of cutover.

### Phase F — backup verification and measured optimization

Enable R2, create a private bucket and bucket-scoped token, configure GitHub Actions secrets/variables privately, run a manual encrypted backup, verify its checksum and perform a restore into a separate empty database. Only then enable a recurring schedule. Consider KV/Worker caching only after measuring actual public read load and cache correctness.

## Definition of done

- No production browser request or scheduled job calls Apps Script or reads Google Sheets.
- Supabase is the only source of truth for all mutable MAT records.
- All existing registered and Guest identities are preserved and reconciled.
- Exam/reward/PB, rank, friend, notification, promo/admin and deletion workflows pass regression tests.
- RLS and server-side authorization are verified; no service-role secret is exposed to the browser.
- Encrypted backup upload and separate-target restore drill both pass.
- Pages static assets remain directly served; Worker/KV are used only where measured value exceeds their complexity.
- No paid dependency or unapproved data deletion was introduced.
