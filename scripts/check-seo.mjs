import { readFile } from 'node:fs/promises';
import { resolve, relative, sep, isAbsolute } from 'node:path';

const root = process.cwd();
const config = JSON.parse(await readFile(resolve(root, 'seo/site-config.json'), 'utf8'));
const failures = [];
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const safePath = path => {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (!path || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('Unsafe path: ' + path);
  return absolute;
};
const read = async path => readFile(safePath(path), 'utf8').catch(() => {
  failures.push('Missing required file: ' + path);
  return '';
});
const sitemap = await read('sitemap.xml');
const robots = await read('robots.txt');
const llms = await read('llms.txt');
const allPages = [
  ...(config.publicPages ?? []).map(page => ({ ...page, type: 'existing' })),
  ...(config.programmaticPages ?? []).map(page => ({ ...page, type: 'generated' }))
];
const expectedUrls = allPages.map(page => new URL(page.urlPath ?? page.path, config.siteUrl).href);
const actualUrls = [...sitemap.matchAll(/<loc>([\s\S]*?)<\/loc>/g)]
  .map(match => match[1].replaceAll('&amp;', '&').trim());

if (!sitemap.startsWith('<?xml')) failures.push('sitemap.xml must begin with an XML declaration.');
if (!sitemap.includes('<urlset') || !sitemap.includes('</urlset>')) failures.push('sitemap.xml has no urlset wrapper.');
if (actualUrls.length !== expectedUrls.length) failures.push('Sitemap URL count does not match the configured public-page allowlist.');
if (new Set(actualUrls).size !== actualUrls.length) failures.push('Sitemap contains duplicate URLs.');
for (const url of expectedUrls) if (!actualUrls.includes(url)) failures.push('Sitemap is missing configured URL: ' + url);
for (const url of actualUrls) if (!expectedUrls.includes(url)) failures.push('Sitemap contains a non-allowlisted URL: ' + url);
if (!robots.includes(new URL('sitemap.xml', config.siteUrl).href)) failures.push('robots.txt does not reference the configured sitemap.');
if (!llms.startsWith('# ' + config.siteName)) failures.push('llms.txt is missing the configured site heading.');
for (const url of expectedUrls) if (!llms.includes(url)) failures.push('llms.txt is missing a configured public URL: ' + url);

const canonicals = new Set();
for (const page of allPages) {
  const html = await read(page.path);
  const expected = new URL(page.urlPath ?? page.path, config.siteUrl).href;
  const canonicalMatches = [...html.matchAll(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/gi)];
  if (canonicalMatches.length !== 1) {
    failures.push(page.path + ': expected exactly one canonical link, found ' + canonicalMatches.length + '.');
  } else {
    const canonical = new URL(canonicalMatches[0][1], config.siteUrl).href;
    if (canonical !== expected) failures.push(page.path + ': canonical mismatch; expected ' + expected + ', got ' + canonical);
    if (canonicals.has(canonical)) failures.push(page.path + ': duplicate canonical URL ' + canonical);
    canonicals.add(canonical);
  }
  const titleMatch = html.match(/<title>\s*([^<]+)\s*<\/title>/i);
  if (!titleMatch) failures.push(page.path + ': missing title.');
  else if (page.type === 'generated' && titleMatch[1].trim() !== page.title) failures.push(page.path + ': title does not match configuration.');
  const h1Count = [...html.matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi)].length;
  if (h1Count !== 1) failures.push(page.path + ': expected exactly one descriptive H1, found ' + h1Count + '.');
  if (!/<meta\b[^>]*name=["']description["'][^>]*content=["'][^"']{40,}["'][^>]*>/i.test(html)) {
    failures.push(page.path + ': missing or too-short meta description.');
  }
  if (!/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*index/i.test(html)) {
    failures.push(page.path + ': public page must declare indexable robots metadata.');
  }
  const jsonLd = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  if (!jsonLd.length) failures.push(page.path + ': missing JSON-LD structured data.');
  for (const match of jsonLd) {
    try {
      const data = JSON.parse(match[1]);
      if (data['@context'] !== 'https://schema.org') failures.push(page.path + ': JSON-LD context must be Schema.org.');
      if (page.type === 'generated' && !JSON.stringify(data).includes('LearningResource')) {
        failures.push(page.path + ': generated guide must declare LearningResource structured data.');
      }
    } catch {
      failures.push(page.path + ': invalid JSON-LD block.');
    }
  }
  if (page.type === 'generated') {
    if (!html.includes('<h1>' + escapeHtml(page.heading) + '</h1>')) failures.push(page.path + ': missing configured H1.');
    if (!html.includes(escapeHtml(page.intro))) failures.push(page.path + ': missing configured introductory content.');
    if (!html.includes('rel="canonical"')) failures.push(page.path + ': missing canonical metadata.');
  }
}
const homepage = await read('index.html');
for (const page of config.programmaticPages ?? []) {
  const relativeHref = './' + (page.urlPath ?? page.path);
  if (!homepage.includes('href="' + relativeHref + '"')) {
    failures.push('index.html: missing crawlable internal link to ' + relativeHref);
  }
}

for (const excluded of config.excludedPaths ?? []) {
  const html = await read(excluded);
  if (html && !/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)) {
    failures.push(excluded + ': excluded page should declare noindex.');
  }
}
if (failures.length) {
  console.error('SEO validation failed:\n- ' + failures.join('\n- '));
  process.exitCode = 1;
} else {
  console.log('SEO validation passed: ' + allPages.length + ' allowlisted pages, exact sitemap, llms.txt, canonicals, metadata, JSON-LD and noindex exclusions.');
}
