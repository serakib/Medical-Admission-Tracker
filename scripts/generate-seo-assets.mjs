import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep, isAbsolute } from 'node:path';

const root = process.cwd();
const config = JSON.parse(await readFile(resolve(root, 'seo/site-config.json'), 'utf8'));
const siteUrl = new URL(config.siteUrl);
if (!siteUrl.pathname.endsWith('/') || siteUrl.search || siteUrl.hash) {
  throw new Error('siteUrl must be a clean URL ending in /');
}

const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const xmlEscape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const safePath = path => {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (!path || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
    throw new Error('Unsafe page path: ' + path);
  }
  return absolute;
};
const resolvePageUrl = page => {
  const url = new URL(page.urlPath ?? page.path, siteUrl);
  if (url.origin !== siteUrl.origin || !url.pathname.startsWith(siteUrl.pathname) || url.search || url.hash) {
    throw new Error('Page URL is outside the configured site or contains query/hash: ' + url.href);
  }
  return url.href;
};
const publicPages = [];
for (const page of config.publicPages ?? []) {
  if (!page.path || !page.title || !page.summary) throw new Error('Each public page needs path, title and summary.');
  await readFile(safePath(page.path), 'utf8');
  publicPages.push({ ...page, url: resolvePageUrl(page), type: 'existing' });
}

const styles = [
  ':root{color-scheme:light dark;--bg:#f4f8f6;--surface:#fff;--ink:#172b25;--muted:#53665e;--line:#dce8e1;--green:#047857;--blue:#0369a1}',
  '@media(prefers-color-scheme:dark){:root{--bg:#07140f;--surface:#101f18;--ink:#e8f2ec;--muted:#b7c9bf;--line:#263d31;--green:#6ee7b7;--blue:#7dd3fc}}',
  '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.75 system-ui,-apple-system,"Segoe UI",sans-serif}',
  'a{color:var(--blue)}a:focus-visible{outline:3px solid var(--green);outline-offset:3px}',
  '.skip{position:absolute;left:-9999px;top:0}.skip:focus{left:1rem;top:1rem;z-index:5;background:var(--surface);padding:.5rem}',
  'header{padding:2.5rem 1.25rem;background:linear-gradient(130deg,#064e3b,#075985);color:#fff}',
  '.wrap{width:min(920px,100% - 2rem);margin:auto}header a{color:#d1fae5}.eyebrow{font-size:.78rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}',
  'h1{font-size:clamp(2rem,5vw,3rem);line-height:1.2;margin:.6rem 0}header p{max-width:760px;color:#e0f2fe}',
  'nav{display:flex;flex-wrap:wrap;gap:.55rem;margin:1rem 0 0}nav a{display:inline-block;padding:.35rem .7rem;border:1px solid #ffffff55;border-radius:999px;text-decoration:none;font-size:.9rem}',
  'main{padding:2rem 0 3rem}article{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:clamp(1rem,4vw,2rem)}',
  'article section{padding:1.2rem 0;border-top:1px solid var(--line)}article section:first-of-type{border-top:0}',
  'h2{font-size:1.35rem;line-height:1.35;margin:.2rem 0 .65rem}p,li{color:var(--muted)}ul{padding-left:1.3rem}',
  '.note{margin:1.2rem 0;padding:1rem;border-left:4px solid var(--green);background:color-mix(in srgb,var(--green) 8%,var(--surface));border-radius:8px}',
  '.related{display:flex;flex-wrap:wrap;gap:.65rem;margin:1.5rem 0}.related a,.home-link{display:inline-block;padding:.6rem .9rem;border:1px solid var(--line);border-radius:999px;text-decoration:none}.app-link{background:linear-gradient(120deg,#047857,#0369a1);border-color:transparent!important;color:#fff!important;font-weight:800}',
  'footer{padding:0 0 2.5rem;color:var(--muted);font-size:.92rem}footer p{margin:.5rem 0}'
].join('\n');

