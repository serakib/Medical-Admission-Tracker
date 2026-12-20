# 🛠️ Admin & Promo Codes

এই page maintainer এবং অনুমোদিত Admin-দের জন্য। সাধারণ শিক্ষার্থীর জন্য Admin action প্রযোজ্য নয়।

## Role separation

- **Student:** Practice, profile ও student-facing feature ব্যবহার করে।
- **Admin / Super Admin:** administrative role; privileged action কেবল server-side verified authorization দিয়ে চালাতে হবে।

UI-তে button লুকানো থাকাই security boundary নয়। কোনো Admin action ব্যবহারযোগ্য ধরে নেওয়ার আগে তার Supabase handler, permission check এবং audit path যাচাই করতে হবে।

## Current migration status

Core Medical API এখন Supabase-only; Apps Script fallback নেই। তবে Promo redemption, per-period limits, full Admin management, role/access-list reconciliation এবং Guest deletion administration এখনও সম্পূর্ণ Supabase-এ migrate/verified হয়নি। Unsupported action HTTP 501 `FEATURE_NOT_MIGRATED` দিতে পারে।

পুরোনো Apps Script source-এ থাকা promo configuration ও admin workflows historical reference হিসেবে রাখা হয়েছে; সেগুলো বর্তমান production UI/API-তে সম্পূর্ণ available—এমন নিশ্চয়তা নয়।

## Important safeguards

- Redemption validation ও reward credit একই atomic/idempotent backend workflow-তে হতে হবে।
- Duplicate request-এ reward একাধিকবার দেওয়া যাবে না।
- Admin/Super Admin permission client-provided role বা hidden button দিয়ে নির্ধারণ করা যাবে না।
- Secrets, Script Properties বা private identifiers public code/documentation-এ কপি করা যাবে না।
- Admin action test করার সময় production student data পরিবর্তন কোরো না।

বিস্তারিত: [Backend action inventory](../backend-action-migration-inventory.md), [Legacy Apps Script notes](../../apps-script/README.md)।
