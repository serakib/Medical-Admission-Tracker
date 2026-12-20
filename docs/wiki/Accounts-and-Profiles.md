# 👤 Accounts & Profiles

## Account options

### Guest Account
Guest option দিয়ে practice শুরু করা যায়। নতুন Guest identity server-issued token দিয়ে চিহ্নিত হয়; token-এর hash Supabase `mat_students`-এ রাখা হয়। Browser storage clear করলে বা অন্য browser/device ব্যবহার করলে Guest session পুনরুদ্ধার কঠিন হতে পারে।

### Registered Account
Registered account Firebase Authentication দিয়ে sign-in করে। Supabase Edge Function Firebase ID token verify করে এবং verified UID-কে Supabase student record-এর সঙ্গে map করে।

## Profile and progress

Supported Supabase profile features include:
- Display name, college, batch ও avatar update।
- Bio, address, interests, status এবং visibility settings-এর supported fields।
- Exam history/progress read।
- XP, Level, Rank, RP ও streak fields from available Supabase records।
- Public profile fields এবং 24-hour profile note।

কোনো তথ্য পরিবর্তন করলে save confirmation দেখার পর refresh করে যাচাই করো। Feature support ও current limitations [backend action inventory](../backend-action-migration-inventory.md)-তে দেখো।

## Historical data notice

পুরোনো Apps Script/Google Sheets profile, exam history ও reward balance স্বয়ংক্রিয়ভাবে import করা হয়নি। Historical data reconciliation না হওয়া পর্যন্ত নতুন Supabase profile-এ পুরোনো progress নাও দেখা যেতে পারে। পুরোনো source data অক্ষত রাখা হয়েছে; নতুন Supabase record-কে পুরোনো history-এর সমতুল্য ধরে নিও না।

## Account safety

- Password ও verification code কারও সঙ্গে share কোরো না।
- Shared/public computer-এ কাজ শেষ হলে logout করো।
- Screenshot বা public report-এ email, student ID, private result বা অন্য ব্যক্তিগত তথ্য ঢেকে দাও।
- Account deletion feature Supabase-এ সম্পূর্ণ migrate/verified না হওয়া পর্যন্ত deletion available ধরে নিও না; deletion irreversible হতে পারে।

বিস্তারিত: [Architecture & Data](Architecture-and-Data)।
