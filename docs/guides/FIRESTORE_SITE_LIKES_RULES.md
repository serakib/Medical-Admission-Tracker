# Legacy Firestore Like Counter — historical reference only

> **Updated 21 December 2026:** The production Like counter now reads and writes through Supabase `mat-api` and the `mat_site_likes` table. This Firestore `siteLikeVotes` design is retained only to explain the older implementation. Do not enable it as a second active source of truth or configure new Like writes to Firestore.

## Historical implementation

The previous Feedback modal used a separate Firebase app with Anonymous Authentication. Its `siteLikeVotes` documents stored anonymous Firebase UID, boolean vote, legacy-state marker and timestamps. The collection was publicly readable and each visitor could create/update only their own document.

The old rules below are not required by the current Like flow. Keep them only if another explicitly identified legacy client still depends on them; otherwise do not broaden or replace existing Firestore rules as part of the Supabase migration.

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

  allow delete: if false;
}
```

## Current source of truth

- Supabase Edge Function: `mat-api`
- Supabase table: `mat_site_likes`
- Frontend: `js/features/site-feedback.js`
- API actions: `siteLikes` and `setSiteLike`

Do not delete historical Firestore documents as part of this documentation update. Any retirement/cleanup requires a separate review of remaining consumers and explicit approval.
