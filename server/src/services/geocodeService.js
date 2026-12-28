import '../config/env.js';

const fallback = Object.freeze({ road_name: null, neighborhood: null, geocode_source: 'fallback', address_status: 'pending' });
const ttl = 7 * 86400000;
const gate = 'nominatim:global-gate';
const defaults = {
  nominatim: 'https://nominatim.openstreetmap.org/reverse',
  locationiq: 'https://us1.locationiq.com/v1/reverse',
  opencage: 'https://api.opencagedata.com/geocode/v1/json',
};

export function createGeocodeService({
  store,
  provider = process.env.GEOCODER_PROVIDER || 'none',
  baseUrl,
  apiKey = process.env.GEOCODER_API_KEY,
  userAgent = process.env.GEOCODER_USER_AGENT,
  fetchImpl = globalThis.fetch,
} = {}) {
  // Keep explicit endpoint injection compatible with isolated test fixtures.
  if (baseUrl && provider === 'none') provider = 'nominatim';
  const endpoint = baseUrl ? new URL('reverse', baseUrl.replace(/\/+$/, '') + '/') : process.env.GEOCODER_BASE_URL || defaults[provider];
  const identifyingAgent = userAgent?.trim() || (baseUrl ? 'TARMAC-Civic/1.0' : '');
  const enabled = provider !== 'none' && endpoint && (provider !== 'nominatim'
    || (identifyingAgent && (!process.env.VERCEL || store?.mode === 'postgres')));
  const local = new Map();
  const pending = new Map();
  let lastStatus = 'fallback';
  let localBusy = false;
  const localTx = {
    getGeocode(key) { const item = local.get(key); return item?.expires > Date.now() ? item.result : undefined; },
    saveGeocode(key, result, age) {
      if (local.size >= 1024) local.delete(local.keys().next().value);
      local.set(key, { result, expires: Date.now() + age });
    },
    tryGeocoderLock() { if (localBusy) return false; localBusy = true; return true; },
  };

  async function request(lat, lng) {
    const url = new URL(endpoint);
    if (provider === 'opencage') url.searchParams.set('q', lat + ',' + lng);
    else {
      url.searchParams.set('lat', lat);
      url.searchParams.set('lon', lng);
      url.searchParams.set('format', provider === 'nominatim' ? 'jsonv2' : 'json');
      url.searchParams.set('addressdetails', '1');
    }
    if (apiKey && provider !== 'nominatim') url.searchParams.set('key', apiKey);
    const response = await fetchImpl(url, {
      headers: { 'User-Agent': identifyingAgent || 'TARMAC-Civic/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(2200), redirect: 'error',
    });
    if (!response.ok) return { result: fallback, pause: [429, 503].includes(response.status) ? 60000 : 1100 };
    const data = await response.json();
    const feature = provider === 'opencage' ? data.results?.[0] : data;
    const address = feature?.address ?? feature?.components;
    if (!address) return { result: fallback };
    return { result: {
      road_name: first(address.road, address.pedestrian, address.residential, address.footway, address.path),
      neighborhood: first(address.neighbourhood, address.neighborhood, address.suburb, address.quarter, address.village),
      city: first(address.city, address.town, address.municipality, address.city_district, address.county),
      state: first(address.state, address.region),
      formatted_address: first(feature.display_name, feature.formatted),
      geocode_source: 'live', address_status: 'resolved',
    } };
  }

  async function lookup(tx, key, lat, lng) {
    const cached = await tx.getGeocode(key);
    if (cached) return cached;
    const restricted = provider === 'nominatim';
    if (restricted && !await tx.tryGeocoderLock()) return fallback;
    try {
      if (restricted && await tx.getGeocode(gate)) return fallback;
      const { result, pause = 1100 } = await request(lat, lng).catch(() => ({ result: fallback }));
      if (restricted) await tx.saveGeocode(gate, { blocked: true }, pause);
      await tx.saveGeocode(key, result, result === fallback ? 30000 : ttl);
      return result;
    } finally {
      if (tx === localTx && restricted) localBusy = false;
    }
  }

  return {
    status: () => lastStatus,
    reverse(lat, lng) {
      if (!enabled || !Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve(fallback);
      const key = provider + ':' + lat.toFixed(4) + ',' + lng.toFixed(4);
      if (pending.has(key)) return pending.get(key);
      const run = (tx) => lookup(tx, key, Number(lat.toFixed(4)), Number(lng.toFixed(4)));
      const task = (store ? store.transaction(run) : run(localTx)).catch(() => fallback)
        .then((result) => { lastStatus = result.geocode_source; return result; })
        .finally(() => pending.delete(key));
      pending.set(key, task);
      return task;
    },
  };
}

function first(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim().replaceAll('\0', '').slice(0, 500) ?? null;
}
