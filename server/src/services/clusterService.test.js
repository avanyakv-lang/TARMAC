import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openMemoryStore } from '../db/memoryStore.js';
import { submitReport } from './clusterService.js';

test('clusters nearby evidence, tracks unique citizens, skips exact photos, and honors citizen choices', async (t) => {
  const now = new Date('2026-02-20T12:00:00.000Z');
  const store = await openMemoryStore({ file: '', clock: () => now });
  t.after(() => store.close());
  const citizen = await store.transaction((tx) => tx.insert('users', {
    id: randomUUID(), name: 'Citizen One', email: 'one@example.test', role: 'citizen',
  }));
  const secondCitizen = await store.transaction((tx) => tx.insert('users', {
    id: randomUUID(), name: 'Citizen Two', email: 'two@example.test', role: 'citizen',
  }));
  const report = (user, overrides = {}) => ({
    id: randomUUID(), user_id: user.id, user_name: user.name, lat: 12.935, lng: 77.625,
    elevation_type: 'ground', defect_type: 'pothole', severity: 'medium',
    estimated_area_m2: 1, image_hash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
    capture_source: 'camera', accuracy_m: 8, captured_at: now.toISOString(), ...overrides,
  });

  const first = await submitReport(store, report(citizen, { image_hash: 'a'.repeat(64) }));
  const merged = await submitReport(store, report(citizen, {
    lat: 12.93501, lng: 77.62501, image_hash: 'b'.repeat(64),
  }));
  assert.equal(merged.cluster.id, first.cluster.id);
  assert.equal(merged.merged, true);
  assert.equal(merged.cluster.report_count, 2);
  assert.equal(merged.cluster.submission_count, 2);
  assert.equal(merged.cluster.unique_citizen_count, 1);

  const duplicatePhoto = await submitReport(store, report(citizen, { image_hash: 'a'.repeat(64) }));
  assert.equal(duplicatePhoto.photo_duplicate.kind, 'exact');
  assert.equal(duplicatePhoto.cluster.report_count, 2);
  assert.equal(duplicatePhoto.cluster.submission_count, 3);
  assert.equal(duplicatePhoto.cluster.exact_photo_duplicate_count, 1);

  const newCitizenEvidence = await submitReport(store, report(secondCitizen, { image_hash: 'c'.repeat(64) }));
  assert.equal(newCitizenEvidence.cluster.unique_citizen_count, 2);
  assert.equal(newCitizenEvidence.cluster.report_count, 3);

  const differentIssue = await submitReport(store, report(citizen, {
    image_hash: 'd'.repeat(64), force_new_cluster: true,
  }));
  assert.notEqual(differentIssue.cluster.id, first.cluster.id);
  assert.equal(differentIssue.merged, false);

  const confirmedIssue = await submitReport(store, report(citizen, {
    image_hash: 'e'.repeat(64), target_cluster_id: first.cluster.id,
  }));
  assert.equal(confirmedIssue.cluster.id, first.cluster.id);
  assert.equal(confirmedIssue.cluster.report_count, 4);
  assert.equal(confirmedIssue.cluster.unique_citizen_count, 2);
});
