# Guest Mode Recovery

Guest Mode is paused in production. Its source snapshot is preserved in the `guest-mode-archive` branch.

## One-click source recovery

1. Open **Actions → Restore Guest Mode Source**.
2. Select **Run workflow**.
3. Enter the reason and run it.

The workflow creates a branch named `guest-mode-recovery-<run>` and opens a pull request against `main`. It never merges or deploys automatically.

## Before enabling Guest Mode again

- Review and adapt the restored source against the current Main code; do not blindly merge stale snapshots.
- Confirm the current Supabase schema and add any required forward-only migrations.
- Production Guest account data was permanently deleted. Recovery restores implementation only, not old accounts or records.
- Keep registered-account verification, rate limits, abuse prevention, and account deletion policies secure.
- Run the complete test suite and manually test logged-out mode, registered login, account switching, exams, leaderboard, PWA/offline, and mobile layouts.
