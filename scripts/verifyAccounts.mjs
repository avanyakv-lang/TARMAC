import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const serverless = process.argv.includes('--serverless');
const database = process.env.TARMAC_VERIFY_DATABASE_URL || '';
process.env.VERCEL = serverless ? '1' : '';
process.env.DATABASE_URL = database;
process.env.STORAGE_MODE = database ? 'postgres' : 'json';
process.env.DEMO_MODE = 'true';
process.env.SEED_DEMO_DATA = 'true';
process.env.JWT_SECRET = 'isolated-account-verification-only';
const folder = await mkdtemp(join(tmpdir(), 'tarmac-auth-'));
const mockFile = join(folder, 'ledger.json');
const { createApiServer, ensureServerReady } = await import('../server/src/app.js');
const { createStore } = await import('../server/src/db/store.js');
let fixture;
let server;
let origin;

async function boot() {
  if (serverless) {
    const { default: handler } = await import('../api/index.js');
    server = createServer(handler);
    fixture = await ensureServerReady();
  } else {
    const store = await createStore({ mode: database ? 'postgres' : 'json', mockFile });
    fixture = await createApiServer({ store, demoMode: true, seedDemoData: true });
    server = fixture.server;
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
}
async function stop() {
  if (serverless && server?.listening) await new Promise((resolve) => server.close(resolve));
  await fixture?.close();
  fixture = undefined;
}

async function call(path, body, status = 200, token) {
  const response = await fetch(origin + '/api' + path, {
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  assert.doesNotMatch(JSON.stringify(result), /password_hash|@accounts\.tarmac\.invalid/);
  return result;
}

try {
  await boot();
  const shared = { phone: '+91 98765 43210', address: '10 Test Road, Bengaluru', password: 'test-secret' };
  const citizen = { ...shared, role: 'citizen', name: '  QA Asha  ' };
  const registered = await call('/auth/register', citizen, 201);
  assert.equal(registered.user.name, 'QA Asha');
  assert.equal(registered.user.phone, shared.phone);
  assert.equal(registered.user.address, shared.address);
  assert.equal((await call('/auth/register', { ...citizen, name: ' qa ASHA ' }, 409)).error, 'An account with this name already exists.');
  assert.equal((await call('/auth/login', { ...citizen, password: 'wrong' }, 401)).error, 'Invalid name or password.');
  await call('/auth/register', { ...citizen, role: 'govt' }, 403);
  await call('/auth/login', { role: 'citizen', name: 'Aarav Sharma', password: 'test-secret' }, 401);
  const citizenLogin = await call('/auth/login', { name: 'qa ASHA', password: shared.password });
  assert.equal((await call('/auth/me', null, 200, citizenLogin.token)).id, registered.user.id);
  assert.match((await fixture.store.get('users', registered.user.id)).password_hash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);

  const contractor = { ...shared, role: 'contractor', name: 'qa Asha' };
  const contractorResult = await call('/auth/register', contractor, 201);
  assert.equal(contractorResult.user.kyc_tier, 1);
  assert.equal(contractorResult.user.trust_score, 70);
  assert.equal(contractorResult.user.completed_jobs_count, 0);
  await call('/auth/login', { name: 'QA ASHA', password: shared.password }, 401);
  const contractorLogin = await call('/auth/login', contractor);
  const starter = (await call('/tenders?status=open&type=starter')).find(({ budget_max }) => budget_max <= 50000);
  assert.ok(starter);
  const bid = await call('/tenders/' + starter.id + '/bid', { price_inr: starter.budget_max, timeline_days: 4 }, 201, contractorLogin.token);
  assert.equal(bid.bid.contractor_id, contractorResult.user.id);
  const jobs = await call('/contractor/jobs', null, 200, contractorLogin.token);
  assert.equal(jobs.user.phone, shared.phone);
  const govt = await call('/auth/demo-login', { role: 'govt' });
  assert.equal(govt.user.role, 'govt');
  if (!database) await call('/demo/reset', {}, 409, govt.token);
  if (!serverless) {
    await stop();
    await boot();
    const persisted = await call('/auth/login', contractor);
    assert.equal(persisted.user.id, contractorResult.user.id);
    assert.equal(persisted.user.address, shared.address);
    assert.equal((await call('/auth/me', null, 200, registered.token)).id, registered.user.id);
  }
  console.log('PASS registration, duplicates, password verification, JWT profiles, demo auth, starter bids and secret redaction, ' + fixture.store.mode + (serverless ? ' via Vercel adapter' : ' across restart'));
} finally {
  await stop();
  await rm(folder, { recursive: true, force: true });
}
