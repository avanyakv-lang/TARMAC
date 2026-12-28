import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { createVerificationService } from '../server/src/services/verificationService.js';
import { visualHash, distance } from '../server/src/services/deduplicationService.js';

// Only the two approved public test fixtures are sent to Agnes. No ledger writes.
const base = 'https://apihub.agnes-ai.com/v1';
const model = process.env.AGNES_MODEL;
if (!process.env.AGNES_API_KEY || !model || process.env.AGNES_BASE_URL !== base) throw Error('Check the development profile');
const neutral = process.argv.includes('--neutral');
const retry = process.argv.includes('--retry-q45');
const vision = createVerificationService({
  agnesBase: base, agnesModel: model, visionUrl: '', requireAgnes: true, agnesTimeout: 30000, demoMode: true,
  // Experimental prompt only. Never apply this result to a payment or ledger.
  fetchImpl: (url, options) => {
    if (!neutral) return fetch(url,options);
    const request = JSON.parse(options.body);
    request.messages.at(-1).content[1].text = 'Inspect the road surface. Distinguish a pothole (visible missing pavement or a cavity) from a level asphalt patch. Dark color alone is insufficient evidence of a hole. Inspect for all allowed defect types. If the surface cannot be assessed, set spam_filtered to true.';
    return fetch(url,{...options,body:JSON.stringify(request)});
  },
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
console.log('Model',model,neutral ? 'neutral' : 'current','UTC',new Date().toISOString());
for (let round = 1; round <= 2; round++) {
  for (const {photo,quality,bytes,bits,mode} of (round === 1 ? samples : [...samples].reverse())) {
    if (neutral && mode !== 'warranty') continue;
    if (retry && !(round === 2 && quality === 45 && photo === 'warranty' && mode === 'warranty')) continue;
    const row = {round,photo,quality,mode,byteCount:bytes.length,bits};
    try {
      const {verification:v} = mode === 'proof'
        ? await vision.verifyProof(capture(samples[0].bytes,2000),capture(bytes),site)
        : await vision.verifyWarranty(capture(bytes),site);
      if (v.verification_source !== 'agnes-vision') throw Error('Fallback');
      console.log(JSON.stringify({...row,spam:v.spam_filtered,labels:v.defects_remaining,
        scores:v.yolo_detections.map(d=>[d.label,d.confidence])}));
    } catch (err) {
      console.log(JSON.stringify({...row,error:err.details?.reason ?? err.name}));
      process.exitCode = 1;
      if (/HTTP (401|402|403|429)/.test(err.details?.reason)) process.exit(1);
    }
  }
}
