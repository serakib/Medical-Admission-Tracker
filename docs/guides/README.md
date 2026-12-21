# 🛠️ Technical Setup Guides

Technical setup, backend integration, API behaviour and question-bank maintenance references for Medical Admission Pro.

| Guide | Purpose |
|---|---|
| [Firebase setup](FIREBASE_SETUP.md) | Authentication, Firestore integration and deployment notes |
| [Firestore rules](FIRESTORE_FRIENDS_RULES.md) | Security rules that must be merged into the existing Firebase rules |
| [Medical API reference](GLOBAL_LEADERBOARD_API.md) | Historical Apps Script API contract and compatibility reference; current Supabase routes are listed separately |
| [Question Bank guide](QUESTION_BANK_GUIDE.md) | Question source, metadata and safe editing conventions |

- [Backend action migration inventory](../backend-action-migration-inventory.md) — current Supabase action coverage and remaining gaps.
- [Free-tier architecture runbook](../free-tier-architecture.md) — current infrastructure and migration status.

## Related folders

- [Legacy Apps Script source and migration notes](../../apps-script/README.md)
- [Frontend JavaScript modules](../../js/)
- [Stylesheets](../../css/)
- [Project architecture](../project/ARCHITECTURE.md)

## Reliability and offline tools

- [PWA, Offline Practice, Live Health and Local Backup](./PWA_OFFLINE_HEALTH_BACKUP.md)
- [Supabase → Google Drive owner mirror](./SUPABASE_DRIVE_OWNER_MIRROR.md)