const allGuideLinks = (config.programmaticPages ?? []).filter(page => page.navGroup !== 'study').map(page =>
  '<a href="' + escapeHtml(new URL(page.urlPath ?? page.path, siteUrl).href) + '">' + escapeHtml(page.heading) + '</a>'
).join('\n');
const renderSections = sections => (sections ?? []).map(section => {
  const paragraphs = (section.paragraphs ?? []).map(text => '<p>' + escapeHtml(text) + '</p>').join('\n');
  const bullets = (section.bullets ?? []).length
    ? '<ul>' + section.bullets.map(item => {
        const match = String(item).match(/^(.*?):\s*(https?:\/\/\S+)$/);
        if (!match) return '<li>' + escapeHtml(item) + '</li>';
        const target = new URL(match[2], siteUrl);
        const rel = target.origin === siteUrl.origin ? '' : ' rel="external noopener"';
        return '<li>' + escapeHtml(match[1]) + ' <a href="' + escapeHtml(target.href) + '"' + rel + '>' + escapeHtml(match[2]) + '</a></li>';
      }).join('') + '</ul>'
    : '';
  return '<section><h2>' + escapeHtml(section.heading) + '</h2>' + paragraphs + bullets + '</section>';
}).join('\n');

const renderProgrammaticPage = page => {
  const pageUrl = resolvePageUrl(page);
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': pageUrl + '#webpage',
        url: pageUrl,
        name: page.title,
        description: page.description,
        inLanguage: config.language,
        isPartOf: { '@id': siteUrl.href + '#website' },
        breadcrumb: { '@id': pageUrl + '#breadcrumb' }
      },
      {
        '@type': 'LearningResource',
        '@id': pageUrl + '#learning-resource',
        url: pageUrl,
        name: page.heading,
        description: page.summary,
        inLanguage: config.language,
        learningResourceType: 'Study guide',
        educationalUse: 'self-study',
        isAccessibleForFree: true
      },
      {
        '@type': 'BreadcrumbList',
        '@id': pageUrl + '#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: config.siteName, item: siteUrl.href },
          { '@type': 'ListItem', position: 2, name: page.heading, item: pageUrl }
        ]
      }
    ]
  };
  const schema = JSON.stringify(graph).replaceAll('</', '<\\/');
  return [
    '<!doctype html>',
    '<html lang="' + escapeHtml(config.language || 'bn-BD') + '">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    '<title>' + escapeHtml(page.title) + '</title>',
    '<meta name="description" content="' + escapeHtml(page.description) + '">',
    '<link rel="canonical" href="' + escapeHtml(pageUrl) + '">',
    '<meta property="og:type" content="article">',
    '<meta property="og:locale" content="bn_BD">',
    '<meta property="og:site_name" content="' + escapeHtml(config.siteName) + '">',
    '<meta property="og:title" content="' + escapeHtml(page.title) + '">',
    '<meta property="og:description" content="' + escapeHtml(page.description) + '">',
    '<meta property="og:url" content="' + escapeHtml(pageUrl) + '">',
    '<meta name="twitter:card" content="summary">',
    '<meta name="twitter:title" content="' + escapeHtml(page.title) + '">',
    '<meta name="twitter:description" content="' + escapeHtml(page.description) + '">',
    '<script type="application/ld+json">' + schema + '</script>',
    '<style>' + styles + '</style>',
    '</head>',
    '<body>',
    '<a class="skip" href="#main-content">মূল লেখায় যান</a>',
    '<header><div class="wrap">',
    '<a href="' + escapeHtml(siteUrl.href) + '">' + escapeHtml(config.siteName) + '</a>',
    '<p class="eyebrow">Medical Admission Learning Guide</p>',
    '<h1>' + escapeHtml(page.heading) + '</h1>',
    '<p>' + escapeHtml(page.intro) + '</p>',
    '<nav aria-label="বিষয়ভিত্তিক গাইড"><a href="' + escapeHtml(new URL('study/', siteUrl).href) + '">Study Hub</a>' + allGuideLinks + '</nav>',
    '</div></header>',
    '<main id="main-content" class="wrap">',
    '<article>',
    renderSections(page.sections),
    '<p class="note"><strong>গুরুত্বপূর্ণ:</strong> এই পৃষ্ঠার বিষয়ভিত্তিক তালিকা সাধারণ revision সহায়তা; এটি official admission syllabus, circular বা marks distribution নয়। চলতি session-এর নিয়ম ও syllabus সংশ্লিষ্ট সরকারি notice থেকে যাচাই করুন।</p>',
    (page.appUrl ? '<div class="related"><a class="home-link app-link" href="' + escapeHtml(new URL(page.appUrl, siteUrl).href) + '">' + escapeHtml(page.appLabel || 'মূল অ্যাপে খুলুন') + '</a></div>' : ''),
    '<div class="related"><a class="home-link" href="' + escapeHtml(siteUrl.href) + '">মূল ওয়েবসাইটে ফিরে যান</a></div>',
    '</article>',
    '</main>',
    '<footer class="wrap"><p>Educational guide for general preparation. No admission outcome is guaranteed.</p>',
    '<p>Official information: <a href="https://portal.dgme.gov.bd/public" rel="external noopener">DGME public portal</a> · <a href="https://nctb.gov.bd/pages/ebooks" rel="external noopener">NCTB e-Books</a></p>',
    '<p>Page content is informational and should be checked against current official notices.</p></footer>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
};

