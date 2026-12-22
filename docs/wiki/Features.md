# ✨ Features Overview

Medical Admission Pro-তে পড়াশোনা, practice এবং progress tracking-এর বিভিন্ন অংশ একসঙ্গে রাখা হয়েছে। Backend-dependent feature availability Supabase migration status অনুযায়ী পরিবর্তিত হতে পারে।

## 📊 Dashboard
Preparation statistics ও available practice section-এ দ্রুত যাওয়া যায়।

## 📚 Question Bank
- Subject, year, source ও keyword অনুযায়ী প্রশ্ন খোঁজা।
- Available প্রশ্নের answer show/hide করে পড়া।
- Exam না দিয়েও প্রশ্ন অনুশীলন।
- Previous-year প্রশ্ন ও practice প্রশ্ন আলাদা করে চেনা।

## 🧠 Practice Lab
- আলাদা practice environment-এ প্রশ্ন solve।
- Wrong ও review করা প্রশ্ন পুনরায় দেখা।
- Available correct answer ও বাংলা explanation review।
- প্রয়োজন হলে saved practice history clear করা।

## 🧪 Examination
- Random mixed test।
- Full Model Test।
- Previous Year Questions।
- Custom Practice Exam।
- Countdown timer, question palette, mark for review এবং submit flow।
- Exam submission-এর Supabase handler আছে; safe real-account parity ও reward idempotency test চলমান।

## 📈 Results
- Total score ও percentage।
- Correct, wrong ও unanswered count।
- Negative marking-এর হিসাব।
- Exam time ও available subject-wise performance।
- নিজের উত্তর এবং সঠিক উত্তর review।

## 👤 Profile
- Default Guest Mode এবং Registered Account options; Guest server data ৭ দিন পর automatic hard-delete হয়।
- Supabase-backed profile/progress fields।
- Exam history, XP, Level, Rank, RP ও streak—যতটুকু Supabase record available।
- Historical profile/progress import এখনও করা হয়নি।

## 🏆 Leaderboards & Friends
- Weekly/Monthly leaderboard Supabase-backed।
- Friends search/request/connection actions Supabase-backed।
- Public profile ও 24-hour note handlers implemented।
- পুরোনো Friends/profile data এখনও import/reconcile করা হয়নি।

## 🔔 In-site Notifications
Friend-request event write handler আছে; notification-center presentation, read-state এবং cross-device sync সম্পূর্ণ end-to-end verified নয়। এটি OS/browser push notification নয়।

## Features not yet fully migrated

PB conversion/settlement, Promo redemption/admin management এবং full notification/scheduled processing এখনও সম্পূর্ণ Supabase-এ migrate/verified হয়নি। শুধু নতুন ৭ দিনের automatic Guest expiry permanently disabled; আগের Guest self-service/Admin-reviewed deletion workflow চালু আছে। Guest data Registered Account-এ sign-in করলে transfer হয়। Unsupported action HTTP 501 `FEATURE_NOT_MIGRATED` দিতে পারে।

Exact technical status: [Backend action inventory](../backend-action-migration-inventory.md)।
