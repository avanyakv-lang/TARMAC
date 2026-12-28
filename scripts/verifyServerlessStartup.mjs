import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scenario = process.argv[2] ?? 'demo';
const demo = scenario === 'demo';
const filename = randomUUID() + '.json';
const url = scenario === 'database' ? 'postgresql://private-user:private-password@127.0.0.1:1/private-db'
  : scenario === 'legacy' ? process.env.TARMAC_VERIFY_DATABASE_URL : '';
if (scenario === 'legacy') assert.ok(url, 'Use a disposable PostGIS database with legacy duplicate users.');
Object.assign(process.env, {
  VERCEL: '1', NODE_ENV: 'production', STORAGE_MODE: 'json', MOCK_DB_FILE: filename,
  DATABASE_URL: url, DEMO_MODE: String(demo), AUTO_SEED_DEMO: String(demo),
  JWT_SECRET: scenario === 'auth' ? '' : 'isolated-serverless-fixture-secret-32-bytes',
  AGNES_API_KEY: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '',
});
const { default: handler } = await import('../api/index.js');
const server = createServer(handler);
server.listen(0, '127.0.0.1');
await once(server, 'listening');

async function call(path, expected, body) {
  const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  assert.equal(response.status, expected, raw);
  assert.doesNotMatch(raw, /private-user|private-password|private-db|fixture-secret|password_hash|stack/);
  return JSON.parse(raw);
}

let ready;
try {
  const healthPath = '/api/index.js?__tarmac_path=health';
  const account = { role: 'citizen', name: 'Boot Smoke Citizen', phone: '9876543210', address: '12 Sample Road', password: 'isolated-valid-password' };
  if (scenario === 'auth' || scenario === 'database') {
    const health = await call(healthPath, 503);
    assert.equal(health.status, 'degraded');
    assert.equal(health.init_stage, scenario === 'auth' ? 'configure_auth' : 'database_connect');
    assert.equal(health.error_code, scenario === 'auth' ? 'JWT_SECRET_INVALID' : 'ECONNREFUSED');
    assert.equal(health.has_jwt_secret, scenario !== 'auth');
    assert.equal(health.has_database_url, scenario === 'database');
    assert.equal(health.has_agnes_key, false);
    assert.equal(health.demo_mode, false);
    assert.equal(health.storage_mode, scenario === 'database' ? 'postgres' : 'json');
    assert.deepEqual(await call('/api/auth/register', 503, account), { error: 'TARMAC is temporarily unavailable' });
  } else {
    const health = await call(healthPath, 200);
    assert.equal(health.status, 'ok');
    assert.equal(health.demo_mode, demo);
    assert.equal(health.provider_details.storage_mode, scenario === 'legacy' ? 'postgres' : 'json');
    const created = await call('/api/auth/register', 201, account);
    const signedIn = await call('/api/auth/login', 200, account);
    assert.equal(signedIn.user.id, created.user.id);
    await call('/api/auth/register', 409, { ...account, name: 'boot smoke citizen' });
    if (scenario === 'legacy') {
      await call('/api/auth/register', 409, { ...account, name: 'Legacy Duplicate' });
    } else {
      assert.ok((await stat(join(tmpdir(), 'tarmac-' + filename))).isFile());
    }
    const { ensureServerReady } = await import('../server/src/app.js');
    ready = await ensureServerReady();
  }
  console.log('PASS serverless startup: ' + scenario);
} finally {
  await new Promise((resolve) => server.close(resolve));
  await ready?.close();
  await rm(join(tmpdir(), 'tarmac-' + filename), { force: true });
}
