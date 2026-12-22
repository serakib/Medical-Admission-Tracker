# 👤 Accounts & Profiles

## Account options

### Visitor mode (temporary)
Guest Mode আপাতত বন্ধ। Website খুললে নতুন Guest account তৈরি হয় না এবং Visitor-এর জন্য Guest profile, leaderboard entry, friend actions বা server-side Guest session চালু থাকে না। Existing Guest records ও tokens মুছে ফেলা হয়নি; সেগুলো Supabase-এ সংরক্ষিত আছে। Guest Mode পুনরায় চালু করার আগে feature switch, frontend Guest UI ও API authentication guard একসঙ্গে পুনরায় enable করতে হবে.

যে পুরোনো Guest account-এর data আছে, Registered Account-এ sign up/login করার সময় supported claim flow দিয়ে সেই data transfer করার ব্যবস্থা রাখা হয়েছে। Guest retention/deletion data ও database structures এই pause-এর অংশ হিসেবে মুছে ফেলা হয়নি।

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
