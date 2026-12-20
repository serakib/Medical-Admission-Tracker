# Changelog

All notable changes to Medical Admission Pro are documented here.

This project follows semantic versioning once the first stable release is published. Release tags use the format vMAJOR.MINOR.PATCH.

## [Unreleased]

### Added
- Supabase-first core API routing with a fail-fast response for features not yet migrated.
- Supabase-backed account/profile, Guest, Friends, leaderboard, presence, likes, settings, streak and exam/reward action handlers.
- Backend action migration inventory documenting implemented handlers separately from verified frontend routing and remaining feature gaps.

### Changed
- Core Medical API traffic no longer falls back to Google Apps Script; Apps Script remains a historical-data/import tool.
- Supabase is the runtime data source for new student records; historical Google Sheets data is intentionally not auto-imported.
- Documentation now distinguishes deployed endpoint health from complete real-account feature parity.

### Fixed
- Guest presence and identity lookups now use the canonical Supabase `mat_students` records rather than the legacy `mat_user_state` table.
- Unsupported backend actions return a structured HTTP 501 response instead of waiting on Apps Script.

## 21 December 2026 — Supabase-first runtime update

- Deployed `mat-api` API version `2026.12.21.7`; health returned HTTP 200 and database status `ok`.
- Production Cloudflare Pages deployment for commit `9e6e6f71d29c460ccf0c6faf2d2baf322fd35868` reached success.
- GitHub Pages build, validation, live smoke test and real-browser startup test passed.
- Historical profile and operational data remain unreconciled and are intentionally not represented as migrated.

## Release history

No published GitHub releases are recorded yet. The first release will be added here after it has been reviewed, tagged, and published.

See RELEASING.md for the release checklist.
