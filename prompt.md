# Guest Mode — Full Recovery & Integration Prompt

> Copy this entire prompt and send it as one instruction when you want Guest Mode restored.
> Target website: https://medical-admission-tracker.pages.dev/
> Repository: https://github.com/serakib/Medical-Admission-Tracker
> Preserved source branch: `guest-mode-archive`

---

## MASTER INSTRUCTION

I am authorizing you to fully recover the previously implemented Guest Mode from the `guest-mode-archive` branch and integrate it into my **existing Medical Admission Tracker website** at https://medical-admission-tracker.pages.dev/.

This is a complete implementation and integration task—not a request for a plan, a partial patch, a demo, a separate website, or a one-click workflow.

### 1. Start by identifying the real production code

1. Inspect the current live website: https://medical-admission-tracker.pages.dev/.
2. Inspect the Cloudflare Pages project, production branch, latest successful production deployment, deployed commit SHA, build command and output directory. Do not assume these settings or old commit hashes are still current.
3. Inspect the repository's current branches, latest `main` commit, working changes, recent commits and existing recovery documentation.
4. Treat the code actually deployed to the `pages.dev` production domain as the integration target. Do not confuse it with the old GitHub Pages URL or an outdated deployment.
5. Confirm which branch Cloudflare currently deploys. If it is no longer `main`, adapt the workflow to the verified production branch and explain the discrepancy.

### 2. Recover the complete historical implementation

Use the `guest-mode-archive` branch as the preserved source of truth for the old Guest Mode implementation. Read:

- The complete archive repository tree—not only the files listed in documentation.
- `docs/GUEST-MODE-RESTORE-PLAYBOOK.md` for the integration map, migration inventory, configuration checks and test matrix.
- The historical frontend, account/profile, identity/session, claim, deletion, API, database migration, PWA/offline, tests and documentation files.
- The archived `package.json`, lockfile and relevant dependency versions.

Search the entire archive for Guest-specific symbols, local-storage keys, identity flags, UI elements, API actions, SQL objects, RLS policies, RPCs, triggers, scheduled jobs and tests. Follow their callers and dependencies. Do not omit a component merely because it is not mentioned in the playbook.

### 3. Integrate into the current website—do not replace it

1. Compare the archive with the current production source file by file and feature by feature.
2. Port and adapt the complete Guest functionality into the current architecture. Do not copy the old repository snapshot over current files wholesale, and do not merge the archive branch into production as a shortcut.
3. Preserve all current registered-user functionality, design, routes, responsive layouts, Dashboard, Question Bank, exams, leaderboard, profile, notifications, rewards, Supabase integration, PWA/offline behavior and existing data.
4. Reuse the current site's design system and interaction patterns. Guest Mode must look and behave like a native part of the existing app.
5. Do not create a second website, separate app, duplicate login system or disconnected Guest database.
6. Keep Guest Mode disabled until the complete implementation, security review and tests pass. Do not expose unfinished Guest UI during development.

### 4. Restore the full Guest lifecycle

Restore and integrate all historically supported Guest capabilities that remain compatible with the current product, including:

- Explicit, user-initiated Guest account creation and clear consent. Never create Guest accounts automatically or silently.
- Guest identity/session initialization, persistence, reload and sign-out behavior.
- Guest profile and account settings.
- Guest-specific data/state, activity and supported app features.
- Correct separation between Guest and registered identities.
- Guest-to-registered account claim/conversion flow, including safe data reconciliation and duplicate/conflict handling.
- Guest account deletion and the intended verification/cancellation flow.
- Any supported retention/expiry behavior, but do not reintroduce a policy that was explicitly removed or contradicted by the latest owner decisions.
- Correct behavior when switching between Guest and registered accounts, including clearing or isolating identity-specific cached state.
- Clear handling of restricted features and authentication transitions.

Follow the latest explicit requirements in the current repository and conversation. If historical code conflicts with a newer requirement, the newer requirement wins. Do not revive superseded behavior just because it exists in the archive.

### 5. Restore backend, database and security—not just UI

Audit and integrate all required server-side pieces:

- Supabase tables, columns, constraints, indexes, triggers, functions/RPCs, RLS policies and scheduled jobs.
- `mat-api` Edge Function authentication, Guest token/session validation, allowed actions, claim and deletion logic.
- Firebase authentication or identity integration where the current architecture still requires it.
- Google Sheets / Apps Script identity synchronization where applicable.
- Data ownership and authorization checks on every protected server-side operation.

