# Guest Mode Restore Playbook

> Purpose: make a future Guest Mode restoration an assistant-led integration task that can be completed from one clear owner instruction. This is not a one-click workflow and does not authorize activation, merge or deployment by itself.

## 1. Canonical sources

| Item | Reference |
|---|---|
| Live production website | https://medical-admission-tracker.pages.dev/ |
| Repository | https://github.com/serakib/Medical-Admission-Tracker |
| Production source branch | `main` |
| Preserved full source snapshot | `guest-mode-archive` |
| Preserved snapshot baseline | `b4d6e91be6332516deb4a08aee558c964ed66334` |
| Archive branch revision when this playbook was prepared | `7403d66aacc41c35eaa67f6fe87eb48206493b2d` |
| Production source revision verified 22 Dec 2026 | `64bbe90a8e804dff56aa18fa0c0633a606fbf378` |
| Cloudflare Pages project | `medical-admission-tracker` |
| Cloudflare production build | `npm run build`, output `.` |

Always re-query the live deployment and repository before restoring. The commit hashes above are historical anchors, not assumptions about the future live version.

## 2. What the archive contains

The `guest-mode-archive` branch is a **full repository snapshot**, intentionally retained because Guest Mode is intertwined with shared application files. It preserves the pre-pause codebase and its dependencies, not only a few extracted Guest files.

Core implementation surfaces include:

- `js/app.js`: app startup, identity resolution, authentication transitions, account/profile UI, account actions and legacy Guest compatibility.
- `js/integrations/global-league-system.js`: Guest identity/session compatibility, profile/state handling, claim and deletion helpers, and account-backed feature integration.
- `js/integrations/integrated-features.js`: connected feature behavior and account-dependent workflows.
- `js/integrations/leaderboard-experience.js`: leaderboard/profile/friend-related account integration.
- `index.html`, `offline.html`, `404.html`: app shell, account/profile markup, navigation and script loading.
- `supabase/functions/mat-api/index.ts`: server-side auth, Guest-token compatibility, account claim/deletion actions and feature APIs.
- `supabase/migrations/`: historical schema and Guest-related migration history.
- `scripts/`: existing PWA, account, API, profile, navigation and regression tests.
- `student-guide.html`: account and access guidance.
- `package.json` and `package-lock.json`: dependency and build/test baseline.

Do not assume this list is exhaustive. Inspect the complete archive tree and search for Guest identity flags, storage keys, API action names, SQL objects, UI selectors and tests before changing code.

## 3. Integration map and dependency audit

Before editing, build a current-vs-archive map for every Guest-related symbol and its callers:

1. **Identity lifecycle** — account detection, session initialization, persisted local state, anonymous identity IDs, sign-in/sign-out transitions and account switching.
2. **Frontend entry points** — account creation, guest continuation, profile, dashboard, practice/exam entry, navigation, account settings and delete controls.
3. **State/data paths** — profile fields, attempt history, question coverage, XP/RP/PB, notifications, friends, likes, leaderboard snapshots and locally cached state.
4. **API contract** — every Guest-specific action, payload, auth header/token, response shape, error path and server-side authorization guard.
5. **Database objects** — tables, columns, constraints, indexes, triggers, RPCs, RLS policies, cron jobs and deletion audit/scheduler objects.
6. **External dependencies** — Firebase identity/configuration, Supabase project URL and public key, Apps Script/Google Sheets identity sync, Cloudflare Pages settings and runtime variables.
7. **PWA/offline behavior** — cached shell, service-worker versioning, offline account messaging and stale-cache invalidation.
8. **Tests/docs** — all tests and user-facing copy that assumes Guest behavior.

For each item record: archive path + symbol, current-main equivalent, compatibility status, required adaptation, test covering it, and whether it needs a database/config change.

## 4. Database and migration rules

The archive includes historical Guest migration history, including these important files:

