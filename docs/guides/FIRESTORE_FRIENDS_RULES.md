# Firestore rules: notification-state sync only

> **Updated 21 December 2026:** Friends, friend requests, public profiles and site Likes now use the Supabase `mat-api` service. The old Firestore Friends collections are historical and are not the current Friends source of truth. This document only covers the separate in-site notification-state document that may still sync for registered users.

## Current implementation

- **Friends and friend requests:** Supabase `mat_friend_connections`; no Firestore friend collection rule is required by the current Friends API.
- **Site Likes:** Supabase `mat_site_likes`; the old Firestore `siteLikeVotes` flow is no longer the current Like source of truth.
- **In-site notification state:** registered, signed-in users may sync private state at `studentActivityNotificationStates/{uid}`. Guest users may use browser-local storage. This state is separate from backend activity events and does not create OS/browser push notifications.

## Notification-state rule to merge

Open **Firebase Console → Firestore Database → Rules** and merge this match inside your existing `match /databases/{database}/documents` block. Keep existing rules for `students/{uid}` and all unrelated collections.

```javascript
match /studentActivityNotificationStates/{uid} {
  allow get: if request.auth != null && request.auth.uid == uid;
  allow list: if false;

  allow create, update: if request.auth != null
    && request.auth.uid == uid
    && request.resource.data.keys().hasOnly([
      'userId', 'version', 'state', 'updatedAt'
    ])
    && request.resource.data.userId == request.auth.uid
    && request.resource.data.version == 1
    && request.resource.data.state is map
    && request.resource.data.state.keys().hasOnly([
      'notifications', 'trash', 'deletedIds', 'restoredIds', 'purgedIds',
      'lastSnapshot', 'dayKey', 'dayBaseline', 'trophyEvents', 'stateUpdatedAt'
    ]);

  allow delete: if request.auth != null && request.auth.uid == uid;
}
```

The app may fall back to browser-local storage if rules are missing or reject a request, so cross-device notification-state sync only works after the rule is merged and deployed. Deploy Firestore rules separately from Cloudflare Pages and Supabase.

Do not add broad Firestore access for Friends or Likes to make the current Supabase API work.
