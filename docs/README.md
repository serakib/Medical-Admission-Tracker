# 📚 Documentation Hub

Documentation reflects the current Supabase-first runtime and the staged historical-data migration.

- [Development guide](DEVELOPMENT.md) — local setup, build, validation and CI workflow.
- [Backend action inventory](backend-action-migration-inventory.md) — which frontend actions are implemented on Supabase and which still return `FEATURE_NOT_MIGRATED`.
- [Backend data mapping](backend-data-mapping.md) — storage authority, legacy data boundaries and reconciliation safeguards.
- [Free-tier architecture runbook](free-tier-architecture.md) — current hosting/backend design, free-tier constraints and remaining migration gates.
- [Project information](project/README.md) — architecture, governance, roadmap and authors.
- [Technical setup guides](guides/README.md) — Firebase, legacy Apps Script compatibility, API and question-bank maintenance.
- [Student and feature wiki](wiki/README.md) — getting started, exams, profiles, points, friends and troubleshooting.
- [Release process](RELEASING.md) — validation and publishing a version.
- [Repository management](REPOSITORY_MANAGEMENT.md) — labels, milestones, Projects and webhooks.

## Current runtime summary

- Cloudflare Pages serves the static website and public assets.
- Supabase Postgres + the `mat-api` Edge Function serve supported application API actions.
- Firebase Auth remains the registered-user identity provider.
- Apps Script/Google Sheets are retained for historical source data and controlled migration, not as a fallback for core website API requests.
- Unsupported API actions fail fast with HTTP 501 until their Supabase implementation is complete.
