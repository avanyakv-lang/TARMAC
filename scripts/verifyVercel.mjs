import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.VERCEL = '1';
process.env.STORAGE_MODE = 'json';
process.env.MOCK_DB_FILE = randomUUID() + '.json';
process.env.DATABASE_URL = process.env.TARMAC_VERIFY_DATABASE_URL ?? '';
process.env.DEMO_MODE = 'true';
process.env.SEED_DEMO_DATA = 'true';
process.env.JWT_SECRET = 'tarmac-serverless-smoke-test-only';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';

const { default: handler } = await import('../api/index.js');
const { ensureServerReady } = await import('../server/src/app.js');
const { postgresPoolOptions } = await import('../server/src/db/postgresStore.js');
const expectedMode = process.env.DATABASE_URL ? 'postgres' : 'json';

const remote = postgresPoolOptions('postgres://example:example@project-pooler.example.com/db?sslmode=require');
assert.equal(remote.max, 5);
assert.deepEqual(remote.ssl, { rejectUnauthorized: false });
assert.equal(new URL(remote.connectionString).searchParams.has('sslmode'), false);
assert.equal(postgresPoolOptions('postgres://localhost/db').ssl, undefined);

const server = createServer(handler);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let ready;

async function json(path, options) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(18000), ...options });
  assert.equal(response.status, 200, path);
  const raw = await response.text();
  assert.ok(Buffer.byteLength(raw) < 4500000, path);
  return JSON.parse(raw);
}

try {
  // Just like a concurrent cold start, the first requests arrive before readiness.
  const [health, clusters, bbmp, gba] = await Promise.all([
    json('/api/health'),
    json('/api/clusters'),
    json('/api/geo/wards?layer=bbmp'),
    json('/api/index.js?__tarmac_path=geo%2Fwards&layer=gba'),
  ]);

  const initialization = ensureServerReady();
  assert.equal(initialization, ensureServerReady());
  ready = await initialization;
  assert.equal(ready.server, null);
  assert.equal(health.realtime_transport, 'polling');
  assert.equal(health.provider_details.storage_mode, expectedMode);
  assert.equal(clusters.length, 5);
  assert.equal(bbmp.features.length, 225);
  assert.equal(gba.features.length, 369);
  assert.equal(server.listenerCount('upgrade'), 0);

  const report = clusters.flatMap(({ reports }) => reports)[0];
  const photo = await fetch(origin + report.image_data_url, { signal: AbortSignal.timeout(10000) });
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get('content-type'), /^image\/svg\+xml/);
  assert.match(await photo.text(), /^<svg/);
  const proof = clusters.flatMap(({ milestones }) => milestones).find((milestone) => milestone.before_image_url);
  const before = await fetch(origin + proof.before_image_url, { signal: AbortSignal.timeout(10000) });
  assert.equal(before.status, 200);
  await before.arrayBuffer();

  const login = await json('/api/index.js?__tarmac_path=auth%2Fdemo-login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'govt' }),
  });
  assert.equal(login.user.role, 'govt');
  assert.ok(login.token);
  assert.deepEqual(await json('/api/tenders?status=open'), await json('/api/index.js?__tarmac_path=tenders&status=open'));

  console.log('PASS serverless cold start, ' + expectedMode + ' storage, direct and rewritten endpoints, demo POST, media and both ward layers');
} finally {
  await new Promise((resolve) => server.close(resolve));
  if (ready) await ready.close();
  await rm(join(tmpdir(), 'tarmac-' + process.env.MOCK_DB_FILE), { force: true });
}
