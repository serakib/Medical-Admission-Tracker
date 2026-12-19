# SEO and GEO Architecture

## Production deployment

- Production frontend: Cloudflare Pages at https://medical-admission-tracker.pages.dev/.
- Cloudflare Pages is connected to `serakib/Medical-Admission-Tracker`, deploys `main`, runs `npm run build`, and publishes the repository root (`.`).
- GitHub Pages remains a separate legacy mirror while the URL migration is being handled. Its workflow does not control the Cloudflare Pages production deployment.
- Keep the old GitHub Pages URL available until the migration and any suitable old-URL routing strategy are reviewed. Do not assume a static GitHub Pages site can issue a true HTTP 301 redirect.

The SEO assets are generated at build time. No runtime metadata request, new frontend framework, database, Worker, Redis instance, or additional client-side JavaScript is required.

## Source of truth

- `seo/site-config.json` is the allowlist and editorial source for public pages.
- `scripts/generate-seo-assets.mjs` generates six static learning-guide pages, the root `sitemap.xml` and `llms.txt`.
- `scripts/check-seo.mjs` validates configured URLs, page canonicals, metadata, JSON-LD, sitemap contents, `llms.txt` references, crawlable homepage links and noindex exclusions.
- The homepage and legal page are the existing public application pages.
- The generated subject guides cover Biology, Chemistry, Physics, English and General Knowledge. A general medical-admission preparation guide explains study planning and official-source verification.
- The sitemap source committed to the repository must always list only canonical Cloudflare URLs; the build generator also rewrites it from the allowlist before deployment.

## Programmatic page quality

Programmatic generation is used only to produce a small allowlisted set of genuinely distinct editorial pages. Each guide has its own title, description, introduction and subject-specific sections. Topic groupings are explicitly described as general revision aids, not a definitive admission syllabus. Do not generate near-duplicate pages for every chapter, question, year or keyword.

Before adding a new page:

1. Confirm that it answers a distinct public learning need.
2. Write original explanatory content and add source links for time-sensitive facts.
3. Add the page to `programmaticPages` in `seo/site-config.json`.
4. Ensure the page does not contain private student or account-specific information.
5. Link to it from a relevant public page.
6. Run `npm run build:seo` and `npm run check:seo`.

## Indexation policy

Only public pages in the configuration allowlist are included in the sitemap and `llms.txt`. Authenticated dashboards, login, private student profiles, account pages, personalized application states and device-local Offline Practice are not separate public landing pages. The login, 404 and offline pages declare `noindex`; they remain crawlable so search engines can read that directive.

Do not add private data, account identifiers, API credentials, tokens, backend diagnostics or student leaderboard records to public content.

## Structured data

The homepage currently contains Person, WebSite, WebPage and WebApplication JSON-LD. The legal page retains its WebPage metadata. Generated study pages use WebPage, LearningResource and BreadcrumbList structured data that match the visible HTML. Do not add fabricated ratings, reviews, authorship, accreditation, official endorsement or admission guarantees.

## GEO and answer-engine content principles

- Use descriptive titles, concise summaries, semantic HTML, clear headings and source-linked explanations.
- Keep educational guide content in static HTML so crawlers do not need client-side JavaScript to read it.
- Attribute time-sensitive admission facts to official circulars and show verification dates when such facts are later added.
- Keep the homepage internally linked to each public guide so crawlers and learners can discover the resources without relying only on the sitemap.
- The `llms.txt` file is a supplementary plain-text site guide, not a ranking signal or a guarantee of AI citation.
- The wildcard `robots.txt` policy allows crawlers to access public content; private pages are kept out of the sitemap and marked noindex.
- No SEO or GEO change can guarantee appearance or citation in Google, ChatGPT, Bing, Perplexity or another search engine.

## Performance and SEO

- Generate static files at build time; do not add page-load API requests for metadata, guides or sitemap content.
- Each generated guide uses small inline CSS, system fonts and no client-side JavaScript, external images or third-party runtime libraries.
- Keep canonical URLs, Open Graph URLs, JSON-LD URLs, robots.txt and sitemap URLs aligned to the Cloudflare production origin.
- Avoid adding unnecessary client-side scripts or third-party resources to SEO landing pages.
- Add new public pages only through the allowlist; the generator validates that their output paths and canonical URLs remain inside the configured Cloudflare site.

## Validation and migration

- Run `npm test` before production deployment; it runs the SEO asset generator and the repository's other validation suites.
- Verify the live Cloudflare homepage, all allowlisted guide pages, `/robots.txt`, `/sitemap.xml` and `/llms.txt` after deployment.
- Verify the Cloudflare domain in Google Search Console and Bing Webmaster Tools, then submit the Cloudflare sitemap there. Search Console ownership and performance data must be confirmed in those accounts; repository metadata alone cannot establish indexing status.
- Keep GitHub Pages published as a legacy URL until a reviewed migration plan is ready. Search Console and search-engine indexing changes cannot be performed by a repository commit alone.
