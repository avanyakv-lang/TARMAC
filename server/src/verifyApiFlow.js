import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { wards } from './db/reference.js';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createApiServer } from './app.js';
import { createStore } from './db/store.js';
import { createAgnesService } from './services/agnesService.js';
import { exposeBid } from './services/biddingService.js';
import { submitReport } from './services/clusterService.js';
import { createVerificationService } from './services/verificationService.js';

const testPhotos = await Promise.all(['citizen-street-camera.jpg', 'citizen-warranty-camera.jpg', 'bengaluru-aerial.jpg']
  .map((name) => readFile(new URL('../../client/public/images/' + name, import.meta.url))));
const warrantyPhoto = jpeg.encode(jpeg.decode(testPhotos[1]), 78).data;
const useMock = !process.argv.includes('--postgres');
const testClock = new Date();
const clock = () => new Date(testClock);
const forecast = {
  daily: {
    time: Array.from({ length: 7 }, (_, day) => new Date(testClock.getTime() + day * 86400000).toISOString().slice(0, 10)),
    precipitation_sum: [0, 10, 11, 12, 1, 0, 0],
  },
};
const forecastFetch = async (url, { signal }) => {
  assert.equal(url.hostname, 'api.open-meteo.com');
  assert.equal(url.searchParams.get('daily'), 'precipitation_sum');
  assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(url.searchParams.get('timezone'), 'Asia/Kolkata');
  assert.ok(signal instanceof AbortSignal);
  return Response.json(forecast);
};

const store = await createStore({ useMock, mockFile: '', clock });
const api = await createApiServer({
  store, clock, demoMode: true, jwtSecret: 'isolated-verification-secret',
  seedDemoData: true, escrowOptions: { keyId: '', keySecret: '' },
  geocodeOptions: { fetchImpl: async () => Response.json({ address: { road: 'Mahayogi Vemana Road', neighbourhood: 'Koramangala' } }) },
  agnesOptions: { apiKey: '', fetchImpl: forecastFetch }, visionOptions: { visionUrl: '', agnesKey: '' },
});
const sockets = [];
try {
  api.server.listen(0, '127.0.0.1');
  await once(api.server, 'listening');
  const url = 'http://127.0.0.1:' + api.server.address().port;
  const first = await connect(url);
  const second = await connect(url);
  await run(url, first, second);
  console.log('API flow passed in ' + store.mode + ' mode.');
} finally {
  for (const socket of sockets) socket.close();
  await api.close();
}

async function connect(url) {
  const socket = new WebSocket(url.replace('http:', 'ws:') + '/ws');
  const events = [];
  sockets.push(socket);
  socket.on('message', (raw) => events.push(JSON.parse(raw.toString())));
  await once(socket, 'open');
  return events;
}