- `supabase/migrations/20261221044000_schedule_guest_account_deletion.sql`
- `supabase/migrations/20261222161000_guest_seven_day_retention.sql`
- `supabase/migrations/20261222172000_guest_data_claim_and_disable_guest_deletion.sql`
- `supabase/migrations/20261222180100_restore_guest_account_type_constraints.sql`

Migration filenames and current database state must be inspected at restoration time. Do not blindly replay historical migrations: some may already have been applied, superseded, or intentionally reversed.

Current production has a restrictive registered-only account-type constraint. A future restore must plan a **new forward-only migration** that:
- verifies current constraints and existing rows first;
- permits only the intended Guest and Registered account types;
- preserves registered-account constraints and data;
- reinstates only the Guest tables/columns/policies/RPCs/jobs actually needed;
- uses least-privilege RLS and server-side authorization;
- does not recreate deleted student records;
- is idempotent or safely guarded where practical;
- has a documented rollback/disable plan that does not destroy user data.

Never edit or delete already-applied migration history to simulate a rollback. Never run a destructive cleanup as part of restoration without a fresh explicit owner authorization.

## 5. Configuration and secrets

The archive stores source/configuration templates only. At restore time, inventory the actual Cloudflare Pages production/preview variables, Supabase secrets, Firebase settings, Apps Script Script Properties and Google Sheets access.

- Reuse existing valid project configuration only after verifying it.
- Do not print or commit secret values.
- Do not invent missing credentials.
- If a required integration is unavailable, finish the source integration as far as safely possible and report the exact owner action needed.
- Verify that public browser bundles contain no service-role keys or private credentials.

## 6. Future one-instruction execution protocol

When the owner says to restore Guest Mode:

1. **Pin the actual target**: inspect `medical-admission-tracker.pages.dev`, Cloudflare Pages project configuration, production deployment commit, `main` SHA and any in-progress changes.
2. **Protect current work**: inspect git history/status/branches and preserve the current production source. Never overwrite unrelated recent MAT work.
3. **Diff the whole dependency surface**: compare current `main` with this archive snapshot and enumerate every required file, symbol, schema object and test.
4. **Build an integration branch** from the current production source (use the owner's current branch/PR preference). Cherry-pick or port the Guest implementation selectively; do not merge the full archive branch.
5. **Integrate all layers**: UI, identity/session lifecycle, profile/state, API, Supabase schema/RLS/RPC/cron, external configuration, PWA/offline, documentation and tests.
6. **Restore user flows**: guest creation must require deliberate user action and clear consent; do not silently create accounts. Preserve registered-account behavior and security.
7. **Test thoroughly**: build, full test suite, browser smoke, Guest create/use/reload, sign-in/claim, account switching, Guest deletion/cancellation/expiry, registered login and deletion, exam/quiz, leaderboard/friends, notifications, mobile layouts, offline/PWA and server-side unauthorized requests.
8. **Verify live target only after authorized deployment**: confirm the Cloudflare Pages production deployment uses the intended commit and re-test the exact `pages.dev` URL.
9. **Report**: list changed files, migrations, config requirements, test outputs, deployment URL/commit and any unresolved limitation.

Complete the implementation in one continuous task where possible. If an external credential, unavailable data source, migration approval, or a failing test blocks completion, stop at that boundary, explain it precisely, and continue after the owner resolves it. Do not claim full recovery while any layer remains unverified.

## 7. Non-negotiable boundaries

- Guest Mode stays off until the owner explicitly requests restoration.
- No old Guest production records are included in this archive; deleted records cannot be recreated from source.
- The Google Drive Students sheet is a separate identity source and must be checked independently if still connected.
- Do not deploy, merge, alter production settings/secrets, or delete data without explicit owner authorization.
- Preserve all registered-user features, existing MAT functionality and current production work.
- Do not build a separate Guest website. Integrate into the existing Cloudflare Pages application.

## 8. Readiness statement

This archive is intended to be a complete source starting point. It is not proof that future restoration will be a literal file copy: current production code, schema, auth contracts and deployment settings must always be reconciled first. The goal is to avoid rebuilding Guest Mode and to make the future restoration a single assistant-led implementation task with clear verification.
