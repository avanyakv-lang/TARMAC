import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';

const serverless = process.argv.includes('--serverless');
const live = process.argv.includes('--live');
const databaseUrl = process.env.TARMAC_VERIFY_DATABASE_URL ?? '';
if (live) {
  dotenv.config({ path: new URL('../server/.env', import.meta.url), quiet: true });
  assert.ok(process.env.AGNES_API_KEY?.trim(), 'Set AGNES_API_KEY for the live provider test');
}
Object.assign(process.env, {
  VERCEL: serverless ? '1' : '', DATABASE_URL: databaseUrl, STORAGE_MODE: databaseUrl ? 'postgres' : 'json',
  DEMO_MODE: 'true', SEED_DEMO_DATA: 'true', JWT_SECRET: 'isolated-quotation-verification-only',
  RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', ...(!live && { AGNES_API_KEY: '' }),
  MOCK_DB_FILE: randomUUID() + '.json',
});
const { createApiServer, ensureServerReady } = await import('../server/src/app.js');
const { createStore } = await import('../server/src/db/store.js');
const { createAgnesService } = await import('../server/src/services/agnesService.js');
const temp = await mkdtemp(join(tmpdir(), 'tarmac-quotes-'));
const mockFile = join(temp, 'ledger.json');
const mode = databaseUrl ? 'postgres' : 'json';
let fixture;
let server;

