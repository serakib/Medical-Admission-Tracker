# PWA, offline practice and local progress backup

## Install the app

The site publishes `manifest.webmanifest` and registers `service-worker.js` on HTTPS. Supported browsers may offer an Install App prompt. If the prompt is not shown, use the browser's own Install or Add to Home Screen menu where available.

## Offline behavior

The service worker caches the app shell, offline page, public question bank and metadata. If a page navigation cannot reach the network, it falls back to `offline.html`.

Offline Practice is a deliberately separate, local-only MCQ mode. It can load the question bank only after the browser has cached it during an online visit. It stores its own session summaries in localStorage. It does not sign in, submit server rewards, sync Firestore, update Google Sheets or refresh leaderboards while offline.

Authentication, Firebase, Supabase account management, Friends and leaderboard requests are never cached by the service worker. POST requests are never intercepted.

## Live System Health

Open Account Settings and select **Run Health Check**. It checks:
- Whether the public question bank is loaded.
- Whether Firebase Auth has resolved its current state.
- For a signed-in account only, a read of that account's own `students/{uid}` Firestore profile document.
- The read-only Supabase `mat-api?action=health` endpoint (current API version and database status).
- Current browser network connectivity.

The Firestore test is skipped when signed out. A browser check cannot validate every Firebase security rule, every user document, or every backend write path.

The scheduled GitHub monitor checks the deployed website, PWA resources, question-bank metadata and Supabase API health/version/capabilities. A backend version mismatch intentionally fails the monitor so a source commit is not mistaken for a Supabase Function deployment.

## Local progress backup

Open Account Settings → Data Backup & Export.

The JSON backup contains local exam history, seen/answered/practiced question IDs and offline practice summaries. Restore requires the same local account identity and merges records rather than replacing the existing history.

The export deliberately excludes passwords, Firebase credentials, guest tokens, profile information, leaderboard caches and server-side XP/RP. It is not a backup of Supabase, historical Google Sheets or Firestore data. The separate encrypted database backup workflow is not active until R2 upload and a restore drill are verified. Keep the downloaded file private because it may contain question review history.

## Browser error diagnostics

Recent client-side JavaScript errors are stored locally on the current device (up to 30 entries). Use **Download Error Log** to inspect them or **Clear Local Error Log** to erase them. No remote error-tracking service or user tracking endpoint is configured.

## CI and security checks

Pull requests and main-branch pushes run the project validation, including PWA resource checks, CSS/bundle size budgets, syntax/integrity checks and npm audit. The security workflow runs CodeQL and reviews dependency changes on pull requests. Dependabot continues to propose compatible dependency updates.


## Free encrypted database backup — no R2 billing

The preferred no-billing backup path is [`.github/workflows/backup-supabase-artifact.yml`](../../.github/workflows/backup-supabase-artifact.yml). It runs daily at 08:00 Bangladesh time and supports manual dispatch. It creates a custom-format dump of the Supabase `public` schema, encrypts it with OpenPGP AES256 before upload, verifies decryption, and performs a restore drill in a temporary PostgreSQL 17 container.

The encrypted archive is capped at 25 MB and retained as a GitHub Actions artifact for 7 days. Required repository Actions secrets are `SUPABASE_DB_URL` and `MAT_BACKUP_ENCRYPTION_KEY`. If either secret is missing, the workflow skips safely and warns that no backup was created. The owner must add both secrets privately and confirm one successful run with an uploaded artifact and passing restore drill.

GitHub Free currently includes 500 MB of Actions artifact storage; artifacts and GitHub Packages share that allowance. The 25 MB per-backup cap and 7-day retention reduce storage use, but other repository artifacts consume the same quota. If a dump exceeds 25 MB, the workflow fails instead of silently increasing storage.

The older `backup-supabase.yml` R2 workflow remains manual-only and is not the recommended path. R2 is disabled because activation may require billing authorization. Do not activate R2 or use paid services.

The restore drill covers the Supabase `public` schema in a temporary PostgreSQL container. It is disaster recovery, not a second live database or active-active failover. Cloudflare Pages/PWA cached static study content can remain available during an API outage; authenticated writes still depend on the primary Supabase project.
