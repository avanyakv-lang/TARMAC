import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';

// Never load a production database or contact live services in this test.
Object.assign(process.env, { VERCEL: '1', STORAGE_MODE: 'memory', DATABASE_URL: '', DEMO_MODE: 'false', AUTO_SEED_DEMO: 'false', AGNES_API_KEY: '' });
const require = createRequire(new URL('../server/package.json', import.meta.url));
const jpeg = require('jpeg-js');
const jwt = require('jsonwebtoken');
const { calculateEstimate, validateVision, validateDimensions, dimensionInput, recalculateBrief, attachEstimate } = await import('../server/src/services/engineeringEstimate.js');
const { allowedStoragePhoto, loadEngineeringPhoto } = await import('../server/src/services/engineeringPhoto.js');
const { createAgnesService } = await import('../server/src/services/agnesService.js');
const fixture = {
  defect_type: 'shallow_pothole', severity: 'medium', recommended_repair_method: 'cold_mix_patch',
  dimensions: { length_m: 2, width_m: 1, depth_cm: 4, reference_cue: 'kerb', confidence: 'medium', sizing_notes: 'Approximate dimensions; verify in the field.' },
  utility_or_drainage_flags: [],
};
const shallow = calculateEstimate({ ...fixture, estimation_source: 'photo_vision' });
assert.equal(shallow.surface_area_sqm, 2);
assert.equal(shallow.excavation_volume_cum, .08);
assert.equal(shallow.cost_breakdown.total_inr, 1339.2);
assert.equal(shallow.cost_breakdown.materials_inr, null);
assert.ok(shallow.materials.every((m) => m.amount_inr === null));
const deep = calculateEstimate({ ...fixture, defect_type: 'deep_pothole', dimensions: { ...fixture.dimensions, depth_cm: 20 } });
assert.equal(deep.materials.find((m) => m.item === 'WMM / granular base').quantity, .3);
assert.equal(deep.materials.find((m) => m.item === 'Bituminous concrete').quantity, .1);
assert.equal(deep.cost_breakdown.total_inr, 3520.8);
assert.equal(deep.cost_breakdown.total_inr, deep.cost_breakdown.bundled_repair_inr + deep.cost_breakdown.mobilization_inr);
assert.ok(calculateEstimate({ ...fixture, dimensions: { ...fixture.dimensions, confidence: 'low' } }).cost_breakdown.estimate_range_inr.max > shallow.cost_breakdown.estimate_range_inr.max);
assert.equal(calculateEstimate({ ...fixture, corridor_resurfacing: true }).repair_type, 'full_road_resurfacing');
assert.equal(calculateEstimate({ ...fixture, corridor_resurfacing: true }).unit_rate_inr, 1850);
assert.equal(calculateEstimate({ ...fixture, dimensions: { ...fixture.dimensions, depth_cm: 20 }, temporary_patch: true }).repair_type, 'cold_mix_patch');
assert.deepEqual(validateVision(JSON.stringify(fixture)), fixture);
assert.deepEqual(validateVision('```json\n' + JSON.stringify(fixture) + '\n```'), fixture);
for (const value of ['not json', '{}', 'null', { ...fixture, dimensions: null }, { ...fixture, severity: 'invented' },
  { ...fixture, dimensions: { ...fixture.dimensions, length_m: 900 } }, { ...fixture, dimensions: { ...fixture.dimensions, width_m: -1 } },
  { ...fixture, dimensions: { ...fixture.dimensions, depth_cm: NaN } }]) assert.throws(() => validateVision(value));
