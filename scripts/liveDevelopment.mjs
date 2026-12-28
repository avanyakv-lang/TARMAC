// Run only on the isolated development project. Persists one sample workflow.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { createStore } from '../server/src/db/store.js';
import { createApiServer } from '../server/src/app.js';
import { seedStore } from '../server/src/db/seed.js';
import { evidenceStorage } from '../server/src/services/storageService.js';
import { compareEvidence } from '../server/src/services/deduplicationService.js';

const env = process.env;
const project = 'vzrpaxmyzwtihdjuuakl';
const db = new URL(env.DATABASE_URL);
assert.ok(db.hostname.endsWith('.pooler.supabase.com') && db.username === 'postgres.' + project && env.SUPABASE_DB_CA);
assert.ok(env.SUPABASE_URL === 'https://' + project + '.supabase.co' && env.SUPABASE_BUCKET === 'road-evidence');
assert.ok(env.SUPABASE_SERVICE_ROLE_KEY && env.AGNES_API_KEY && env.AGNES_BASE_URL === 'https://apihub.agnes-ai.com/v1');
const store = await createStore({ mode: 'postgres' });
const storage = evidenceStorage();
const id = 'ac100000-0000-4000-8000-000000000091';
const image = name => readFile(new URL('../client/public/images/' + name + '.jpg', import.meta.url));
const before = await image('citizen-street-camera');
const after = await image('citizen-warranty-camera');
// Re-encode the warranty fixture to exercise a separate object, as in verifyApiFlow.
const warranty = jpeg.encode(jpeg.decode(after), 78).data;
const data = bytes => 'data:image/jpeg;base64,' + bytes.toString('base64');
const capture = (bytes, age = 1) => ({
  lat: 12.9343, lng: 77.6275, captured_at: new Date(Date.now()-age*1000).toISOString(),
  image_data_url: data(bytes), camera_locked: true, simulated: true,
});
let api;
try {
  await seedStore(store);
  api = await createApiServer({
    store, storage, demoMode: true, seedDemoData: false, jwtSecret: randomBytes(48).toString('hex'),
    escrowOptions: { keyId: '', keySecret: '' }, slaPollMs: 3600000,
    visionOptions: { visionUrl: '', requireAgnes: true, agnesTimeout: 30000 },
    agnesOptions: { fetchImpl: (url, opts) => {
      if (url instanceof URL && url.hostname === 'api.open-meteo.com') throw Error('Skip external weather');
      return fetch(url, opts);
    } },
  });
  await new Promise(resolve => api.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + api.server.address().port;
  async function request(path, token, body, expected = [200,201]) {
    const res = await fetch(base + '/api' + path, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(90000),
      headers: { 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer ' + token } : {}) },
      body: body && JSON.stringify(body),
    });
    const value = res.headers.get('content-type')?.includes('application/json') ? await res.json() : await res.text();
    if (!expected.includes(res.status)) {
      const details = value.details ?? {};
      if (details.reason) console.log('Provider error',details.reason);
      console.log('Unexpected response', path, res.status, details.verification_source, details.defects_remaining, details.spam_filtered, details.bg_match_confidence);
      throw Error('Unexpected API status');
    }
    return value;
  }
  const login = async (role, email) => (await request('/auth/demo-login', null, { role, email })).token;
  const citizen = await login('citizen');
  const govt = await login('govt');
  const contractor = await login('contractor','namma@demo.tarmac.test');
  let report = await store.get('reports',id);
  if (!report) {
    const input = { id, capture: capture(before), road_name: 'Koramangala development test', severity:'medium',
      estimated_area_m2:48, elevation_type:'ground', defect_type:'pothole' };
    await request('/reports',govt,input,[403]);
    const result = await request('/reports',citizen,input,[201]);
    assert.equal(result.verification.verification_source,'agnes-vision');
    report = await store.get('reports',id);
    console.log('PASS live citizen verification and role rejection');
  }
  assert.equal(report.evidence_check.verification.verification_source,'agnes-vision');
  assert.ok(report.image_data_url.startsWith('sb:'));
  assert.ok(await storage.read(report.image_data_url) === data(before));
  const clusterId = report.cluster_id;
  const audit = () => request('/audit/' + clusterId,govt);
  let snapshot = await audit();
  if (!snapshot.tenders.length) {
    const recompressed = jpeg.encode(jpeg.decode(before),80).data;
    const same = await compareEvidence(report.image_data_url, data(recompressed));
    console.log('Agnes comparison with recompressed photo',same);
    assert.equal(same,true);
    const path = '/clusters/' + clusterId;
    await request(path+'/analyze',citizen,{},[403]);
    const analysis = await request(path+'/analyze',govt,{});
    console.log('Engineering brief',analysis.ai_source);
    assert.equal(analysis.ai_source,env.AGNES_MODEL);
    await request(path+'/approve-tender',govt,{});
    snapshot = await audit();
  }
  const tender = snapshot.tenders[0];
  const path = '/tenders/' + tender.id;
  if (tender.status === 'open') {
    const proposal = {price_inr:32000.07,timeline_days:3};
    const bid = await request(path+'/bid',contractor,proposal);
    const award = await request(path+'/award',govt,{bid_id:bid.bid.id});
    assert.deepEqual(award.milestones.map(m=>m.percentage),[30,50,20]);
    assert.ok(award.milestones.every(m=>!m.payment_mode || m.payment_mode==='simulated'));
    console.log('PASS tender, bid, award, simulated mobilization');
  }
  const savedProof = tender.milestones.find(m => m.stage === 'completion_50');
  if (['open','awarded'].includes(tender.status) ||
      (tender.status === 'proof_submitted' && savedProof?.proof_verification?.verification_source !== 'agnes-vision')) {
    const proof = await request(path+'/submit-proof',contractor,{before:capture(before,20),after:capture(after,2)});
    assert.equal(proof.verification.verification_source,'agnes-vision');
    console.log('PASS proof',proof.verification.bg_match_confidence);
  }
  if (['open','awarded','proof_submitted'].includes(tender.status)) {
    const completion = await request(path+'/approve-completion',govt,{});
    assert.equal(completion.tender.status,'warranty_hold');
    console.log('PASS completion approval');
  }
  const priorWarranty = tender.milestones.find(m => m.stage === 'warranty_20');
  if (tender.status !== 'completed' && !priorWarranty?.day50_citizen_photo) {
    await request('/demo/time-warp',govt,{action:'jump_day_50',tenderId:tender.id});
    const final = await request(path+'/warranty-checkin',citizen,{capture:capture(warranty)});
    console.log('Warranty',final.verification?.verification_source,final.tender.status);
    assert.equal(final.verification.verification_source,'agnes-vision');
    assert.equal(final.tender.status,final.verification.defects_remaining.length ? 'warranty_hold' : 'completed');
  }
  snapshot = await audit();
  const {milestones,approval_history} = snapshot.tenders[0];
  const warrantyStage = milestones.find(m => m.stage === 'warranty_20');
  const defects = warrantyStage.proof_verification.defects_remaining;
  const held = defects.length > 0;
  assert.equal(snapshot.cluster.status,held ? 'warranty_hold' : 'closed');
  assert.equal(snapshot.tenders[0].status,held ? 'warranty_hold' : 'completed');
  assert.equal(warrantyStage.day50_verified,!held);
  assert.deepEqual(approval_history.map(e=>e.action),['approveTender','awardTender','approveCompletion']);
  assert.equal(milestones.length,3);
  for (const stage of milestones) {
    if (held && stage.stage === 'warranty_20') {
      assert.equal(stage.status,'locked');
      assert.ok(!stage.authorized_at && !stage.released_at && !stage.razorpay_payout_id);
    } else {
      assert.equal(stage.status,'released');
      assert.equal(stage.payment_mode,'simulated');
    }
  }
  console.log('Verified warranty outcome',snapshot.cluster.status,defects);
  const photos = {before_image_url:before,after_image_url:after,day50_citizen_photo:warranty};
  let count=0;
  for(const m of milestones){
    const row=await store.get('milestones',m.id);
    for(const [key,bytes] of Object.entries(photos)) if(row[key]){
      assert.equal(row.proof_verification.verification_source,'agnes-vision');
      assert.ok(row[key].startsWith('sb:') && await storage.read(row[key])===data(bytes));
      count++;
    }
  }
  assert.equal(count,3);
  await request('/audit/'+clusterId,citizen,undefined,[403]);
  assert.ok((await request('/export/reports?format=csv',govt)).includes(id));
  assert.ok((await request('/export/reports?format=json',govt)).some(r=>r.id===id));
  assert.equal((await request('/export/audit/'+clusterId,govt)).cluster.id,clusterId);
  console.log('PASS evidence bytes, simulated payment state, approval history, access controls and exports',clusterId);
} catch(error) {
  console.error('Stopped',error.name,error.code, error.stack?.split('\n').filter(line=>line.includes('liveDevelopment.mjs')).at(-1));
  process.exitCode=1;
} finally {
  if(api) await api.close(); else await store.close();
}