async function run(url, events, otherEvents) {
  async function request(path, { token, body, status = 200, raw, method } = {}) {
    const options = { method, signal: AbortSignal.timeout(5000), headers: {} };
    if (token) options.headers.Authorization = 'Bearer ' + token;
    if (raw !== undefined || body !== undefined) {
      options.method = method ?? 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = raw ?? JSON.stringify(body);
    }
    const response = await fetch(url + '/api' + path, options);
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, path + ' returned ' + response.status + ': ' + (result?.error ?? 'unexpected status'));
    return result;
  }
  const post = (path, token, body = {}, status = 200) => request(path, { token, body, status });
  const login = (role, email) => post('/auth/demo-login', undefined, { role, email });

  assert.equal((await request('/health')).status, 'ok');
  assert.equal((await request('/health')).provider_status.wards_loaded, wards.length);
  const mobileOrigin = await fetch(url + '/api/health', { headers: { Origin: 'https://localhost' } });
  assert.equal(mobileOrigin.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.equal(exposeBid({ budget_min: 100 }, { price_inr: 65 }).low_ball_warning, false);
  assert.equal(exposeBid({ budget_min: 100 }, { price_inr: 64.99 }).low_ball_warning, true);
  const citizen = await login('citizen');
  const engineer = await login('govt');
  const starter = await login('contractor', 'namma@demo.tarmac.test');
  const certified = await login('contractor', 'deccan@demo.tarmac.test');
  assert.equal(starter.user.trust_score, 70);
  assert.equal(starter.user.kyc_tier, 1);
  await post('/auth/demo-login', undefined, { role: 'govt', email: citizen.user.email }, 404);
  await request('/auth/demo-login', { raw: '{oops', status: 400 });

  const registeredEmail = 'Profile+' + randomUUID() + '@example.test';
  const registered = await post('/auth/register', undefined, {
    role: 'citizen', name: 'Profile Test ' + randomUUID(), email: registeredEmail.toUpperCase(),
    phone: '+91 98765 43210', address: 'Bengaluru testing address', password: 'testing-password',
  }, 201);
  assert.equal(registered.user.email, registeredEmail.toLowerCase());
  assert.equal(registered.user.phone, '+91 98765 43210');
  const updatedEmail = 'Updated+' + randomUUID() + '@example.test';
  const updatedProfile = await request('/auth/profile', {
    token: registered.token, method: 'PATCH', body: { email: updatedEmail.toUpperCase() },
  });
  assert.equal(updatedProfile.user.email, updatedEmail.toLowerCase());
  const currentProfile = await request('/auth/me', { token: updatedProfile.token });
  assert.equal(currentProfile.email, updatedEmail.toLowerCase());
  const duplicateEmail = await request('/auth/profile', {
    token: updatedProfile.token, method: 'PATCH', body: { email: citizen.user.email }, status: 409,
  });
  assert.equal(duplicateEmail.error, 'An account with this email already exists.');
  await request('/auth/profile', {
    token: updatedProfile.token, method: 'PATCH', body: { email: 'not-an-email' }, status: 400,
  });

  const reportPoint = { lat: 12.9343, lng: 77.6275 };
  const reportBody = {
    id: randomUUID(), capture: capture(1, reportPoint), road_name: 'Koramangala test approach',
    elevation_type: 'ground', estimated_area_m2: 48, severity: 'medium', defect_type: 'pothole',
  };
  await post('/reports', engineer.token, reportBody, 403);
  await post('/reports', citizen.token + 'invalid', reportBody, 401);
  await post('/reports', citizen.token, { ...reportBody, capture: { ...reportBody.capture, camera_locked: false } }, 400);
  await post('/reports', citizen.token, { ...reportBody, capture: { ...reportBody.capture, image_data_url: 'data:image/png;base64,AAAA' } }, 422);

  const submission = await post('/reports', citizen.token, reportBody, 201);
  assert.equal(submission.report.ward_name, 'Koramangala');
  assert.equal(submission.cluster.report_count, 1);
  assert.equal(submission.report.road_name, 'Mahayogi Vemana Road');
  assert.equal(submission.verification.verification_source, 'local-cv-heuristic');
  assert.equal(submission.verification.yolo_detections[0].label, 'pothole');
  const clusterId = submission.cluster.id;
  assert.equal((await post('/reports', citizen.token, reportBody)).duplicate, true);
  const nearby = await request('/clusters/nearby?lat=' + reportPoint.lat + '&lng=' + reportPoint.lng);
  const nearbyIssue = nearby.find(({ id }) => id === clusterId);
  assert.ok(nearbyIssue);
  assert.equal(nearbyIssue.unique_citizen_count, 1);
  assert.equal(nearbyIssue.submission_count, 1);
  const duplicatePhoto = await post('/reports', citizen.token, { ...reportBody, id: randomUUID() });
  assert.equal(duplicatePhoto.photo_duplicate.kind, 'exact');
  assert.equal(duplicatePhoto.cluster.report_count, 1);
  assert.equal(duplicatePhoto.cluster.submission_count, 2);
  assert.equal(duplicatePhoto.cluster.unique_citizen_count, 1);
  const intake = await request('/govt/metrics?ward=Koramangala', { token: engineer.token });
  assert.equal(intake.exact_photo_duplicates_blocked, 1);
  assert.ok(intake.raw_reports >= 2);
  await post('/reports', citizen.token, { ...reportBody, severity: 'high' }, 409);

  await post('/clusters/' + clusterId + '/approve-tender', engineer.token, { reason: 'Reviewed evidence' }, 409);
  await post('/clusters/' + clusterId + '/analyze', citizen.token, {}, 403);
  await post('/clusters/' + clusterId + '/approve-tender', engineer.token, { reason: 'no' }, 400);
  const analysis = await post('/clusters/' + clusterId + '/analyze', engineer.token);
  assert.equal(analysis.ai_source, 'agnes-deterministic-fallback');
  assert.equal(analysis.repair_type, 'cold_mix_patch');
  assert.equal(analysis.monsoon_buffer_days, 2);
  assert.equal(analysis.estimated_area_m2, 48);
  assert.equal(analysis.suggested_budget_min, 32140.8);
  assert.equal(analysis.suggested_budget_max, 32140.8);
  assert.equal(analysis.tender_draft.requires_engineer_signoff, true);
  assert.equal((await request('/clusters/' + clusterId)).tender, null);

  const approved = await post('/clusters/' + clusterId + '/approve-tender', engineer.token, { reason: 'Reviewed engineering brief and scope' }, 201);
  assert.equal(approved.tender.approval_reason, 'Reviewed engineering brief and scope');
  const tenderId = approved.tender.id;
  const tenderPath = '/tenders/' + tenderId;
  assert.equal(approved.tender.is_starter_tier, true);
  assert.equal((await post('/clusters/' + clusterId + '/approve-tender', engineer.token, { reason: 'Confirmed prior approval' })).duplicate, true);

  const flagged = await post(tenderPath + '/bid', certified.token, { price_inr: 16000, timeline_days: 4 }, 201);
  assert.equal(flagged.bid.low_ball_warning, true);
  assert.match(flagged.bid.ai_ranking_explanation, /Abandonment Risk Flagged/);
  const proposal = { price_inr: 32000.07, timeline_days: 3 };
  const placed = await post(tenderPath + '/bid', starter.token, proposal, 201);
  assert.equal(placed.bid.low_ball_warning, false);
  assert.equal(placed.bids.length, 2);
  for (const bid of placed.bids) {
    assert.ok(Math.abs(bid.composite_score - bid.price_score - bid.trust_component - bid.time_score) < 0.002);
    assert.match(bid.ai_ranking_explanation, /^Rank [12] of 2/);
  }
  assert.equal((await post(tenderPath + '/bid', starter.token, proposal)).duplicate, true);
  assert.equal((await request('/tenders?type=starter')).some(({ id }) => id === tenderId), true);
  await post(tenderPath + '/award', engineer.token, { bid_id: placed.bid.id, reason: 'no' }, 400);

  const award = await post(tenderPath + '/award', engineer.token, { bid_id: placed.bid.id, reason: 'Selected the compliant lowest-risk bid' });
  assert.equal(award.tender.award_reason, 'Selected the compliant lowest-risk bid');
  assert.deepEqual(award.milestones.map(({ percentage }) => percentage), [30, 50, 20]);
  assert.equal(award.milestones[0].status, 'released');
  assert.match(award.milestones[0].razorpay_payout_id, /^pout_rzp_test_/);
  assert.equal(award.milestones[0].amount_inr, 9600.02);
  assert.equal(award.milestones[1].amount_inr, 16000.04);
  assert.equal(award.milestones[2].amount_inr, 6400.01);
  const repeatAward = await post(tenderPath + '/award', engineer.token, { bid_id: placed.bid.id, reason: 'Confirmed the recorded award' });
  assert.equal(repeatAward.duplicate, true);
  assert.equal(repeatAward.milestones.find(({ stage }) => stage === 'mobilization_30').razorpay_payout_id, award.milestones[0].razorpay_payout_id);
  await post(tenderPath + '/approve-completion', engineer.token, { reason: 'Completion inspection requested' }, 409);

  const pair = { before: capture(2, reportPoint, -20), after: capture(3, reportPoint, -2) };
  await post(tenderPath + '/submit-proof', certified.token, pair, 403);
  await post(tenderPath + '/submit-proof', starter.token, { ...pair, after: capture(3, { ...reportPoint, lat: 13.01 }) }, 422);
  const fraud = await post(tenderPath + '/submit-proof', starter.token, { ...pair, after: capture(5, reportPoint, -2) }, 422);
  assert.ok(fraud.details.bg_match_confidence < 55);
  assert.ok(fraud.details.fraud_alert);
  const multipart = new FormData();
  for (const [index, name] of ['before', 'after'].entries()) {
    const { image_data_url: _dataUrl, ...metadata } = pair[name];
    multipart.append(name, JSON.stringify(metadata));
    multipart.append(name + '_image', new Blob([testPhotos[index]], { type: 'image/jpeg' }), name + '.jpg');
  }
  const uploaded = await fetch(url + '/api' + tenderPath + '/submit-proof', {
    method: 'POST', body: multipart, headers: { Authorization: 'Bearer ' + starter.token }, signal: AbortSignal.timeout(6000),
  });
  const proof = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(proof).slice(0, 200));
  assert.ok(proof.verification.bg_match_confidence > 75);
  assert.equal(proof.milestone.status, 'pending_approval');

  await post(tenderPath + '/approve-completion', engineer.token, {}, 400);
  const completion = await post(tenderPath + '/approve-completion', engineer.token, { reason: 'Verified completion evidence and site inspection' });
  assert.equal(completion.milestone.approval_reason, 'Verified completion evidence and site inspection');
  assert.equal(completion.tender.status, 'warranty_hold');
  assert.equal(completion.milestone.percentage, 50);
  assert.equal(Date.parse(completion.warranty.warranty_ends_at) - Date.parse(completion.warranty.started_at), 60 * 86400000);
  await post(tenderPath + '/warranty-checkin', citizen.token, capture(4, reportPoint), 409);
  assert.equal((await post('/demo/time-warp', engineer.token, { action: 'jump_day_50', tenderId })).milestone.day50_ready, true);

  // The isolated fixture represents one earlier verified job to exercise the second-job promotion.
  await store.update('users', starter.user.id, { completed_jobs_count: 1 });

  const released = await post(tenderPath + '/warranty-checkin', citizen.token, { capture: capture(4, reportPoint) });
  assert.equal(released.tender.status, 'completed');
  assert.equal(released.milestone.percentage, 20);
  assert.equal(released.milestone.day50_citizen_id, citizen.user.id);
  assert.equal(released.milestone.day50_citizen_name, citizen.user.name);
  assert.equal(released.milestone.day50_verified, true);
  assert.equal(released.contractor.completed_jobs_count, 2);
  assert.equal(released.contractor.kyc_tier, 2);
  assert.equal(released.contractor.trust_score, 78);
  const retry = await post(tenderPath + '/warranty-checkin', citizen.token, { capture: capture(4, reportPoint) });
  assert.equal(retry.duplicate, true);
  assert.equal(retry.milestone.razorpay_payout_id, released.milestone.razorpay_payout_id);
  assert.equal((await login('contractor', starter.user.email)).user.completed_jobs_count, 2);

  const detail = await request('/clusters/' + clusterId);
  assert.equal(detail.status, 'closed');
  assert.equal(detail.reports.length, 1);
  assert.equal(detail.ranked_bids.length, 2);
  assert.equal(detail.milestones.every(({ status }) => status === 'released'), true);
  const clusters = await request('/clusters');
  const pending = clusters.find(({ corridor_escalated, status }) => corridor_escalated && status === 'pending_review');
  assert.ok(pending);
  const digBrief = await post('/clusters/' + pending.id + '/analyze', engineer.token);
  assert.equal(digBrief.repair_type, 'cold_mix_patch');
  assert.match(digBrief.dig_once_advisory, /Hold full resurfacing/);
  const escalation = await post('/demo/time-warp', engineer.token, { action: 'breach_sla', clusterId: pending.id });
  assert.equal(escalation.cluster.sla_escalated, true);
  assert.equal(escalation.escalated_to, 'Zonal Commissioner');
  assert.equal(escalation.cluster.sla_deadline, pending.sla_deadline);
  assert.ok(Date.parse(escalation.simulated_now) > Date.parse(pending.sla_deadline));

  const corridorPoint = { lat: 12.9046, lng: 77.6388 };
  let corridor;
  for (let i = 0; i < 5; i += 1) {
    ({ cluster: corridor } = await submitReport(store, {
      user_id: citizen.user.id, ...corridorPoint, severity: 'medium', defect_type: 'pothole', estimated_area_m2: 15,
    }));
  }
  const corridorBrief = await post('/clusters/' + corridor.id + '/analyze', engineer.token);
  assert.equal(corridorBrief.repair_type, 'full_road_resurfacing');
  const { tender: corridorTender } = await post('/clusters/' + corridor.id + '/approve-tender', engineer.token, { reason: 'Approved corridor resurfacing scope after review' }, 201);
  const lowTrust = await login('contractor', 'quickpatch@demo.tarmac.test');
  const corridorBidPath = '/tenders/' + corridorTender.id + '/bid';
  await post(corridorBidPath, lowTrust.token, { price_inr: 147000, timeline_days: 10 }, 403);
  await post(corridorBidPath, starter.token, { price_inr: 147000, timeline_days: 10 }, 201);
  assert.ok((await request('/tenders?type=corridor')).some(({ id }) => id === corridorTender.id));

  const stats = await request('/dashboard/stats');
  assert.equal(stats.road_health_trend.length, 30);
  assert.ok(stats.kpis.verified_repairs >= 2);
  assert.ok(stats.ward_breakdown.some(({ ward_name }) => ward_name === 'Koramangala'));
  assert.equal((await request('/geo/wards')).features.length, 225);
  assert.equal((await request('/geo/wards?layer=gba')).features.length, 369);
  assert.equal((await request('/geo/ward?lat=12.9352&lng=77.6245')).ward.ward_no, 174);
  assert.equal((await request('/geo/ward?lat=13.1337&lng=77.5674')).ward, null);
  assert.equal((await request('/health')).provider_status.geocoder, 'live');
  assert.equal((await request('/geo/dig-once')).features.length, 2);
  const utility = {
    agency: 'BESCOM Test', work_type: 'Utility survey', scheduled_date: '2027-01-20', advice: 'Coordinate before paving.',
    geometry: { type: 'Polygon', coordinates: [[[77.6385, 12.9043], [77.6391, 12.9043], [77.6391, 12.905], [77.6385, 12.905], [77.6385, 12.9043]]] },
  };
  await post('/geo/dig-once', citizen.token, utility, 403);
  const newZone = await post('/geo/dig-once', engineer.token, utility, 201);
  assert.equal(newZone.type, 'Feature');
  assert.equal((await request('/clusters/' + corridor.id)).dig_once_conflict.zone_id, newZone.id);
  await request('/geo/dig-once/' + newZone.id, { token: starter.token, method: 'DELETE', status: 403 });
  await request('/geo/dig-once/' + newZone.id, { token: engineer.token, method: 'DELETE', status: 204 });
  assert.equal((await request('/clusters/' + corridor.id)).dig_once_conflict, null);

  const eventTypes = ['REPORT_CREATED', 'CLUSTER_UPDATED', 'TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'SLA_ESCALATED', 'WARRANTY_TRIGGERED', 'DIG_ONCE_UPDATED'];
  for (let attempt = 0; attempt < 50 && (events.length < 11 || otherEvents.length < 11); attempt += 1) await wait(20);
  for (const receiver of [events, otherEvents]) {
    for (const type of eventTypes) assert.ok(receiver.some((event) => event.type === type), 'Missing broadcast ' + type);
    assert.deepEqual(receiver.filter(({ type, data }) => type === 'ESCROW_RELEASED' && data.tender_id === tenderId)
      .map(({ data }) => data.percentage), [30, 50, 20]);
    assert.equal(receiver.filter(({ type }) => type === 'REPORT_CREATED').length, 1);
    assert.equal(receiver.some((event) => JSON.stringify(event).includes('data:image')), false);
  }

  await verifyAgnesHttp(detail, analysis);
  await verifyVisionHttp(detail, reportPoint);
  console.log('PASS HTTP lifecycle, JWT roles, rate card, rainfall buffer, ranked bids, low-ball warning, promotion, fraud rejection, 30/50/20 escrow, SLA, and all events on two WebSocket clients');
}

