import { attachReport } from '../services/clusterService.js';
import { requireThat } from '../utils/http.js';
import { seedWhitefieldEscrow } from '../services/tenderWorkflow.js';
import { DEMO_CITIZEN_ID, digOnceZones, rates, scheduledDate } from './reference.js';

const id = (group, number) => group + '0000000-0000-4000-8000-' + String(number).padStart(12, '0');
const day = 24 * 60 * 60 * 1000;
const demo = {
  starter: id('1', 3),
  certified: id('1', 4),
  lowTrust: id('1', 5),
};

const people = [
  { id: DEMO_CITIZEN_ID, name: 'Aarav Sharma', email: 'aarav@demo.tarmac.test', role: 'citizen' },
  { id: id('1', 2), name: 'Er. Rajesh Gowda, Ward 174', email: 'rajesh@demo.tarmac.test', role: 'govt', ward_assigned: 'Koramangala' },
  { id: demo.starter, name: 'Namma Infra Works', email: 'namma@demo.tarmac.test', role: 'contractor', kyc_tier: 1, completed_jobs_count: 0 },
  { id: demo.certified, name: 'Deccan Roadways Pvt Ltd', email: 'deccan@demo.tarmac.test', role: 'contractor', kyc_tier: 2, completed_jobs_count: 34, trust_score: 91 },
  { id: demo.lowTrust, name: 'QuickPatch Associates', email: 'quickpatch@demo.tarmac.test', role: 'contractor', kyc_tier: 1, completed_jobs_count: 7, trust_score: 44 },
];

const roads = [
  { road: 'Koramangala 80ft Road (Sony World Junction)', point: [12.93542, 77.62556], count: 6, severity: 'medium', status: 'pending_review', age: 1 },
  { road: 'Indiranagar 100ft Road', point: [12.97867, 77.64074], count: 4, severity: 'high', status: 'tender_open', age: 4 },
  { road: 'HSR Layout 27th Main', point: [12.91063, 77.64576], count: 2, severity: 'medium', status: 'tender_open', age: 2 },
  { road: 'Jayanagar 4th Block', point: [12.92518, 77.58332], count: 3, severity: 'medium', status: 'warranty_hold', age: 57 },
  { road: 'Whitefield ITPL Main Road (Flyover)', point: [12.98275, 77.72872], count: 2, severity: 'medium', status: 'in_progress', elevation: 'flyover', age: 11 },
];

const offsets = [[0, 0], [0.00010, -0.00011], [-0.00008, 0.00013], [0.00014, 0.00009], [-0.00011, -0.00010], [0.00005, 0.00017]];
const defects = ['pothole', 'alligator_cracking', 'edge_break', 'waterlogging'];

export async function seedStore(store, { reset = false } = {}) {
  return store.transaction(async (tx) => {
    await tx.lockSeed();
    if (reset) {
      if (!['json', 'memory'].includes(store.mode)) throw new Error('Demo reset requires JSON or memory storage');
      requireThat((await tx.list('users')).every((user) => !user.password_hash && user.email.endsWith('@demo.tarmac.test')),
        409, 'Demo reset is unavailable while the ledger contains real accounts.');
      tx.clearDemoLedger();
    } else if (await tx.get('users', DEMO_CITIZEN_ID)) return { seeded: false };

    const users = new Map();
    for (const person of people) {
      const user = await tx.insert('users', person);
      users.set(user.id, user);
    }

    for (const [index, feature] of digOnceZones.entries()) {
      const { agency, work_type, advice, schedule_offset_days } = feature.properties;
      await tx.insert('dig_once_zones', {
        id: id('7', index + 1), agency, work_type, advice, geometry: feature.geometry,
        scheduled_date: scheduledDate(tx.now, schedule_offset_days),
      });
    }
    let reportNumber = 1;
    for (const [index, road] of roads.entries()) {
      const clusterId = id('2', index + 1);
      const [baseLat, baseLng] = road.point;
      for (let offset = 0; offset < road.count; offset += 1) {
        const [deltaLat, deltaLng] = offsets[offset];
        const defect = defects[(index + offset) % defects.length];
        await attachReport(tx, {
          id: id('3', reportNumber++),
          user_id: DEMO_CITIZEN_ID,
          lat: baseLat + deltaLat,
          lng: baseLng + deltaLng,
          bearing: (32 + index * 42 + offset * 13) % 360,
          elevation_type: road.elevation ?? 'ground',
          defect_type: defect,
          severity: road.severity,
          estimated_area_m2: 1.5 + index * 0.75 + offset * 1.05,
          image_data_url: thumbnail(defect),
          road_name: road.road,
          created_at: relativeDate(tx.now, road.age, offset * 11),
        }, { newClusterId: clusterId });
      }
      if (road.status !== 'pending_review') await tx.update('clusters', clusterId, { status: road.status });
    }

    await seedTenders(tx, users);
    await seedWhitefieldEscrow(tx);
    return { seeded: true, cluster_count: roads.length };
  });
}

