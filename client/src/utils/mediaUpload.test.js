import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadPresignedMediaBatch } from './mediaUpload.js';

test('uploads up to five images using only the signed Content-Type header', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200 };
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const uploads = Array.from({ length: 5 }, (_, index) => ({
    presignedUrl: 'https://storage.example/photo-' + index,
    file: new Blob(['photo'], { type: 'image/jpeg' }),
  }));
  await uploadPresignedMediaBatch(uploads);

  assert.equal(requests.length, 5);
  for (const { options } of requests) {
    assert.equal(options.method, 'PUT');
    assert.deepEqual(options.headers, { 'Content-Type': 'image/jpeg' });
    assert.equal(options.body.type, 'image/jpeg');
  }
});

test('rejects more than five photos before starting any upload', (t) => {
  const originalFetch = globalThis.fetch;
  let started = 0;
  globalThis.fetch = async () => { started += 1; return { ok: true, status: 200 }; };
  t.after(() => { globalThis.fetch = originalFetch; });
  const uploads = Array.from({ length: 6 }, () => ({
    presignedUrl: 'https://storage.example/photo',
    file: new Blob(['photo'], { type: 'image/jpeg' }),
  }));
  assert.throws(() => uploadPresignedMediaBatch(uploads), RangeError);
  assert.equal(started, 0);
});
