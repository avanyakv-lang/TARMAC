import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from './db/store.js';
import { additionalWards, wards } from './db/reference.js';
import { createEscrowService } from './services/escrowService.js';
import { createGeocodeService } from './services/geocodeService.js';
import { compareScenes, decodeCapture, detectSurfaceAnomalies } from './services/imageAnalysis.js';

const urls = ['citizen-street-camera.jpg', 'citizen-warranty-camera.jpg', 'bengaluru-aerial.jpg'];
const [before, repaired, unrelated] = await Promise.all(urls.map(async (name) => decodeCapture({
  upload: { mimetype: 'image/jpeg', buffer: await readFile(new URL('../../client/public/images/' + name, import.meta.url)) },
}, name)));

const paint = { ...before.bitmap, data: Uint8Array.from(before.bitmap.data) };
for (let y = Math.floor(paint.height * 0.3); y < Math.floor(paint.height * 0.7); y += 1) {
  for (let x = Math.floor(paint.width * 0.3); x < Math.floor(paint.width * 0.7); x += 1) {
    paint.data.fill(84, (y * paint.width + x) * 4, (y * paint.width + x) * 4 + 3);
  }
}
const centerChanged = compareScenes(before.bitmap, paint);
const sameStreet = compareScenes(before.bitmap, repaired.bitmap);
const different = compareScenes(before.bitmap, unrelated.bitmap);
assert.ok(centerChanged > 95, 'A center-only repair should preserve the perimeter score');
assert.ok(sameStreet > 75, 'Same street scored ' + sameStreet);
assert.ok(different < 55, 'Unrelated street scored ' + different);
assert.ok(detectSurfaceAnomalies(before.bitmap, 'pothole').yolo_detections.length > 0);
assert.deepEqual(detectSurfaceAnomalies(repaired.bitmap).defects_remaining, []);
console.log('PASS image matching: center-only ' + centerChanged + '%, same street ' + sameStreet + '%, unrelated ' + different + '%');

const location = await createStore({ mode: 'memory' });
try {
  assert.equal(wards.length, 225);
  assert.equal(additionalWards.length, 369);
  assert.equal((await location.lookupWard(12.9352, 77.6245)).ward_name, 'Koramangala');
  assert.equal((await location.lookupWard(12.9784, 77.6408)).ward_no, 113);
  const bms = await location.lookupWard(13.1337, 77.5674);
  assert.equal(bms, null, 'BMSIT sample lies outside both downloaded ward footprints');
} finally {
  await location.close();
}
console.log('PASS ward coverage: 225 BBMP wards, 369 GBA supplemental wards, two named BBMP matches and explicit out-of-coverage result');

let requests = 0;
const geocode = createGeocodeService({
  fetchImpl: async (url, { headers }) => {
    requests += 1;
    assert.equal(url.pathname, '/reverse');
    assert.match(headers['User-Agent'], /^TARMAC-Bengaluru-Civic/);
    return Response.json({ address: { road: 'Mahayogi Vemana Road', neighbourhood: 'Koramangala 4th Block' } });
  },
});
const lookups = await Promise.all([geocode.reverse(12.9352, 77.6245), geocode.reverse(12.93521, 77.62451)]);
assert.equal(requests, 1);
assert.equal(lookups[0].road_name, 'Mahayogi Vemana Road');
assert.deepEqual(lookups[0], lookups[1]);
assert.equal(geocode.status(), 'live');

const orders = [];
const testPayments = createEscrowService({
  keyId: 'rzp_test_fixtures', keySecret: 'local-stub',
  fetchImpl: async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.razorpay.com');
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('rzp_test_fixtures:local-stub').toString('base64'));
    if (options.method !== 'POST') return Response.json({ items: orders.filter((order) => order.receipt === url.searchParams.get('receipt')) });
    const body = JSON.parse(options.body);
    assert.equal(body.amount, 162050);
    assert.equal(body.currency, 'INR');
    assert.ok(body.receipt.length <= 40);
    const order = { id: 'order_testFixture', ...body, status: 'created' };
    orders.push(order);
    // Commit upstream and lose the HTTP response to exercise receipt recovery.
    throw new Error('interrupted response');
  },
});
const approval = { tenderId: '41c57e04-117d-4b01-bc99-a84e8a93e38b', stage: 'mobilization_30', amount: 1620.5, at: '2026-12-10T12:00:00.000Z' };
await assert.rejects(testPayments.authorize(approval), { status: 503 });
assert.equal(testPayments.outcome(), 'error');
const order = await testPayments.authorize(approval);
assert.equal(order.razorpay_order_id, 'order_testFixture');
assert.equal(order.razorpay_payout_id, null);
assert.equal(order.released_at, null);
assert.equal(order.status, 'order_created');
assert.equal(order.payment_mode, 'razorpay_test_live');
assert.equal(orders.length, 1);
assert.equal(testPayments.outcome(), 'live');
console.log('PASS geocoder coalescing and Razorpay authenticated transport, order mode, no invented payout, and replay reconciliation');

const directory = await mkdtemp(join(tmpdir(), 'tarmac-ledger-'));
const snapshot = join(directory, 'ledger.json');
try {
  const ledger = await createStore({ mode: 'json', mockFile: snapshot });
  const zone = await ledger.insert('dig_once_zones', {
    agency: 'Verification fixture', work_type: 'Utility survey', scheduled_date: '2026-12-14',
    advice: 'Inspect before paving',
    geometry: { type: 'Polygon', coordinates: [[[77.624, 12.935], [77.625, 12.935], [77.625, 12.936], [77.624, 12.936], [77.624, 12.935]]] },
  });
  await ledger.close();
  const reloaded = await createStore({ mode: 'json', mockFile: snapshot });
  try {
    assert.equal((await reloaded.lookupDigOnce(12.9352, 77.6245)).id, zone.id);
    await reloaded.transaction((tx) => tx.deleteDigOnce(zone.id));
    assert.equal(await reloaded.lookupDigOnce(12.9352, 77.6245), null);
  } finally {
    await reloaded.close();
  }
} finally {
  await unlink(snapshot).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(directory);
}
console.log('PASS persistent JSON utility zone lookup, restart, and deletion');
