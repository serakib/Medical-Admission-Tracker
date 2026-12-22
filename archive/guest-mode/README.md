# Guest Mode Preservation Archive

This branch preserves the complete repository snapshot from `main` at commit `b4d6e91be6332516deb4a08aee558c964ed66334` (2026-12-22) so the paused Guest Mode implementation can be recovered without reconstructing intertwined code.

## Why the full snapshot is retained

Guest Mode is not isolated to one module. Its compatibility, identity, UI, account-claim, deletion, and API logic is intertwined with shared application files. Keeping the entire source tree at this exact baseline is safer than extracting partial snippets that could omit dependencies.

## Main Guest Mode implementation locations

- `js/app.js` — identity detection, legacy Guest compatibility, auth transitions, account UI and deletion state.
- `js/integrations/global-league-system.js` — Guest feature switch, legacy Guest session and profile compatibility, Guest claim/preservation and deletion helpers.
- `index.html`, `offline.html`, `404.html` — account UI, legacy Guest deletion controls and integration loading.
- `supabase/functions/mat-api/index.ts` — Guest-token compatibility, account claim, disabled creation guard and legacy deletion actions.
- `supabase/migrations/20261221044000_schedule_guest_account_deletion.sql` — existing Guest deletion scheduler.
- `supabase/migrations/20261222161000_guest_seven_day_retention.sql` — Guest retention migration history.
- `supabase/migrations/20261222172000_guest_data_claim_and_disable_guest_deletion.sql` — Guest claim and deletion compatibility migration.
- `scripts/test-pwa.mjs` — regression assertions for paused Guest Mode and legacy recovery/deletion paths.
- `student-guide.html` — public account-access guidance.

## Recovery rules

1. Do not merge this archive branch wholesale into a future, newer `main`; use it as a source reference and selectively restore/rebase Guest Mode components.
2. Re-check current auth, database schema, API contracts, account-deletion policies and migrations before re-enabling.
3. Keep Guest Mode disabled in production until a deliberate feature-flag change and full regression test are approved.
4. This branch contains source code and migration history only. It is **not** an export of live Supabase student/account records. Do not commit private production data, tokens, secrets, or credentials to Git.
5. Applied database migrations are historical records; removing SQL files from the application branch does not reverse database changes.

## Baseline

- Source branch: `main`
- Source commit: `b4d6e91be6332516deb4a08aee558c964ed66334`
- Archive branch: `guest-mode-archive`


## One-click recovery entry point

The current `main` branch includes a manual GitHub Actions workflow named **Restore Guest Mode Source** at `.github/workflows/restore-guest-mode.yml`.

Run it from **Actions → Restore Guest Mode Source → Run workflow**. It creates a recovery branch from the current Main, restores the preserved Guest implementation files from this archive, and opens a review PR. It does not merge or deploy. This makes the source recovery a one-click operation while keeping production activation under explicit review.

The archive is a source snapshot, not a production database backup. Production Guest records were permanently deleted and are not recoverable from this branch.
