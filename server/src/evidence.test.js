import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { visualHash, distance, compareEvidence } from './services/deduplicationService.js';
import { evidenceStorage } from './services/storageService.js';
import { csv } from './routes/auditRoutes.js';
import { submitReport } from './services/clusterService.js';
import { createStore } from './db/store.js';

const env = { SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test' };
const photo = 'data:image/jpeg;base64,YWJj';

test('private upload, retrieval and integrity', async () => {
  const storage = evidenceStorage(env, async (url, options) => {
    assert.equal(options.headers.apikey, 'test');
    if (options.method === 'POST') {
      assert.match(url, /object\/road-evidence\/[a-f0-9]{64}\.jpeg$/);
      assert.equal(options.body.toString(), 'abc');
      return Response.json({});
    }
    assert.match(url, /object\/authenticated\/road-evidence/);
    return new Response('abc');
  });
  const ref = await storage.save(photo);
  assert.equal(await storage.read(ref), photo);
  await assert.rejects(evidenceStorage(env, async () => new Response('bad')).read(ref), { status: 502 });
});

test('offline storage and provider failures', async () => {
  assert.equal(await evidenceStorage({}).save(photo), photo);
  await assert.rejects(evidenceStorage({ SUPABASE_URL: env.SUPABASE_URL }).save(photo), { status: 503 });
  await assert.rejects(evidenceStorage(env, async () => new Response('', { status: 403 })).save(photo), { status: 502 });
});

test('JPEG recompression remains within six hash bits', async () => {
  const bitmap = jpeg.decode(await readFile(new URL('../../client/public/images/citizen-street-camera.jpg', import.meta.url)));
  const reencoded = jpeg.decode(jpeg.encode(bitmap, 65).data);
  assert.ok(distance(visualHash(bitmap), visualHash(reencoded)) <= 6);
});

test('Agnes comparison preserves negative decisions and handles failure', async () => {
  const config = { AGNES_API_KEY: 'test' };
  const compare = send => compareEvidence(photo, photo, config, send);
  assert.equal(await compare(async () => { throw Error(); }), null);
  for (const same_defect of [true,false,null]) {
    const result = await compare(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ same_defect }) } }] }));
    assert.equal(result, same_defect);
  }
});

test('distinct nearby evidence, recompression, AI override and replay', async () => {
  const store = await createStore({ useMock: true, mockFile: '' });
  try {
    const user = await store.transaction(tx => tx.insert('users', { name: 'Test', role: 'citizen', email: 'test@example.invalid' }));
    const report = { user_id: user.id, lat: 12.9343, lng: 77.6275, severity: 'low', estimated_area_m2: 2, defect_type: 'pothole' };
    const add = (n, hash, comparison) => submitReport(store, { ...report, image_sha256: String(n).repeat(64), visual_hash: hash, comparison });
    const first = await add(1,'0000000000000000');
    const second = await add(2,'ffffffffffffffff');
    assert.notEqual(first.cluster.id, second.cluster.id);
    assert.equal((await add(3,'fffffffffffffffe')).cluster.id, second.cluster.id);
    assert.equal((await add(1,'0000000000000000')).duplicate, true);
    const third = await add(4,'0000000000000001',{ report_id: first.report.id, same: false });
    assert.notEqual(third.cluster.id, first.cluster.id);
    assert.equal(third.report.evidence_check.decision, 'agnes_distinct');
  } finally { await store.close(); }
});

test('CSV escapes quotes and spreadsheet formulas', () => {
  assert.ok(csv([{ road_name: '=A1,"test"' }]).includes('"\'=A1,""test"""'));
});

test('non-demo government login, protected photos and CSV access', async () => {
  const { createApiServer } = await import('./app.js');
  const store = await createStore({ useMock: true, mockFile: '' });
  const api = await createApiServer({ store, storage: evidenceStorage(env), demoMode: false,
    seedDemoData: false, jwtSecret: 'isolated-test-secret-for-media-access-only' });
  try {
    await new Promise(resolve => api.server.listen(0, '127.0.0.1', resolve));
    const response = await fetch('http://127.0.0.1:' + api.server.address().port +
      '/api/media/reports/00000000-0000-4000-8000-000000000000');
    assert.equal(response.status, 401);
    const { hashPassword } = await import('./utils/password.js');
    const base = 'http://127.0.0.1:' + api.server.address().port + '/api';
    const password = 'isolated-test-password';
    for (const role of ['govt','citizen']) {
      await store.insert('users', { name: role, role, email: role + '@example.invalid', password_hash: hashPassword(password) });
    }
    const login = (name, value) => fetch(base + '/auth/government-login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, password: value }),
    });
    assert.equal((await login('citizen', password)).status, 401);
    assert.equal((await login('govt', 'wrong')).status, 401);
    const session = await login('govt', password);
    assert.equal(session.status, 200);
    const headers = { Authorization: 'Bearer ' + (await session.json()).token };
    const download = await fetch(base + '/export/reports?format=csv', { headers });
    assert.equal(download.status, 200);
    assert.match(await download.text(), /id,cluster_id,created_at/);
    assert.equal((await fetch(base + '/media/reports/00000000-0000-4000-8000-000000000000', { headers })).status, 404);
  } finally { await api.close(); }
});

