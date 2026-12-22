# Roadmap

This roadmap reflects the current production architecture as of 21 December 2026. Priorities are not guaranteed release dates.

## Current priorities

- Keep Cloudflare Pages static delivery fast and reliable.
- Complete Supabase API feature coverage without reintroducing Apps Script as a runtime fallback.
- Test new Guest/registered identity, profile, exam submission and reward idempotency with safe test accounts.
- Complete PB conversion/settlement, Registered-account deletion, Promo redemption/admin, notification feed and scheduled rank/maintenance workflows. The existing Guest deletion workflow remains; the new seven-day automatic expiry is permanently disabled. Guest data transfers to Registered accounts on sign-in.
- Preserve all historical data and perform a separately authorized, idempotent Students/history import with UID and Guest identity reconciliation.
- Complete encrypted Supabase backup upload and a restore drill before relying on automated backups.
- Improve loading, retry, offline behavior, accessibility and Bangla-language clarity.
- Keep question-bank metadata, explanations and source information accurate.

## Next areas to evaluate

- Better filtering and progress summaries across subjects, years and question sources.
- More useful review workflows for incorrect, unseen and bookmarked questions.
- Clearer diagnostics for unsupported, offline and transient API states.
- Automated end-to-end tests for new account lifecycle, exam/reward and Friends flows.

## Longer-term possibilities

- Expanded student-facing study guides and preparation analytics.
- Additional accessibility improvements informed by real user feedback.
- Further simplification of the free-tier hosting/backend footprint based on measured usage.

## Suggest or discuss an idea

Use the [Feature Request issue form](https://github.com/serakib/Medical-Admission-Tracker/issues/new?template=feature_request.yml). No item has a promised release date unless a specific release plan says otherwise.