async function seedTenders(tx, users) {
  const tender = async (number, fields) => tx.insert('tenders', {
    id: id('4', number),
    cluster_id: id('2', number),
    ...fields,
  });

  const indiranagar = await tender(2, {
    title: 'Indiranagar 100ft Road surface repairs',
    repair_type: 'hot_mix_dense_bituminous',
    repair_scope: 'Mill damaged approaches, repair the affected carriageway, and reinstate surface markings.',
    estimated_area_m2: 90, budget_min: 95000, budget_max: 125000,
    rate_breakdown: breakdown('hot_mix_dense_bituminous', 90),
    base_timeline_days: 6, monsoon_delay_days: 2,
    created_at: relativeDate(tx.now, 2),
  });
  await rankedBids(tx, indiranagar.id, users, [
    { id: id('5', 1), contractor_id: demo.starter, price_inr: 108000, timeline_days: 7 },
    { id: id('5', 2), contractor_id: demo.certified, price_inr: 112000, timeline_days: 6 },
    { id: id('5', 3), contractor_id: demo.lowTrust, price_inr: 100000, timeline_days: 6 },
  ]);

  await tender(3, {
    title: 'HSR Layout 27th Main starter patch package',
    repair_type: 'cold_mix_patch',
    repair_scope: 'Clean and compact isolated defects, then patch with cold-mix material.',
    estimated_area_m2: 64, budget_min: 40000, budget_max: 48000,
    rate_breakdown: breakdown('cold_mix_patch', 64),
    base_timeline_days: 3, monsoon_delay_days: 1,
    created_at: relativeDate(tx.now, 1),
  });

  const jayanagar = await tender(4, {
    title: 'Jayanagar 4th Block carriageway repairs',
    repair_type: 'hot_mix_dense_bituminous',
    repair_scope: 'Repair failed patches and reinstate the wearing course across the affected block.',
    estimated_area_m2: 80, budget_min: 92000, budget_max: 112000,
    rate_breakdown: breakdown('hot_mix_dense_bituminous', 80),
    base_timeline_days: 5, status: 'warranty_hold', contractor_id: demo.certified,
    created_at: relativeDate(tx.now, 56),
  });
  const [jayanagarBid] = await rankedBids(tx, jayanagar.id, users, [
    { id: id('5', 4), contractor_id: demo.certified, price_inr: 100000, timeline_days: 5, created_at: relativeDate(tx.now, 55) },
  ]);
  await tx.update('tenders', jayanagar.id, { winning_bid_id: jayanagarBid.id });

  const whitefield = await tender(5, {
    title: 'Whitefield ITPL flyover deck patching',
    repair_type: 'hot_mix_dense_bituminous',
    repair_scope: 'Patch the flyover deck in a short closure window and submit matched before/after proof.',
    estimated_area_m2: 110, budget_min: 124000, budget_max: 150000,
    rate_breakdown: breakdown('hot_mix_dense_bituminous', 110),
    base_timeline_days: 6, monsoon_delay_days: 2, status: 'awarded', contractor_id: demo.certified,
    created_at: relativeDate(tx.now, 10),
  });
  const [whitefieldBid] = await rankedBids(tx, whitefield.id, users, [
    { id: id('5', 5), contractor_id: demo.certified, price_inr: 138000, timeline_days: 6, created_at: relativeDate(tx.now, 9) },
  ]);
  await tx.update('tenders', whitefield.id, { winning_bid_id: whitefieldBid.id });

  const proof = {
    before_image_url: thumbnail('alligator_cracking'),
    after_image_url: thumbnail('repaired'),
    defects_detected: [],
  };
  const milestones = [
    { stage: 'mobilization_30', percentage: 30, status: 'released', razorpay_payout_id: 'pout_test_TARMAC_JAYANAGAR_30', released_at: relativeDate(tx.now, 54) },
    { stage: 'completion_50', percentage: 50, status: 'released', razorpay_payout_id: 'pout_test_TARMAC_JAYANAGAR_50', released_at: relativeDate(tx.now, 50), ...proof },
    { stage: 'warranty_20', percentage: 20, status: 'locked', day50_ready: true },
  ];
  for (const [index, milestone] of milestones.entries()) {
    await tx.insert('milestones', {
      id: id('6', index + 1), tender_id: jayanagar.id,
      amount_inr: jayanagarBid.price_inr * milestone.percentage / 100, ...milestone,
    });
  }
}

