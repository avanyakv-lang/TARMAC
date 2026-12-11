import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { submitReport } from '../services/clusterService.js';
import { haversineMeters, pointInPolygon, pointIntersectsPolygon } from '../utils/geo.js';
import { digOnceZones, wards, rates } from './reference.js';
import { seedStore } from './seed.js';
import { createStore } from './store.js';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const fixedNow = new Date('2026-12-10T06:00:00.000Z');
const rollback = new Error('Roll back verification data');
const useMock = !process.argv.includes('--postgres');
const store = await createStore({ useMock, mockFile: '', clock: () => fixedNow });

try {
  await store.transaction(async (tx) => {
    const isolated = { transaction: (operation) => operation(tx) };
    await seedStore(isolated);
    assert.deepEqual(await seedStore(isolated), { seeded: false });
    await verifyFixtures(tx);
    await verifyGeography(tx, isolated);
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) throw error;
} finally {
  await store.close();
}
console.log('Seed verification passed in ' + store.mode + ' mode.');

async function verifyFixtures(tx) {
  const allUsers = await tx.list('users');
  assert.equal(allUsers.length, 5);
  const byName = new Map(allUsers.map((user) => [user.name, user]));
  assert.equal(byName.get('Aarav Sharma').role, 'citizen');
  assert.equal(byName.get('Er. Rajesh Gowda, Ward 174').ward_assigned, 'Koramangala');
  assert.equal(byName.get('Namma Infra Works').trust_score, 70);
  assert.equal(byName.get('Deccan Roadways Pvt Ltd').trust_score, 91);
  assert.equal(byName.get('QuickPatch Associates').trust_score, 44);

  const clusters = await tx.list('clusters');
  const reports = await tx.list('reports');
  assert.equal(clusters.length, 5);
  assert.equal(reports.length, 17);
  const expected = [
    ['Koramangala 80ft Road (Sony World Junction)', 'Koramangala', 174, 6, 'pending_review'],
    ['Indiranagar 100ft Road', 'Hoysala Nagar', 113, 4, 'tender_open'],
    ['HSR Layout 27th Main', 'HSR Layout', 221, 2, 'tender_open'],
    ['Jayanagar 4th Block', 'Shakambari Nagar', 186, 3, 'warranty_hold'],
    ['Whitefield ITPL Main Road (Flyover)', 'Hudi', 98, 2, 'in_progress'],
  ];
  for (const [name, wardName, wardNumber, count, status] of expected) {
    const cluster = clusters.find((row) => row.road_name === name);
    assert.ok(cluster, 'Missing ' + name);
    assert.equal(cluster.status, status);
    assert.equal(cluster.report_count, count);
    assert.equal(cluster.upvote_count, count);
    assert.equal(cluster.ward_name, wardName);
    assert.equal(Date.parse(cluster.sla_deadline) - Date.parse(cluster.created_at), 48 * 3600000);
    assert.deepEqual(cluster.geom.coordinates, [cluster.center_lng, cluster.center_lat]);
    const ward = await tx.lookupWard(cluster.center_lat, cluster.center_lng);
    assert.equal(ward.ward_no, wardNumber);
    assert.equal(ward.mla_name, cluster.mla_name);
    assert.equal(ward.ward_engineer, cluster.ward_engineer);
    const members = reports.filter((report) => report.cluster_id === cluster.id);
    assert.equal(members.length, count);
    for (const member of members) {
      assert.equal(member.ward_name, wardName);
      assert.equal(member.ward_engineer, ward.ward_engineer);
      assert.ok(member.image_data_url.startsWith('data:image/svg+xml;charset=utf-8,'));
    }
    closeTo(cluster.center_lat, members.reduce((sum, row) => sum + row.lat, 0) / count);
    closeTo(cluster.center_lng, members.reduce((sum, row) => sum + row.lng, 0) / count);
  }

  const [koramangala, indiranagar, hsr, jayanagar, whitefield] = expected.map(([name]) => clusters.find((cluster) => cluster.road_name === name));
  assert.equal(koramangala.corridor_escalated, true);
  assert.equal(koramangala.priority, 'high');
  assert.equal(koramangala.ai_brief.recommended_scope, 'Full Road Resurfacing');
  assert.equal(whitefield.elevation_type, 'flyover');
  assert.equal(whitefield.priority, 'medium');
  assert.equal(indiranagar.corridor_escalated, false);
  assert.equal(indiranagar.priority, 'high');

  const citizenEpoch = Date.parse(byName.get('Aarav Sharma').created_at);
  for (const [cluster, agency, offset] of [[koramangala, 'BWSSB', 11], [whitefield, 'BESCOM', 6]]) {
    const conflict = cluster.dig_once_conflict;
    assert.equal(conflict.agency, agency);
    assert.equal(conflict.scheduled_date, new Date(citizenEpoch + offset * 86400000 + 19800000).toISOString().slice(0, 10));
    assert.ok(conflict.work_type && conflict.advice);
  }

  const [competitive] = await tx.list('tenders', { cluster_id: indiranagar.id });
  const bids = await tx.list('bids', { tender_id: competitive.id });
  assert.equal(bids.length, 3);
  assert.equal(bids[0].contractor_name, 'Deccan Roadways Pvt Ltd');
  assert.ok(bids[0].composite_score > bids[1].composite_score && bids[1].composite_score > bids[2].composite_score);
  const minPrice = Math.min(...bids.map((bid) => bid.price_inr));
  const minTime = Math.min(...bids.map((bid) => bid.timeline_days));
  for (const bid of bids) {
    closeTo(bid.price_score, 60 * minPrice / bid.price_inr, 0.001);
    closeTo(bid.trust_component, 25 * bid.contractor_trust_score / 100, 0.001);
    closeTo(bid.time_score, 15 * minTime / bid.timeline_days, 0.001);
    closeTo(bid.composite_score, bid.price_score + bid.trust_component + bid.time_score, 0.001);
  }
  const [starter] = await tx.list('tenders', { is_starter_tier: true });
  assert.equal(starter.cluster_id, hsr.id);
  assert.ok(starter.budget_max <= 50000);
  assert.equal((await tx.update('tenders', starter.id, { budget_max: 50000 })).is_starter_tier, true);
  assert.equal((await tx.update('tenders', starter.id, { budget_max: 50000.01 })).is_starter_tier, false);

  const [warranty] = await tx.list('tenders', { cluster_id: jayanagar.id });
  const stages = new Map((await tx.list('milestones', { tender_id: warranty.id })).map((item) => [item.stage, item]));
  for (const key of ['mobilization_30', 'completion_50']) {
    assert.equal(stages.get(key).status, 'released');
    assert.match(stages.get(key).razorpay_payout_id, /^pout_test_/);
    assert.ok(stages.get(key).released_at);
  }
  assert.equal(stages.get('warranty_20').status, 'locked');
  assert.equal(stages.get('warranty_20').day50_ready, true);
  assert.equal(stages.get('warranty_20').day50_verified, false);
  assert.equal([...stages.values()].reduce((sum, milestone) => sum + milestone.amount_inr, 0), 100000);

  assert.deepEqual([rates.cold_mix_patch, rates.hot_mix_dense_bituminous, rates.full_road_resurfacing, rates.sub_base_stabilization, rates.mobilization_overhead_pct], [620, 1150, 1850, 480, 8]);
  console.log('PASS 5 users, 5 clusters, 17 linked reports, 4 tenders, ranked bids and Day-50 escrow fixtures');
}

async function verifyGeography(tx, isolated) {
  for (const feature of [...wards, ...digOnceZones]) {
    const [outer] = feature.geometry.type === 'MultiPolygon' ? feature.geometry.coordinates[0] : feature.geometry.coordinates;
    assert.deepEqual(outer[0], outer.at(-1));
    assert.equal(pointInPolygon(outer[0], [outer]), false);
    assert.equal(pointIntersectsPolygon(outer[0], feature), true);
  }
  assert.equal(await tx.lookupWard(0, 0), null);
  assert.equal(await tx.lookupDigOnce(0, 0), null);
  assert.equal(wards.length, 225);
  assert.equal((await tx.lookupWard(12.9352, 77.6245))?.ward_no, 174);
  assert.equal((await tx.lookupWard(12.9784, 77.6408))?.ward_no, 113);
  const [zoneLng, zoneLat] = digOnceZones[0].geometry.coordinates[0][0];
  assert.equal((await tx.lookupDigOnce(zoneLat, zoneLng)).agency, 'BWSSB');
  const polygonWithHole = [[[0, 0], [8, 0], [8, 8], [0, 8], [0, 0]], [[2, 2], [2, 4], [4, 4], [4, 2], [2, 2]]];
  assert.equal(pointInPolygon([1, 1], polygonWithHole), true);
  assert.equal(pointInPolygon([3, 3], polygonWithHole), false);
  assert.equal(pointIntersectsPolygon([2, 3], polygonWithHole), true);

  const [flyover] = await tx.list('clusters', { elevation_type: 'flyover' });
  const [citizen] = await tx.list('users', { role: 'citizen' });
  const base = {
    user_id: citizen.id, lat: flyover.center_lat, lng: flyover.center_lng,
    elevation_type: 'ground', defect_type: 'pothole', severity: 'medium', estimated_area_m2: 3,
  };
  const degrees = (meters) => meters / haversineMeters(0, 0, 1, 0);
  closeTo(haversineMeters(base.lat, base.lng, base.lat + degrees(40), base.lng), 40, 0.00001);
  const first = await submitReport(isolated, base);
  assert.notEqual(first.cluster.id, flyover.id);
  assert.equal(first.cluster.ward_name, 'Hudi');
  const inside = await submitReport(isolated, { ...base, lat: base.lat + degrees(39.9) });
  assert.equal(inside.cluster.id, first.cluster.id);
  closeTo(inside.cluster.center_lat, base.lat + degrees(39.9) / 2);
  const outside = await tx.findNearestCluster(inside.cluster.center_lat + degrees(40.1), base.lng, 'ground', 40);
  assert.equal(outside, null);
  for (let count = 3; count <= 4; count += 1) {
    const { cluster } = await submitReport(isolated, base);
    assert.equal(cluster.report_count, count);
    assert.equal(cluster.corridor_escalated, false);
  }
  await tx.update('clusters', first.cluster.id, { ai_brief: { notes: 'Preserve assessment context' } });
  const fifth = { ...base, id: 'e0000000-0000-4000-8000-000000000005' };
  const escalated = await submitReport(isolated, fifth);
  assert.equal(escalated.cluster.corridor_escalated, true);
  assert.equal(escalated.cluster.priority, 'high');
  assert.equal(escalated.cluster.report_count, 5);
  assert.equal(escalated.cluster.upvote_count, 5);
  assert.equal(escalated.cluster.ai_brief.recommended_scope, 'Full Road Resurfacing');
  assert.equal(escalated.cluster.ai_brief.notes, 'Preserve assessment context');
  assert.equal(escalated.cluster.dig_once_conflict.agency, 'BESCOM');
  const duplicate = await submitReport(isolated, fifth);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.cluster.report_count, 5);
  assert.equal((await tx.get('clusters', flyover.id)).report_count, 2);

  await tx.update('clusters', first.cluster.id, { status: 'closed' });
  const reopenedLocation = await submitReport(isolated, base);
  assert.notEqual(reopenedLocation.cluster.id, first.cluster.id);
  const underpass = await submitReport(isolated, { ...base, elevation_type: 'underpass' });
  assert.notEqual(underpass.cluster.id, reopenedLocation.cluster.id);
  assert.notEqual(underpass.cluster.id, flyover.id);
  console.log('PASS ward lookup and boundaries, Dig-Once intersections, 40m gate, elevation separation, corridor escalation, and retry idempotency');
}

function closeTo(actual, expected, epsilon = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= epsilon, actual + ' differs from ' + expected);
}
