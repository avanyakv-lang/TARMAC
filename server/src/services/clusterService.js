import { newRow } from '../db/ledger.js';
import { compareScenes, decodeCapture } from './imageAnalysis.js';
import { zoneConflict } from './digOnceService.js';
import { haversineMeters } from '../utils/geo.js';
import { found, requireThat } from '../utils/http.js';

export const CLUSTER_RADIUS_METERS = 40;
const RESURFACING_SCOPE = 'Full Road Resurfacing';
const DAY_MS = 24 * 60 * 60 * 1000;
const severityRank = { low: 0, medium: 1, high: 2 };

/** Persists a report and its cluster changes in one transaction. Pass an ID for safe retries. */
export function submitReport(store, input) {
  return store.transaction(async (tx) => {
    await tx.lockWorkflow();
    return attachReport(tx, input);
  });
}

/** Transaction-scoped form used by atomic seed initialization. */
export async function attachReport(tx, input, { newClusterId } = {}) {
  const {
    id, user_id, user_name, lat, lng, bearing, elevation_type, image_data_url, defect_type,
    severity, estimated_area_m2, road_name, neighborhood, geocode_source, created_at, watermark_hash,
    image_hash, capture_source, accuracy_m, captured_at, verification_json, target_cluster_id, force_new_cluster,
  } = input;
  const report = newRow('reports', {
    ...(id === undefined ? {} : { id }),
    ...(created_at === undefined ? {} : { created_at }),
    user_id, user_name, lat, lng, bearing, elevation_type: elevation_type ?? 'ground',
    image_data_url, defect_type, severity, estimated_area_m2, road_name, neighborhood, geocode_source, watermark_hash,
    image_hash, capture_source, accuracy_m, captured_at, verification_json,
  }, tx.now);

  // The same-elevation lock prevents two nearby submissions from creating separate clusters.
  await tx.lockClustering(report.elevation_type);

  const submitted = await tx.get('reports', report.id);
  if (submitted) {
    const retryKeys = ['user_id', 'lat', 'lng', 'elevation_type', 'defect_type', 'severity', 'estimated_area_m2', 'bearing', 'image_data_url', 'watermark_hash', 'image_hash'];
    if (retryKeys.some((key) => submitted[key] !== report[key])) throw Object.assign(new Error('Report ID is already in use'), { code: 'REPORT_ID_CONFLICT' });
    if (!submitted.cluster_id) throw new Error('Existing report has no cluster attachment');
    const cluster = await tx.get('clusters', submitted.cluster_id);
    const [evidence] = await tx.clusterEvidenceCounts([cluster.id]);
    return { report: submitted, cluster: { ...cluster, ...evidence }, duplicate: true };
  }

  if (report.image_hash) {
    const exact = await tx.findReportByImageHash(report.image_hash);
    if (exact?.cluster_id) return skippedDuplicatePhoto(tx, exact, report, 'exact', 100);
    const near = await findNearDuplicate(tx, report);
    if (near) return skippedDuplicatePhoto(tx, near.report, report, 'near', near.similarity);
  }

  const ward = await tx.lookupWard(report.lat, report.lng);
  let match = null;
  if (target_cluster_id) {
    match = await found(tx, 'clusters', target_cluster_id, 'Cluster');
    requireThat(match.status !== 'closed' && match.elevation_type === report.elevation_type, 409,
      'The selected issue is no longer open at this road elevation');
    requireThat(haversineMeters(report.lat, report.lng, match.center_lat, match.center_lng) <= CLUSTER_RADIUS_METERS,
      409, 'The selected issue is outside the 40 metre confirmation radius');
  } else if (!force_new_cluster) {
    match = await tx.findNearestCluster(report.lat, report.lng, report.elevation_type, CLUSTER_RADIUS_METERS);
  }
  const reportCount = (match?.report_count ?? 0) + 1;
  const submissionCount = (match?.submission_count ?? match?.report_count ?? 0) + 1;
  const upvoteCount = (match?.upvote_count ?? 0) + 1;
  const corridorEscalated = Boolean(match?.corridor_escalated || reportCount >= 5);
  const center = weightedCenter(match, report, reportCount);
  const clusterWard = match ? await tx.lookupWard(center.lat, center.lng) : ward;
  const conflict = match?.dig_once_conflict ?? await intersectingConflict(tx, report, center);
  const observedPriority = match && severityRank[match.priority] > severityRank[report.severity]
    ? match.priority : report.severity;

  const clusterValues = {
    center_lat: center.lat,
    center_lng: center.lng,
    ...wardTags(clusterWard),
    road_name: match?.geocode_source === 'live' ? match.road_name : report.road_name ?? match?.road_name,
    neighborhood: match?.geocode_source === 'live' ? match.neighborhood : report.neighborhood ?? match?.neighborhood,
    geocode_source: match?.geocode_source === 'live' || report.geocode_source === 'live' ? 'live' : report.geocode_source ?? match?.geocode_source,
    report_count: reportCount,
    submission_count: submissionCount,
    upvote_count: upvoteCount,
    priority: corridorEscalated ? 'high' : observedPriority,
    corridor_escalated: corridorEscalated,
    dig_once_conflict: conflict,
    ai_brief: corridorEscalated ? { ...match?.ai_brief, recommended_scope: RESURFACING_SCOPE } : match?.ai_brief,
  };

  const cluster = match
    ? await tx.update('clusters', match.id, clusterValues)
    : await tx.insert('clusters', {
      ...(newClusterId ? { id: newClusterId } : {}),
      ...clusterValues,
      elevation_type: report.elevation_type,
      created_at: report.created_at,
      sla_deadline: new Date(Date.parse(report.created_at) + 2 * DAY_MS).toISOString(),
    });

  const saved = await tx.insert('reports', { ...report, ...wardTags(ward), cluster_id: cluster.id });
  const [evidence] = await tx.clusterEvidenceCounts([cluster.id]);
  return {
    report: saved, cluster: { ...cluster, ...evidence }, duplicate: false, merged: Boolean(match),
    distance_m: match ? Math.round(haversineMeters(report.lat, report.lng, match.center_lat, match.center_lng)) : 0,
  };
}

