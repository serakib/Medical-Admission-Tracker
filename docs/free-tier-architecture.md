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

## Current implementation snapshot (21 December 2026)

- Production Cloudflare Pages site is reachable; the latest deployment for commit `9e6e6f71d29c460ccf0c6faf2d2baf322fd35868` reached stage `success`.
- Supabase `mat-api` is deployed at API version `2026.12.21.7`; its health endpoint returned HTTP 200 with database status `ok`.
- The shared frontend API adapter and Friends integration now route supported core API actions to Supabase. Site Likes also use Supabase directly.
- Implemented handler families include registration/Guest creation, profile/progress/update, exam submission via `mat_submit_exam`, account settings, Golden Name visibility, streak sync, leaderboard, presence, likes, student search, Friends lifecycle and public profile/note.
- A handler being present does not prove complete user-facing parity. PB conversion, account/Guest deletion, promo redemption/admin workflows, full notification processing and scheduled rank/PB jobs remain incomplete or require explicit end-to-end verification.
- The Edge Function does not proxy unsupported actions to Apps Script. It returns HTTP 501 with `FEATURE_NOT_MIGRATED`; the core website API therefore does not wait on the legacy Apps Script service.
- The previous data audit found `mat_students` empty while some operational tables contained historical rows. No legacy Students/history import has been performed; new views can be empty or contain only new Supabase records until later reconciliation.
- The Apps Script Drive-to-Supabase bridge remains a controlled migration tool. Its prior UrlFetch daily quota exhaustion means do not repeatedly retry it; historical import is a separate authorized task.
- Cloudflare Worker proxy is not used by the frontend. Keep it out of the production request path unless CORS, cache and rate-limit behavior are reviewed and measured.
- R2 was not enabled in the last account audit; encrypted backup workflow remains manual-only and no successful upload/restore drill has been recorded.

For exact action coverage and test boundaries, see [backend action inventory](./backend-action-migration-inventory.md) and [backend data mapping](./backend-data-mapping.md).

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

Keep the Supabase-only core adapter. Complete each unsupported action on Supabase and test it before enabling the feature; do not restore Apps Script fallback. Keep legacy source only for controlled historical-data reconciliation.

### Phase E — Drive runtime retirement

After all production paths and scheduled jobs are Supabase-native, stop Apps Script runtime calls. Retain Drive exports only as a manually managed archive if desired. Do not delete the old workbook as part of cutover.

### Phase F — backup verification and measured optimization

Enable R2, create a private bucket and bucket-scoped token, configure GitHub Actions secrets/variables privately, run a manual encrypted backup, verify its checksum and perform a restore into a separate empty database. Only then enable a recurring schedule. Consider KV/Worker caching only after measuring actual public read load and cache correctness.

## Definition of done

- No core Medical API browser request falls back to Apps Script. Separately configured contact/feedback and controlled migration utilities must be audited independently.
- Supabase is the only source of truth for all mutable MAT records.
- All existing registered and Guest identities are preserved and reconciled.
- Exam/reward/PB, rank, friend, notification, promo/admin and deletion workflows pass regression tests.
- RLS and server-side authorization are verified; no service-role secret is exposed to the browser.
- Encrypted backup upload and separate-target restore drill both pass.
- Pages static assets remain directly served; Worker/KV are used only where measured value exceeds their complexity.
- No paid dependency or unapproved data deletion was introduced.
