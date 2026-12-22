# 👤 Accounts & Profiles

## Account options

### Guest Mode (default)
প্রথমবার website খুললেই server-backed Guest account স্বয়ংক্রিয়ভাবে তৈরি হয়। Guest identity server-issued token দিয়ে চিহ্নিত হয়; token-এর hash Supabase `mat_students`-এ রাখা হয়। Guest-এর profile, exam attempts, progress ও সংশ্লিষ্ট operational data server-এ সংরক্ষিত থাকে। Google দিয়ে Register/Sign in করলে Guest-এর data স্বয়ংক্রিয়ভাবে Registered Account-এ transfer হয়। Guest session browser-এর token-এর সঙ্গে যুক্ত; browser storage clear করলে একই Guest session পুনরুদ্ধার কঠিন হতে পারে। নতুন ৭ দিনের automatic expiry permanently disabled; আগের Guest self-service deletion ও Admin-reviewed deletion workflow আগের waiting/cancellation rules অনুযায়ী চালু আছে।

### Registered Account
Registered account Firebase Authentication দিয়ে sign-in করে। Supabase Edge Function Firebase ID token verify করে এবং verified UID-কে Supabase student record-এর সঙ্গে map করে। Guest থেকে Registered Account-এ sign in করলে Guest-এর profile, exam attempts, reward history, progress ও সংশ্লিষ্ট operational data স্বয়ংক্রিয়ভাবে Registered Account-এ transfer হয়। Transfer সফল হওয়ার পর Guest identity retired হয়; data হারায় না।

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
