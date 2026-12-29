import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { haversineMeters, pointInPolygon, pointIntersectsPolygon } from '../utils/geo.js';
import { changesFor, criteriaFor, fieldsFor, ledger, newRow, presentRow, toRecordId, validateRecord } from './ledger.js';
import { wardCandidates } from './reference.js';

function linkMedia(table, row) {
  const link = (field, url) => row[field]?.startsWith('data:') ? url : row[field];
  if (table === 'reports') return { ...row, image_data_url: link('image_data_url', '/api/media/reports/' + row.id),
    photo_url: link('photo_url', '/api/media/reports/' + row.id) };
  if (table === 'report_photos') return { ...row, photo_url: link('photo_url', '/api/media/report-photos/' + row.id) };
  if (table === 'bids') {
    const { quotation_file_data, quotation_object, quotation_extracted_text, quotation_analysis_json, ...metadata } = row;
    return metadata;
  }
  if (table !== 'milestones') return row;
  const base = '/api/media/milestones/' + row.id;
  return {
    ...row, before_image_url: link('before_image_url', base + '/before'),
    after_image_url: link('after_image_url', base + '/after'),
    day50_citizen_photo: link('day50_citizen_photo', base + '/warranty'),
  };
}

export async function openMemoryStore({ file, clock }) {
  let data = Object.fromEntries(Object.keys(ledger).map((table) => [table, {}]));
  if (file) {
    try {
      data = JSON.parse(await readFile(file, 'utf8'));
      for (const table of Object.keys(ledger)) {
        if (['dig_once_zones', 'report_photos'].includes(table) && data[table] === undefined) data[table] = {};
        if (!data[table] || typeof data[table] !== 'object' || Array.isArray(data[table])) {
          throw new Error('Invalid mock ledger table: ' + table);
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  data.geocode_cache ??= {};
  let tail = Promise.resolve();

  return {
    mode: 'mock',
    transaction(operation) {
      const job = tail.then(async () => {
        const draft = structuredClone(data);
        const tx = memoryTransaction(draft, clock().toISOString());
        const result = await operation(tx);
        if (tx.changed()) {
          if (file) await save(file, draft);
          data = structuredClone(draft);
        }
        return result;
      });
      tail = job.catch(() => {});
      return job;
    },
    async close() {
      await tail;
    },
  };
}

function memoryTransaction(data, now) {
  let changed = false;

  function write(table, row) {
    validateRecord(table, row);
    for (const [name, field] of Object.entries(fieldsFor(table))) {
      if (field.references && row[name] !== null && !data[field.references][row[name]]) {
        throw Object.assign(new Error(table + '.' + name + ' references a missing record'), { code: '23503' });
      }
    }
    const winningBid = table === 'tenders' && row.winning_bid_id ? data.bids[row.winning_bid_id] : null;
    const movedWinningBid = table === 'bids' && data.bids[row.id]?.tender_id !== row.tender_id
      && Object.values(data.tenders).some((tender) => tender.winning_bid_id === row.id && tender.id !== row.tender_id);
    if ((winningBid && winningBid.tender_id !== row.id) || movedWinningBid) {
      throw Object.assign(new Error('Winning bid must belong to the same tender'), { code: '23503' });
    }

    if (table === 'users' && Object.values(data.users).some((user) =>
      user.id !== row.id && user.role === row.role && normalizedName(user.name) === normalizedName(row.name))) {
      throw Object.assign(new Error('Duplicate account name'), { code: '23505', constraint: 'users_role_normalized_name_idx' });
    }

    const uniqueBy = { ...(row.object_key && { report_photos: ['object_key'] }), users: ['email'], bids: ['tender_id', 'contractor_id'], milestones: ['tender_id', 'stage'] }[table];
    if (uniqueBy && Object.values(data[table]).some((existing) =>
      existing.id !== row.id && uniqueBy.every((name) => existing[name] === row[name]))) {
      throw Object.assign(new Error('Duplicate record in ' + table), { code: '23505' });
    }
    data[table][row.id] = row;
    changed = true;
    return output(table, row);
  }

  return {
    now,
    changed: () => changed,
    clearDemoLedger() {
      for (const table of Object.keys(ledger)) data[table] = {};
      changed = true;
    },
    async lockSeed() {},
    async lockWorkflow() {},
    async lockRegistration() {},
    async lockClustering() {},
    async get(table, id) {
      fieldsFor(table);
      return output(table, data[table][toRecordId(id)]);
    },
    async list(table, criteria = {}, { mediaLinks = false } = {}) {
      const filters = Object.entries(criteriaFor(table, criteria));
      return Object.values(data[table])
        .map((row) => output(table, row))
        .filter((row) => filters.every(([key, value]) => row[key] === value))
        .sort((a, b) => compareRows(table, a, b))
        .map((row) => mediaLinks ? linkMedia(table, row) : row);
    },
    async insert(table, values) {
      const row = newRow(table, values, now);
      if (data[table][row.id]) throw Object.assign(new Error('Duplicate record ID'), { code: '23505' });
      return write(table, row);
    },
    async update(table, id, values) {
      const patch = changesFor(table, values);
      const row = data[table][toRecordId(id)];
      if (!row) return null;
      const fields = fieldsFor(table);
      return write(table, { ...Object.fromEntries(Object.keys(fields).map((name) => [name, row[name] ?? null])), ...patch });
    },
    async clusterPhotoSummaries() {
      const summaries = new Map();
      const counts = new Map();
      for (const photo of Object.values(data.report_photos)) counts.set(photo.report_id, (counts.get(photo.report_id) ?? 0) + 1);
      for (const report of Object.values(data.reports)) {
        if (!report.cluster_id || !report.image_data_url) continue;
        const entry = summaries.get(report.cluster_id) ?? { photo_count: 0, latest: null };
        entry.photo_count += counts.get(report.id) ?? 1;
        if (!entry.latest || compareRows('reports', entry.latest, report) < 0) entry.latest = report;
        summaries.set(report.cluster_id, entry);
      }
      return Array.from(summaries, ([cluster_id, { photo_count, latest }]) => ({
        cluster_id, photo_count, thumbnail_url: linkMedia('reports', latest).image_data_url,
      }));
    },
    async findUsersByName(name, role) {
      return Object.values(data.users)
        .filter((user) => (!role || user.role === role) && normalizedName(user.name) === normalizedName(name))
        .slice(0, 2).map((user) => output('users', user));
    },
    async regionAt() { return null; },
    async listRegions() { return []; },
    async tryGeocoderLock() { return true; },
    async getGeocode(key) {
      const entry = data.geocode_cache[key];
      return entry?.expires > Date.now() ? entry.result : undefined;
    },
    async saveGeocode(key, result, ttl) {
      for (const [id, entry] of Object.entries(data.geocode_cache)) {
        if (entry.expires <= Date.now()) delete data.geocode_cache[id];
      }
      data.geocode_cache[key] = { result, expires: Date.now() + ttl };
      changed = true;
    },
    async findNearestCluster(lat, lng, elevation, radius, region, defect) {
      const nearest = Object.values(data.clusters)
        .filter((row) => row.elevation_type === elevation && row.status !== 'closed'
          && (!defect || ((row.region_id ?? null) === (region ?? null) && (!row.defect_type || row.defect_type === defect))))
        .map((row) => ({ row, distance: haversineMeters(lat, lng, row.center_lat, row.center_lng) }))
        .filter(({ distance }) => distance <= radius)
        .sort((a, b) => a.distance - b.distance || compare(a.row.id, b.row.id))[0];
      return output('clusters', nearest?.row);
    },
    async deleteDigOnce(id) {
      const key = toRecordId(id);
      const record = data.dig_once_zones[key];
      if (!record) return null;
      delete data.dig_once_zones[key];
      changed = true;
      return output('dig_once_zones', record);
    },
    async deleteReport(id) {
      const key = toRecordId(id);
      const record = data.reports[key];
      if (!record) return null;
      delete data.reports[key];
      for (const [photoKey, photo] of Object.entries(data.report_photos)) {
        if (photo.report_id === key) delete data.report_photos[photoKey];
      }
      changed = true;
      return output('reports', record);
    },
    async deleteCluster(id) {
      const key = toRecordId(id);
      const record = data.clusters[key];
      if (!record) return null;
      delete data.clusters[key];
      changed = true;
      return output('clusters', record);
    },
    async lookupWard(lat, lng) {
      const contains = (ward) => pointInPolygon([lng, lat], ward);
      const feature = wardCandidates(lat, lng).find(contains) ?? wardCandidates(lat, lng, true).find(contains);
      return feature ? structuredClone(feature.properties) : null;
    },
    async lookupDigOnce(lat, lng) {
      const match = Object.values(data.dig_once_zones).filter(({ geometry }) => pointIntersectsPolygon([lng, lat], geometry))
        .sort((a, b) => compare(a.scheduled_date, b.scheduled_date) || compare(a.id, b.id))[0];
      return output('dig_once_zones', match);
    },
  };
}

function normalizedName(name) {
  return name.trim().toLowerCase();
}

function compareRows(table, a, b) {
  if (table === 'bids') {
    const rank = compare(b.composite_score ?? -1, a.composite_score ?? -1);
    if (rank) return rank;
  }
  return compare(a.created_at ?? '', b.created_at ?? '') || compare(a.id, b.id);
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function output(table, row) {
  return row ? presentRow(table, structuredClone(row)) : null;
}

async function save(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const pending = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(pending, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    await rename(pending, path);
  } finally {
    await rm(pending, { force: true });
  }
}
