import { number, requireThat } from '../utils/http.js';

export function coordinates(value) {
  const lat = number(value.lat, 'Latitude', { min: -90, max: 90 });
  const lng = number(value.lng, 'Longitude', { min: -180, max: 180 });
  requireThat(lat !== 0 || lng !== 0, 400, 'Choose a location other than the default 0, 0 point');
  return { lat, lng };
}

export async function resolveRegionForPoint(store, geocoder, lat, lng) {
  const region = await store.transaction((tx) => tx.regionAt(lat, lng));
  const address = await geocoder.reverse(lat, lng);
  return {
    region, region_id: region?.id ?? null, region_name: region?.name ?? null,
    region_status: region ? 'mapped_region' : 'unmapped_region',
    ...address, locality: address.neighborhood ?? region?.name ?? null,
    city: address.city ?? region?.city ?? null, state: address.state ?? region?.state ?? null,
  };
}
