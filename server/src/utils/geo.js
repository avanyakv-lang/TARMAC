// Mean WGS84 radius used by PostGIS spherical geography measurements.
const EARTH_RADIUS_METERS = 6371008.771415059;
const toRadians = Math.PI / 180;

/** Great-circle distance using the same spherical model as ST_DWithin(..., false). */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const halfLat = (lat2 - lat1) * toRadians / 2;
  const halfLng = (lng2 - lng1) * toRadians / 2;
  const a = Math.sin(halfLat) ** 2
    + Math.cos(lat1 * toRadians) * Math.cos(lat2 * toRadians) * Math.sin(halfLng) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

/** GeoJSON Polygon/MultiPolygon, Feature, or raw Polygon coordinates. Boundary points are excluded. */
export function pointInPolygon(point, polygon) {
  return classifyPoint(point, polygon) === 'inside';
}

/** The point form of ST_Intersects includes polygon and hole boundaries. */
export function pointIntersectsPolygon(point, polygon) {
  return classifyPoint(point, polygon) !== 'outside';
}

function classifyPoint(point, polygon) {
  const geometry = polygon?.type === 'Feature' ? polygon.geometry : polygon;
  if (geometry?.type === 'MultiPolygon') {
    const positions = geometry.coordinates.map((rings) => classifyPolygon(point, rings));
    if (positions.includes('inside')) return 'inside';
    return positions.includes('boundary') ? 'boundary' : 'outside';
  }
  if (Array.isArray(geometry)) {
    return classifyPolygon(point, typeof geometry[0]?.[0] === 'number' ? [geometry] : geometry);
  }
  return geometry?.type === 'Polygon' ? classifyPolygon(point, geometry.coordinates) : 'outside';
}

function classifyPolygon(point, rings = []) {
  const [outer, ...holes] = rings;
  if (!outer) return 'outside';
  const outsideRing = classifyRing(point, outer);
  if (outsideRing !== 'inside') return outsideRing;

  for (const hole of holes) {
    const position = classifyRing(point, hole);
    if (position === 'boundary') return 'boundary';
    if (position === 'inside') return 'outside';
  }
  return 'inside';
}

function classifyRing([x, y], ring) {
  let inside = false;
  for (let i = 0, previous = ring.length - 1; i < ring.length; previous = i++) {
    const [x1, y1] = ring[previous];
    const [x2, y2] = ring[i];
    const crossX = (x - x1) * (y2 - y1);
    const crossY = (y - y1) * (x2 - x1);
    const roundoff = 8 * Number.EPSILON * (Math.abs(crossX) + Math.abs(crossY));
    if (Math.abs(crossX - crossY) <= roundoff
      && x >= Math.min(x1, x2) && x <= Math.max(x1, x2)
      && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) return 'boundary';

    if ((y1 > y) !== (y2 > y) && x < x1 + (x2 - x1) * (y - y1) / (y2 - y1)) inside = !inside;
  }
  return inside ? 'inside' : 'outside';
}
