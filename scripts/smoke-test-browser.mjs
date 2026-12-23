import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const suppliedUrl = process.argv[2];
if (!suppliedUrl) {
  console.error('Usage: node scripts/smoke-test-browser.mjs <deployed-url>');
  process.exit(2);
}

const baseUrl = new URL(suppliedUrl);
if (!['http:', 'https:'].includes(baseUrl.protocol)) {
  throw new Error('The deployed URL must use HTTP or HTTPS.');
}
baseUrl.protocol = 'https:';
if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';

const failedRequests = [];
const badResponses = [];
let proxiedRequests = 0;
let proxiedFirebaseModules = 0;
let browser;
let context;
let serverStarted = false;

function withTimeout(promise, milliseconds, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' exceeded ' + milliseconds + 'ms')), milliseconds);
    })
  ]).finally(() => clearTimeout(timer));
}

// Chromium cannot reach the public internet in the CI runner. Proxy the deployed
// site through Node, and proxy Firebase's static SDK modules through the same
// origin so the real auth-state listener can execute without weakening app auth.
const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Method not allowed');
    return;
  }

  const incoming = new URL(request.url || '/', 'http://127.0.0.1');
  const relativePath = incoming.pathname.replace(/^\/+/, '');
  const targetUrl = relativePath
    ? new URL(relativePath + incoming.search, baseUrl).href
    : new URL(baseUrl.pathname + incoming.search, baseUrl.origin).href;

  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: { 'user-agent': 'Medical-Admission-Tracker-Public-Mode-Smoke-Test' }
    });
    const body = request.method === 'HEAD' ? null : Buffer.from(await upstream.arrayBuffer());
    proxiedRequests += 1;
    if (upstream.status >= 400) badResponses.push(upstream.status + ' ' + targetUrl);
    const headers = Object.fromEntries(
      [...upstream.headers.entries()].filter(([name]) =>
        ['content-type', 'cache-control', 'etag', 'last-modified', 'expires'].includes(name.toLowerCase())
      )
    );
    response.writeHead(upstream.status, headers);
    response.end(body);
  } catch (error) {
    failedRequests.push(targetUrl + ' — ' + (error?.message || String(error)));
    response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Upstream request failed');
  }
});

