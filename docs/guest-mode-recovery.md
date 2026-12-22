# Guest Mode Recovery Readiness

Guest Mode is **disabled in production**. Its complete historical source snapshot is preserved on the `guest-mode-archive` branch so it can be re-integrated later without rebuilding the feature from scratch.

## What is preserved

- A complete repository snapshot from before Guest Mode was paused, not just a handful of copied snippets.
- Historical frontend, account/profile, identity, claim, deletion and API implementation.
- Related Supabase migration history and the forward migration needed to restore the Guest account-type constraints.
- Existing tests and supporting documentation from that baseline.
- A detailed assistant-led integration playbook: [Guest Mode Restore Playbook](https://github.com/serakib/Medical-Admission-Tracker/blob/guest-mode-archive/docs/GUEST-MODE-RESTORE-PLAYBOOK.md).

## How future recovery will work

No one-click workflow is required. When the owner gives a clear instruction to restore Guest Mode, the assistant should:

1. Inspect the **current production deployment** at [medical-admission-tracker.pages.dev](https://medical-admission-tracker.pages.dev/) and confirm its Cloudflare Pages production branch and deployed commit.
2. Compare the current `main` code with the preserved `guest-mode-archive` baseline.
3. Restore the complete Guest feature set from the archive as a source reference, then adapt it to current files and APIs. Never overwrite current application files wholesale with the older snapshot.
4. Reconcile Supabase schema and migration history. Use forward-only migrations; never assume old Guest rows still exist.
5. Integrate the feature into the existing website and current routing, UI, auth and data architecture—do not create a separate website.
6. Run build, unit/regression, browser, auth, account-switching, deletion, exam, leaderboard, mobile and PWA/offline tests.
7. Report exact changes, test results and any external configuration still needed. Do not merge or deploy unless the owner explicitly authorizes it.

The goal is a complete, assistant-led restoration in one future instruction—not a user-operated button or a stale snapshot merge.

## Data and safety boundaries

- Historical Guest implementation code is preserved; **historical production Guest accounts/data are not**.
- Production Guest records were deleted from the verified Supabase tables. This archive is not a database backup.
- The Google Drive Students sheet must be checked separately if it is still an identity source; do not claim its rows were removed without verifying that source.
- Never restore secrets, service-role keys, tokens, or private student data from source history.
- Keep Guest Mode disabled until the owner asks to restore it and the complete integration and verification are finished.

## Production target

- Live website: https://medical-admission-tracker.pages.dev/
- Repository: https://github.com/serakib/Medical-Admission-Tracker
- Cloudflare Pages project: `medical-admission-tracker`
- Production branch: `main`
- Build command: `npm run build`
- Output directory: `.`

These deployment details were verified on 22 December 2026. Re-check them at the time of any future restoration.
