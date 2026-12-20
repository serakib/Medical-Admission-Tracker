# 🏆 Points, Ranks & Leaderboards

Platform-এ একাধিক progress metric রয়েছে। এগুলো এক জিনিস নয়।

| Metric | ব্যবহার |
|---|---|
| XP | Learning/profile progression |
| RP | Rank progression ও leaderboard scoring |
| Total RP | Lifetime earned RP |
| PB | Legacy reward wallet; Supabase PB conversion এখনও সম্পূর্ণ migrate হয়নি |
| Streak | Daily activity tracking |

## RP and exam rewards

Supabase exam submission handler `mat_submit_exam` RPC ব্যবহার করে। Backend submitted correct/wrong count থেকে negative-marking-adjusted score পুনরায় হিসাব করে:

**finalScore = max(0, correct − 0.25 × wrong)**

তারপর RP:

**RP = max(0, round(finalScore × 5))**

Attempt ID idempotency key হিসেবে ব্যবহৃত হয়। Browser-এর পাঠানো XP/RP/PB amount authoritative নয়। বাস্তব account-এ duplicate/retry এবং reward-ledger parity end-to-end test এখনও প্রয়োজন।

## PB status

পুরোনো Apps Script documentation-এ weighted PB, 2-hour settlement এবং non-exam PB permanence-এর নিয়ম রয়েছে। এগুলো legacy business rules; PB conversion/settlement workflow Supabase-এ সম্পূর্ণ migrate ও verified হয়নি। তাই বর্তমান Supabase runtime-এর জন্য PB auto-conversion live/verified ধরে নিও না।

Historical calculation reference: [Legacy API contract](../guides/GLOBAL_LEADERBOARD_API.md#legacy-action-and-reward-reference)।

## Leaderboard periods

- **Weekly:** Supabase-backed weekly RP view; নতুন Supabase student records-এর ওপর নির্ভর করে।
- **Monthly:** Supabase-backed monthly view; নতুন Supabase student records-এর ওপর নির্ভর করে।
- **Friends:** Supabase Friends identity/connection data-এর ওপর নির্ভর করে।
- **All Time:** UI-তে available হলে current server data অনুযায়ী।

পুরোনো Google Sheets profile/reward data import করা হয়নি। তাই পুরোনো rank/history না দেখা গেলে তা data deletion-এর প্রমাণ নয়; historical reconciliation পরে আলাদা করে করতে হবে।

## Sync and safety

Leaderboard endpoint HTTP 200 দিলেও data empty হতে পারে যদি Supabase-এ matching student records না থাকে। Exam submit করার পর reward না দেখালে একই attempt বারবার submit না করে profile ও exam history যাচাই করো।

Exact action coverage: [Backend action inventory](../backend-action-migration-inventory.md)।