function quotationPdf() {
  const content = 'BT /F1 12 Tf 55 750 Td (50 mm DBM with VG-30 bitumen; 30 mm BC; WMM; Prime Coat; Tack Coat; vibratory roller compaction; density test; warranty) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}
function upload(filename, mime, bytes, extra = {}) {
  return {
    quotation_filename: filename, quotation_mime_type: mime,
    quotation_file_data: 'data:' + mime + ';base64,' + bytes.toString('base64'), ...extra,
  };
}
try {
  if (serverless) {
    const { default: adapter } = await import('../api/index.js');
    server = createServer(adapter);
    fixture = await ensureServerReady();
  } else {
    const store = await createStore({ mode, mockFile });
    fixture = await createApiServer({ store });
    server = fixture.server;
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(path, { body, token, status = 200 } = {}) {
    const response = await fetch(origin + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      signal: AbortSignal.timeout(38_000),
    });
    const raw = await response.text();
    assert.equal(response.status, status, path + ': ' + raw.slice(0, 260));
    if (!path.endsWith('/quotation')) assert.ok(!raw.includes(';base64,'), path + ' returned inline media');
    return JSON.parse(raw);
  }

  const [tender] = await call('/tenders?status=open&type=starter');
  assert.ok(tender);
  const path = '/tenders/' + tender.id;
  const analyze = path + '/analyze-quotations';
  const demo = (role, email) => call('/auth/demo-login', { body: { role, email } });
  const govt = (await demo('govt')).token;
  const contractors = await fixture.store.list('users', { role: 'contractor' });
  const accounts = [];
  for (const { email } of contractors) accounts.push(await demo('contractor', email));
  const [starter, certified, budget] = accounts;
  const [cluster] = await fixture.store.list('clusters', { id: tender.cluster_id });
  await call(analyze, { body: {}, token: starter.token, status: 403 });
  const high = upload('high-spec.pdf', 'application/pdf', quotationPdf());
  const imageBytes = await readFile(new URL('../client/public/images/citizen-street-camera.jpg', import.meta.url));
  const scan = upload('scan.jpg', 'image/jpeg', imageBytes, { quotation_notes: 'Cold mix temporary patch; 20 mm; hand compaction' });
  const csv = upload('estimate.csv', 'text/csv', Buffer.from('Item,Specification,Quantity\nCold mix,20 mm,40 m²\n'));

  async function bid(account, price, quote, status = 201) {
    return call(path + '/bids', { status, token: account.token, body: { bid_price: price, timeline_days: 5, ...quote } });
  }
  await bid(starter, tender.budget_min, upload('too-big.txt', 'text/plain', Buffer.alloc(2_500_001, 65)), 413);
  await bid(starter, tender.budget_min, upload('spoof.pdf', 'application/pdf', Buffer.from('invalid')), 415);
  const first = (await bid(starter, tender.budget_min, high)).bid;
  const second = (await bid(certified, Math.round(tender.budget_min * 0.61), scan)).bid;
  assert.equal(first.quotation_attached, true);
  await bid(starter, tender.budget_min, high, 200);
  assert.match((await fixture.store.get('bids', first.id)).quotation_extracted_text, /50 mm DBM with VG-30/);
  const filePath = '/bids/' + first.id + '/quotation';
  assert.equal((await call(filePath, { token: govt })).quotation_file_data, high.quotation_file_data);
  assert.equal((await call(filePath, { token: starter.token })).quotation_file_data, high.quotation_file_data);
  await call(filePath, { token: certified.token, status: 403 });
  assert.equal((await call('/bids/' + second.id + '/quotation', { token: govt })).quotation_file_data, scan.quotation_file_data);

  const report = await call(analyze, { body: {}, token: govt });
  assert.equal(report.provider_status, live ? 'live' : 'fallback');
  const materials = report.bid_analyses.find(({ bid_id }) => bid_id === first.id);
  assert.ok(materials.material_score > 60, materials.material_score);
  assert.ok(materials.extracted_materials.length);
  assert.equal(materials.price_score, 100);
  assert.equal(report.recommendation.recommended_bid_id, first.id);
  assert.equal(report.recommendation.best_for_price_bid_id, second.id);
  assert.match(report.bid_analyses.find(({ bid_id }) => bid_id === second.id).price_verdict, /Suspiciously Low/);
  assert.deepEqual((await call(analyze, { token: govt })).comparison, report);
  const third = (await bid(budget, tender.budget_max, csv)).bid;
  assert.equal((await call(analyze, { token: govt })).comparison, null);
  assert.equal((await call('/bids/' + third.id + '/quotation', { token: govt })).quotation_file_data, csv.quotation_file_data);
  assert.equal((await call('/clusters/' + cluster.id)).ranked_bids.length, 3);
  await call('/tenders');
  await call('/clusters');

  const observed = [];
  const mock = createAgnesService({ apiKey: 'fixture', fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'agnes-2.5-flash');
    assert.equal(Object.hasOwn(body, 'response_format'), false);
    const content = body.messages.at(-1).content;
    observed.push(content);
    if (Array.isArray(content)) return new Response('', { status: 415 });
    return Response.json({ choices: [{ message: { content: '\x60\x60\x60json\n{"extracted_materials":[{"item":"Cold mix","spec":"20 mm cold mix","qty_or_rate":"40 m²"}]}\n\x60\x60\x60' } }] });
  }, model: 'agnes-2.5-flash' });
  const retry = await mock.analyzeQuotations({ tender, bids: [await fixture.store.get('bids', second.id)] });
  assert.equal(observed.length, 2);
  assert.equal(observed[0][1].image_url.url, scan.quotation_file_data);
  assert.equal(typeof observed[1], 'string');
  assert.equal(retry.provider_status, 'live');

  if (!serverless && mode === 'json') {
    await fixture.close();
    fixture = undefined;
    const reopened = await createStore({ mode, mockFile });
    try {
      assert.equal((await reopened.get('bids', third.id)).quotation_file_data, csv.quotation_file_data);
      assert.equal((await reopened.get('bids', first.id)).quotation_analysis_json.price_score, 100);
    } finally { await reopened.close(); }
  }
  console.log('PASS PDF, image and CSV uploads, permissions, bounded responses, cache invalidation, and '
    + (live ? 'live Agnes' : 'deterministic fallback and provider retry fixture') + ' (' + mode + (serverless ? ' via Vercel adapter' : '') + ')');
} finally {
  if (serverless && server?.listening) await new Promise((resolve) => server.close(resolve));
  await fixture?.close();
  await rm(temp, { recursive: true, force: true });
  if (serverless) await rm(join(tmpdir(), 'tarmac-' + process.env.MOCK_DB_FILE), { force: true });
}
