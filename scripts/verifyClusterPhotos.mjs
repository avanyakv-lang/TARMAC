import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const databaseUrl = process.env.TARMAC_VERIFY_DATABASE_URL;
const serverless = process.argv.includes('--serverless');
if (serverless && !databaseUrl) throw new Error('Set TARMAC_VERIFY_DATABASE_URL to a disposable PostGIS database.');
Object.assign(process.env, {
  VERCEL: serverless ? '1' : '', STORAGE_MODE: serverless ? 'postgres' : 'json', DATABASE_URL: databaseUrl ?? '',
  DEMO_MODE: 'true', AUTO_SEED_DEMO: 'true', JWT_SECRET: 'tarmac-photo-verification-only',
  AGNES_API_KEY: '', VISION_API_URL: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '',
});

const temp = await mkdtemp(join(tmpdir(), 'tarmac-photos-'));
let fixture;
let server;
try {
  const { createApiServer, ensureServerReady } = await import('../server/src/app.js');
  if (serverless) {
    const { default: handler } = await import('../api/index.js');
    server = createServer(handler);
    fixture = await ensureServerReady();
  } else {
    const { createStore } = await import('../server/src/db/store.js');
    const store = await createStore({ mode: 'json', mockFile: join(temp, 'ledger.json') });
    fixture = await createApiServer({
      store, demoMode: true, seedDemoData: true,
      visionOptions: { agnesKey: '', visionUrl: '' }, escrowOptions: { keyId: '', keySecret: '' },
    });
    server = fixture.server;
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = (path, options) => fetch(origin + path, { signal: AbortSignal.timeout(12000), ...options });
  async function json(path, status = 200, body, token) {
    const response = await request('/api' + path, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    const raw = await response.text();
    assert.equal(response.status, status, path + ': ' + raw.slice(0, 300));
    if (path.startsWith('/clusters')) {
      assert.ok(Buffer.byteLength(raw) < 4_500_000, path);
      assert.ok(!raw.includes('data:image/'), path + ' inlined images');
    }
    return JSON.parse(raw);
  }
  const clusters = await json('/clusters?view=summary');
  assert.equal(clusters.length, 5);
  assert.equal((await json('/health')).provider_details.storage_mode, serverless ? 'postgres' : 'json');
  await json('/clusters');
  const koramangala = clusters.find(({ road_name }) => road_name.includes('Koramangala'));
  for (const cluster of clusters) {
    const rows = await json('/clusters/' + cluster.id + '/reports');
    assert.equal(rows.length, cluster.report_count);
    assert.equal(rows.filter(({ photo_url }) => photo_url).length, cluster.photo_count);
    assert.equal(rows[0].photo_url, cluster.thumbnail_url);
    assert.deepEqual(rows.map(({ created_at }) => created_at), rows.map(({ created_at }) => created_at).sort().reverse());
    for (const report of rows) {
      assert.equal(report.cluster_id, cluster.id);
      assert.equal(report.reporter_name, 'Aarav Sharma');
      assert.equal(report.elevation, cluster.elevation_type);
      assert.equal(typeof report.estimated_area_sqm, 'number');
      const photo = await request(report.photo_url);
      assert.equal(photo.status, 200);
      assert.match(photo.headers.get('content-type'), /^image\/svg\+xml/);
      assert.match(await photo.text(), /^<svg/);
    }
  }

  const reporter = 'Cluster Photos QA Citizen';
  const { token } = await json('/auth/register', 201, {
    role: 'citizen', name: reporter, phone: '9876543210', address: '12 Test Road', password: 'qa-photo-password',
  });
  const bytes = await readFile(new URL('../client/public/images/citizen-street-camera.jpg', import.meta.url));
  const uploaded = await json('/reports', 201, {
    elevation_type: koramangala.elevation_type, defect_type: 'pothole', severity: 'high', estimated_area_m2: 1.25,
    capture: {
      lat: koramangala.center_lat, lng: koramangala.center_lng, camera_locked: true, simulated: true,
      captured_at: new Date().toISOString(), watermark_hash: 'a1b2c3d4e5f6', image_data_url: 'data:image/jpeg;base64,' + bytes.toString('base64'),
    },
  }, token);
  assert.equal(uploaded.cluster.id, koramangala.id);
  const reportsPath = '/clusters/' + koramangala.id + '/reports';
  const reports = await json(reportsPath);
  assert.equal(reports.length, koramangala.photo_count + 1);
  const [latest] = reports;
  assert.equal(latest.id, uploaded.report.id);
  assert.equal(latest.reporter_name, reporter);
  assert.equal(latest.watermark_hash, 'A1B2C3D4E5F6');
  assert.equal(latest.estimated_area_sqm, 1.25);
  assert.equal(latest.lat, uploaded.report.lat);
  assert.equal(latest.lng, uploaded.report.lng);
  const photo = await request(latest.photo_url);
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get('content-type'), /^image\/jpeg/);
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), bytes);
  const updated = (await json('/clusters?view=summary')).find(({ id }) => id === koramangala.id);
  assert.equal(updated.photo_count, koramangala.photo_count + 1);
  assert.equal(updated.thumbnail_url, latest.photo_url);
  if (serverless) {
    assert.deepEqual(await json('/index.js?__tarmac_path=' + encodeURIComponent(reportsPath.slice(1))), reports);
  } else {
    const disk = JSON.parse(await readFile(join(temp, 'ledger.json'), 'utf8'));
    assert.equal(disk.reports[latest.id].watermark_hash, latest.watermark_hash);
    assert.match(disk.reports[latest.id].image_data_url, /^data:image\/jpeg;base64,/);
  }
  console.log('PASS seeded and new citizen photo media, report ordering and metadata, and lightweight cluster responses (' + fixture.store.mode + (serverless ? ' via Vercel adapter' : '') + ')');
} finally {
  if (serverless && server?.listening) await new Promise((resolve) => server.close(resolve));
  await fixture?.close();
  await rm(temp, { recursive: true, force: true });
}
