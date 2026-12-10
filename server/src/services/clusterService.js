import { newRow } from '../db/ledger.js';
import { DEMO_CITIZEN_ID, scheduledDate } from '../db/reference.js';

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
    id, user_id, lat, lng, bearing, elevation_type, image_data_url, defect_type,
    severity, estimated_area_m2, road_name, created_at,
  } = input;
  const report = newRow('reports', {
    ...(id === undefined ? {} : { id }),
    ...(created_at === undefined ? {} : { created_at }),
    user_id, lat, lng, bearing, elevation_type: elevation_type ?? 'ground',
    image_data_url, defect_type, severity, estimated_area_m2,
  }, tx.now);

  // The same-elevation lock prevents two nearby submissions from creating separate clusters.
  await tx.lockClustering(report.elevation_type);

  const submitted = await tx.get('reports', report.id);
  if (submitted) {
    const retryKeys = ['user_id', 'lat', 'lng', 'elevation_type', 'defect_type', 'severity', 'estimated_area_m2', 'bearing', 'image_data_url'];
    if (retryKeys.some((key) => submitted[key] !== report[key])) throw Object.assign(new Error('Report ID is already in use'), { code: 'REPORT_ID_CONFLICT' });
    if (!submitted.cluster_id) throw new Error('Existing report has no cluster attachment');
    return { report: submitted, cluster: await tx.get('clusters', submitted.cluster_id), duplicate: true };
  }

  const ward = await tx.lookupWard(report.lat, report.lng);
  const match = await tx.findNearestCluster(report.lat, report.lng, report.elevation_type, CLUSTER_RADIUS_METERS);
  const reportCount = (match?.report_count ?? 0) + 1;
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
      road_name,
      created_at: report.created_at,
      sla_deadline: new Date(Date.parse(report.created_at) + 2 * DAY_MS).toISOString(),
    });

  const saved = await tx.insert('reports', { ...report, ...wardTags(ward), cluster_id: cluster.id });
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
  if (!zone) return null;

  const demoCitizen = await tx.get('users', DEMO_CITIZEN_ID);
  return {
    agency: zone.agency,
    work_type: zone.work_type,
    scheduled_date: scheduledDate(demoCitizen?.created_at ?? tx.now, zone.schedule_offset_days),
    advice: zone.advice,
  };
}
