# Realtime Feedback Like Counter

The Feedback modal uses a separate Firebase app with **Anonymous Authentication**. This keeps its visitor identity independent from the student's main account session.

## One-time Firebase setup

1. In Firebase Console, open **Authentication → Sign-in method** and enable **Anonymous**.
2. Open **Firestore Database → Rules**.
3. Merge the rule below inside the existing match /databases/{database}/documents block. Do not replace existing students/{uid} or notification-state rules.
4. Publish the rules.

The siteLikeVotes documents contain only an anonymous Firebase UID, the current boolean vote, the legacy-state marker and timestamps. The collection is publicly readable so every connected browser can subscribe to the same live count; each visitor can create or update only their own document. Documents are retained as tombstones when a visitor unlikes so the migrated starting count remains accurate.

## Rule to merge

```javascript
match /siteLikeVotes/{uid} {
  allow read: if true;

  allow create: if request.auth != null
    && request.auth.uid == uid
    && request.resource.data.keys().hasOnly([
      'liked', 'legacyLikedAtCutover', 'createdAt', 'updatedAt'
    ])
    && request.resource.data.liked == true
    && request.resource.data.legacyLikedAtCutover is bool
    && request.resource.data.createdAt == request.time
    && request.resource.data.updatedAt == request.time;

  allow update: if request.auth != null
    && request.auth.uid == uid
    && request.resource.data.keys().hasOnly([
      'liked', 'legacyLikedAtCutover', 'createdAt', 'updatedAt'
    ])
    && request.resource.data.liked is bool
    && request.resource.data.legacyLikedAtCutover == resource.data.legacyLikedAtCutover
    && request.resource.data.createdAt == resource.data.createdAt
    && request.resource.data.updatedAt == request.time;

  // Keep unlike records so the legacy-count adjustment remains stable.
  allow delete: if false;
}
```

## Count migration and realtime behavior

- The existing Google Sheets SiteLikes counter remains the starting baseline; its rows are not deleted.
- On first use, the browser reads its previous Like state from the existing siteLikes endpoint and signs in to the separate Anonymous Auth app.
- Firestore stores each browser's post-migration state. onSnapshot() streams every change to open Feedback panels, so the count updates without 30-second polling.
- The old Apps Script read-only endpoint remains as the starting-count source. New Like/Unlike writes go to Firestore.

Firestore rules and Authentication provider settings are Firebase Console changes. They are not changed by merging the GitHub PR.
