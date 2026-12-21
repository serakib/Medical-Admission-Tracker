# Supabase → Google Drive owner mirror

Updated: 21 December 2026

## Purpose and authority

Supabase is the authoritative database for the website. Google Drive is only a private, human-readable owner mirror so the owner can inspect three groups of records.

The mirror is one-way: **Supabase → Google Sheets**. It is not called by the website, does not authorize users, and does not participate in login, exam, reward, leaderboard or other runtime requests. It installs no scheduled trigger.

## Exactly what is exported

| Drive tab | Supabase source | Included |
|---|---|---|
| User Data | `mat_students` | User ID, account type, email, name, college, batch, avatar, mobile, blood group, public-profile JSON and timestamps |
| Admin Management | `mat_admin_members`, `mat_admin_audit` | Admin access, role/status and administrative audit |
| Golden Name | `mat_premium_name_access` | Golden Name/subscriber grants and status |

The exporter excludes operational balances, XP/RP/PB, guest-token hashes, exam attempts, rewards, activity/notifications, Friends, Likes, Promo configuration/redemptions and all secrets.

The workbook is created by Apps Script in the executing owner's Drive and is not shared publicly by the code. Confirm its Drive sharing setting remains restricted to the owner.

## Setup — one manual owner action

1. In the existing MAT Apps Script project, add a new script file and copy the contents of [`apps-script/Supabase_Drive_Mirror.gs`](../../apps-script/Supabase_Drive_Mirror.gs).
2. Confirm Script Properties contain `MAT_DRIVE_SUPABASE_URL` and `MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY`. Keep the secret in Script Properties; never paste it into code or chat.
3. Run `MAT_supabaseDriveMirrorCreate()` once. Authorize spreadsheet access. It creates a new workbook with only the three mirror tabs and saves its ID in Script Properties.
4. Run `MAT_supabaseDriveMirrorPreview()`. Review the counts; this is read-only.
5. Run `MAT_supabaseDriveMirrorNow()` to populate the owner mirror. Keep the returned workbook private.

Run `MAT_supabaseDriveMirrorNow()` manually whenever an owner-readable snapshot is needed. No time trigger is installed, so the website never waits for Google Apps Script.

## Legacy Drive → Supabase importer

`apps-script/Drive_Supabase_Sync.gs` is now a historical-import tool and is disabled by default. `MAT_driveSyncNow()` refuses to run unless Script Property `MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED` is explicitly set to `YES`. Do not set that property for routine operation. A separately reviewed, idempotent historical import may be performed later.

The previous workbook and historical operational tabs have not been deleted or rewritten. Do not delete historical tabs until source/target reconciliation and a separate retention decision are complete.

## Current limitations

- The script is committed to the repository but cannot be installed or executed in the owner's Apps Script project from GitHub. The owner must perform the five setup actions above.
- The mirror has not yet been populated or verified against the live workbook.
- The current Supabase profile table has only one row; historical Students data has not been imported. The first mirror therefore reflects only current Supabase records.
- Existing legacy Apps Script time triggers and unfinished notification/rank jobs must be reviewed before retiring the legacy project. Do not delete triggers until their Supabase replacements are tested.
