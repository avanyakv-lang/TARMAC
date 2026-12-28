import { requireThat } from '../utils/http.js';
import { newRow } from '../db/ledger.js';
import { zoneConflict } from './digOnceService.js';

import { candidateFor, CLUSTER_RADIUS_METERS } from './deduplicationService.js';
export { CLUSTER_RADIUS_METERS };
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
  } = input;
  const report = newRow('reports', {
    ...(id === undefined ? {} : { id }),
    ...(created_at === undefined ? {} : { created_at }),
    user_id, user_name, lat, lng, bearing, elevation_type: elevation_type ?? 'ground',
    image_sha256: input.image_sha256, visual_hash: input.visual_hash,
    image_data_url, defect_type, severity, estimated_area_m2, road_name, neighborhood, geocode_source, watermark_hash,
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

  const ward = await tx.lookupWard(report.lat, report.lng);
  let match = await tx.findNearestCluster(report.lat, report.lng, report.elevation_type, CLUSTER_RADIUS_METERS);
  if (report.image_sha256) {
    const best = await candidateFor(tx, report);
    if (best) match = best.cluster;
    const [exact] = await tx.list('reports', { image_sha256: report.image_sha256 });
    if (exact) {
      requireThat(exact.cluster_id === match?.id && exact.defect_type === report.defect_type,
        409, 'This photograph was already used for another site or issue');
      return { report: exact, cluster: match, duplicate: true };
    }
    const comparison = best && {
      report_id: best.report_id, bits: best.bits,
      same: input.comparison?.report_id === best.report_id ? input.comparison.same : null,
    };
    const similar = comparison && comparison.bits <= 6;
    let decision = match ? 'proximity' : 'new';
    if (comparison) {
      if (comparison.same === false || (comparison.same === null && !similar)) {
        match = null;
        decision = comparison.same === false ? 'agnes_distinct' : 'visual_distinct';
      } else {
        decision = comparison.same ? 'agnes_match' : 'visual_match';
      }
    } else if (match) {
      const nearby = await tx.list('reports', { cluster_id: match.id }, { mediaLinks: true });
      if (!nearby.some(r => r.defect_type === report.defect_type)) {
        match = null;
        decision = 'different_type';
      }
    }
    report.evidence_check = { decision, comparison, verification: input.verification };
  }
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
