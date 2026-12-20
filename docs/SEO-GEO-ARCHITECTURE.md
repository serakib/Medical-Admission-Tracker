# SEO and GEO Architecture

## Deployment model

The application is delivered as a static Cloudflare Pages site at `https://medical-admission-tracker.pages.dev/`. SEO metadata is delivered in HTML, and public learning guides, sitemap.xml and llms.txt are generated during the existing Node.js build. No runtime metadata request, new frontend framework, database, Worker, Redis instance, or additional client-side JavaScript is required.

## Source of truth

- `seo/site-config.json` is the allowlist and editorial source for public pages.
- `scripts/generate-seo-assets.mjs` generates six static learning-guide pages, the root sitemap.xml and llms.txt.
- `scripts/check-seo.mjs` validates configured URLs, page canonicals, metadata, JSON-LD, sitemap contents, llms.txt references and noindex exclusions.
- The homepage and legal page are the existing public application pages.
- The generated subject guides cover Biology, Chemistry, Physics, English and General Knowledge. A general medical-admission preparation guide explains study planning and official-source verification.

## Programmatic page quality

Programmatic generation is used only to produce a small allowlisted set of genuinely distinct editorial pages. Each guide has its own title, description, introduction and subject-specific sections. Topic groupings are explicitly described as general revision aids, not a definitive admission syllabus. Do not generate near-duplicate pages for every chapter, question, year or keyword.

Before adding a new page:

1. Confirm that it answers a distinct public learning need.
2. Write original explanatory content and add source links for time-sensitive facts.
3. Add the page to `programmaticPages` in `seo/site-config.json`.
4. Ensure the page does not contain private student or account-specific information.
5. Run `npm run build:seo` and `npm run check:seo`.

## Indexation policy

Only public pages in the configuration allowlist are included in the sitemap and llms.txt. Authenticated dashboards, private student profiles, account pages, personalized application states and device-local Offline Practice are not separate public landing pages. The 404 and offline pages remain noindex.

Do not add private data, account identifiers, API credentials, tokens, backend diagnostics or student leaderboard records to public content.

## Structured data

The homepage currently contains WebSite and WebApplication JSON-LD. The legal page retains its existing metadata. Generated study pages use WebPage, LearningResource and BreadcrumbList structured data that match the visible HTML. Do not add fabricated ratings, reviews, authorship, accreditation, official endorsement or admission guarantees.

## GEO content principles

- Use descriptive titles, concise summaries, semantic HTML, clear headings and source-linked explanations.
- Keep educational guide content in static HTML so crawlers do not need client-side JavaScript to read it.
- Attribute time-sensitive admission facts to official circulars and show verification dates when such facts are later added.
- Treat llms.txt as a plain-text site guide, not a standard that guarantees discovery, ranking or AI citation.
- No SEO or GEO change can guarantee appearance or citation in Google, ChatGPT, Bing or another search engine.

## Performance and hosting

- Generate static files at build time; do not add page-load API requests for metadata, guides or sitemap content.
- Each generated guide uses small inline CSS, system fonts and no client-side JavaScript, external images or third-party runtime libraries.
- Keep Cloudflare Pages as the production delivery path; GitHub Actions may still build, validate and publish repository artifacts as part of CI. Cloudflare Workers, edge rendering or Redis should be introduced only when measured requirements justify the additional infrastructure and the chosen hosting architecture supports them.
- Add new public pages only through the allowlist; the generator validates that their output paths and canonical URLs remain inside the configured production site.

## Validation and deployment

The existing CI workflow runs `npm test`, builds the public SEO assets, checks the allowlist and metadata, and deploys only after validation succeeds. Confirm the Cloudflare Pages production deployment separately from the GitHub Actions job. Its existing live-site and real-browser smoke tests remain in place.