async function findNearDuplicate(tx, report) {
  const candidates = await tx.findNearbyReports(report.lat, report.lng, report.elevation_type, 5, 20);
  const currentTime = Date.parse(report.captured_at ?? tx.now);
  const eligible = candidates.filter((candidate) => candidate.user_id === report.user_id
    && candidate.defect_type === report.defect_type && candidate.image_data_url
    && Math.abs(currentTime - Date.parse(candidate.captured_at ?? candidate.created_at)) <= 15 * 60 * 1000);
  if (!eligible.length) return null;
  const currentImage = await decodeCapture({ image_data_url: report.image_data_url }, 'report');
  for (const candidate of eligible) {
    const previousImage = await decodeCapture({ image_data_url: candidate.image_data_url }, 'existing report');
    const similarity = compareScenes(currentImage.bitmap, previousImage.bitmap);
    if (similarity >= 99.5 && candidate.cluster_id) return { report: candidate, similarity };
  }
  return null;
}

async function skippedDuplicatePhoto(tx, previous, submitted, kind, similarity) {
  const cluster = await found(tx, 'clusters', previous.cluster_id, 'Cluster');
  const next = await tx.update('clusters', cluster.id, {
    submission_count: (cluster.submission_count ?? cluster.report_count) + 1,
    duplicate_photo_count: (cluster.duplicate_photo_count ?? 0) + 1,
    ...(kind === 'exact'
      ? { exact_photo_duplicate_count: (cluster.exact_photo_duplicate_count ?? 0) + 1 }
      : { near_photo_duplicate_count: (cluster.near_photo_duplicate_count ?? 0) + 1 }),
  });
  const [evidence] = await tx.clusterEvidenceCounts([cluster.id]);
  return {
    report: previous, cluster: { ...next, ...evidence }, duplicate: false, photo_duplicate: {
      kind, skipped: true, similarity,
      reason: kind === 'exact'
        ? 'This exact image SHA-256 has already been submitted.'
        : 'This near-identical image was captured by the same citizen at the same location within 15 minutes.',
    },
    distance_m: Math.round(haversineMeters(submitted.lat, submitted.lng, cluster.center_lat, cluster.center_lng)),
  };
}

function weightedCenter(match, report, count) {
  if (!match) return { lat: report.lat, lng: report.lng };

  const longitudeDelta = report.lng - match.center_lng;
  const shortDelta = longitudeDelta > 180 ? longitudeDelta - 360 : longitudeDelta < -180 ? longitudeDelta + 360 : longitudeDelta;
  const longitude = match.center_lng + shortDelta / count;

  return {
    lat: match.center_lat + (report.lat - match.center_lat) / count,
    lng: longitude > 180 ? longitude - 360 : longitude < -180 ? longitude + 360 : longitude,
  };
}

function wardTags(ward) {
  return {
    ward_no: ward?.ward_no ?? null,
    ward_system: ward?.ward_system ?? null,
    ward_name: ward?.ward_name ?? null,
    mla_name: ward?.mla_name ?? null,
    ward_engineer: ward?.ward_engineer ?? null,
  };
}

async function intersectingConflict(tx, report, center) {
  let zone = await tx.lookupDigOnce(report.lat, report.lng);
  if (!zone && (center.lat !== report.lat || center.lng !== report.lng)) {
    zone = await tx.lookupDigOnce(center.lat, center.lng);
  }
  return zoneConflict(zone);
}
