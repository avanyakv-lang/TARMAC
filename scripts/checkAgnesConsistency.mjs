import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { createVerificationService } from '../server/src/services/verificationService.js';
import { visualHash, distance } from '../server/src/services/deduplicationService.js';

// Only the two approved public test fixtures are sent to Agnes. No ledger writes.
const base = 'https://apihub.agnes-ai.com/v1';
const model = process.env.AGNES_MODEL;
if (!process.env.AGNES_API_KEY || !model || process.env.AGNES_BASE_URL !== base) throw Error('Check the development profile');
let calls = 0;
const vision = createVerificationService({
  fetchImpl: (...args) => { calls++; return fetch(...args); },
  agnesBase: base, agnesModel: model, visionUrl: '', requireAgnes: true, agnesTimeout: 30000, demoMode: true,
});
const site = { center_lat: 12.9343, center_lng: 77.6275 };
const capture = (bytes, age = 0) => ({
  image_data_url: 'data:image/jpeg;base64,' + bytes.toString('base64'),
  lat: site.center_lat, lng: site.center_lng, simulated: true, camera_locked: true,
  captured_at: new Date(Date.now() - age).toISOString(),
});
const samples = [];
for (const photo of ['street','warranty']) {
  const original = await readFile(new URL('../client/public/images/citizen-' + photo + '-camera.jpg', import.meta.url));
  const bitmap = jpeg.decode(original);
  for (const quality of ['original',78,45]) {
    const bytes = quality === 'original' ? original : jpeg.encode(bitmap, quality).data;
    const bits = distance(visualHash(bitmap), visualHash(jpeg.decode(bytes)));
    samples.push({photo,quality,bytes,bits,mode:'warranty'});
  }
}
for (const sample of samples.filter(s => s.photo === 'warranty' && s.quality !== 45)) {
  samples.push({...sample,mode:'proof'});
}
console.log('Model',model,'normalized','UTC',new Date().toISOString());
const startAt = Number(process.argv.find(arg => arg.startsWith('--start='))?.split('=')[1] ?? 1);
if (!Number.isInteger(startAt) || startAt < 1 || startAt > samples.length * 2) throw Error('Invalid first case');
let index = 0;
for (let round = 1; round <= 2; round++) {
  for (const {photo,quality,bytes,bits,mode} of (round === 1 ? samples : [...samples].reverse())) {
    if (++index < startAt) continue;
    const start = calls;
    const row = {round,photo,quality,mode,byteCount:bytes.length,bits};
    try {
      const {verification:v} = mode === 'proof'
        ? await vision.verifyProof(capture(samples[0].bytes,2000),capture(bytes),site)
        : await vision.verifyWarranty(capture(bytes),site);
      if (v.verification_source !== 'agnes-vision') throw Error('Fallback');
      const expected = photo === 'street' ? ['pothole'] : [];
      if (v.spam_filtered || JSON.stringify(v.defects_remaining) !== JSON.stringify(expected)) {
        console.error('Unexpected fixture verdict in case',index);
        process.exitCode = 1;
      }
      console.log(JSON.stringify({...row,calls:calls-start,spam:v.spam_filtered,labels:v.defects_remaining,
        scores:v.yolo_detections.map(d=>[d.label,d.confidence])}));
    } catch (err) {
      console.log(JSON.stringify({...row,calls:calls-start,error:err.details?.reason ?? err.name}));
      process.exitCode = 1;
      if (/HTTP (401|402|403|429)/.test(err.details?.reason)) process.exit(1);
    }
  }
}