async function verifyAgnesHttp(detail, grounded) {
  let providerCalls = 0;
  const service = createAgnesService({
    apiKey: 'test-key', baseUrl: 'https://agnes.test/v1/', model: 'agnes-3.0-flash', clock,
    fetchImpl: async (url, options) => {
      if (url instanceof URL) return forecastFetch(url, options);
      providerCalls += 1;
      assert.equal(url, 'https://agnes.test/v1/chat/completions');
      assert.equal(options.headers.Authorization, 'Bearer test-key');
      const sent = JSON.parse(options.body);
      assert.equal(sent.model, 'agnes-3.0-flash');
      assert.ok(sent.messages[0].content.includes('Ward Engineer sign-off'));
      assert.equal(JSON.parse(sent.messages[1].content).rainy_days.length, 2);
      const output = {
        ...grounded, summary: 'Engineering review found a patchable surface defect.',
        suggested_budget_max: 1, monsoon_buffer_days: 0,
        tender_draft: { title: 'Patch the road surface', repair_scope: 'Remove loose asphalt and compact the patch.', requires_engineer_signoff: false },
      };
      const fenced = '```json\n' + JSON.stringify(output) + '\n```';
      return Response.json({ choices: [{ message: { content: fenced } }] });
    },
  });
  const live = await service.generateEngineeringBrief({ cluster: { ...detail, dig_once_conflict: null }, reports: detail.reports });
  assert.equal(providerCalls, 1);
  assert.equal(live.ai_source, 'agnes-3.0-flash');
  assert.equal(service.status().agnes, 'live');
  assert.equal(live.tender_draft.title, 'Patch the road surface');
  assert.equal(live.tender_draft.requires_engineer_signoff, true);
  assert.equal(live.suggested_budget_max, grounded.suggested_budget_max);
  assert.equal(live.monsoon_buffer_days, 2);

  const offline = createAgnesService({ apiKey: 'test-key', clock, fetchImpl: async () => { throw new Error('offline'); } });
  const fallback = await offline.generateEngineeringBrief({ cluster: detail, reports: detail.reports });
  assert.equal(fallback.ai_source, 'agnes-deterministic-fallback');
  assert.match(fallback.weather_advisory, /Live forecast unavailable/);
}