test('Agnes single and paired image requests use the configured model and reject provider failures', async () => {
  const { createVerificationService } = await import('./services/verificationService.js');
  const requests = [];
  const config = { AGNES_API_KEY: 'test', AGNES_MODEL: 'agnes-3.0-flash' };
  const send = async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push({ url, body, headers: options.headers });
    const result = body.messages.length === 2
      ? { yolo_detections: [], defects_remaining: ['pothole'], spam_filtered: false }
      : { same_defect: true };
    return Response.json({ choices: [{ message: { content: '```json\n' + JSON.stringify(result) + '\n```' } }] });
  };
  const fixture = await readFile(new URL('../../client/public/images/citizen-street-camera.jpg', import.meta.url));
  const image_data_url = 'data:image/jpeg;base64,' + fixture.toString('base64');
  const input = { image_data_url, camera_locked: true, lat: 12.93, lng: 77.62, captured_at: new Date().toISOString() };
  const inspect = (fetchImpl, requireAgnes = false) => createVerificationService({
    requireAgnes,
    agnesKey: config.AGNES_API_KEY, agnesModel: config.AGNES_MODEL,
    agnesBase: 'https://apihub.agnes-ai.com/v1', visionUrl: '', fetchImpl,
  }).verifyCitizen(input, 'pothole');
  assert.equal((await inspect(send)).verification.verification_source, 'agnes-vision');
  assert.equal(await compareEvidence(image_data_url, image_data_url, config, send), true);
  assert.equal(requests.length, 2);
  for (const [i, { body, headers, url }] of requests.entries()) {
    assert.equal(url, 'https://apihub.agnes-ai.com/v1/chat/completions');
    assert.equal(headers.Authorization, 'Bearer test');
    assert.equal(body.model, config.AGNES_MODEL);
    assert.equal(body.messages.at(-1).content.filter(item => item.type === 'image_url').length, i + 1);
  }
  let denials = 0;
  const denied = async () => { denials++; return new Response('', { status: 401 }); };
  await assert.rejects(inspect(denied, true), { status: 503 });
  assert.equal(denials, 1);
  const malformed = async () => Response.json({ choices: [{ message: { content: 'invalid JSON' } }] });
  let tries = 0;
  await assert.rejects(inspect(() => { tries++; return malformed(); }, true), { status: 503 });
  assert.equal(tries, 2);
  tries = 0;
  const recovered = await inspect((...args) => ++tries === 1 ? malformed() : send(...args), true);
  assert.equal(tries, 2);
  assert.equal(recovered.verification.verification_source, 'agnes-vision');
  assert.deepEqual(recovered.verification.defects_remaining, ['pothole']);
  assert.equal((await inspect(denied)).verification.verification_source, 'local-cv-heuristic');
  assert.equal(await compareEvidence(image_data_url, image_data_url, config, denied), null);
});

test('Agnes sees identical requests across workflow stages and keeps the original evidence', async () => {
  const { createVerificationService } = await import('./services/verificationService.js');
  const { createHash } = await import('node:crypto');
  const requests = [];
  const service = createVerificationService({
    agnesKey: 'test', visionUrl: '', requireAgnes: true,
    fetchImpl: async (_, options) => {
      requests.push(options.body);
      const result = { spam_filtered: false, defects_remaining: ['pothole'],
        yolo_detections: [{ label: 'pothole', confidence: 0.9, bbox: [0,0,384,288] }] };
      return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
    },
  });
  const site = { center_lat: 12.93, center_lng: 77.62 };
  const fixture = async name => readFile(new URL('../../client/public/images/citizen-' + name + '-camera.jpg', import.meta.url));
  const capture = (bytes, age) => ({ image_data_url: 'data:image/jpeg;base64,' + bytes.toString('base64'),
    camera_locked: true, lat: 12.93, lng: 77.62, captured_at: new Date(Date.now() - age).toISOString() });
  const original = await fixture('warranty');
  const input = capture(original,1000);
  const citizen = await service.verifyCitizen(input,'waterlogging');
  const proof = await service.verifyProof(capture(await fixture('street'),3000),input,site);
  const warranty = await service.verifyWarranty(input,site);
  assert.equal(requests.length,3);
  assert.equal(new Set(requests).size,1);
  const url = JSON.parse(requests[0]).messages[1].content.at(-1).image_url.url;
  const image = jpeg.decode(Buffer.from(url.split(',')[1], 'base64'));
  assert.deepEqual([image.width,image.height],[768,576]);
  for (const saved of [citizen.capture, proof.after, warranty.capture]) {
    assert.ok(saved.image_data_url === input.image_data_url);
    assert.equal(saved.hash,createHash('sha256').update(original).digest('hex'));
  }
  assert.deepEqual(warranty.verification.yolo_detections[0].bbox,[0,0,0.5,0.5]);
});

test('Agnes inspection copies preserve aspect ratio, skip enlargement and flatten transparency', async () => {
  const { inspectionImage } = await import('./services/roadInspection.js');
  for (const [width,height,w,h] of [[800,1600,384,768],[80,32,80,32]]) {
    const bitmap = { width,height,data:Buffer.alloc(width*height*4) };
    const copy = inspectionImage(bitmap);
    assert.deepEqual([copy.width,copy.height],[w,h]);
    const decoded = jpeg.decode(Buffer.from(copy.url.split(',')[1],'base64'));
    assert.ok(decoded.data[0] > 250);
    assert.equal(bitmap.data[0],0);
  }
});