assert.equal(validateVision({ ...fixture, dimensions: { ...fixture.dimensions, confidence: 'high' } }).dimensions.confidence, 'medium');
assert.equal(validateVision({ ...fixture, dimensions: { ...fixture.dimensions, reference_cue: 'none — assumed' } }).dimensions.confidence, 'low');
assert.throws(() => validateDimensions({ length_m: '2', width_m: 1, depth_cm: 5 }));
assert.equal(dimensionInput({}, []).estimation_source, 'fallback_band');
assert.equal(dimensionInput({}, [{ estimated_area_m2: 4 }, { estimated_area_m2: 4 }]).dimensions.length_m, 2);
assert.equal(dimensionInput({}, [], fixture).estimation_source, 'photo_vision');
const original = attachEstimate({ summary: 'Test', tender_draft: {} }, { ...fixture, estimation_source: 'photo_vision' }, {});
const overridden = recalculateBrief({ ai_brief: original }, { length_m: 3, width_m: 2, depth_cm: 10 });
assert.equal(overridden.estimation_source, 'officer_override');
assert.equal(overridden.surface_area_sqm, 6);
assert.deepEqual(overridden.original_estimate, original);
assert.equal(dimensionInput({ ai_brief: overridden }, [], fixture).dimensions.length_m, 3);
const secondOverride = recalculateBrief({ ai_brief: overridden }, { length_m: 4, width_m: 2, depth_cm: 5 });
assert.deepEqual(secondOverride.original_estimate, original);
assert.equal(secondOverride.override_history.length, 2);