function capture(seed, point, minutes = 0) {
  return {
    ...point, camera_locked: true, accuracy_m: 8,
    captured_at: new Date(testClock.getTime() + minutes * 60000).toISOString(),
    image_data_url: 'data:image/jpeg;base64,' + (seed === 4 ? warrantyPhoto : seed === 3 ? testPhotos[1] : seed === 5 ? testPhotos[2] : testPhotos[0]).toString('base64'),
  };
}

async function verifyVisionHttp(site, point) {
  const url = 'https://vision.test/verify';
  const trusted = createVerificationService({
    demoMode: false, clock, visionUrl: url, visionKey: 'vision-test',
    fetchImpl: async (endpoint, options) => {
      assert.equal(endpoint, url);
      assert.equal(options.headers.Authorization, 'Bearer vision-test');
      assert.equal(options.body.get('mode'), 'warranty');
      assert.ok(options.body.get('image').size > 10000);
      return Response.json({
        yolo_detections: [{ bbox: [0.1, 0.2, 0.3, 0.4], label: 'pothole', confidence: 0.94 }],
        spam_filtered: false, defects_remaining: [],
      });
    },
  });
  const warranty = await trusted.verifyWarranty(capture(6, point), site);
  assert.equal(warranty.verification.verification_source, 'yolov8-live');
  assert.deepEqual(warranty.verification.defects_remaining, ['pothole']);
  const unavailable = createVerificationService({ demoMode: false, clock, visionUrl: url, fetchImpl: async () => { throw new Error('offline'); } });
  await assert.rejects(unavailable.verifyWarranty(capture(7, point), site), { status: 503 });
}
