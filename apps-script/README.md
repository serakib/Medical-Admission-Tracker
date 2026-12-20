# Legacy Google Apps Script backend and migration reference

> **Runtime status (21 December 2026):** The core website Medical API no longer falls back to this Apps Script Web App. Supported application actions use Supabase `mat-api`; unsupported actions fail fast with HTTP 501. This folder is retained as historical source and for controlled legacy-data inspection/import. Do not redeploy it merely to make the current website work.

The standalone historical backend source is [Medical_Admission_Tracker_Backend.gs](./Medical_Admission_Tracker_Backend.gs). The Drive-to-Supabase bridge and its preview/verify helpers are migration tooling, not a routine website runtime dependency.

## What this legacy source contains

The Apps Script source documents and preserves older workflows, including:
- Google Sheets-backed student profile and exam-attempt records.
- Historical XP/RP/PB and rank/reward calculations.
- Legacy leaderboard, Friends, profile, guest lifecycle and maintenance handlers.
- Historical notification/Telegram queue and scheduled cleanup/review triggers.
- Compatibility behavior needed to understand and reconcile existing records.

These descriptions explain the legacy source; they do not certify that these handlers are currently called by the production website.

## Current Supabase runtime

The current runtime API is the Supabase Edge Function:
- Project: `fdxyuutghjhnwoyntbmi`
- Function: `mat-api`
- Last verified API version: `2026.12.21.7`
- Health: `https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api?action=health`

See [backend action inventory](../docs/backend-action-migration-inventory.md) for implemented actions and remaining gaps.

## Historical data migration safety

- Do not clear, delete or rewrite Google Sheets as part of documentation or routine deployment.
- Do not run a bulk sync without a read-only preview and explicit source/target reconciliation.
- Preserve Firebase UID, Guest identity/token mapping and all existing balances/ledgers.
- Import must be idempotent and must not overwrite operational balances with stale profile snapshots.
- Apps Script UrlFetch daily quota was previously exhausted. Do not repeatedly retry a failed sync while the quota is unavailable.
- Never paste Script Properties, service-role keys, Firebase credentials or Telegram secrets into GitHub issues, documentation or chat.

The repository contains migration preview/sync/verify helpers. Run preview first only when authorized and when Apps Script quota is available. Proceed only if the preview explicitly reports ready-to-sync and a reviewed backup exists. The user's historical data import is intentionally a separate later step.

## Legacy deployment notes

A GitHub commit does not update an Apps Script Web App deployment. If a legacy source deployment is specifically required for a controlled migration or archive operation, use the existing project and preserve its Script Properties and spreadsheet permissions. This is not required for the current Supabase-first website API.
