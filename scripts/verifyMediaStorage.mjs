import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { mock } from 'node:test';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
const sdkUrl = pathToFileURL(require.resolve('@aws-sdk/client-s3')).href;
const sdk = await import(sdkUrl);
const objects = new Map();
class MockStorage extends sdk.S3Client {
  async send(command) {
    const key = command.input.Bucket + '/' + command.input.Key;
    if (command instanceof sdk.PutObjectCommand) {
      assert.ok(!command.input.Key.startsWith('incoming/'));
      assert.equal(command.input.IfNoneMatch, undefined);
      objects.set(key, { bytes: Buffer.from(command.input.Body), mime: command.input.ContentType });
      return {};
    }
    if (command instanceof sdk.DeleteObjectCommand) {
      assert.ok(command.input.Key.startsWith('incoming/'));
      objects.delete(key);
      return {};
    }
    assert.ok(command instanceof sdk.GetObjectCommand);
    const artifact = objects.get(key);
    if (!artifact) throw Object.assign(new Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
    return {
      ContentType: artifact.mime,
      ContentLength: artifact.bytes.length,
      Body: { transformToByteArray: async () => artifact.bytes },
    };
  }
}
mock.module(sdkUrl, { namedExports: { ...sdk, S3Client: MockStorage } });

const { createStorageService } = await import('../server/src/services/storageService.js');
const { createApiServer } = await import('../server/src/app.js');
const { createStore } = await import('../server/src/db/store.js');
const endpoint = 'https://fixture.storage.supabase.co/storage/v1/s3';
const base = 'https://fixture.supabase.co/storage/v1/object/public/tarmac-media';
const legacy = {
  R2_ACCOUNT_ID: 'example', R2_ACCESS_KEY_ID: 'fixture-r2', R2_SECRET_ACCESS_KEY: 'fixture-r2-secret',
  R2_BUCKET_NAME: 'old-media', R2_PUBLIC_BASE_URL: 'https://old.example.test',
};
const env = {
  ...legacy, S3_ENDPOINT: endpoint, S3_REGION: 'ap-south-1', S3_ACCESS_KEY_ID: 'fixture-s3',
  S3_SECRET_ACCESS_KEY: 'fixture-s3-secret', S3_PUBLIC_BASE_URL: base + '///',
  S3_QUOTATIONS_BUCKET_NAME: 'private-quotes', VERCEL: '1',
};
const storage = createStorageService({ env });
assert.equal(storage.mode, 'supabase_s3');
assert.equal(createStorageService({ env: { ...env, S3_REGION: 'auto' } }).mode, 'unavailable');
assert.equal(createStorageService({ env: { S3_BUCKET_NAME: 'tarmac-media', S3_FORCE_PATH_STYLE: 'true' } }).mode, 'inline');
const oldStorage = createStorageService({ env: legacy });
assert.equal(oldStorage.mode, 'r2');

const store = await createStore({ mode: 'memory' });
const fixture = await createApiServer({
  store, reportStorage: storage, jwtSecret: 'isolated-verified-upload-flow-key',
  demoMode: true, seedDemoData: true, serverless: true,
  geocodeOptions: { provider: 'none' }, escrowOptions: { keyId: '', keySecret: '' },
});
const server = createServer(fixture.app);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/api';

async function json(path, { token, body, status = 200 } = {}) {
  const response = await fetch(origin + path, {
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
  });
  assert.equal(response.status, status, path);
  return response.json();
}

function metadata(bytes, mime) {
  return { mime_type: mime, bytes: bytes.length, sha256_hash: createHash('sha256').update(bytes).digest('hex') };
}

async function upload(token, bytes, mime, purpose) {
  const media = metadata(bytes, mime);
  const presign = await json('/media/presign', { token, body: { ...media, purpose } });
  const url = new URL(presign.upload_url);
  const bucket = purpose === 'complaints' ? 'tarmac-media' : 'private-quotes';
  assert.equal(presign.storage, 'supabase_s3');
  assert.equal(url.origin + url.pathname, endpoint + '/' + bucket + '/' + presign.object_key);
  assert.equal(url.searchParams.get('X-Amz-Credential').split('/').slice(2).join('/'), 'ap-south-1/s3/aws4_request');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host');
  assert.ok(!Array.from(url.searchParams.keys()).some((key) => /checksum/i.test(key)));
  assert.deepEqual(presign.upload_headers, { 'Content-Type': mime });
  assert.equal(presign.public_url, purpose === 'complaints' ? base + '/' + presign.object_key.replace(/^incoming\//, '') : null);
  objects.set(bucket + '/' + presign.object_key, { bytes, mime });
  return { ...media, object_key: presign.object_key, upload_grant: presign.upload_grant };
}

try {
  const health = await json('/health');
  assert.equal(health.media_storage, 'supabase_s3');
  assert.ok(!JSON.stringify(health).includes('fixture-s3'));

  const getSession = (role) => json('/auth/demo-login', { body: { role } });
  const citizen = await getSession('citizen');
  const govt = await getSession('govt');
  const contractor = await json('/auth/register', { status: 201, body: {
    role: 'contractor', name: 'Storage verification contractor', phone: '9876543210', address: 'Test street 12',
    password: 'isolated-test-password',
  } });

  const png = PNG.sync.write(new PNG({ width: 3, height: 3 }));
  const photo = await upload(citizen.token, png, 'image/png', 'complaints');
  const fallback = await oldStorage.presign(citizen.user.id, metadata(png, 'image/png'));
  assert.equal(fallback.storage, 'r2');
  assert.equal(fallback.upload_headers['If-None-Match'], '*');
  assert.equal(new URL(fallback.upload_url).searchParams.get('X-Amz-Credential').split('/')[2], 'auto');
  const complaint = {
    id: randomUUID(), lat: 13.13453, lng: 77.56824, location_source: 'manual_pin', defect_type: 'pothole',
    photos: [{ ...photo, capture_source: 'gallery_upload' }],
  };
  assert.ok(JSON.stringify(complaint).length < 2000 && !JSON.stringify(complaint).includes('base64,'));
  const report = await json('/reports', { token: citizen.token, body: complaint, status: 201 });
  // Simulate a successful submission whose response never reached the phone.
  const replay = await json('/reports', { token: citizen.token, body: { ...complaint, offline_queued: true } });
  assert.equal(replay.duplicate, true);
  assert.equal(replay.report.id, complaint.id);
  assert.equal(replay.cluster.id, report.cluster.id);
  assert.equal(replay.cluster.report_count, report.cluster.report_count);
  const gallery = await json('/clusters/' + report.cluster.id + '/reports');
  assert.equal(gallery.filter(item => item.report_id === complaint.id).length, 1);
  const publishedKey = photo.object_key.replace(/^incoming\//, '');
  assert.equal(report.report.photo_url, base + '/' + publishedKey);
  assert.ok(!objects.has('tarmac-media/' + photo.object_key));
  assert.deepEqual((await storage.verify(citizen.user.id, photo)).object_key, publishedKey);
  objects.set('tarmac-media/' + photo.object_key, { bytes: Buffer.alloc(png.length, 13), mime: 'image/png' });
  await assert.rejects(storage.verify(citizen.user.id, photo), /SHA-256/);
  assert.deepEqual(objects.get('tarmac-media/' + publishedKey).bytes, png);
  assert.ok(!JSON.stringify(report).includes('base64,'));
  const [storedPhoto] = await store.list('report_photos', { report_id: complaint.id });
  assert.equal(storedPhoto.object_key, publishedKey);

  const quotation = Buffer.from('Item,Specification\nSurfacing,VG-30 hot mix asphalt\n');
  const quote = await upload(contractor.token, quotation, 'text/csv', 'quotations');
  const [tender] = await json('/tenders?type=starter');
  const bidPath = '/tenders/' + tender.id + '/bids';
  const values = { bid_price: tender.budget_max, timeline_days: 3, quotation_filename: 'estimate.csv',
    quotation_mime_type: 'text/csv', quotation_upload: quote };
  assert.ok(!JSON.stringify(values).includes('base64,'));
  const bid = await json(bidPath, { token: contractor.token, body: values, status: 201 });
  assert.equal(bid.bid.quotation_attached, true);
  assert.ok(!JSON.stringify(bid).includes(quote.object_key));
  const stored = await store.get('bids', bid.bid.id);
  assert.equal(stored.quotation_file_data, null);
  assert.match(stored.quotation_extracted_text, /VG-30/);
  assert.equal(stored.quotation_object.bucket, 'private-quotes');
  const quotePath = '/bids/' + bid.bid.id + '/quotation';
  const preview = await json(quotePath, { token: govt.token });
  assert.deepEqual(Buffer.from(preview.quotation_file_data.split(',')[1], 'base64'), quotation);
  await json(quotePath, { token: (await getSession('contractor')).token, status: 403 });
  await json('/media/presign', { token: citizen.token, body: { ...metadata(png, 'image/png'), purpose: 'quotations' }, status: 403 });
  await json('/reports', {
    token: citizen.token, body: { ...complaint, id: randomUUID(), photos: [{ ...photo, upload_grant: quote.upload_grant, capture_source: 'gallery_upload' }] },
    status: 400,
  });
  console.log('PASS Supabase path-style PUT, exact region, signed headers, checksum-free URL, health, and legacy R2/inline modes');
  console.log('PASS metadata-only complaint and quotation submissions, quotation extraction, and authorized preview');
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await fixture.close();
}
