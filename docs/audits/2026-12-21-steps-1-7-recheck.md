# MAT roadmap recheck — steps 1–7

**Date:** 21 December 2026  
**Repository:** `serakib/Medical-Admission-Tracker`  
**Audited branch:** `main`  
**Latest audit commit before this report:** `28b6e9a4ce16fa42752605d22e51df01ebdaa7c7`  
**Production:** https://medical-admission-tracker.pages.dev/  
**Supabase project:** `fdxyuutghjhnwoyntbmi`  
**Live Edge Function:** `mat-api` v18

This is an evidence-based progress estimate for roadmap steps 1–7 only. Scores are equal-weighted across the seven steps. A partially implemented feature is not counted as complete merely because its code exists.

## Confirmed current state

- Cloudflare Pages production homepage returned HTTP 200.
- Cloudflare Pages production deployment for commit `b4d840ffc4dad0598b05e83d3d319c3c3e83bf2f` completed successfully.
- Supabase `mat-api` v18 health returned HTTP 200, `status: ok`, `database: ok`.
- GitHub Actions build, validation, live smoke test and Chromium startup test passed for commit `b4d840ffc4dad0598b05e83d3d319c3c3e83bf2f`.
- `adminBootstrapStatus` was added to v18. A request without Firebase ID token or Guest token was rejected. Real authenticated Admin/Non-Admin verification remains untested.
- Activity notifications now have a recipient-scoped Supabase feed endpoint and frontend hydration. Real account round-trip and read/archive/delete cross-device tests remain untested.
- All 22 current MAT tables have RLS enabled. Direct table grants to `anon` and `authenticated` are zero. The security advisor reports 22 informational RLS/no-policy findings, consistent with the server-only table access model. The performance advisor reports 23 unused-index findings and one duplicate-index warning; no index was dropped because workload/load-test evidence is not yet sufficient.
- The current schema has 24 foreign keys; 23 remain `NOT VALID` pending identity reconciliation.
- `mat_students` currently has 1 row. The checked joins still show 4 orphaned `mat_user_state`, 4 `mat_exam_attempts`, 13 `mat_reward_ledger`, 10 activity actor and 3 friend-sender rows.
- Supabase has 23 applied migrations; repository has 17 migration SQL files. Fifteen applied versions lack exact filename matches: eight repository files have timestamp-mismatched equivalents, seven applied definitions are missing from the repository, and one repository file is an extra unapplied duplicate promo migration. Do not run `supabase db push` or reset until a reviewed migration baseline is restored.
- The Supabase → Drive owner mirror code is committed but not installed/populated in the owner's Apps Script project.
- The free encrypted GitHub artifact backup failed PostgreSQL password authentication. No verified encrypted artifact or restore drill exists. R2 remains disabled; no paid service or billing authorization was enabled.

## Step-by-step score

| Step | Scope | Progress | Evidence and remaining gate |
|---|---|---:|---|
| 1 | Complete data-flow inventory | **75%** | Frontend/Supabase/Apps Script/Drive boundaries and major triggers are mapped. Remaining: finish every frontend action and legacy trigger caller, reconcile Firestore compatibility reads and document all unsupported actions. |
| 2 | Supabase database foundation | **65%** | 22 RLS-enabled tables, server-only table grants, exam/reward and promo atomic RPCs, PB provenance ledger and constraints exist. Remaining: migration history reproducibility, 23 unvalidated FKs, orphan identity reconciliation and duplicate `mat_students`/`mat_user_state` authority. |
| 3 | Complete backend feature migration | **55%** | Core profile, Guest, exam, leaderboard, Friends, Likes, presence, account deletion, Guest self-deletion, promo redemption, notification state/feed and role bootstrap handlers exist. Remaining: manual PB conversion, Admin Management, Admin promo/member overrides, Golden Name administration, deletion approvals, scheduled rank workflows and authenticated E2E coverage. |
| 4 | Supabase-first Drive mirror | **25%** | One-way mirror code and guide exist; legacy Drive→Supabase importer is disabled by default. Remaining: owner-side installation, private workbook creation, read-only preview, successful population and reconciliation of the three approved groups. |
| 5 | Authentication and security | **80%** | Firebase ID tokens are verified server-side; Guest tokens are hashed; RLS is on all MAT tables; browser table grants are zero; default privileges are hardened; admin role bootstrap now exists. Remaining: authenticated Admin/Guest E2E, privileged action coverage, identity import and removal of legacy Firestore compatibility reads after reconciliation. |
| 6 | Resilient UI, cache, retry and offline behavior | **70%** | Static PWA shell, offline entry, cached question data, silent background cache refresh, local notification fallback and exam pending queue exist. Remaining: real-device offline/online verification, broader retry/backoff and durable reconciliation of queued writes across account/device changes. |
| 7 | Layered hosting, API and recovery | **55%** | Cloudflare Pages production, GitHub Pages secondary deployment, static/PWA cache and direct Supabase Edge API exist. Remaining: Worker proxy CORS/cache hardening before use, successful encrypted backup + restore drill, operational recovery runbook and a tested secondary database strategy. Free-tier live DB failover is not currently available. |

