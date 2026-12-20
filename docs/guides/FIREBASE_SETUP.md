# Firebase Authentication and remaining Firestore integration

## 1. Firebase Authentication

Firebase Authentication remains the registered-user identity provider. The browser obtains a Firebase ID token and sends it to Supabase `mat-api`; the Edge Function verifies the token before resolving the corresponding Supabase student record.

Firebase Auth is not the profile/reward database. Supabase `mat_students.user_id` is the application-side identity mapping for new records.

## 2. Current data ownership

- **Supabase Postgres:** new student profiles and supported operational records.
- **Supabase Edge Function:** API validation, identity verification, authorization and supported business actions.
- **Cloudflare Pages:** static frontend, question-bank files and public assets.
- **Firestore:** may still be used for the separate registered-user in-site notification-state sync described in [FIRESTORE_FRIENDS_RULES.md](FIRESTORE_FRIENDS_RULES.md).
- **Google Sheets / Apps Script:** historical source data and controlled migration reference; not a fallback for core website API requests.

## 3. Supabase API

- Project: `fdxyuutghjhnwoyntbmi`
- Function: `mat-api`
- Health: `https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api?action=health`
- Last verified version: `2026.12.21.7`

Supported actions and remaining unsupported features: [backend action inventory](../backend-action-migration-inventory.md).

## 4. Friends and Site Likes

Friends/search/public-profile actions use Supabase `mat_friend_connections` and `mat_students`. Site Like reads/writes use Supabase `mat_site_likes`. Old Firestore friend and Like collections are historical and are not the current source of truth.

## 5. In-site notification state

The bell/notification center may sync registered users' private read/unread and related state into `studentActivityNotificationStates/{uid}` using the app's Firestore adapter. Guest notification state may remain in localStorage. This does not use OS/browser push notifications. Merge only the scoped rule in [FIRESTORE_FRIENDS_RULES.md](FIRESTORE_FRIENDS_RULES.md); do not replace existing private `students/{uid}` rules.

## 6. Historical data and deployment

Old Google Sheets profile, exam and reward data has not been automatically imported. It remains a separate, identity-preserving reconciliation task. Do not clear or overwrite historical records.

Cloudflare Pages, Supabase Edge Functions, Firebase Auth settings and Firestore Security Rules are separate deployment/configuration boundaries. A GitHub commit does not automatically publish all of them. The current website API does not require an Apps Script Web App deployment.
