# 🤝 Friends & Notifications

## Friends

Friends feature দিয়ে available Supabase student directory-তে শিক্ষার্থী search করা এবং friend request পাঠানো যায়।

Supported actions:
- Student search
- Friend request পাঠানো
- Incoming request accept/reject
- Pending request cancel
- Existing friend remove
- Friends leaderboard
- Public profile ও 24-hour profile note (supported public fields)

Registered Firebase identity বা authenticated Guest token verify করে Supabase Edge Function Friends actions পরিচালনা করে।

## Data storage

নতুন friend request ও connection state Supabase `mat_friend_connections` table-এ রাখা হয়। Friend-request activity event `mat_activity_events`-এ তৈরি করার handler আছে। পুরোনো Google Sheets `StudentFriends` data স্বয়ংক্রিয়ভাবে import করা হয়নি।

## In-site notifications

Notification center-এর presentation, read/unread state এবং cross-device sync আলাদা frontend/Firestore/local-storage integration-এর ওপর নির্ভর করতে পারে। Friend-request event database-এ লেখা হওয়া মানেই সব client-এ notification UI end-to-end verified—এমন নয়। Push notification service হিসেবেও এটিকে ধরে নিও না।

- Registered signed-in user-এর notification state configured Firestore integration-এ sync হতে পারে।
- Guest notification state browser local storage ব্যবহার করতে পারে।
- Firestore sync-এর জন্য existing rules-এর মধ্যে প্রয়োজনীয় notification-state rule merge ও deploy করতে হয়।
- Full notification feed/processing migration এখনও বাকি; [backend action inventory](../backend-action-migration-inventory.md) দেখো।

## Historical data and privacy

পুরোনো Friends list import/reconcile করা হয়নি। Student search ও public profile-এ কেবল public-facing fields ব্যবহার করা উচিত। Screenshot বা public report-এ অন্য শিক্ষার্থীর private information প্রকাশ কোরো না।