Before making database changes:

1. Inspect the live Supabase schema, migration history, constraints, RLS policies, functions and scheduled jobs.
2. Identify which historical migrations were already applied, superseded, reversed or are no longer valid.
3. Create new, forward-only migrations adapted to the actual current database. Do not blindly replay old migration files or rewrite applied migration history.
4. Preserve registered-user records and constraints.
5. Restore only the Guest database objects actually required by the integrated implementation.
6. Make migrations safe to retry where practical and document rollback/disable behavior.
7. Never recreate deleted historical Guest accounts or invent missing user data.
8. Never run destructive database operations or delete existing data without fresh, explicit authorization.

Enforce authorization on the server and database. Hiding a button or route is not sufficient. Guest tokens must not be able to impersonate registered accounts or access another user's data. Do not expose Supabase service-role keys, Firebase private credentials, tokens or other secrets in client code, logs or commits.

### 6. Verify external configuration

Inspect the actual current configuration for:

- Cloudflare Pages production and preview variables.
- Supabase project URL, public key, Edge Function secrets and deployed function version.
- Firebase project/auth configuration.
- Apps Script Script Properties and Google Sheets access, if still part of the active identity path.
- Service worker, cache versioning, offline fallback and PWA install behavior.

Reuse verified existing configuration only. Do not invent credentials or print secret values. If an external credential or access permission is missing, finish all safe source work and clearly identify the exact remaining owner action.

### 7. Test the complete system

Run the repository's full available test suite and build. Add or update regression tests as necessary.

At minimum verify:

- Registered-user login, logout, account deletion and all existing registered-user flows remain correct.
- Guest account creation is deliberate and consent-based.
- Guest session survives reload and behaves correctly offline/online as designed.
- Guest data is isolated from every other identity.
- Guest cannot access registered-user data or perform unauthorized server actions.
- Guest-to-registered claim/conversion works, including conflict and retry cases.
- Account switching does not leak cached profile, activity, attempts, likes, rewards or leaderboard data.
- Guest deletion, verification, cancellation and applicable retention behavior work correctly.
- Dashboard, Question Bank, exams/quizzes, leaderboard, profile, friends, notifications, rewards and other supported areas follow their intended Guest access rules.
- Mobile, desktop, PWA install, service worker update and offline behavior work.
- API and database authorization tests reject invalid, expired or mismatched identities.
- No unintended Guest UI or account creation appears before activation is authorized.

Use real browser tests where available. Fix failures and rerun the relevant tests. Do not report a test as passed unless it actually ran successfully.

### 8. Work and deployment boundaries

- Follow my latest repository/branch instructions. Do not assume an old branch or PR preference overrides a newer explicit instruction.
- Do not merge a PR yourself.
- Do not deploy, change production settings/secrets, run a production migration, or activate Guest Mode in the live site unless I explicitly authorize that production action.
- If I authorize direct production work in the same instruction, still verify the target branch and deployment configuration first.
- Do not delete unrelated files, data or historical migration records.
- Keep the archive branch intact as a recovery source.
- Do not claim full completion if any essential layer remains unimplemented or unverified.

### 9. Final acceptance report

At the end, report concisely:

1. Exact production branch and deployed commit inspected.
2. Guest features restored and integrated.
3. Files changed.
4. New database migrations and backend/API changes.
5. External configuration required, if any—without exposing secrets.
6. Tests/build/browser checks actually run and their real results.
7. Whether changes are only committed, deployed to preview, or live in production.
8. Any remaining blocker or limitation.

The work is complete only when the full compatible Guest Mode implementation is integrated into the existing MAT codebase, all required backend/database pieces are addressed, registered-user behavior is preserved, and the relevant tests pass.

**Do not stop after writing a plan. Execute the implementation, fix failures, and verify it end to end. If a real permission, credential, destructive-action approval or external dependency blocks a step, stop only at that boundary and explain exactly what is needed.**

---

## Important source note

The archive preserves historical source code and migration history; it is not a backup of deleted production Guest accounts or private user data. Historical credentials must never be restored from source history. The Google Drive Students sheet, if still connected, must be checked separately before claiming that all Guest records have been removed or restored.
