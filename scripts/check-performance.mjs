import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stat = file => fs.statSync(path.join(root, file)).size;
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const cssPath = path.join(root, 'css', 'tailwind.generated.css');

assert.ok(fs.existsSync(cssPath), 'Generated Tailwind CSS must exist after build.');
const cssBytes = fs.statSync(cssPath).size;
assert.ok(cssBytes <= 250 * 1024, 'Generated Tailwind CSS exceeds the 250 KB performance budget: ' + cssBytes);
assert.ok(stat('js/vendor/firebase-compat.js') <= 2 * 1024 * 1024,
  'Local Firebase compatibility bundle exceeds the 2 MB budget.');
assert.match(html, /rel=["']preconnect["'][^>]+www\.gstatic\.com/i,
  'Firebase SDK origin should be preconnected to reduce connection setup latency.');
assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/i,
  'Avoid blocking remote font requests; use local/system typography.');
for (const origin of [
  'https://identitytoolkit.googleapis.com',
  'https://firestore.googleapis.com',
  'https://script.google.com'
]) {
  assert.ok(html.includes('<link rel="preconnect" href="' + origin + '" crossorigin>'),
    'Critical backend origin should be preconnected: ' + origin);
}


const appBundleMarker = 'js/vendor/app.bundle.js';
const appBundlePreloadPosition = html.indexOf(appBundleMarker);
assert.ok(appBundlePreloadPosition >= 0, 'The main application module must remain included.');
const appBundleScriptPosition = html.indexOf(appBundleMarker, appBundlePreloadPosition + appBundleMarker.length);
assert.ok(appBundleScriptPosition >= 0, 'The main application module script must remain included.');
const appBundleTagStart = html.lastIndexOf('<script', appBundleScriptPosition);
const appBundleTagEnd = html.indexOf('>', appBundleScriptPosition);
const appBundleTag = html.slice(appBundleTagStart, appBundleTagEnd + 1);
assert.ok(appBundleTag.includes('type="module"'), 'The main application bundle must remain a module script.');
const appBundleUrl = appBundleTag.split('src="')[1]?.split('"')[0];
assert.ok(appBundleUrl, 'The main application bundle must have a source URL.');

const modulePreloadTag = html.split('\n').find(line =>
  line.includes('rel="modulepreload"') && line.includes(appBundleMarker));
assert.ok(modulePreloadTag, 'The main application module must be preloaded from the document head.');
const preloadUrl = modulePreloadTag.split('href="')[1]?.split('"')[0];
assert.equal(preloadUrl, appBundleUrl,
  'The modulepreload URL must exactly match the application script URL.');

const firebaseCompatPosition = html.indexOf('firebase-compat.js');
assert.ok(firebaseCompatPosition >= 0, 'The Firebase compatibility bundle must remain included.');
const firebaseCompatTagStart = html.lastIndexOf('<script', firebaseCompatPosition);
const firebaseCompatTagEnd = html.indexOf('>', firebaseCompatPosition);
const firebaseCompatTag = html.slice(firebaseCompatTagStart, firebaseCompatTagEnd + 1);
assert.ok(firebaseCompatTag.includes(' defer'),
  'The Firebase compatibility bundle must not block HTML parsing.');
assert.ok(firebaseCompatPosition < html.indexOf('activity-notifications.js'),
  'The deferred Firebase compatibility bundle must precede its legacy consumer.');

const appSource = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const studentAi = fs.readFileSync(path.join(root, 'js', 'features', 'student-ai.js'), 'utf8');

assert.ok(appSource.includes('async loadQuestionBank(forceRefresh = false)'),
  'Question Bank startup must use the cache-aware loader.');
assert.ok(appSource.includes("cache: forceNetwork ? 'reload' : 'default'"),
  'Only an explicit Question Bank refresh should bypass the browser cache.');
assert.ok(appSource.includes('normalized = await fetchQuestionData(forceRefresh)'),
  'The explicit Question Bank refresh flag must reach the cache policy helper.');
assert.ok(appSource.includes('await this.loadQuestionBank(true)'),
  'The manual Question Bank refresh must request a fresh response.');
assert.ok(serviceWorker.includes("request.cache !== 'reload'"),
  'The service worker must serve cached question data on ordinary startup.');
assert.ok(serviceWorker.includes('event.waitUntil(refreshPromise'),
  'Cached question data must refresh in the background.');
assert.ok(serviceWorker.includes("url.searchParams.has('v')"),
  'Versioned static assets must use immutable URL-based caching.');
assert.ok(serviceWorker.includes('if (cached) return cached;'),
  'A cached versioned asset must be returned without waiting for network revalidation.');
assert.ok(studentAi.includes('function renderAssistantMessage(row, fullText)'),
  'AI answers must render directly after the response arrives.');
assert.ok(!studentAi.includes('setTimeout(tick, STREAM_CHUNK_MS)'),
  'AI response rendering must not add artificial typing delay.');
assert.ok(studentAi.includes('signal: controller.signal'),
  'AI requests must have a cancellable timeout.');
assert.ok(studentAi.includes('}, 45000)'),
  'AI requests must stop waiting after the bounded 45-second timeout.');
assert.ok(serviceWorker.includes('new URL(url.pathname, self.location.origin)'),
  'Question cache keys must ignore per-request refresh query strings.');
assert.ok(serviceWorker.includes("request.cache === 'reload' ? 'reload' : 'no-cache'"),
  'Background question refreshes must use HTTP revalidation instead of forced full downloads.');

console.log('Performance checks passed: CSS ' + (cssBytes / 1024).toFixed(1) +
  ' KB, Firebase compat ' + (stat('js/vendor/firebase-compat.js') / 1024).toFixed(1) +
  ' KB, cache-aware Question Bank, and immediate AI response rendering.');