async function rankedBids(tx, tenderId, users, proposals) {
  const cheapest = Math.min(...proposals.map((proposal) => proposal.price_inr));
  const fastest = Math.min(...proposals.map((proposal) => proposal.timeline_days));
  const bids = [];
  for (const proposal of proposals) {
    const contractor = users.get(proposal.contractor_id);
    const price = score(60 * cheapest / proposal.price_inr);
    const trust = score(25 * contractor.trust_score / 100);
    const time = score(15 * fastest / proposal.timeline_days);
    bids.push(await tx.insert('bids', {
      ...proposal, tender_id: tenderId,
      contractor_name: contractor.name, contractor_tier: contractor.kyc_tier,
      contractor_trust_score: contractor.trust_score,
      price_score: price, trust_component: trust, time_score: time,
      composite_score: score(price + trust + time),
      ai_ranking_explanation: 'Demo scoring: price ' + price + '/60, trust ' + trust + '/25, delivery ' + time + '/15.',
    }));
  }
  return bids.sort((a, b) => b.composite_score - a.composite_score);
}

function score(value) {
  return Number(value.toFixed(3));
}

function breakdown(rateKey, area) {
  const subtotal = rates[rateKey] * area;
  return { rate_key: rateKey, area_m2: area, rate_inr_per_m2: rates[rateKey], subtotal_inr: subtotal, mobilization_overhead_pct: rates.mobilization_overhead_pct, estimated_total_inr: Number((subtotal * (1 + rates.mobilization_overhead_pct / 100)).toFixed(2)) };
}

function relativeDate(now, daysAgo, minutesAfter = 0) {
  return new Date(Date.parse(now) - daysAgo * day + minutesAfter * 60000).toISOString();
}

const art = {
  pothole: '<path fill="#201f22" stroke="#93806b" stroke-width="8" d="M83 112l29-25 49 4 26 16-5 23-25 18-57-5z"/><ellipse cx="137" cy="114" rx="31" ry="11" fill="#35363c"/>',
  alligator_cracking: '<path fill="none" stroke="#15181c" stroke-width="4" d="M62 148l31-22 21-39 28-21 30 27 30-8m-110 40l47 6 28 26m-53-70l38 23 20-17m-33 38l13-21 39 16m-25 31l25-31 15 25"/>',
  edge_break: '<path fill="#655647" d="M0 154l36-5 28 9 17-27 27 13 22 23 39-9 29 11 62-19v46H0z"/><path fill="none" stroke="#91826b" stroke-width="4" d="M0 154l36-5 28 9 17-27 27 13 22 23 39-9 29 11 62-19"/>',
  waterlogging: '<path fill="#405c6c" stroke="#7892a0" stroke-width="3" d="M50 136q13-19 56-26t78 4q99 6 43 29t-122 13q-57 3-55-20z"/><path stroke="#a5bac0" fill="none" opacity=".6" d="M89 135q35-9 78-7m-38 19q35 2 69-9"/>',
  repaired: '<path fill="#363c43" stroke="#4c5259" stroke-width="2" d="M64 139l28-43 79-14 46 45-39 28z"/>',
};

function thumbnail(type) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 176">'
    + '<defs><pattern id="grain" width="13" height="11" patternUnits="userSpaceOnUse"><path stroke="#777b80" opacity=".22" d="M2 2h1m5 5h2m2-5h1M3 9h1"/></pattern></defs>'
    + '<path fill="#494e54" d="M0 0h260v176H0z"/><path fill="url(#grain)" d="M0 0h260v176H0z"/>'
    + '<path stroke="#d5bf71" stroke-width="5" stroke-dasharray="27 17" d="M-5 56l273-31"/>'
    + art[type] + '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