try {
  await withTimeout(new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  }), 5000, 'Local diagnostic proxy startup');
  serverStarted = true;
  const address = server.address();
  const localOrigin = 'http://127.0.0.1:' + address.port;

  browser = await withTimeout(
    chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }),
    15000,
    'Chromium launch'
  );
  context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('requestfailed', request => {
    const url = request.url();
    const reason = request.failure()?.errorText || 'request failed';
    // Navigating to Registered Login intentionally cancels the in-flight
    // public Question Bank request; that is not a missing or broken asset.
    if (url.startsWith(localOrigin) && !/ERR_ABORTED/i.test(reason)) {
      failedRequests.push(url + ' — ' + reason);
    }
  });

  await page.route('**/*', async route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === localOrigin) {
      await route.continue();
      return;
    }
    if (requestUrl.hostname === 'www.gstatic.com' && requestUrl.protocol === 'https:') {
      try {
        const upstream = await fetch(requestUrl.href, {
          redirect: 'follow',
          cache: 'no-store',
          signal: AbortSignal.timeout(12000),
          headers: { 'user-agent': 'Medical-Admission-Tracker-Public-Mode-Smoke-Test' }
        });
        const body = Buffer.from(await upstream.arrayBuffer());
        const headers = Object.fromEntries(
          [...upstream.headers.entries()].filter(([name]) =>
            ['content-type', 'access-control-allow-origin', 'cache-control', 'etag', 'last-modified'].includes(name.toLowerCase())
          )
        );
        proxiedFirebaseModules += 1;
        await route.fulfill({ status: upstream.status, headers, body });
      } catch (error) {
        failedRequests.push(requestUrl.href + ' — ' + (error?.message || String(error)));
        await route.abort('failed').catch(() => {});
      }
      return;
    }
    await route.abort('blockedbyclient').catch(() => {});
  });

  async function assertPublicEntry(entryPath, label) {
    const response = await withTimeout(
      page.goto(localOrigin + entryPath, { waitUntil: 'domcontentloaded', timeout: 15000 }),
      18000,
      label + ' navigation'
    );
    assert.ok(response?.ok(), label + ' navigation failed: HTTP ' + (response?.status() ?? 'no response'));
    await page.waitForFunction(
      () => Boolean(window.app && window.app.authStateResolved && window.app.questionsLoaded),
      undefined,
      { timeout: 30000 }
    );

    const pathname = new URL(page.url()).pathname;
    assert.equal(pathname, entryPath, label + ' must remain on its public entry route without redirecting to Login.');
    assert.ok(await page.locator('#view-home').count() > 0, label + ' must render the Dashboard shell.');
    const bodyText = await page.locator('body').innerText();
    assert.doesNotMatch(bodyText, /continue as guest|guest mode|visitor mode|guest student/i,
      label + ' must not expose Guest or Visitor access.');

    const accessibleCount = await page.evaluate(() => window.app.getAccessibleQuestionBank().length);
    const expectedCount = await page.evaluate(() => Math.min(50, window.app.questionBank.length));
    assert.equal(accessibleCount, expectedCount, label + ' must expose only the random public set of up to 50 questions.');
    console.log(label + ' remains in public mode with ' + accessibleCount + ' accessible questions.');
  }

  await assertPublicEntry('/', 'Main app entry');

  // Deep Preparation routes must load the root app assets from the deployment base
  // and reveal their requested section instead of leaving every view hidden.
  const preparationResponse = await page.goto(localOrigin + '/preparation/medical-information/', {
    waitUntil: 'domcontentloaded',
    timeout: 15000
  });
  assert.ok(preparationResponse?.ok(),
    'Admission & HSC Info deep route must return HTTP ' + (preparationResponse?.status() ?? 'no response'));
  await page.waitForFunction(
    () => Boolean(window.app && window.app.authStateResolved && window.app.questionsLoaded),
    undefined,
    { timeout: 30000 }
  );
  await page.locator('#view-medical-hsc-info').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(new URL(page.url()).pathname, '/preparation/medical-information/',
    'Admission & HSC Info must remain on its requested deep route.');
  assert.match(await page.locator('#view-medical-hsc-info').innerText(),
    /Admission & HSC Information/,
    'Admission & HSC Info content must render on its deep route.');
  assert.equal(await page.locator('#view-medical-hsc-info').getAttribute('aria-hidden'), 'false',
    'Admission & HSC Info must be exposed as the active view.');
  console.log('Admission & HSC Info deep route rendered its content successfully.');

  await page.evaluate(() => window.app.openQuestionBank());
  await page.waitForFunction(() => {
    const picker = document.getElementById('question-bank-category-picker');
    return picker && picker.children.length > 0;
  }, undefined, { timeout: 15000 });
  const publicQuestionCount = await page.evaluate(() => window.app.getAccessibleQuestionBank().length);
  assert.ok(publicQuestionCount <= 50, 'Question Bank must never expose more than 50 questions to logged-out visitors.');

  await page.evaluate(() => window.app.showView('setup'));
  await page.waitForSelector('#mat-login-required-modal', { timeout: 5000 });
  assert.ok(await page.locator('#mat-login-required-modal').getByRole('link', { name: /login/i }).count() > 0,
    'Restricted exam features must show the Login popup.');
  await page.locator('#mat-login-required-modal [data-mat-login-close]').first().click();
  assert.equal(await page.locator('#mat-login-required-modal').count(), 0,
    'Cancel must close the Login popup without navigating away.');

  await page.evaluate(() => window.app.showView('leaderboard'));
  await page.waitForSelector('#mat-login-required-modal', { timeout: 5000 });
  await page.locator('#mat-login-required-modal [data-mat-login-close]').first().click();

  await page.evaluate(() => window.app.startPracticeFromBrowser());
  await page.waitForSelector('#mat-login-required-modal', { timeout: 5000 });
  await page.locator('#mat-login-required-modal [data-mat-login-close]').first().click();

  await assertPublicEntry('/offline.html', 'Offline entry');

  await page.goto(localOrigin + '/login/', { waitUntil: 'domcontentloaded', timeout: 15000 });
  assert.ok(await page.locator('input[type="email"]').count() > 0,
    'Direct Registered Login route must expose the email field.');
  assert.ok(await page.locator('input[type="password"]').count() > 0,
    'Direct Registered Login route must expose the password field.');

  assert.ok(proxiedRequests > 0, 'No deployed assets reached the local proxy.');
  assert.ok(proxiedFirebaseModules > 0, 'Firebase SDK modules did not reach the CI proxy.');
  assert.equal(badResponses.length, 0, 'The deployed site returned HTTP errors: ' + badResponses.join('; '));
  assert.equal(failedRequests.length, 0, 'Local or proxied Firebase assets failed to load: ' + failedRequests.join('; '));

  console.log('Public Dashboard, 50-question limit, restricted-feature Login popup, offline entry and login-route browser tests passed.');
} catch (error) {
  console.error('Chromium public-mode browser test failed: ' + (error?.stack || error));
  if (failedRequests.length) console.error('Failed requests:\n' + failedRequests.join('\n'));
  if (badResponses.length) console.error('HTTP error responses:\n' + badResponses.join('\n'));
  console.error('Same-origin and Firebase assets proxied: ' + proxiedRequests);
  throw error;
} finally {
  if (context) await withTimeout(context.close(), 5000, 'Browser context close').catch(() => {});
  if (browser) {
    await withTimeout(browser.close(), 5000, 'Browser close').catch(() => {
      try { browser.process()?.kill('SIGKILL'); } catch (_) {}
    });
  }
  if (serverStarted) {
    await withTimeout(new Promise(resolve => server.close(resolve)), 3000, 'Local proxy close').catch(() => {});
  }
}
