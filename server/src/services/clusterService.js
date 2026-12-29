import { newRow } from '../db/ledger.js';
import { zoneConflict } from './digOnceService.js';
import { requireThat } from '../utils/http.js';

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

/** Deletes a citizen's own report while its cluster is still pending review. */
export function removeReport(store, reportId, userId) {
  return store.transaction(async (tx) => {
    await tx.lockWorkflow();
    const report = await tx.get('reports', reportId);
    requireThat(report, 404, 'Report not found');
    requireThat(report.user_id === userId, 403, 'You can only delete your own complaints');
    const cluster = report.cluster_id ? await tx.get('clusters', report.cluster_id) : null;
    requireThat(!cluster || cluster.status === 'pending_review', 409, 'Complaints cannot be deleted once a tender is open');

    await tx.deleteReport(reportId);
    if (!cluster) return { deleted_cluster: false, cluster_id: null, report_id: reportId };

    const remaining = await tx.list('reports', (item) => item.cluster_id === cluster.id);
    if (remaining.length === 0) {
      await tx.deleteCluster(cluster.id);
      return { deleted_cluster: true, cluster_id: cluster.id, report_id: reportId };
    }

    const updated = await tx.update('clusters', cluster.id, {
      report_count: remaining.length,
      upvote_count: Math.max(remaining.length, (cluster.upvote_count ?? 1) - 1),
      corridor_escalated: remaining.length >= 5,
    });
    return { deleted_cluster: false, cluster_id: cluster.id, cluster: updated, report_id: reportId };
  });
}

/** Transaction-scoped form used by atomic seed initialization. */
export async function attachReport(tx, input, { newClusterId } = {}) {
  const { photos = [], ...values } = input;
  const { id, created_at, elevation_type } = values;
  const report = newRow('reports', {
    ...(id === undefined ? {} : { id }),
    ...(created_at === undefined ? {} : { created_at }),
    ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
    elevation_type: elevation_type ?? 'ground',
  }, tx.now);

  // The same-elevation lock prevents two nearby submissions from creating separate clusters.
  await tx.lockClustering(report.elevation_type);

  const submitted = await tx.get('reports', report.id);
  if (submitted) {
    const retryKeys = ['user_id', 'lat', 'lng', 'elevation_type', 'defect_type', 'severity', 'estimated_area_m2', 'bearing', 'image_data_url', 'watermark_hash'];
    if (retryKeys.some((key) => submitted[key] !== report[key])) throw Object.assign(new Error('Report ID is already in use'), { code: 'REPORT_ID_CONFLICT' });
    if (!submitted.cluster_id) throw new Error('Existing report has no cluster attachment');
    return { report: submitted, cluster: await tx.get('clusters', submitted.cluster_id), duplicate: true };
  }

  const regionAware = !!report.region_status;
  const ward = regionAware ? { ward_name: report.region_name } : await tx.lookupWard(report.lat, report.lng);
  const configuredRadius = Number(process.env.CLUSTER_RADIUS_M ?? CLUSTER_RADIUS_METERS);
  const radius = Number.isFinite(configuredRadius) && configuredRadius > 0 ? configuredRadius : CLUSTER_RADIUS_METERS;
  const match = await tx.findNearestCluster(report.lat, report.lng, report.elevation_type, radius,
    report.region_id, regionAware ? report.defect_type : null);
  const reportCount = (match?.report_count ?? 0) + 1;
  const upvoteCount = (match?.upvote_count ?? 0) + 1;
  const corridorEscalated = Boolean(match?.corridor_escalated || reportCount >= 5);
  const center = weightedCenter(match, report, reportCount);
  const clusterWard = match && !regionAware ? await tx.lookupWard(center.lat, center.lng) : ward;
  const conflict = match?.dig_once_conflict ?? await intersectingConflict(tx, report, center);
  const observedPriority = match && severityRank[match.priority] > severityRank[report.severity]
    ? match.priority : report.severity;

  const clusterValues = {
    center_lat: center.lat,
    center_lng: center.lng,
    ...wardTags(clusterWard),
    ...(regionAware && { region_id: report.region_id, region_name: report.region_name,
      region_status: report.region_status, defect_type: report.defect_type }),
    road_name: match?.geocode_source === 'live' ? match.road_name : report.road_name ?? match?.road_name,
    neighborhood: match?.geocode_source === 'live' ? match.neighborhood : report.neighborhood ?? match?.neighborhood,
    geocode_source: match?.geocode_source === 'live' || report.geocode_source === 'live' ? 'live' : report.geocode_source ?? match?.geocode_source,
    report_count: reportCount,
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
  await Promise.all(photos.map((photo) => tx.insert('report_photos', { ...photo, report_id: saved.id })));
  return { report: saved, cluster, duplicate: false };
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
