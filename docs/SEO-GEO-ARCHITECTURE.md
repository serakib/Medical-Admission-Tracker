# SEO and GEO Architecture

## Deployment model

The application remains a static GitHub Pages site. SEO assets are generated during the existing Node.js build; no runtime framework, database, Worker, Redis instance, or additional client-side JavaScript is required.

## Source of truth

- `seo/site-config.json` is the allowlist for indexable public pages and their editorial summaries.
- `scripts/generate-seo-assets.mjs` generates the root `sitemap.xml` and `llms.txt`.
- `scripts/check-seo.mjs` validates the generated files and the public-page metadata.
- The homepage and legal page are currently the only allowlisted public pages.

## Indexation policy

Index only pages that provide distinct, useful, public information. Keep authenticated dashboards, private student profiles, account pages, internal application states, and device-local offline practice out of the sitemap. The 404 and offline pages must remain `noindex`.

Do not create large sets of near-duplicate subject, year, or question URLs. Add a programmatic page only after it has unique editorial content, a stable canonical URL, a clear purpose, and a valid indexation decision.

## Structured data

The homepage currently contains WebSite and WebApplication JSON-LD. The validation script checks JSON syntax. Add other Schema.org types only when the page visibly supports the claims they express; never add fabricated ratings, reviews, authorship, course accreditation, or admission guarantees.

## GEO content principles

- Use descriptive page titles, concise summaries, semantic headings, and readable HTML.
- Keep important educational explanations in crawlable page content rather than hiding all meaning behind client-side interactions.
- Attribute time-sensitive admission facts to official circulars and show when they were last verified.
- Treat `llms.txt` as a helpful site guide, not a guaranteed AI-search ranking or citation mechanism.
- Never expose private student data, account details, API credentials, or internal diagnostics in public AI-readable files.

## Performance principles

- Generate SEO files at build time; do not add a page-load API request for metadata or sitemap content.
- Keep the current static delivery path and avoid migrating frameworks solely for SEO.
- Introduce Cloudflare Workers, edge rendering, or Redis only when measured requirements justify their operational cost and the hosting architecture supports them.

## Adding a public page

1. Create a useful page with server-delivered/static HTML content.
2. Add its relative file path, URL path, title, and accurate summary to `seo/site-config.json`.
3. Add one matching canonical URL and a unique title/description to the page.
4. Ensure private or personalized content is not present in the public HTML.
5. Run `npm run build:seo` and `npm run check:seo`.
6. Review the generated sitemap and `llms.txt` before merging.
