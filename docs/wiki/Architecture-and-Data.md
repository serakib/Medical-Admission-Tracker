# 🧩 Architecture & Data

Medical Admission Pro-এর frontend, authentication ও backend data flow আলাদা দায়িত্ব পালন করে।

## High-level architecture

| Layer | দায়িত্ব |
|---|---|
| Cloudflare Pages | Static website, question-bank data ও public assets |
| HTML / CSS / JavaScript | UI, practice flow ও browser interactions |
| Firebase Authentication | Registered account sign-in ও verified UID |
| Supabase Postgres | নতুন student profile, exam/reward records, Friends, leaderboard, likes ও supported application state |
| Supabase Edge Function (`mat-api`) | API authentication, validation, authorization ও server-side business logic |
| Google Apps Script / Sheets | Historical source ও controlled one-time migration/import; core API runtime fallback নয় |
| Firestore | Configured notification-state sync-এর জন্য আলাদা integration (যেখানে ব্যবহৃত) |

## Current runtime source of truth

- নতুন application data Supabase-এ লেখা/পড়া হয়।
- Supported core API actions Supabase Edge Function দিয়ে চলে।
- Browser shared API adapter Apps Script-এ fallback করে না।
- Supabase-এ এখনো implement না হওয়া action structured HTTP 501 `FEATURE_NOT_MIGRATED` দেয়; এগুলোকে migrated feature বলা যাবে না।
- Firebase Auth registered identity provider হিসেবে থাকে; verified Firebase UID Supabase `mat_students.user_id`-এর সঙ্গে map হয়।
- Static question-bank data ও assets Pages থেকেই serve হয়; database/API hop যোগ করা হয় না।

## Historical data boundary

পুরোনো Google Sheets/Apps Script data স্বয়ংক্রিয়ভাবে Supabase-এ copy করা হয়নি। পুরোনো profile, XP/RP/PB balance, exam history ও access-control data আলাদা reconciliation/import না হওয়া পর্যন্ত legacy source-এ থাকতে পারে এবং নতুন Supabase view-এ অনুপস্থিত থাকতে পারে। কোনো পুরোনো record মুছে ফেলা বা overwrite করা হয়নি।

## Important separation

- Website Cloudflare Pages production domain থেকে serve হয়।
- Supabase Edge Function আলাদাভাবে deploy হয়; API health version দিয়ে live version যাচাই করতে হয়।
- Firebase Authentication configuration এবং Firestore Security Rules আলাদাভাবে manage/publish হয়।
- GitHub commit নিজে থেকে Supabase Function বা Firebase rules deploy করে না।
- Apps Script source commit করলেই Apps Script Web App deploy হয় না; তবে core website API চালাতে এখন আর সেটির fallback দরকার নেই।

## Privacy and security

- Supabase service-role/secret key কেবল server-side Function secrets-এ রাখো।
- Firebase, Telegram বা অন্য secret repository-তে commit কোরো না।
- Browser log বা screenshot-এ private student data রেখো না।
- Public profile/directory response-এ কেবল অনুমোদিত public-facing fields প্রকাশ করো।

## Technical references

- [Backend action migration inventory](../backend-action-migration-inventory.md)
- [Backend data mapping](../backend-data-mapping.md)
- [Free-tier architecture](../free-tier-architecture.md)
- [Supabase API implementation](https://github.com/serakib/Medical-Admission-Tracker/blob/main/supabase/functions/mat-api/index.ts)
- [Firebase Setup](../guides/FIREBASE_SETUP.md)
- [Firestore Rules](../guides/FIRESTORE_FRIENDS_RULES.md)