const base = 'https://exampleproject.supabase.co/storage/v1/object/public/tarmac-media';
const validUrl = base + '/complaints/2026/12/00000000-0000-4000-8000-000000000001.jpg';
assert.ok(allowedStoragePhoto(validUrl, base));
for (const url of ['http://127.0.0.1/a.jpg', 'http://169.254.169.254/', 'file:///etc/passwd', validUrl + '?redirect=1',
  validUrl.replace('exampleproject.supabase.co', 'exampleproject.supabase.co.evil.test'), base + '/quotations/x.jpg', base + '/complaints/%2e%2e/x.jpg']) {
  assert.equal(allowedStoragePhoto(url, base), false);
  await assert.rejects(loadEngineeringPhoto(url, { publicBase: base, fetchImpl: () => assert.fail('SSRF request escaped') }));
}
const bytes = jpeg.encode({ width: 64, height: 64, data: Buffer.alloc(64 * 64 * 4, 255) }, 78).data;
const dataUrl = 'data:image/jpeg;base64,' + bytes.toString('base64');
const photo = await loadEngineeringPhoto(dataUrl);
assert.equal(photo.width, 64);
assert.match(photo.dataUrl, /^data:image\/jpeg;base64,/);
const wide = jpeg.encode({ width: 1400, height: 64, data: Buffer.alloc(1400 * 64 * 4, 255) }, 78).data;
assert.equal((await loadEngineeringPhoto('data:image/jpeg;base64,' + wide.toString('base64'))).width, 1280);
await assert.rejects(loadEngineeringPhoto('data:image/jpeg;base64,ZmFrZQ=='));
await assert.rejects(loadEngineeringPhoto(validUrl, { publicBase: base, fetchImpl: async (_url, opts) => {
  assert.equal(opts.redirect, 'error'); return new Response('bad', { headers: { 'content-type': 'text/html' } });
} }));
await assert.rejects(loadEngineeringPhoto(validUrl, { publicBase: base, fetchImpl: async () => new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'content-length': '99999999' } }) }));
let calls = 0, invalidReply = false;
const fetchImpl = async (url, options) => {
  if (String(url).includes('open-meteo')) return Response.json({ daily: { time: Array.from({ length: 7 }, (_, i) => '2026-12-' + (10 + i)), precipitation_sum: [0, 12, 0, 0, 0, 0, 0] } });
  calls++;
  const request = JSON.parse(options.body);
  assert.equal(request.messages[1].content[1].type, 'image_url');
  assert.match(request.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  return Response.json({ choices: [{ message: { content: invalidReply ? '{bad' : JSON.stringify({ ...fixture, total_inr: 1 }) } }] });
};
const service = createAgnesService({ apiKey: 'test-only', fetchImpl, photoLoader: async () => photo });
const input = { cluster: { priority: 'medium', center_lat: 12.9, center_lng: 77.6 }, reports: [{ id: 'test', image_data_url: dataUrl, estimated_area_m2: 99 }] };
const live = await service.generateEngineeringBrief(input);
assert.equal(live.estimation_source, 'photo_vision');
assert.equal(live.cost_breakdown.total_inr, 1339.2);
assert.equal(live.monsoon_buffer_days, 1);
assert.equal(service.status().agnes, 'live');
invalidReply = true;
const oldWarn = console.warn; console.warn = () => {};
try { const failed = await service.generateEngineeringBrief(input); assert.equal(failed.estimation_source, 'user_entered'); assert.equal(failed.vision_status, 'invalid_response'); }
finally { console.warn = oldWarn; }
assert.equal(service.status().agnes, 'fallback');
invalidReply = false;
const noPhotoService = createAgnesService({ apiKey: 'test-only', fetchImpl });
const noPhoto = await noPhotoService.generateEngineeringBrief({ ...input, reports: [{ estimated_area_m2: 2 }] });
assert.equal(noPhoto.vision_status, 'no_photo'); assert.equal(noPhotoService.status().agnes, 'unchecked');
const blockedImageService = createAgnesService({ apiKey: 'test-only', fetchImpl, photoLoader: async () => { throw new Error('blocked'); } });
assert.equal((await blockedImageService.generateEngineeringBrief(input)).vision_status, 'image_unavailable');
assert.equal(blockedImageService.status().agnes, 'unchecked');

// Real Express route, existing auth middleware and memory ledger; zero Neon writes.
const { createStore } = await import('../server/src/db/store.js');
const { seedStore } = await import('../server/src/db/seed.js');
const { createApiServer } = await import('../server/src/app.js');
const store = await createStore({ mode: 'memory' });
await seedStore(store);
const cluster = (await store.list('clusters')).find((c) => c.status === 'pending_review');
const report = (await store.list('reports', { cluster_id: cluster.id }))[0];
await store.update('reports', report.id, { image_data_url: dataUrl });
await store.update('clusters', cluster.id, { dig_once_conflict: null });
const secret = randomBytes(48).toString('hex');
const api = await createApiServer({ store, jwtSecret: secret, demoMode: false, seedDemoData: false, serverless: true,
  agnesOptions: { apiKey: 'test-only', fetchImpl, photoLoader: async () => photo }, geocodeOptions: { provider: 'none' }, reportStorage: { mode: 'inline' } });
const server = createServer(api.app); server.listen(0, '127.0.0.1'); await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/api/clusters/' + cluster.id;
const users = await store.list('users');
const token = (role) => jwt.sign({ role }, secret, { subject: users.find((u) => u.role === role).id, expiresIn: '1h', issuer: 'tarmac-civic', audience: 'tarmac-api' });
const request = (path, role, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(role && { Authorization: 'Bearer ' + token(role) }) }, body: JSON.stringify(body ?? {}) });
try {
  assert.equal((await request('/estimate')).status, 401);
  for (const role of ['citizen', 'contractor']) assert.equal((await request('/estimate', role)).status, 403);
  const analyzed = await request('/analyze', 'govt'); assert.equal(analyzed.status, 200);
  const brief = await analyzed.json(); assert.equal(brief.estimation_source, 'photo_vision');
  const beforeCalls = calls;
  const body = { dimensions: { length_m: 3, width_m: 2, depth_cm: 10 }, confirmed: true };
  const recalculated = await request('/estimate', 'govt', body); assert.equal(recalculated.status, 200);
  const result = await recalculated.json(); assert.equal(result.surface_area_sqm, 6); assert.equal(result.estimation_source, 'officer_override');
  assert.equal(calls, beforeCalls, 'Officer recalculation must not call Agnes');
  assert.equal((await request('/estimate', 'govt', { ...body, dimensions: { ...body.dimensions, depth_cm: 900 } })).status, 400);
  assert.equal((await request('/estimate', 'govt', { ...body, confirmed: false })).status, 400);
  const refreshed = await request('/analyze', 'govt'); assert.equal(refreshed.status, 200);
  const again = await refreshed.json(); assert.equal(again.dimensions.length_m, 3); assert.equal(again.original_estimate.estimation_source, 'photo_vision');
  await store.update('clusters', cluster.id, { report_count: cluster.report_count + 1 });
  assert.equal((await request('/estimate', 'govt', body)).status, 409);
  await store.update('clusters', cluster.id, { status: 'tender_open' });
  assert.equal((await request('/estimate', 'govt', body)).status, 409);
} finally { await new Promise((resolve) => server.close(resolve)); await api.close(); }
console.log('PASS: quantities, rate math, uncertainty, validation, source priority, image safety, vision request, fallback, RBAC, persisted override, refresh preservation and no-AI recalculation. Isolated memory ledger only.');
console.log(JSON.stringify({ shallow, deep }, null, 2));