### Combined progress for steps 1–7

[
(75+65+55+25+80+70+55)/7 = 60.7\%
]

**Confirmed working estimate: 61% for steps 1–7 combined.**

This is not the completion percentage for the entire 12-step roadmap. The remaining five steps have not been re-audited in this report. The previous 51% figure was too rough and should not be treated as a verified score.

## Ordered work required to reach 100%

1. Finish the full action/trigger/storage inventory and keep it synchronized with code.
2. Reconcile the 23 applied migration definitions and establish a reproducible baseline; reconcile identities before validating the foreign keys. Never delete orphan rows as a shortcut.
3. Complete manual PB conversion, Admin/Promo/Golden Name workflows, Guest deletion review, notification reconciliation and scheduled ranking; add authenticated Registered/Guest E2E tests.
4. Install and run the owner-only Supabase → Drive mirror; verify the three allowed groups and private sharing. Keep all operational data out of Drive.
5. Complete authenticated security tests for Admin, Super Admin, Registered and Guest identities; remove Firestore compatibility reads only after a verified import.
6. Test offline start, cached question-bank availability, reconnect, pending exam submissions and account-switch boundaries on real browsers/devices.
7. Fix the private backup connection, produce an encrypted backup artifact, verify it, restore it into a separate empty PostgreSQL database, and document recovery. Do not enable R2 or any paid service without explicit user approval.

## Safety / data guardrails

- No Supabase reset, blind `db push`, destructive cleanup or historical import was performed.
- No Google Drive sheet or existing operational record was deleted.
- No service-role key, database password or backup encryption key is included in this report.
- No Cloudflare billing, R2 subscription, card or PayPal authorization was enabled.
- The production website remains Cloudflare Pages: `https://medical-admission-tracker.pages.dev/`.


## Follow-up verification — Guest deletion copy and latest production deployment

**Follow-up commit:** `fd668e4c9b223363f53c6f26b0229b845ae407e5`  
**Cloudflare production deployment:** `b48f36c4-bed8-4d85-b84d-576653d7bf4b` — deployment stage `success`  
**GitHub Actions run:** `50736013923` — build, validation, GitHub Pages deployment, live smoke test and Chromium startup test all `success`.

A consistency defect was found: the Supabase Guest deletion workflow enforces a 72-hour grace period, while the static account-deletion text still said 24 hours. The wording was corrected in `index.html`, `offline.html` and `404.html`. All three files were re-read from `main` and verified to contain `72 hours` and no longer contain `24 hours`.

A fresh production scrape (`maxAge: 0`) then returned HTTP 200 for the homepage, `/offline.html` and `/404.html`. All three production responses contained the 72-hour wording and did not contain the obsolete 24-hour wording. This supersedes any stale cached crawl that still displays the earlier copy.

The underlying database/migration, account E2E, Drive mirror, encrypted backup/restore and other outstanding gates in the main report remain open. No database migration, reset, data import, deletion, paid service or billing change was performed in this follow-up.
