import { pointInPolygon, pointIntersectsPolygon } from '../utils/geo.js';
import { payload, requireThat } from '../utils/http.js';

export function zoneConflict(zone) {
  if (!zone) return null;
  return {
    zone_id: zone.id, agency: zone.agency, work_type: zone.work_type, scheduled_date: zone.scheduled_date, advice: zone.advice,
  };
}

export function zoneFeature(zone) {
  const { geometry, ...properties } = zone;
  return { type: 'Feature', id: zone.id, properties, geometry };
}

export function parseZone(input) {
  const body = payload(input);
  const properties = body.type === 'Feature' ? payload(body.properties) : body;
  const { agency, work_type, advice, scheduled_date } = properties;
  requireThat(validText(agency, 120) && validText(work_type, 200) && validText(advice, 800),
    400, 'Provide agency, work_type, and advice');
  const date = new Date(scheduled_date);
  requireThat(typeof scheduled_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(scheduled_date)
    && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === scheduled_date, 400, 'scheduled_date must be YYYY-MM-DD');
  validateGeometry(body.geometry);
  return { agency: agency.trim(), work_type: work_type.trim(), advice: advice.trim(), scheduled_date, geometry: body.geometry };
}

export async function reconcileDigOnce(tx, changedZone, deleted) {
  const clusters = await tx.list('clusters');
  const updated = [];
  for (const cluster of clusters) {
    if (cluster.status === 'closed') continue;
    if (deleted && cluster.dig_once_conflict?.zone_id !== changedZone.id
      && (cluster.dig_once_conflict?.zone_id || cluster.dig_once_conflict?.agency !== changedZone.agency)) continue;
    const reports = await tx.list('reports', { cluster_id: cluster.id });
    const points = [...reports.map(({ lat, lng }) => [lat, lng]), [cluster.center_lat, cluster.center_lng]];
    if (!deleted && !points.some(([lat, lng]) => pointIntersectsPolygon([lng, lat], changedZone.geometry))) continue;
    const matches = [];
    for (const [lat, lng] of points) {
      const zone = await tx.lookupDigOnce(lat, lng);
      if (zone) matches.push(zone);
    }
    matches.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || a.id.localeCompare(b.id));
    const conflict = zoneConflict(matches[0]);
    if (cluster.dig_once_conflict?.zone_id === conflict?.zone_id
      && Boolean(cluster.dig_once_conflict) === Boolean(conflict)) continue;
    const aiBrief = cluster.ai_brief ? { ...cluster.ai_brief } : null;
    if (aiBrief && cluster.status === 'pending_review') delete aiBrief.analyzed_report_count;
    updated.push(await tx.update('clusters', cluster.id, { dig_once_conflict: conflict, ai_brief: aiBrief }));
  }
  return updated;
}

function validText(text, max) {
  return typeof text === 'string' && text.trim().length > 0 && text.length <= max && !text.includes('\0');
}

function validateGeometry(geometry) {
  requireThat(geometry && ['Polygon', 'MultiPolygon'].includes(geometry.type) && Array.isArray(geometry.coordinates),
    400, 'Geometry must be GeoJSON Polygon or MultiPolygon');
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  requireThat(polygons.length > 0 && polygons.every((rings) => Array.isArray(rings) && rings.length > 0), 400, 'Each polygon requires an exterior ring');
  const rings = polygons.flat();
  requireThat(rings.every(Array.isArray) && rings.reduce((sum, ring) => sum + ring.length, 0) <= 2000, 400, 'Utility geometry allows up to 2,000 vertices');
  for (const ring of rings) {
    requireThat(ring.length >= 4 && ring.every((point) => Array.isArray(point) && point.length === 2
      && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90),
    400, 'Polygon vertices must be [longitude, latitude] pairs');
    const first = ring[0];
    const last = ring.at(-1);
    requireThat(samePoint(first, last), 400, 'Polygon rings must be closed');
    let area = 0;
    for (let a = 0; a < ring.length - 1; a += 1) {
      requireThat(!samePoint(ring[a], ring[a + 1]), 400, 'Polygon contains a zero-length edge');
      area += turn(first, ring[a], ring[a + 1]);
      for (let b = a + 2; b < ring.length - 1; b += 1) {
        if (a === 0 && b === ring.length - 2) continue;
        requireThat(!intersects(ring[a], ring[a + 1], ring[b], ring[b + 1]), 400, 'Polygon rings must not self-intersect');
      }
    }
    requireThat(Math.abs(area) > 1e-12, 400, 'Polygon ring must cover an area');
  }
  for (const [shell, ...holes] of polygons) {
    for (const [index, hole] of holes.entries()) {
      requireThat(pointInPolygon(hole[0], shell) && !ringsIntersect(shell, hole), 400, 'Polygon holes must sit inside the exterior ring');
      for (const prior of holes.slice(0, index)) {
        requireThat(!ringsIntersect(prior, hole) && !pointInPolygon(hole[0], prior) && !pointInPolygon(prior[0], hole),
          400, 'Polygon holes must not overlap');
      }
    }
  }
  for (const [index, polygon] of polygons.entries()) {
    for (const prior of polygons.slice(0, index)) {
      requireThat(!pointInPolygon(polygon[0][0], prior) && !pointInPolygon(prior[0][0], polygon)
        && !polygon.some((ring) => prior.some((other) => ringsIntersect(ring, other))), 400, 'MultiPolygon members must not overlap or touch');
    }
  }
}

const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function ringsIntersect(a, b) {
  return a.slice(0, -1).some((point, i) => b.slice(0, -1).some((other, j) => intersects(point, a[i + 1], other, b[j + 1])));
}

function intersects(a, b, c, d) {
  const within = (p, first, last) => p.every((coordinate, index) =>
    coordinate >= Math.min(first[index], last[index]) && coordinate <= Math.max(first[index], last[index]));
  const cSide = turn(a, b, c);
  const dSide = turn(a, b, d);
  const aSide = turn(c, d, a);
  const bSide = turn(c, d, b);
  if (cSide === 0 && within(c, a, b) || dSide === 0 && within(d, a, b)
    || aSide === 0 && within(a, c, d) || bSide === 0 && within(b, c, d)) return true;
  return cSide * dSide < 0 && aSide * bSide < 0;
}
