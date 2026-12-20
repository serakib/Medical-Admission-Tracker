# System Architecture

This file is a high-level entry point to the current production architecture. A handler existing in source is not proof that a complete user-facing workflow has passed end-to-end testing; see the action inventory for exact coverage.

## Main components

- **Static frontend:** `index.html`, `css/`, `js/` and public assets are served from Cloudflare Pages at https://medical-admission-tracker.pages.dev/.
- **Question data:** `data/` contains question-bank data and metadata served as static assets.
- **Authentication:** Firebase Authentication remains the registered-user identity provider.
- **Application API:** Supabase Edge Function `mat-api` handles supported API actions and verifies Firebase identity where applicable.
- **Data storage:** Supabase Postgres stores new student records and supported operational data. Historical Google Sheets data has not been automatically imported.
- **Legacy source:** `apps-script/` preserves the previous Apps Script implementation and controlled migration helpers; it is not a fallback for core website API requests.
- **Automation:** `.github/workflows/` contains validation, build, deployment and backup-related workflows.

## Request and data flow

1. A student opens the Cloudflare Pages frontend.
2. Static HTML, CSS, JavaScript, question-bank files and assets load from Pages.
3. Registered identity is established by Firebase Auth; Guest identity uses the supported Guest token flow.
4. Supported application API requests go directly to the Supabase `mat-api` Edge Function.
5. Supabase validates identity and performs supported reads/writes against Postgres.
6. An action not yet migrated returns a structured HTTP 501 `FEATURE_NOT_MIGRATED`; it is not proxied to Apps Script.

## Current data boundary

New records use Supabase. Legacy Google Sheets data remains untouched and is not visible in the new Supabase-backed views until a separately authorized, identity-preserving import/reconciliation is completed. This is intentional; no historical import or deletion is implied by the current deployment.

## Detailed documentation

- [Backend action inventory](../backend-action-migration-inventory.md)
- [Backend data mapping](../backend-data-mapping.md)
- [Free-tier architecture](../free-tier-architecture.md)
- [Deployment and operations](../wiki/Deployment-and-Operations.md)
- [Legacy Apps Script notes](../../apps-script/README.md)
- [Firebase setup](../guides/FIREBASE_SETUP.md)
- [Security policy](../../.github/SECURITY.md)

## Deployment boundary

Cloudflare Pages and Supabase Edge Functions deploy independently. Firebase configuration and Firestore security rules are separate again. A Git commit or successful Pages deployment does not automatically deploy every external service; confirm the Supabase health version and Pages deployment commit independently.
