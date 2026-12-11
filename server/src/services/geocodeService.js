import '../config/env.js';

const userAgent = 'TARMAC-Bengaluru-Civic/1.0';
const ttlMs = 7 * 86400000;
const maxCacheSize = 5000;
const streets = ['road', 'pedestrian', 'residential', 'living_street', 'footway', 'cycleway', 'service', 'path'];
const neighborhoods = ['neighbourhood', 'quarter', 'suburb', 'city_district', 'borough', 'village'];

function firstAddress(address, keys) {
  return keys.map((key) => address?.[key]).find((name) => typeof name === 'string' && name.trim())?.trim() ?? null;
}

export function createGeocodeService({
  baseUrl = process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org',
  contact = process.env.NOMINATIM_CONTACT?.trim(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const endpoint = new URL('reverse', baseUrl.replace(/\/+$/, '') + '/');
  const cache = new Map();
  const pending = new Map();
  const fallback = { road_name: null, neighborhood: null, geocode_source: 'fallback' };
  let queue = Promise.resolve();
  let nextRequestAt = 0;
  let lastStatus = 'fallback';

  async function request(lat, lng, key) {
    const wait = Math.max(0, nextRequestAt - Date.now());
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    nextRequestAt = Date.now() + 1100;
    const url = new URL(endpoint);
    url.search = new URLSearchParams({ format: 'jsonv2', lat, lon: lng, zoom: '18', addressdetails: '1' });
    try {
      const response = await fetchImpl(url, {
        headers: { 'User-Agent': contact ? userAgent + ' (' + contact + ')' : userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      });
      if (response.status === 429 || response.status === 503) {
        const retry = Number(response.headers.get('Retry-After'));
        nextRequestAt = Math.max(nextRequestAt, Date.now() + Math.min(300000, Math.max(30000, retry * 1000 || 30000)));
      }
      if (!response.ok) throw new Error('Nominatim unavailable');
      const data = await response.json();
      if (data.error || !data.address) throw new Error('No OSM address');
      const road = firstAddress(data.address, streets)
        ?? (data.category === 'highway' && typeof data.name === 'string' ? data.name.trim() || null : null);
      const neighborhood = firstAddress(data.address, neighborhoods);
      const result = { road_name: road?.slice(0, 200) ?? null, neighborhood: neighborhood?.slice(0, 160) ?? null, geocode_source: 'live' };
      lastStatus = 'live';
      if (cache.size >= maxCacheSize) cache.delete(cache.keys().next().value);
      cache.set(key, { result, expires: Date.now() + ttlMs });
      return result;
    } catch {
      lastStatus = 'fallback';
      if (cache.size >= maxCacheSize) cache.delete(cache.keys().next().value);
      cache.set(key, { result: fallback, expires: Date.now() + 30000 });
      return fallback;
    }
  }

  return {
    status: () => lastStatus,
    reverse(lat, lng) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve(fallback);
      const key = lat.toFixed(4) + ',' + lng.toFixed(4);
      const saved = cache.get(key);
      if (saved?.expires > Date.now()) {
        cache.delete(key);
        cache.set(key, saved);
        return Promise.resolve(saved.result);
      }
      if (saved) cache.delete(key);
      if (pending.has(key)) return pending.get(key);
      if (pending.size >= 3 || nextRequestAt - Date.now() > 3000) return Promise.resolve(fallback);

      const job = queue.then(() => nextRequestAt - Date.now() > 3000 ? fallback : request(lat, lng, key))
        .finally(() => pending.delete(key));
      queue = job.catch(() => {});
      pending.set(key, job);
      return job;
    },
  };
}
