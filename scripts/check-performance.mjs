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

const appBundleTag = html.match(/<script type=["']module["'] src=["']([^"']*\\/js\\/vendor\\/app\\.bundle\\.js[^"']*)["']><\\/script>/i);
const appBundlePreload = html.match(/<link rel=["']modulepreload["'][^>]+href=["']([^"']*\\/js\\/vendor\\/app\\.bundle\\.js[^"']*)["']/i);
assert.ok(appBundleTag, 'The main application module must remain included.');
assert.ok(appBundlePreload, 'The main application module must be preloaded from the document head.');
assert.equal(appBundlePreload[1], appBundleTag[1],
  'The modulepreload URL must exactly match the application script URL.');
assert.match(html, /<script[^>]+firebase-compat\\.js[^>]+\\sdefer(?:\\s|>)/i,
  'The Firebase compatibility bundle must not block HTML parsing.');
assert.ok(html.indexOf('firebase-compat.js') < html.indexOf('activity-notifications.js'),
  'The deferred Firebase compatibility bundle must precede its deferred legacy consumer.');

const appSource = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const studentAi = fs.readFileSync(path.join(root, 'js', 'features', 'student-ai.js'), 'utf8');

assert.ok(appSource.includes('async loadQuestionBank(forceRefresh = false)'),
  'Question Bank startup must use the cache-aware loader.');
assert.ok(appSource.includes("cache: forceRefresh ? 'reload' : 'default'"),
  'Only an explicit Question Bank refresh should bypass the browser cache.');
assert.ok(appSource.includes('await this.loadQuestionBank(true)'),
  'The manual Question Bank refresh must request a fresh response.');
assert.ok(serviceWorker.includes("request.cache !== 'reload'"),
  'The service worker must serve cached question data on ordinary startup.');
assert.ok(serviceWorker.includes('event.waitUntil(refreshPromise'),
  'Cached question data must refresh in the background.');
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
