# Google Apps Script backend

The standalone backend source is in [Medical_Admission_Tracker_Backend.gs](./Medical_Admission_Tracker_Backend.gs).

## What it handles

- Medical student profiles and exam attempts in the two configured Google Sheets.
- Medical XP, current RP, lifetime RP, level, and sequential subrank progression.
- Exam RP is always the full server-calculated reward (`max(0, round(final score × 5))`) in every exam mode and at every question count. The separate Practice-mode XP rule is unchanged.
- Weighted PB is calculated by the backend only for exams with 30+ questions. It recomputes `finalScore = max(0, correct - 0.25 × wrong)`. Scores up to 40% earn no PB; only score portions above 40% earn PB, with multipliers `2× / 3× / 4× / 5× / 6×` across the 40–50%, 50–60%, 60–70%, 70–79%, and 79–100% bands. The weighted sum is rounded directly to PB, with no extra multiplier. Client-supplied XP, RP, or PB amounts are not used. PB is stored in a separate wallet and becomes convertible for two hours before automatically converting to RP.
- All Time and Weekly leaderboard results, plus Friends queries by explicit user IDs.
- Friends and friend requests for both registered Firebase accounts and persistent Google Sheets guest sessions. The matching guest token or Firebase ID token is required for each Friends action; the server stores requests centrally in the `StudentFriends` tab.
- Daily visit streaks, counted once per Asia/Dhaka calendar day (00:00–23:59:59), with offline activity history merged idempotently into the Students sheet. Current streak, highest streak, last activity date, and up to 366 activity dates are returned in profile and leaderboard payloads; committed exam dates are only a legacy fallback until a daily streak is saved.
- A daily Weekly Promotion Zone review at about 01:00 Asia/Dhaka. Sunday–Friday checks the current Saturday–Friday week's RP and may promote by one subrank when the 70% Promotion Zone threshold is reached. On Saturday, after the completed week is recorded in HighestWeeklyRP, every existing account is unconditionally reset to Bronze V and 0 current RP, even if it was in a Safe Zone. XP, lifetime TotalRP, PB, streaks, profile data, and historical exam records are preserved. Weekly rank promotion uses only the current week's RP; month-to-date RP cannot re-promote a student after the reset.
- The existing persistent FIFO leaderboard-activity notification queue and the separate signup notification.
- A shared site-like counter. The `SiteLikes` tab stores a hashed identity and each identity's current like state. Registered accounts (including Admin/Super Admin) are identified by their verified Firebase account, Guest accounts by their authenticated Guest session, and anonymous Visitors by a browser-specific visitor ID. Different accounts on the same device therefore have separate Like states; only the matching identity can remove its own Like. `siteLikes` reads the global count and `setSiteLike` updates it.
- Scheduled Guest cleanup: permanently removes server-side Guest profile, exam/activity records, and friend/request records after the configured inactivity period. Registered accounts are excluded.

## Deploying an updated backend

Committing this file to GitHub does **not** change the live Apps Script deployment automatically. To activate changes on the website:

1. Open the existing Medical Admission Tracker Apps Script project—the one connected to the currently configured Web App URL. Keep that same project so its Script Properties and spreadsheet permissions remain available.
2. Replace the editor's backend source with the contents of `Medical_Admission_Tracker_Backend.gs`, then save.
3. Check that the Script Properties already used by the project remain configured (including Firebase verification and Telegram notification settings). Do not paste secrets into this repository.
4. Run `setupBackend()` once from the Apps Script editor and approve requested permissions. It verifies the Students and ExamAttempts tabs, adds missing headers without clearing existing records, creates the SiteLikes tab, and ensures the notification, daily Weekly Promotion Zone review, and monthly Main Rank Safe Zone review triggers exist.
5. Open **Deploy → Manage deployments**, edit the existing Web App deployment, choose **New version**, and deploy it using the same access settings as the current working deployment. Keep the Web App URL configured in `js/config/leaderboard-config.js` unchanged unless the deployment URL itself has changed.
6. Guest Friends support specifically requires this new backend version: `matFriendAuthenticate_` must accept validated `guestToken` sessions, and the send-request action must allow any existing guest or registered student as a target. A GitHub commit does not publish Apps Script by itself.
7. Verify the execution log, then open `.../exec?action=health` or `.../exec?action=capabilities`. The response should include `apiVersion: "2026.12.15.1"` and the `shared-site-like-count` capability. Test `.../exec?action=siteLikes` returns a count, then test the feedback modal's like/unlike behavior from two browsers. Also test profile updates, exam reward sync, duplicate-attempt handling, PB conversion/expiry, All Time/Weekly/Friends leaderboards, friend requests, streak sync, account deletion, the daily activity queue, Promo Code redemption and per-period limits, Super Admin master Promo Code edits/reward changes/enable-disable, and the next scheduled weekly review.

## Weekly hard reset and review behavior

Weekly Promotion Zone threshold is 70% of the next subrank's promotion cost. Sunday-Friday daily review may promote using only the current Saturday-Friday week's RP. At the Saturday week boundary, the backend records the completed week's HighestWeeklyRP and unconditionally sets every existing account's Rank to `Bronze V` and current `RP` to `0`, regardless of Safe Zone status. `LastWeeklyRankResetWeek` makes the reset idempotent. Lifetime `TotalRP`, XP, PB, streaks, profile fields, and historical exam records are preserved. The weekly leaderboard score is independently calculated from committed RP events inside the current Saturday-Friday date window, so the new week starts at 0. Monthly Safe Zone review remains a separate monthly rule. Rank changes do not award a 30% starting bonus. Lifetime TotalRP remains unchanged by rank changes.

Guest cleanup runs hourly. `LastSeenAt` is refreshed by Guest creation/reuse and authenticated API requests. Guests with zero Weekly RP are removed after 21 days of inactivity, anchored to the later of `GuestZeroRPAt` and `LastSeenAt`; Guests with non-zero Weekly RP are removed after 90 days since `LastSeenAt`. Registered accounts are excluded. The backend source should be syntax-checked and tested in Apps Script before redeployment. The GitHub commit itself cannot verify a live Apps Script deployment or Firebase Firestore security rules.
