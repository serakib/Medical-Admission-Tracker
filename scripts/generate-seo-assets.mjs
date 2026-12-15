import { readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';

const root = process.cwd();
const configPath = resolve(root, 'seo/site-config.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));
const siteUrl = new URL(config.siteUrl);
if (!siteUrl.pathname.endsWith('/')) throw new Error('siteUrl must end with /');
if (siteUrl.search || siteUrl.hash) throw new Error('siteUrl must not contain query or hash');

const pages = [];
for (const page of config.publicPages) {
  if (!page.path || !page.title || !page.summary) throw new Error('Each public page needs path, title and summary.');
  const filePath = resolve(root, page.path);
  const rel = relative(root, filePath);
  if (rel.startsWith('..') || rel.split(sep).includes('..')) throw new Error(`Unsafe page path: ${page.path}`);
  await readFile(filePath, 'utf8');
  const url = new URL(page.urlPath ?? page.path, siteUrl);
  if (url.origin !== siteUrl.origin || !url.pathname.startsWith(siteUrl.pathname)) {
    throw new Error(`Page URL is outside the configured site: ${url.href}`);
  }
  pages.push({ ...page, url: url.href });
}
const uniqueUrls = new Set(pages.map(page => page.url));
if (uniqueUrls.size !== pages.length) throw new Error('Duplicate URLs found in seo/site-config.json');

const xmlEscape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...pages.map(page => `  <url><loc>${xmlEscape(page.url)}</loc></url>`),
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
  'This is a Bangladesh-focused medical admission preparation and MCQ practice platform. The website provides a question bank, practice and exam modes, model tests, previous-year question practice, results and student learning-progress tools.',
  '',
  '## Public pages',
  '',
  ...pages.map(page => `- [${page.title}](${page.url}): ${page.summary}`),
  '',
  '## Subjects',
  '',
  '- Biology',
  '- Chemistry',
  '- Physics',
  '- English',
  '- General Knowledge',
  '',
  '## Important context',
  '',
  '- The main application includes authenticated and student-specific features. Do not infer or expose private account, profile, exam-history or leaderboard data.',
  '- Offline Practice is a device-local experience and is not a separate public content portal.',
  '- Admission rules, dates and marks distributions can change. Verify time-sensitive claims against the relevant official Bangladesh admission circular.',
  '- Content availability may change as the site is updated.',
  '',
  '## Sitemap',
  '',
  `[${new URL('sitemap.xml', siteUrl).href}](${new URL('sitemap.xml', siteUrl).href})`,
  ''
].join('\n');

await writeFile(resolve(root, 'sitemap.xml'), sitemap, 'utf8');
await writeFile(resolve(root, 'llms.txt'), llms, 'utf8');
console.log(`Generated sitemap.xml (${pages.length} public URLs) and llms.txt.`);
