import assert from 'node:assert/strict';

const args = new Map(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.replace(/^--/, '').split('=');
  return [key, rest.join('=')];
}));
const users = Number(args.get('users') || 100);
const concurrency = Number(args.get('concurrency') || 25);
const supplied = args.get('url') || 'https://medical-admission-tracker.pages.dev/';
const base = new URL(supplied);
assert.ok(Number.isInteger(users) && users >= 1 && users <= 250, '--users must be an integer between 1 and 250.');
assert.ok(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 30, '--concurrency must be an integer between 1 and 30.');
assert.ok(base.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(base.hostname), 'Use HTTPS or localhost.');
assert.ok(base.hostname === 'medical-admission-tracker.pages.dev' || ['localhost', '127.0.0.1'].includes(base.hostname),
  'This read-only test is restricted to the MAT production host or localhost.');

const api = new URL('https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api');
api.searchParams.set('action', 'health');
const paths = [
  ['homepage', base],
  ['manifest', new URL('manifest.webmanifest', base)],
  ['question-bank', new URL('data/questions.json', base)],
  ['api-health', api]
];
const tasks = Array.from({ length: users }, (_, user) =>
  paths.map(([name, url]) => ({ user, name, url }))
).flat();
const results = [];
let cursor = 0;
const started = performance.now();

async function worker() {
  while (true) {
    const index = cursor++;
    if (index >= tasks.length) return;
    const task = tasks[index];
    const began = performance.now();
    try {
      const response = await fetch(task.url, {
        signal: AbortSignal.timeout(15000),
        headers: { 'user-agent': 'MAT-readonly-load-check/1.0' }
      });
      const body = await response.text();
      let validBody = body.length > 0;
      let detail = '';
      if (task.name !== 'homepage') {
        try {
          const data = JSON.parse(body);
          if (task.name === 'api-health') {
            validBody = validBody && data.success === true && data.status === 'ok' && data.database === 'ok';
            if (!validBody) detail = 'Supabase health payload did not report success/ok.';
          }
        } catch {
          validBody = false;
          detail = 'Expected a valid JSON response.';
        }
      }
      results.push({ name: task.name, ms: performance.now() - began, status: response.status,
        ok: response.ok && validBody, ...(detail ? { error: detail } : {}) });
    } catch (error) {
      results.push({ name: task.name, ms: performance.now() - began, status: 0, ok: false, error: String(error) });
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
const elapsed = performance.now() - started;
const percentile = (values, p) => values[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)] || 0;
const summary = {};
for (const [name] of paths) {
  const rows = results.filter(row => row.name === name);
  const times = rows.map(row => row.ms).sort((a, b) => a - b);
  summary[name] = {
    requests: rows.length,
    failures: rows.filter(row => !row.ok).length,
    p50_ms: Math.round(percentile(times, 0.5)),
    p95_ms: Math.round(percentile(times, 0.95)),
    max_ms: Math.round(times.at(-1) || 0)
  };
}
console.log(JSON.stringify({ mode: 'read-only; no login, writes, exam submissions or database mutations', virtualVisitors: users,
  maxConcurrentRequests: concurrency, totalRequests: tasks.length, durationMs: Math.round(elapsed), summary }, null, 2));
assert.equal(results.length, tasks.length, 'Some load-test requests did not complete.');
assert.ok(results.every(row => row.ok), 'Read-only load test had failed requests; inspect the summary above.');