const generatedPages = [];
for (const page of config.programmaticPages ?? []) {
  if (!page.path || !page.title || !page.description || !page.summary || !page.heading || !page.intro || !Array.isArray(page.sections) || !page.sections.length) {
    throw new Error('Each programmatic page needs path, title, description, summary, heading, intro and sections.');
  }
  const outputPath = safePath(page.path);
  const url = resolvePageUrl(page);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, renderProgrammaticPage(page), 'utf8');
  generatedPages.push({ ...page, url, type: 'generated' });
}

const pages = publicPages.concat(generatedPages);
const uniqueUrls = new Set(pages.map(page => page.url));
if (uniqueUrls.size !== pages.length) throw new Error('Duplicate URLs found in SEO page configuration.');
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...pages.map(page => '  <url><loc>' + xmlEscape(page.url) + '</loc></url>'),
  '</urlset>',
  ''
].join('\n');

const llms = [
  '# ' + config.siteName,
  '',
  '> ' + config.description,
  '',
  '## About',
  '',
  'A Bangladesh-focused medical admission preparation and MCQ practice website. Public learning guides are static HTML pages. The main application also contains account-based and student-specific features.',
  '',
  '## Public website pages',
  '',
  ...publicPages.map(page => '- [' + page.title + '](' + page.url + '): ' + page.summary),
  '',
  '## Public learning guides',
  '',
  ...generatedPages.map(page => '- [' + page.heading + '](' + page.url + '): ' + page.summary),
  '',
  '## Subjects covered by the learning guides',
  '',
  '- Biology',
  '- Chemistry',
  '- Physics',
  '- English',
  '- General Knowledge',
  '',
  '## Important accuracy and privacy notes',
  '',
  '- Subject groupings are general revision aids, not an official or complete admission syllabus.',
  '- Admission eligibility, dates, marks distribution, exam rules and current-affairs facts can change. Verify them against the latest official notice and primary source.',
  '- The site does not guarantee admission, ranking, or a particular exam result.',
  '- Do not infer or expose private account, profile, exam-history, friend, or student leaderboard data.',
  '- Offline Practice is a device-local feature, not a separate public content portal.',
  '',
  '## Official reference links',
  '',
  '- [DGME public portal](https://portal.dgme.gov.bd/public)',
  '- [DGME website](https://dgme.gov.bd/)',
  '- [NCTB e-Books](https://nctb.gov.bd/pages/ebooks)',
  '',
  '## Sitemap',
  '',
  '[Sitemap](' + new URL('sitemap.xml', siteUrl).href + ')',
  ''
].join('\n');

await writeFile(resolve(root, 'sitemap.xml'), sitemap, 'utf8');
await writeFile(resolve(root, 'llms.txt'), llms, 'utf8');
console.log('Generated sitemap.xml (' + pages.length + ' public URLs), llms.txt, and ' + generatedPages.length + ' static learning guide pages.');
