# ❓ FAQ & Troubleshooting

## Website update হয়েছে, কিন্তু কিছু feature কাজ করছে না কেন?
Frontend Cloudflare Pages থেকে publish হয় এবং core Medical API Supabase Edge Function ব্যবহার করে। API health 200 মানে service reachable, সব feature migrated বা end-to-end verified—এমন নয়। Unsupported feature HTTP 501 `FEATURE_NOT_MIGRATED` দিতে পারে। [Deployment Guide](Deployment-and-Operations) ও [Backend action inventory](../backend-action-migration-inventory.md) দেখো।

## পুরোনো profile, leaderboard বা exam history দেখা যাচ্ছে না কেন?
Historical Google Sheets/Apps Script data এখনও Supabase-এ import/reconcile করা হয়নি। নতুন Supabase-backed view-এ কেবল নতুন বা ইতোমধ্যে থাকা Supabase records দেখা যেতে পারে। পুরোনো source data মুছে ফেলা হয়নি; import পরে আলাদা করে হবে।

## Leaderboard খালি কেন?
Supabase leaderboard নতুন Supabase student records-এর ওপর নির্ভর করে। Matching profile/weekly activity না থাকলে HTTP 200 response-এর সঙ্গে empty list আসতে পারে। এটি নিজে থেকে API failure নয়।

## Exam submit করার পর reward না দেখালে কী করব?
একই attempt বারবার submit কোরো না। Profile ও exam history refresh করে দেখো। সমস্যা থাকলে attempt ID বা private account data প্রকাশ না করে bug report দাও।

## Friends notification অন্য device-এ sync হচ্ছে না কেন?
Friend request Supabase connection/event record তৈরি করতে পারে, কিন্তু notification-center presentation/read-state cross-device sync-এর সব অংশ end-to-end verified নয়। [Friends & Notifications](Friends-and-Notifications) দেখো।

## Guest account অন্য browser-এ দেখাচ্ছে না কেন?
Guest identity browser storage-এ রাখা token-এর সঙ্গে যুক্ত। অন্য browser/device-এ আলাদা Guest session হতে পারে। দীর্ঘমেয়াদি continuity-এর জন্য registered account ব্যবহার করো।

## Account deletion, PB conversion বা Promo feature unavailable কেন?
এই workflow-গুলো Supabase-এ সম্পূর্ণ migrate/verified না হওয়া পর্যন্ত available ধরে নেওয়া যাবে না। Legacy Apps Script documentation current API support-এর নিশ্চয়তা নয়।

## “There aren't any published security advisories” কেন দেখায়?
কারণ repository-এর জন্য বর্তমানে কোনো public security advisory প্রকাশিত নেই। এটা কোনো security scan report নয় এবং site নিরাপদ—এমন certification-ও নয়। বিস্তারিত [Security & Privacy](Security-and-Privacy)।

## Website-এ admission marks বা duration কি official?
Website-এ প্রদর্শিত guideline পরিবর্তিত হতে পারে। সংশ্লিষ্ট শিক্ষাবর্ষের official admission circular-ই authoritative।

## Question Bank-এ নতুন প্রশ্ন কীভাবে যোগ হয়?
Question collection repository-র `data/questions.json` file-এ রাখা হয়। Source, year ও answer যাচাই ছাড়া প্রশ্ন যোগ করা উচিত নয়। [Question Bank](Question-Bank) দেখো।

## Bug report কোথায় করব?
[Bug Report form](https://github.com/serakib/Medical-Admission-Tracker/issues/new?template=bug_report.yml) ব্যবহার করো। Password, token বা private student data attach কোরো না।
