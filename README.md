# 🩺 Medical Admission Pro with Rakib

<p align="center">
  <a href="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/static.yml"><img src="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/static.yml/badge.svg?branch=main&amp;event=push" alt="Pages deployment status for the latest main-branch push"></a>
  <a href="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/validate.yml"><img src="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/validate.yml/badge.svg?branch=main&amp;event=push" alt="Main branch validation status"></a>
  <a href="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/monitor-live.yml"><img src="https://github.com/serakib/Medical-Admission-Tracker/actions/workflows/monitor-live.yml/badge.svg?branch=main" alt="Live website and backend health status"></a>
  <a href="https://github.com/serakib/Medical-Admission-Tracker/security/dependabot"><img src="https://img.shields.io/badge/Dependabot-monthly%20updates%20configured-025E8C?logo=dependabot" alt="Dependabot monthly updates configured"></a>
</p>

<p align="center"><sub>Deployment checks verify the published site after every deployment. The live health monitor independently checks the website, local assets, question bank and read-only backend health every 6 hours. Pull request validation checks proposed changes separately.</sub></p>

### বাংলাদেশের Medical Admission প্রস্তুতির জন্য একটি Smart Practice Platform

**Practice smarter. Track your progress. Prepare with confidence.**

🌐 **Live Website:** [Medical Admission Pro](https://medical-admission-tracker.pages.dev/)

### 🛟 Live Website Backup Status

The repository has one existing stable backup branch. It has **not yet been synchronized with the latest 21 December production source**; do not treat it as current until it is updated in place.

- **Backup branch:** [`latest-live-website-backup-2026-12-15-1251-am`](https://github.com/serakib/Medical-Admission-Tracker/tree/latest-live-website-backup-2026-12-15-1251-am)
- **Last recorded backup source commit:** [`95bf9a8`](https://github.com/serakib/Medical-Admission-Tracker/commit/95bf9a809a647934a8fc60088ce7810094142563)
- **Latest verified production source:** `9e6e6f71d29c460ccf0c6faf2d2baf322fd35868` (21 December 2026)
- **Action required:** Synchronize this existing branch in place after reviewing the latest Main snapshot. Do not create another backup branch or delete any existing branch.
- **Last recorded backup update:** 15 December 2026, 4:42:18 AM (Bangladesh Standard Time, UTC+06:00)
- **Backup basis:** This is the last recorded snapshot only; it is behind the latest production deployment.
- **Legacy backend note:** Any Apps Script version numbers in this old backup refer to the historical service only. The current production core API is Supabase `mat-api` version `2026.12.21.7`; Apps Script is not a core website runtime dependency.

This is the repository's one stable backup branch. Update it in place when a newer website snapshot is selected; do not create additional backup branches. Refresh its update timestamp whenever the backup is replaced.

### 📌 Repository Resources

[🛡️ Security Policy](.github/SECURITY.md) · [♿ Accessibility](docs/guides/ACCESSIBILITY.md) · [🤝 Code of Conduct](.github/CODE_OF_CONDUCT.md) · [🧑‍💻 Contributing](.github/CONTRIBUTING.md) · [📚 Documentation](docs/README.md)

Medical Admission Pro হলো বাংলাদেশের HSC একাদশ–দ্বাদশ শ্রেণির শিক্ষার্থী এবং Medical Admission পরীক্ষার্থীদের জন্য তৈরি একটি online MCQ practice platform। এখানে Question Bank, Practice, Model Test, Previous Year Questions, Result Analysis এবং Leaderboard—সবকিছু এক জায়গায় পাওয়া যাবে।

---

## ✨ Features

### 📊 1. Home Dashboard
- নিজের exam statistics ও preparation progress এক নজরে দেখো।
- Question Bank, Practice এবং Model Test-এ দ্রুত প্রবেশ করো।
- Subject-wise practice option ব্যবহার করো।

### 📚 2. Question Bank
- Medical admission-এর MCQ প্রশ্নগুলো এক জায়গায় খুঁজে নাও।
- Subject, Year, Source অথবা keyword দিয়ে Search ও Filter করো।
- পড়ার সময় Answer show/hide করতে পারো।
- Exam শুরু না করেও নিজের মতো করে প্রশ্ন পড়তে পারো।

### 🧠 3. Practice Lab
- আলাদা Practice environment-এ প্রশ্ন solve করো।
- এক প্রশ্ন থেকে অন্য প্রশ্নে যাওয়া ও উত্তর যাচাই করার সুবিধা।
- Practice History-তে ভুল করা (Wrong) এবং Review করা প্রশ্ন আলাদা করে দেখো।
- সঠিক উত্তর ও available বাংলা Explanation আবার পড়ে নাও।
- প্রয়োজন হলে Clear History ব্যবহার করে saved practice history মুছতে পারো।

### 🧪 4. Multiple Exam Modes

**🎲 Random Mixed Test**
- বিভিন্ন Subject থেকে random প্রশ্নে পরীক্ষা দাও।
- চাইলে নির্দিষ্ট Subject নির্বাচন করো।

**📋 Full Model Test**
- Medical Admission পরীক্ষার আদলে Model Test দাও।
- Available question count ও time অনুযায়ী পরীক্ষা নির্বাচন করো।

**📅 Previous Year Questions**
- বিগত বছরের available প্রশ্ন অনুশীলন করো।
- পছন্দের Year নির্বাচন করে প্রশ্ন দেখো অথবা Quiz দাও।

**✏️ Practice Exam**
- নিজের প্রয়োজন অনুযায়ী Exam Type ও Question Count নির্বাচন করে practice করো।

### ⏱️ 5. Timed Examination System
- নির্ধারিত সময়ের Countdown Timer।
- Question Palette থেকে যেকোনো প্রশ্নে সরাসরি যাও।
- প্রয়োজনীয় প্রশ্ন Mark for Review করো।
- আগের ও পরের প্রশ্নে যাওয়া এবং উত্তর পরিবর্তনের সুবিধা।
- পরীক্ষা শেষে Submit করে Result দেখো।

### ⚖️ 6. Negative Marking

ওয়েবসাইটে প্রদর্শিত scoring system:

| Response | Marks |
|---|---:|
| Correct Answer | +1.00 |
| Wrong Answer | −0.25 |
| Unanswered | 0.00 |

### 📈 7. Results & Performance Analysis
পরীক্ষা শেষে নিজের performance বিস্তারিত দেখো:
- Total Score ও Percentage।
- Correct, Wrong এবং Unanswered প্রশ্নের সংখ্যা।
- Negative Marking-এর হিসাব।
- Exam-এ ব্যয় করা সময়।
- Subject-wise Performance।
- নিজের Answer, Correct Answer এবং available বাংলা Explanation review করো।

### 👤 8. Student Profile
- Visitor হিসেবে public study content দেখা যায়; account-based progress sync-এর জন্য Registered Account ব্যবহার করো।
- Registered Account-এর জন্য Login ও Sign Up।
- নিজের Profile information দেখো ও available তথ্য update করো।
- Exam attempts, Best Score ও Average Accuracy দেখো।
- XP, Level, Rank, RP এবং Streak-এর অগ্রগতি অনুসরণ করো।

### ✅ 9. Question Coverage Tracking
- Question Bank-এর কতগুলো প্রশ্ন practice করেছ তা track করো।
- Unseen questions খুঁজে নিয়ে নতুন প্রশ্ন অনুশীলন করো।
- নিজের question coverage ও attempt history দেখো।

### 🥇 10. Medical Leaderboard
অন্য শিক্ষার্থীদের সঙ্গে নিজের progress তুলনা করো:
- **Weekly Leaderboard:** সাপ্তাহিক RP অনুযায়ী Ranking।
- **Monthly Leaderboard:** মাসিক RP অনুযায়ী Ranking।
- **Friends Leaderboard:** বন্ধুদের সঙ্গে Ranking তুলনা।
- Student Search করে অন্য শিক্ষার্থী খুঁজে পাও এবং Friend Request পাঠাও।
- Profile-এ নিজের Rank, XP, RP ও অন্যান্য progress দেখো।

**Rank System:** Bronze V থেকে শুরু করে ধাপে ধাপে Immortal পর্যন্ত Rank progression রয়েছে।

**মনে রাখবে:** Weekly RP, Monthly RP এবং Lifetime RP আলাদা। Weekly reset হলে Lifetime RP মুছে যায় না। Rank ও RP-এর হিসাব website-এর নির্ধারিত নিয়ম অনুযায়ী হয়।

### 📖 11. Syllabus & Examination Guidelines
- Subject-wise marks distribution।
- Medical admission exam-এর নির্দেশনা।
- Exam duration ও negative marking rules।
- Preparation-এর জন্য প্রয়োজনীয় তথ্য ও guideline।

---

### 🛡️ 12. Reliability, Offline & Data Tools

- **Live System Health:** Account Settings থেকে public Question Bank resources, Firebase Auth এবং Supabase API health/version পরীক্ষা করা যাবে। Core Medical API Apps Script-এ fallback করে না।
- **Automatic Error Detection:** Browser-এর সাম্প্রতিক JavaScript errors এই device-এ locally রাখা ও download করা যাবে; কোনো remote error telemetry চালু করা হয়নি।
- **Installable PWA:** সমর্থিত browser-এ app install করা যাবে।
- **Offline Practice:** আগে cache করা question bank দিয়ে আলাদা offline MCQ practice করা যাবে। Offline result শুধু এই device-এ থাকে; Firebase, leaderboard ও server reward sync-এর জন্য internet প্রয়োজন।
- **Data Backup & Restore:** Local exam history এবং practiced/seen/answered question IDs export ও একই account identity-তে merge করা যাবে। Password, login token, Firebase credentials, profile data এবং server-side XP/RP backup-এ রাখা হয় না।
- **Performance Checks:** CI-তে generated CSS ও local Firebase compatibility bundle-এর size budget যাচাই হয়; app Firebase SDK-এর জন্য preconnect ব্যবহার করে।
- **Security Automation:** CodeQL, Pull Request dependency review, npm audit এবং Dependabot update checks চালু।
- **Deployment Verification:** প্রতিটি Pages deployment-এর পর live homepage, PWA manifest, offline resources, question bank ও local assets পরীক্ষা হয়। Scheduled monitor backend version/capabilities-ও পরীক্ষা করে।

**Offline ও backup সীমা:** Offline Practice পূর্ণ website-এর replacement নয়। Backup-এ শুধু local study progress থাকে; Google Sheets/Apps Script এবং Firebase server-side data আলাদা service-এ থাকে।

## 🔬 Subjects

Medical Admission preparation-এর জন্য পাঁচটি Subject:

- 🧬 **Biology**
- ⚗️ **Chemistry**
- ⚛️ **Physics**
- 🔤 **English**
- 🌐 **General Knowledge (GK)**

## 🎓 Who Is This For?

- HSC Class XI ও XII-এর শিক্ষার্থী।
- বাংলাদেশের Medical Admission পরীক্ষার্থী।
- যারা নিয়মিত MCQ practice করতে চায়।
- যারা নিজের ভুল ও দুর্বলতা বুঝে preparation improve করতে চায়।
- যারা Model Test ও Previous Year Questions solve করতে চায়।

## 🚀 Getting Started

1. [Medical Admission Pro Website](https://medical-admission-tracker.pages.dev/) খুলে নাও।
2. Question Bank, Practice অথবা পছন্দের Exam Mode নির্বাচন করো।
3. Subject, Question Count বা Exam Year নির্বাচন করো—যেখানে option available।
4. সময়ের মধ্যে প্রশ্ন solve করে Exam Submit করো।
5. Result ও Practice History review করে ভুলগুলো আবার practice করো।
6. Profile ও Leaderboard থেকে নিজের progress track করো।

## 🧮 Examination Mark Distribution

ওয়েবসাইটে প্রদর্শিত Subject-wise mark distribution:

| Subject | Marks |
|---|---:|
| Biology | 30 |
| Chemistry | 25 |
| Physics | 20 |
| English | 15 |
| General Knowledge | 10 |
| **Total** | **100** |

ওয়েবসাইটে প্রদর্শিত guideline অনুযায়ী পরীক্ষা 100 MCQ ও 60 মিনিটের। Passing score হিসেবে 40 দেখানো হয়েছে। তবে ভর্তি পরীক্ষার নিয়ম ও নম্বর বণ্টন পরিবর্তিত হতে পারে—তাই সংশ্লিষ্ট বছরের সর্বশেষ official admission circular অবশ্যই দেখে নেবে।

## 🔄 Leaderboard Sync সমস্যা হলে

কখনো internet connection বা server response দেরি করলে নতুন Leaderboard data load নাও হতে পারে। তখন website আগের cached data দেখাতে পারে, যা সর্বশেষ Ranking নাও হতে পারে। কিছুক্ষণ পর আবার Refresh করে চেষ্টা করো।

Exam Submit করার পর Result বা Reward update না হলে একই Exam বারবার Submit কোরো না। আগে Profile ও Exam History আবার check করো।

---

## 🗂️ Repository Structure

A compact, responsibility-based layout. Keep deployment entry points at the root; maintain source, generated assets and documentation in their dedicated folders.

```text
Medical-Admission-Tracker/
├── .github/       # Workflows, templates, policies
├── apps-script/   # Apps Script backend
├── css/           # Styles and design assets
├── data/          # Question bank and metadata
├── docs/          # Guides, architecture and project docs
├── js/            # Application modules
├── public/        # Images, icons and static assets
├── scripts/       # Build, generation and test tools
├── config/        # Build tool configuration
├── index.html     # Main Pages entry
├── offline.html   # Offline practice entry
├── legal.html     # Privacy and legal pages
├── service-worker.js · manifest.webmanifest
├── package.json · package-lock.json
├── robots.txt · sitemap.xml
├── README.md · LICENSE.md · CITATION.cff
└── .editorconfig · .gitattributes · .gitignore · .npmrc · .nvmrc
```

| Task | Location |
|---|---|
| Frontend structure and styling | `index.html` · `css/` |
| App logic and modules | `js/` · [module map](js/README.md) |
| Question bank | `data/` |
| Backend integration | `apps-script/` · `js/` |
| Build and validation | `scripts/` · `package.json` |
| Guides and architecture | [`docs/`](docs/README.md) |
| CI, security and repository rules | [`.github/`](.github/) |

**Keep it maintainable:** edit source files rather than generated output, keep secrets out of Git, and run `npm test` before merging.

---

## 📚 Project Wiki & Documentation

Detailed student guides, technical references, troubleshooting, security and accessibility documentation are organized in the repository's documentation hub.

- [🗂️ Full Documentation Hub](docs/README.md)
- [📖 Documentation Home](docs/wiki/Home.md)
- [🛠️ Technical setup guides](docs/guides/README.md)
- [🗂️ Complete Documentation Index](docs/wiki/README.md)
- [🌐 GitHub Wiki](https://github.com/serakib/Medical-Admission-Tracker/wiki)

The GitHub Wiki feature is enabled. The prepared Markdown guides are maintained under **docs/wiki/** and can be published to the Wiki pages using GitHub's Wiki editor.

---

## 🗂️ Project Management & Releases

Repository planning and release operations are documented separately:

- [Project board, labels, milestones, and webhook setup](docs/REPOSITORY_MANAGEMENT.md)
- [Release checklist](docs/RELEASING.md)
- [Changelog](docs/CHANGELOG.md)

Labels and milestone definitions are maintained in the .github directory and synchronized through GitHub Actions. Version tags trigger generated release notes and a GitHub Release.

---


## 🧭 Repository Policies & Project Information

Project documentation is grouped by purpose so you can find the right guide quickly:

- [📚 Project documentation hub](docs/project/README.md)
- [🤝 Support and help](.github/SUPPORT.md)
- [🛡️ Security policy](.github/SECURITY.md)
- [♿ Accessibility guidelines](docs/guides/ACCESSIBILITY.md)
- [🤝 Code of Conduct](.github/CODE_OF_CONDUCT.md)
- [🧑‍💻 Contributing guide](.github/CONTRIBUTING.md)
- [📜 Project governance](docs/project/GOVERNANCE.md)
- [🗺️ Project roadmap](docs/project/ROADMAP.md)
- [🏗️ System architecture](docs/project/ARCHITECTURE.md)
- [✍️ Authors and maintainers](docs/project/AUTHORS.md)
- [🔖 Citation metadata](CITATION.cff)
- [🔐 Privacy, cookies and terms](legal.html)
- [⚖️ License](LICENSE)

GitHub Actions dependency updates are configured in `.github/dependabot.yml`, and repository code ownership is defined in `.github/CODEOWNERS`.

The privacy notice, cookie information and terms remain together in **legal.html** to avoid conflicting duplicate policy documents.

## ©️ Copyright & License

**Copyright (c) 2026 Rakib Hasan. All Rights Reserved.**

Unless expressly stated otherwise, the source code, original designs, documentation, and original question-bank materials are proprietary.

No permission is granted to copy, redistribute, modify, republish, or commercially exploit these materials without prior written authorization from the copyright owner, except where permitted by applicable law.

Third-party materials remain subject to their respective licenses. See the repository's `LICENSE` file for applicable terms.

## 👨‍💻 Creator

**Rakib Hasan** · [Visit Portfolio](https://rakibhasandc27.blogspot.com/)

🌐 **[Open Medical Admission Pro](https://medical-admission-tracker.pages.dev/)**

---

*Made for students preparing for Medical Admission in Bangladesh.*


## 🔌 Current backend architecture (21 December 2026)

The production website serves static content from Cloudflare Pages and sends supported core Medical API requests directly to Supabase Postgres through the `mat-api` Edge Function. Firebase Auth remains the registered-user identity provider. The verified API health response reports version `2026.12.21.7` and database status `ok`.

The core frontend adapter does not fall back to Apps Script. Features that have not yet been migrated return a structured `FEATURE_NOT_MIGRATED` response rather than blocking on the legacy service. Apps Script/Google Sheets are retained as historical data sources and controlled migration tooling, not as a requirement for normal core API requests.

**Historical data notice:** old student profiles, balances, exam history and other Google Sheets records have not been automatically imported. New Supabase-backed views may therefore show only new records until the user-authorized reconciliation/import is completed. No old data was deleted.

See [backend action inventory](docs/backend-action-migration-inventory.md), [backend data mapping](docs/backend-data-mapping.md), [free-tier architecture](docs/free-tier-architecture.md), and [deployment operations](docs/wiki/Deployment-and-Operations.md).
