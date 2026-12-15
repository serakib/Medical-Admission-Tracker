import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const config = JSON.parse(await readFile(resolve(root, 'seo/site-config.json'), 'utf8'));
const failures = [];
const read = async path => readFile(resolve(root, path), 'utf8').catch(() => {
  failures.push(`Missing required file: ${path}`);
  return '';
});
const sitemap = await read('sitemap.xml');
const robots = await read('robots.txt');
const llms = await read('llms.txt');

if (!sitemap.startsWith('<?xml')) failures.push('sitemap.xml must begin with an XML declaration.');
if (!sitemap.includes('<urlset') || !sitemap.includes('</urlset>')) failures.push('sitemap.xml has no valid urlset wrapper.');
if ((sitemap.match(/<loc>/g) ?? []).length !== config.publicPages.length) failures.push('Sitemap URL count does not match the public-page allowlist.');
if (!robots.includes(new URL('sitemap.xml', config.siteUrl).href)) failures.push('robots.txt does not reference the configured sitemap.');
if (!llms.startsWith('# ' + config.siteName)) failures.push('llms.txt is missing the configured site heading.');

const seen = new Set();
for (const page of config.publicPages) {
  const html = await read(page.path);
  const canonicalMatches = [...html.matchAll(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/gi)];
  if (canonicalMatches.length !== 1) {
    failures.push(`${page.path}: expected exactly one canonical link, found ${canonicalMatches.length}.`);
  } else {
    const canonical = new URL(canonicalMatches[0][1], config.siteUrl).href;
    if (seen.has(canonical)) failures.push(`${page.path}: duplicate canonical URL ${canonical}`);
    seen.add(canonical);
    const expected = new URL(page.urlPath ?? page.path, config.siteUrl).href;
    if (canonical !== expected) failures.push(`${page.path}: canonical mismatch; expected ${expected}, got ${canonical}`);
  }
  if (!/<title>\s*[^<]+\s*<\/title>/i.test(html)) failures.push(`${page.path}: missing title.`);
  const h1Count = [...html.matchAll(/<h1\\b[^>]*>[\\s\\S]*?<\\/h1>/gi)].length;
  if (h1Count !== 1) failures.push(`${page.path}: expected exactly one descriptive H1, found ${h1Count}.`);
  if (!/<meta\b[^>]*name=["']description["'][^>]*content=["'][^"']{30,}["'][^>]*>/i.test(html)) failures.push(`${page.path}: missing or too-short meta description.`);
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(match[1]); } catch { failures.push(`${page.path}: invalid JSON-LD block.`); }
  }
}
for (const excluded of config.excludedPaths ?? []) {
  const html = await read(excluded);
  if (html && !/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)) {
    failures.push(`${excluded}: excluded page should declare noindex.`);
  }
}
if (failures.length) {
  console.error('SEO validation failed:\n- ' + failures.join('\n- '));
  process.exitCode = 1;
} else {
  console.log(`SEO validation passed: ${config.publicPages.length} allowlisted public pages, canonicals, metadata, sitemap, robots, llms.txt and JSON-LD syntax.`);
}
