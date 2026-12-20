# 🚀 Deployment & Operations

এই project-এর static website, API ও authentication আলাদা service-এ deploy/configure হয়।

## 1. Cloudflare Pages frontend

- Production site: https://medical-admission-tracker.pages.dev/
- Repository: `serakib/Medical-Admission-Tracker`
- Main branch-এর successful deployment-ই production source।
- সর্বশেষ যাচাইকৃত deployment commit: `9e6e6f71d29c460ccf0c6faf2d2baf322fd35868` (21 December 2026)।
- GitHub Actions build/validation, live smoke test ও Chromium startup test সফল হয়েছে।

## 2. Supabase API

- Project: `fdxyuutghjhnwoyntbmi`
- Function: `mat-api`
- Last verified API version: `2026.12.21.7`
- Health endpoint: `https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api?action=health`

Health response-এ `success: true`, `database: "ok"` এবং API version যাচাই করো। Health 200 মানে service/database reachable; এটি প্রতিটি feature-এর end-to-end correctness প্রমাণ করে না।

Core website API Apps Script fallback ব্যবহার করে না। Supabase-এ এখনো migrate না হওয়া action HTTP 501 `FEATURE_NOT_MIGRATED` দিতে পারে। কোন action ready তা [backend action inventory](../backend-action-migration-inventory.md)-তে দেখো।

## 3. Firebase configuration

Firebase Authentication registered account-এর identity provider হিসেবে থাকে।

- Firebase ID token Supabase Edge Function-এ verify হয়।
- Firestore Security Rules notification-state sync-এর মতো আলাদা integration-এর জন্য প্রয়োজন হতে পারে।
- Existing private rules replace না করে প্রয়োজনীয় rule merge করতে হবে।
- Firebase Auth configuration ও Firestore rules GitHub Pages/Supabase deployment থেকে আলাদাভাবে manage হয়।

## 4. Legacy Apps Script and historical data

Source: `apps-script/Medical_Admission_Tracker_Backend.gs`

Apps Script/Google Sheets পুরোনো profile ও operational data-এর historical source এবং controlled migration/import-এর জন্য রাখা হয়েছে। Core Medical API request Apps Script-এ fallback করে না। Historical data import-এর আগে read-only preview, identity reconciliation, backup এবং idempotent import plan দরকার। Apps Script UrlFetch quota exhausted হলে বারবার sync চেষ্টা কোরো না।

GitHub-এ Apps Script source commit করলেই তার Web App deployment update হয় না; legacy source-এর আলাদা deployment কেবল প্রয়োজন হলে এবং migration plan অনুযায়ী করো।

## Operational checks

1. Supabase `health` endpoint ও API version যাচাই করো।
2. GitHub Actions-এর latest build/validation এবং deployment status দেখো।
3. Cloudflare Pages latest deployment commit ও stage `success` কি না যাচাই করো।
4. Safe test identity দিয়ে registration/Guest, profile, exam idempotency, Friends ও likes পরীক্ষা করো।
5. Unsupported action-এ HTTP 501 এলে সেটিকে Apps Script-এ reroute কোরো না; migration inventory update করে Supabase implementation complete করো।
6. কোনো পুরোনো student record বা ledger test-এর নামে delete/overwrite কোরো না।

বিস্তারিত: [Backend action inventory](../backend-action-migration-inventory.md), [Free-tier architecture](../free-tier-architecture.md), [Apps Script historical notes](../../apps-script/README.md)।
