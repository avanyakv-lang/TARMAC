import { requireThat } from '../utils/http.js';
import { DEMO_CITIZEN_ID, digOnceZones, scheduledDate } from './reference.js';

const id = (group, number) => group + '0000000-0000-4000-8000-' + String(number).padStart(12, '0');
const demo = {
  starter: id('1', 3),
  certified: id('1', 4),
  lowTrust: id('1', 5),
};

// Seed only accounts and reference map data. Issue records are created from live
// citizen captures and must not be replaced by synthetic reports at startup.
const people = [
  { id: DEMO_CITIZEN_ID, name: 'Aarav Sharma', email: 'aarav@demo.tarmac.test', role: 'citizen' },
  { id: id('1', 2), name: 'Er. Rajesh Gowda, Ward 174', email: 'rajesh@demo.tarmac.test', role: 'govt', ward_assigned: 'Koramangala' },
  { id: demo.starter, name: 'Namma Infra Works', email: 'namma@demo.tarmac.test', role: 'contractor', kyc_tier: 1, completed_jobs_count: 0 },
  { id: demo.certified, name: 'Deccan Roadways Pvt Ltd', email: 'deccan@demo.tarmac.test', role: 'contractor', kyc_tier: 2, completed_jobs_count: 34, trust_score: 91 },
  { id: demo.lowTrust, name: 'QuickPatch Associates', email: 'quickpatch@demo.tarmac.test', role: 'contractor', kyc_tier: 1, completed_jobs_count: 7, trust_score: 44 },
];

export async function seedStore(store, { reset = false } = {}) {
  return store.transaction(async (tx) => {
    await tx.lockSeed();
    if (reset) {
      if (!['json', 'memory'].includes(store.mode)) throw new Error('Demo reset requires JSON or memory storage');
      requireThat((await tx.list('users')).every((user) => !user.password_hash && user.email.endsWith('@demo.tarmac.test')),
        409, 'Demo reset is unavailable while the ledger contains real accounts.');
      tx.clearDemoLedger();
    } else if (await tx.get('users', DEMO_CITIZEN_ID)) return { seeded: false };

    for (const person of people) await tx.insert('users', person);
    for (const [index, feature] of digOnceZones.entries()) {
      const { agency, work_type, advice, schedule_offset_days } = feature.properties;
      await tx.insert('dig_once_zones', {
        id: id('7', index + 1), agency, work_type, advice, geometry: feature.geometry,
        scheduled_date: scheduledDate(tx.now, schedule_offset_days),
      });
    }
    return { seeded: true, cluster_count: 0 };
  });
}
